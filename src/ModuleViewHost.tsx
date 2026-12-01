import { useEffect, useRef, useState } from 'react';
import { moduleReferenceInputSchema, type ModuleViewTargetRequest } from '../shared/references';
import { useUiLocale } from './locale';
import { formDetail } from './form-feedback';
import { useModuleViewClose } from './useModuleViewClose';
import './module-host.css';

const messages = {
  de: {
    loading: 'Modulansicht wird geladen …', loadError: 'Modulansicht konnte nicht geladen werden.',
    limit: 'Die Modulanfrage ist zu groß oder es laufen bereits zu viele Anfragen.',
    ownReferences: 'Die Modulansicht darf nur eigene Referenzen an den Chat übergeben.',
    referenceError: 'Die Referenz konnte nicht ausgewählt werden.', toolError: 'Die Modulfunktion ist fehlgeschlagen.'
  },
  en: {
    loading: 'Loading module view…', loadError: 'Could not load the module view.',
    limit: 'The module request is too large or too many requests are already running.',
    ownReferences: 'A module view can only attach its own references to chat.',
    referenceError: 'Could not select the reference.', toolError: 'The module tool failed.'
  }
};

/** External module HTML runs in an opaque iframe; only declared module commands cross the bridge. */
export function ModuleViewHost({ moduleId, viewId, title, lifecycle }: { moduleId: string; viewId: string; title: string; lifecycle?: true }) {
  const locale = useUiLocale();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [loadedDocument, setLoadedDocument] = useState<HTMLIFrameElement | null>(null);
  const [error, setError] = useState('');
  const closeGuardLoaded = useModuleViewClose(frame, moduleId, viewId, ready && !!lifecycle);
  const currentLocale = useRef(locale);
  currentLocale.current = locale;
  function shareLocale() {
    frame.current?.contentWindow?.postMessage({ type: 'ovd:locale', locale: currentLocale.current }, '*');
  }
  useEffect(() => { shareLocale(); }, [locale]);
  const inFlight = useRef(new Set<string>());
  useEffect(() => {
    let active = true;
    setReady(false); setLoadedDocument(null); setError(''); inFlight.current.clear();
    void window.workspace.readModuleView(moduleId, viewId).then(() => { if (active) setReady(true); }).catch(reason => { if (active) setError(reason instanceof Error && reason.message ? reason.message : 'load'); });
    return () => { active = false; };
  }, [moduleId, viewId]);
  useEffect(() => {
    let active = true;
    const listener = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !event.data || typeof event.data !== 'object' || Array.isArray(event.data)) return;
      const value = event.data as Record<string, unknown>;
      // Late subscribers can request the current locale without invoking a module tool.
      if (value.type === 'ovd:get-locale') { shareLocale(); return; }
      if (!['ovd:invoke', 'ovd:reference', 'ovd:open-document', 'ovd:reference-document'].includes(String(value.type)) || typeof value.requestId !== 'string' || !value.requestId || value.requestId.length > 100) return;
      const source = event.source as Window;
      const respond = (result: unknown) => { if (active && source === frame.current?.contentWindow) source.postMessage({ type: 'ovd:result', requestId: value.requestId, ...result as object }, '*'); };
      let size: number;
      try { size = JSON.stringify(value.type === 'ovd:invoke' ? value.args ?? {} : value.reference).length; } catch { return; }
      if (size > 16000 || inFlight.current.size >= 8 || inFlight.current.has(value.requestId)) { respond({ ok: false, error: messages[currentLocale.current].limit }); return; }
      if (value.type !== 'ovd:invoke') {
        const reference = moduleReferenceInputSchema.safeParse(value.reference);
        if (!reference.success || reference.data.moduleId !== moduleId) { respond({ ok: false, error: messages[currentLocale.current].ownReferences }); return; }
        inFlight.current.add(value.requestId);
        const open = value.type === 'ovd:open-document';
        const operation = open ? window.workspace.openDocument(reference.data)
          : value.type === 'ovd:reference-document' ? window.workspace.referenceDocument(reference.data)
          : window.workspace.referenceModuleResource(moduleId, reference.data);
        void operation.then(() => respond({ ok: true, result: open ? { opened: true } : { selected: true } })).catch(reason => respond({ ok: false, error: formDetail(reason, currentLocale.current) || messages[currentLocale.current].referenceError })).finally(() => inFlight.current.delete(value.requestId as string));
        return;
      }
      if (typeof value.tool !== 'string' || !value.tool || value.tool.length > 128) return;
      inFlight.current.add(value.requestId);
      void window.workspace.invokeModuleTool(moduleId, value.tool, value.args ?? {}).then(result => respond({ ok: true, result })).catch(reason => respond({ ok: false, error: formDetail(reason, currentLocale.current) || messages[currentLocale.current].toolError })).finally(() => inFlight.current.delete(value.requestId as string));
    };
    window.addEventListener('message', listener);
    return () => { active = false; window.removeEventListener('message', listener); inFlight.current.clear(); };
  }, [moduleId, viewId]);
  useEffect(() => {
    if (!loadedDocument || loadedDocument !== frame.current) return;
    let pending: { request: ModuleViewTargetRequest; resolve(opened: boolean): void } | undefined;
    function receive(event: MessageEvent) {
      if (!pending || event.source !== loadedDocument?.contentWindow || event.data?.type !== 'ovd:open-reference-result' || event.data.requestId !== pending.request.requestId) return;
      const actual = event.data.reference, expected = pending.request.reference;
      pending.resolve(event.data.opened === true && actual?.moduleId === expected.moduleId && actual.type === expected.type && actual.id === expected.id);
      pending = undefined;
    }
    window.addEventListener('message', receive);
    const remove = window.workspace.onModuleViewTarget(moduleId, viewId, request => {
      pending?.resolve(false);
      if (!loadedDocument.contentWindow || loadedDocument.inert) return Promise.resolve(false);
      return new Promise(resolve => {
        pending = { request, resolve };
        loadedDocument.contentWindow!.postMessage({ type: 'ovd:open-reference', ...request }, '*');
      });
    });
    return () => { remove(); window.removeEventListener('message', receive); pending?.resolve(false); };
  }, [moduleId, viewId, loadedDocument]);
  if (error) return <div className="module-host-status" role="alert">{error === 'load' ? messages[locale].loadError : formDetail(error, locale)}</div>;
  if (!ready) return <div className="module-host-status" role="status">{messages[locale].loading}</div>;
  return <iframe className="module-view-host" ref={frame} onLoad={event => { shareLocale(); closeGuardLoaded.current?.(); setLoadedDocument(event.currentTarget); }} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={`ovd-module://view/${encodeURIComponent(moduleId)}/${encodeURIComponent(viewId)}`} />;
}
