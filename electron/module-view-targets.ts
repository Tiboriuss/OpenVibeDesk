import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';
import type { ModuleResultTarget, ModuleViewTargetRequest } from '../shared/references';

type Delivery = {
  viewId: string;
  request: ModuleViewTargetRequest;
  taken: boolean;
  finish(opened: boolean): void;
};

/** A view pulls its next target when mounted or notified. A cold window may not have a preload listener yet. */
export class ModuleViewTargets {
  private readonly queues = new Map<BrowserWindow, Delivery[]>();

  show(win: BrowserWindow, viewId: string, reference: ModuleResultTarget, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    if (win.isDestroyed() || win.webContents.isCrashed()) return Promise.resolve(false);
    const owner = win.webContents;
    return new Promise(resolve => {
      const queue = this.queues.get(win) ?? [];
      this.queues.set(win, queue);
      const wake = () => {
        if (queue.length && !win.isDestroyed() && !owner.isDestroyed() && !owner.isCrashed()) owner.send('modules:view:target-available');
      };
      const unavailable = () => finish(false);
      const finish = (opened: boolean) => {
        const index = queue.indexOf(delivery);
        if (index < 0) return;
        queue.splice(index, 1);
        clearTimeout(timeout);
        signal.removeEventListener('abort', unavailable);
        win.off('closed', unavailable);
        owner.off('render-process-gone', unavailable);
        if (!queue.length) this.queues.delete(win);
        else if (index === 0) wake();
        resolve(opened);
      };
      const delivery: Delivery = { viewId, request: { requestId: randomUUID(), reference }, taken: false, finish };
      const timeout = setTimeout(unavailable, 65_000);
      signal.addEventListener('abort', unavailable, { once: true });
      win.once('closed', unavailable);
      owner.once('render-process-gone', unavailable);
      queue.push(delivery);
      if (queue.length === 1) wake();
    });
  }

  take(win: BrowserWindow, moduleId: string, viewId: string): ModuleViewTargetRequest | undefined {
    const next = this.queues.get(win)?.[0];
    if (!next || next.taken || next.viewId !== viewId || next.request.reference.moduleId !== moduleId) return;
    next.taken = true;
    return next.request;
  }

  acknowledge(win: BrowserWindow, requestId: string, opened: boolean): void {
    const next = this.queues.get(win)?.[0];
    if (next?.taken && next.request.requestId === requestId) next.finish(opened);
  }
}
