import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { ModuleViewCloseAction, ModuleViewCloseStatus } from '../shared/modules';

/** Protect only this document. The owning native window decides when to close or release it. */
export function useModuleViewClose(frame: RefObject<HTMLIFrameElement | null>, moduleId: string, viewId: string, enabled: boolean) {
  const onLoad = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!enabled || !element) return;
    let loaded = false;
    let restoreFocus = false;
    let pending: { id: string; action: ModuleViewCloseAction; resolve(status: ModuleViewCloseStatus): void } | undefined;

    function send() {
      if (pending && loaded) element?.contentWindow?.postMessage({ type: 'ovd:prepare-close', requestId: pending.id, action: pending.action }, '*');
    }
    function finish(status: ModuleViewCloseStatus) {
      pending?.resolve(status);
      pending = undefined;
    }
    function receive(event: MessageEvent) {
      if (!pending || event.source !== element?.contentWindow || event.data?.type !== 'ovd:close-result' || event.data.requestId !== pending.id) return;
      const status = event.data.status;
      if (status === 'clean' || status === 'dirty' || status === 'failed') finish(status);
    }
    onLoad.current = () => { loaded = true; send(); };
    window.addEventListener('message', receive);
    const remove = window.workspace.onModuleViewClose(moduleId, viewId, action => {
      if (pending) return Promise.resolve('failed');
      if (!element.inert) {
        restoreFocus = document.activeElement === element;
        element.inert = true;
      }
      return new Promise(resolve => {
        pending = { id: crypto.randomUUID(), action, resolve };
        send();
      });
    }, () => {
      finish('failed');
      element.inert = false;
      if (restoreFocus && element.isConnected) element.focus({ preventScroll: true });
      restoreFocus = false;
    });
    return () => {
      remove();
      window.removeEventListener('message', receive);
      onLoad.current = undefined;
      finish('failed');
    };
  }, [enabled, frame, moduleId, viewId]);
  return onLoad;
}
