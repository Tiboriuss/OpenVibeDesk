import { BrowserWindow, dialog, ipcMain, type IpcMainEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import type { ModuleViewCloseAction, ModuleViewCloseStatus } from '../shared/modules';
import type { UiLocale } from '../shared/locale';
import { nativeText } from './native-locale';

type View = { window: BrowserWindow; moduleId: string; viewId: string; title: string };
type Scope = { window?: BrowserWindow; moduleId?: string };
type Hold = { scope: Scope; views: View[] };
const matches = (scope: Scope, view: View) =>
  (!scope.window || scope.window === view.window) && (!scope.moduleId || scope.moduleId === view.moduleId);

/** Only mounted, opted-in documents participate. Their host renderer freezes input while a close is pending. */
export class ModuleViewCloseGuard {
  private views = new Set<View>();
  private holds = new Set<Hold>();
  constructor(private readonly locale: () => UiLocale) {}
  private get copy() { return nativeText[this.locale()]; }

  mount(view: View): void {
    if ([...this.views].some(current => current.window === view.window && current.moduleId === view.moduleId && current.viewId === view.viewId)) return;
    this.views.add(view);
  }
  unmount(window: BrowserWindow, moduleId: string, viewId: string): void {
    for (const view of this.views) if (view.window === window && view.moduleId === moduleId && view.viewId === viewId) this.views.delete(view);
  }
  forget(window: BrowserWindow): void {
    for (const view of this.views) if (view.window === window) this.views.delete(view);
  }
  participates(window: BrowserWindow): boolean { return [...this.views].some(view => view.window === window); }
  acceptingDocument(window: BrowserWindow, moduleId: string, viewId: string): boolean {
    // A guard can be registered before its iframe receives its document. Let
    // that original frame finish loading so it can acknowledge the close.
    return [...this.holds].every(({ scope, views }) => {
      if ((scope.window && scope.window !== window) || (scope.moduleId && scope.moduleId !== moduleId)) return true;
      return views.some(view => view.window === window && view.moduleId === moduleId && view.viewId === viewId);
    });
  }

  private ask(view: View, action: ModuleViewCloseAction, signal?: AbortSignal): Promise<ModuleViewCloseStatus> {
    signal?.throwIfAborted();
    if (view.window.isDestroyed() || view.window.webContents.isCrashed()) return Promise.resolve('failed');
    const owner = view.window.webContents, requestId = randomUUID();
    return new Promise(resolve => {
      const finish = (status: ModuleViewCloseStatus) => {
        clearTimeout(timer);
        ipcMain.off('modules:view:close-result', onReply);
        owner.off('destroyed', unavailable);
        owner.off('render-process-gone', unavailable);
        signal?.removeEventListener('abort', unavailable);
        resolve(status);
      };
      const unavailable = () => finish('failed');
      const onReply = (event: IpcMainEvent, raw: unknown) => {
        if (event.sender !== owner || event.senderFrame !== owner.mainFrame || !raw || typeof raw !== 'object') return;
        const { requestId: replyId, status } = raw as { requestId?: unknown; status?: ModuleViewCloseStatus };
        if (replyId !== requestId) return;
        if (status === 'clean' || status === 'dirty' || status === 'failed' || status === 'unmounted') finish(status);
      };
      // A module tool can legitimately use its full 60-second run allowance.
      const timer = setTimeout(unavailable, 70_000);
      ipcMain.on('modules:view:close-result', onReply);
      owner.once('destroyed', unavailable);
      owner.once('render-process-gone', unavailable);
      signal?.addEventListener('abort', unavailable, { once: true });
      try { owner.send('modules:view:prepare-close', { requestId, moduleId: view.moduleId, viewId: view.viewId, action }); }
      catch { unavailable(); }
    });
  }

  /** Hold every accepted view until its window/old package is gone, or release them all if any check fails. */
  prepare(scope: Scope, allowSave: false, signal?: AbortSignal): Promise<() => void>;
  prepare(scope: Scope, allowSave: true, signal?: AbortSignal): Promise<(() => void) | undefined>;
  async prepare(scope: Scope, allowSave: boolean, signal?: AbortSignal): Promise<(() => void) | undefined> {
    signal?.throwIfAborted();
    const hold: Hold = { scope, views: [...this.views].filter(view => matches(scope, view)) };
    if ([...this.holds].some(other => hold.views.some(view => matches(other.scope, view)))) throw new Error(this.copy.waitForOperation);
    this.holds.add(hold);
    const release = () => {
      if (!this.holds.delete(hold)) return;
      for (const { window, moduleId, viewId } of hold.views) {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('modules:view:release-close', { moduleId, viewId });
      }
    };
    try {
      for (const view of hold.views) {
        let status = await this.ask(view, 'inspect', signal);
        signal?.throwIfAborted();
        if (status === 'dirty') {
          if (!allowSave) throw new Error(this.copy.moduleEditBeforeChange(view.title));
          const { response } = await dialog.showMessageBox(view.window, { type: 'question', message: this.copy.saveModuleEdits(view.title),
            buttons: [this.copy.save, this.copy.cancel, this.copy.discard], defaultId: 0, cancelId: 1, noLink: true, signal });
          signal?.throwIfAborted();
          if (response === 1) { release(); return; }
          if (response === 2) continue;
          status = await this.ask(view, 'save', signal);
          signal?.throwIfAborted();
        }
        // A document that disappears or stops answering cannot acknowledge its edits.
        if (status !== 'clean' || !this.views.has(view)) throw new Error(this.copy.moduleEditUnconfirmed(view.title));
      }
      if ([...this.views].some(view => matches(scope, view) && !hold.views.includes(view))) throw new Error(this.copy.waitForOperation);
      return release;
    } catch (error) { release(); throw error; }
  }
}
