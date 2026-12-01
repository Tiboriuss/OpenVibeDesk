import { utilityProcess, type UtilityProcess } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ModuleRuntimeRecord } from './modules';
import { attentionKeySchema, moduleAttentionInputSchema, type ModuleAttentionInput } from '../shared/module-attention';
import type { OperationBinding, OperationIdentity, OperationReconciliation } from '../shared/operations';
import { moduleEventSchema, type ModuleEvent } from '../shared/module-events';

const STARTUP_TIMEOUT_MS = 10_000;
const INVOCATION_TIMEOUT_MS = 60_000;
const ARGUMENT_BYTES = 16 * 1024;
const RESULT_BYTES = 32 * 1024;
const MAX_PENDING = 16;
type PendingCall = { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout; removeAbort(): void; cancelled: boolean; event?: boolean };
type Runtime = { fingerprint: string; record: ModuleRuntimeRecord; child?: UtilityProcess; exited?: Promise<void>; ready: Promise<void>; resolveReady(): void; rejectReady(error: Error): void; startupTimer: NodeJS.Timeout; pending: Map<string, PendingCall>; started: boolean; stopped: boolean; publications: number };

export interface ModuleRuntimeOptions {
  dataRoot: string;
  onFailure?(moduleId: string, reason: string): void;
  onAttention?(moduleId: string, notice: ModuleAttentionInput): void;
  onAttentionClear?(moduleId: string, key: string): void;
  onPublishEvent?(moduleId: string, fingerprint: string, event: ModuleEvent, isCurrent: () => boolean): Promise<void>;
}

function abortError(): Error { return new DOMException('Abgebrochen', 'AbortError'); }
function encodeArguments(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Modulargumente müssen ein JSON-Objekt sein.');
  let encoded: string;
  try { encoded = JSON.stringify(value); } catch { throw new Error('Die Modulargumente sind kein gültiges JSON.'); }
  if (typeof encoded !== 'string') throw new Error('Die Modulargumente sind kein gültiges JSON.');
  if (Buffer.byteLength(encoded, 'utf8') > ARGUMENT_BYTES) throw new Error('Die Modulargumente sind größer als 16 KB.');
  return encoded;
}

/**
 * Separates module crashes from Electron main. This is not a security sandbox:
 * approved modules run with the current OS user's filesystem and network rights.
 * No credentials, workspace state, stdout or stderr are forwarded by this host.
 */
export class ModuleRuntimeManager {
  private readonly runtimes = new Map<string, Runtime>();
  private readonly exiting = new Map<string, Promise<void>>();
  private disposed = false;

  constructor(private readonly options: ModuleRuntimeOptions) {}

  start(record: ModuleRuntimeRecord, recovery?: { authorize(): Promise<void> }): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('Die Modullaufzeit wurde beendet.'));
    const { module } = record;
    if (module.status !== (recovery ? 'runtime_failed' : 'ready') || module.manifest?.runtime.type !== 'process' || !record.entryPath) return Promise.reject(new Error('Dieses Prozessmodul ist nicht freigegeben.'));
    const existing = this.runtimes.get(module.id);
    if (existing?.fingerprint === record.fingerprint) return existing.ready;
    if (existing) this.stop(module.id);
    let resolveReady!: () => void, rejectReady!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    const runtime: Runtime = { fingerprint: record.fingerprint, record, ready, resolveReady, rejectReady, pending: new Map(), started: false, stopped: false, publications: 0,
      startupTimer: setTimeout(() => this.fail(runtime, 'Das Modul hat nicht innerhalb von 10 Sekunden gestartet.'), STARTUP_TIMEOUT_MS) };
    this.runtimes.set(module.id, runtime);
    void this.launch(runtime, recovery);
    return ready;
  }

  private async launch(runtime: Runtime, recovery?: { authorize(): Promise<void> }): Promise<void> {
    try {
      const dataDirectory = path.join(this.options.dataRoot, runtime.record.module.id);
      await this.waitForExit(runtime.record.module.id);
      await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
      if (runtime.stopped) return;
      // Do not pass arbitrary application environment secrets or NODE_OPTIONS.
      const env: Record<string, string> = {};
      for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL', 'TZ']) if (process.env[key] !== undefined) env[key] = process.env[key]!;
      const child = utilityProcess.fork(path.join(__dirname, 'module-worker.js'), [], { cwd: runtime.record.rootPath, env, execArgv: [], stdio: 'ignore', serviceName: `OVD module: ${runtime.record.module.id}` });
      runtime.child = child;
      runtime.exited = new Promise(resolve => child.once('exit', () => resolve()));
      child.on('message', message => this.receive(runtime, message));
      child.on('error', () => this.fail(runtime, 'Der Modulprozess ist fehlgeschlagen.'));
      child.on('exit', () => { if (!runtime.stopped) this.fail(runtime, 'Der Modulprozess wurde unerwartet beendet.'); });
      child.once('spawn', async () => {
        // Only the host bootstrap has loaded. Check approval after the old PID exits
        // and immediately before handing the new worker any third-party entry path.
        if (recovery) {
          try { await recovery.authorize(); }
          catch (error) { this.terminate(runtime, error instanceof Error ? error : new Error('Der Modulneustart wurde abgebrochen.'), true); return; }
        }
        if (runtime.stopped) { child.kill(); return; }
        try { child.postMessage({ type: 'initialize', moduleId: runtime.record.module.id, entryPath: runtime.record.entryPath, dataDirectory, tools: runtime.record.module.manifest!.tools!.map(tool => tool.name), subscriptions: runtime.record.module.manifest!.contributions.events?.subscriptions ?? [], publications: runtime.record.module.manifest!.contributions.events?.publications ?? [] }); }
        catch { this.fail(runtime, 'Das Modul konnte nicht initialisiert werden.'); }
      });
    } catch { this.fail(runtime, 'Der Modulprozess konnte nicht gestartet werden.'); }
  }

  private receive(runtime: Runtime, raw: unknown): void {
    if (runtime.stopped) return;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { this.fail(runtime, 'Das Modul hat eine ungültige Antwort geliefert.'); return; }
    const message = raw as Record<string, unknown>;
    if (message.type === 'event-publish') {
      const requestId = message.requestId;
      if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) { this.fail(runtime, 'Ungültige Ereignisveröffentlichung.'); return; }
      const reply = (ok: boolean) => { if (!runtime.stopped) try { runtime.child?.postMessage({ type: 'event-published', requestId, ok }); } catch { /* Runtime is gone. */ } };
      const event = moduleEventSchema.safeParse(message.event);
      if (!event.success || Object.keys(message).some(key => !['type', 'requestId', 'event'].includes(key)) || event.data.source.moduleId !== runtime.record.module.id || !runtime.record.module.manifest!.contributions.events?.publications.includes(event.data.type) || [...runtime.pending.values()].some(call => call.event) || runtime.publications >= 4 || this.runtimes.get(runtime.record.module.id) !== runtime || !this.options.onPublishEvent) { reply(false); return; }
      runtime.publications++;
      void this.options.onPublishEvent(runtime.record.module.id, runtime.fingerprint, event.data, () => !runtime.stopped && this.runtimes.get(runtime.record.module.id) === runtime).then(() => reply(true), () => reply(false)).finally(() => { runtime.publications--; });
      return;
    }
    if (message.type === 'attention' || message.type === 'attention-clear') {
      // The child cannot choose another module's ID; old/retired runtimes cannot publish.
      if (this.runtimes.get(runtime.record.module.id) !== runtime) return;
      if (message.type === 'attention') {
        const notice = moduleAttentionInputSchema.safeParse(message.notice);
        if (!notice.success || Object.keys(message).some(key => !['type', 'notice'].includes(key))) { this.fail(runtime, 'Das Modul hat einen ungültigen Hinweis geliefert.'); return; }
        this.options.onAttention?.(runtime.record.module.id, notice.data);
      } else {
        const key = attentionKeySchema.safeParse(message.key);
        if (!key.success || Object.keys(message).some(key => !['type', 'key'].includes(key))) { this.fail(runtime, 'Das Modul hat einen ungültigen Hinweis geliefert.'); return; }
        this.options.onAttentionClear?.(runtime.record.module.id, key.data);
      }
      return;
    }
    if (message.type === 'ready') {
      const expected = runtime.record.module.manifest!.tools!.map(tool => tool.name).sort();
      if (runtime.started || !Array.isArray(message.tools) || message.tools.length !== expected.length || !message.tools.every((name, index) => name === expected[index])) { this.fail(runtime, 'Die Modulfunktionen stimmen nicht mit dem Manifest überein.'); return; }
      if (runtime.record.module.manifest!.contributions.events?.subscriptions.length && message.events !== true) { this.fail(runtime, 'Das Modul hat keinen Ereignisempfänger registriert.'); return; }
      clearTimeout(runtime.startupTimer); runtime.started = true; runtime.resolveReady(); return;
    }
    if (message.type === 'fatal') { this.fail(runtime, 'Das Modul konnte seinen Laufzeitvertrag nicht erfüllen.'); return; }
    if (message.type !== 'result' || typeof message.id !== 'string') { this.fail(runtime, 'Das Modul hat eine ungültige Antwort geliefert.'); return; }
    const pending = runtime.pending.get(message.id);
    if (!pending) return;
    runtime.pending.delete(message.id); clearTimeout(pending.timer); pending.removeAbort();
    if (pending.cancelled) return;
    if (message.ok !== true) { pending.reject(new Error('Die Modulfunktion konnte nicht ausgeführt werden.')); return; }
    if (typeof message.json !== 'string' || Buffer.byteLength(message.json, 'utf8') > RESULT_BYTES) { pending.reject(new Error('Das Modulergebnis überschreitet die erlaubte Größe oder ist ungültig.')); return; }
    try { pending.resolve(JSON.parse(message.json)); } catch { pending.reject(new Error('Das Modul hat kein gültiges JSON-Ergebnis geliefert.')); }
  }

  async invoke(record: ModuleRuntimeRecord, toolName: string, args: unknown, signal?: AbortSignal, operation?: OperationIdentity): Promise<unknown> {
    return this.request(record, 'invoke', toolName, args, signal, operation);
  }
  async deliverEvent(record: ModuleRuntimeRecord, event: ModuleEvent, signal: AbortSignal): Promise<void> {
    const result = await this.request(record, 'event', '', moduleEventSchema.parse(event), signal);
    if (!result || typeof result !== 'object' || !('ack' in result) || result.ack !== event.id) throw new Error('Das Ereignis wurde nicht bestätigt.');
  }
  async prepareOperation(record: ModuleRuntimeRecord, toolName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<{ args?: Record<string, unknown>; resource?: OperationBinding['resource'] }> {
    const result = await this.request(record, 'prepare', toolName, args, signal);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Das Modul hat keine gültige Aktionsbindung geliefert.');
    const raw = result as Record<string, unknown>;
    if (Object.keys(raw).some(key => !['args', 'resource'].includes(key)) || (raw.args !== undefined && (!raw.args || typeof raw.args !== 'object' || Array.isArray(raw.args)))) throw new Error('Das Modul hat keine gültige Aktionsbindung geliefert.');
    if (raw.resource !== undefined) {
      if (!raw.resource || typeof raw.resource !== 'object' || Array.isArray(raw.resource)) throw new Error('Das Modul hat keine gültige Ressourcenbindung geliefert.');
      const resource = raw.resource as Record<string, unknown>;
      if (Object.keys(resource).some(key => !['id', 'version'].includes(key)) || typeof resource.id !== 'string' || !resource.id || resource.id.length > 1024 || typeof resource.version !== 'string' || !resource.version || resource.version.length > 1024) throw new Error('Das Modul hat keine gültige Ressourcenbindung geliefert.');
    }
    return { ...(raw.args ? { args: raw.args as Record<string, unknown> } : {}), ...(raw.resource ? { resource: raw.resource as OperationBinding['resource'] } : {}) };
  }
  async reconcile(record: ModuleRuntimeRecord, toolName: string, args: unknown, operation: OperationIdentity, signal?: AbortSignal): Promise<OperationReconciliation> {
    const result = await this.request(record, 'reconcile', toolName, args, signal, operation);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Das Modul hat keinen gültigen Statusabgleich geliefert.');
    const raw = result as Record<string, unknown>;
    if (!['completed', 'not_applied', 'unknown'].includes(String(raw.state)) || (raw.detail !== undefined && (typeof raw.detail !== 'string' || raw.detail.length > 1000))) throw new Error('Das Modul hat keinen gültigen Statusabgleich geliefert.');
    return { state: raw.state as OperationReconciliation['state'], ...(Object.hasOwn(raw, 'result') ? { result: raw.result } : {}), ...(typeof raw.detail === 'string' ? { detail: raw.detail } : {}) };
  }
  private async request(record: ModuleRuntimeRecord, kind: 'invoke' | 'reconcile' | 'prepare' | 'event', toolName: string, args: unknown, signal?: AbortSignal, operation?: OperationIdentity): Promise<unknown> {
    signal?.throwIfAborted();
    const runtime = this.runtimes.get(record.module.id);
    if (!runtime || runtime.fingerprint !== record.fingerprint || record.module.status !== 'ready') throw new Error('Das Modul ist nicht gestartet oder seine Freigabe ist nicht mehr gültig.');
    if (kind !== 'event' && !record.module.manifest?.tools?.some(tool => tool.name === toolName)) throw new Error('Diese Funktion wurde vom Modul nicht deklariert.');
    const json = encodeArguments(args);
    await runtime.ready;
    signal?.throwIfAborted();
    if (runtime.stopped || !runtime.child) throw new Error('Der Modulprozess ist nicht verfügbar.');
    if (runtime.pending.size >= MAX_PENDING) throw new Error('Für dieses Modul laufen bereits zu viele Aufrufe.');
    return new Promise<unknown>((resolve, reject) => {
      const id = randomUUID();
      const onAbort = () => {
        const call = runtime.pending.get(id);
        if (!call || call.cancelled) return;
        call.cancelled = true; call.removeAbort(); reject(abortError());
        try { runtime.child?.postMessage({ type: 'cancel', id }); } catch { this.fail(runtime, 'Der Modulprozess ist nicht mehr erreichbar.'); }
      };
      const pending: PendingCall = { resolve, reject, cancelled: false, ...(kind === 'event' ? { event: true } : {}), removeAbort: () => signal?.removeEventListener('abort', onAbort),
        timer: setTimeout(() => this.fail(runtime, 'Eine Modulfunktion hat die Frist von 60 Sekunden überschritten. Ihr Ergebnis ist unklar; es wird kein weiterer Versuch gestartet.'), INVOCATION_TIMEOUT_MS) };
      runtime.pending.set(id, pending);
      signal?.addEventListener('abort', onAbort, { once: true });
      // Each RPC keeps its own transport ID even when reconciliation references
      // an older action/attempt. A late result can only resolve its original RPC.
      try { runtime.child!.postMessage({ type: kind, id, toolName, json, ...(operation ? { operation } : {}) }); }
      catch { this.fail(runtime, 'Der Modulaufruf konnte nicht übertragen werden.'); }
      if (signal?.aborted) onAbort();
    });
  }

  private fail(runtime: Runtime, reason: string): void {
    if (runtime.stopped) return;
    this.terminate(runtime, new Error(reason), true);
    try { this.options.onFailure?.(runtime.record.module.id, reason); } catch { /* A notification must not crash Electron main. */ }
  }

  private terminate(runtime: Runtime, error: Error, immediate: boolean): void {
    if (runtime.stopped) return;
    runtime.stopped = true;
    if (this.runtimes.get(runtime.record.module.id) === runtime) this.runtimes.delete(runtime.record.module.id);
    clearTimeout(runtime.startupTimer); runtime.rejectReady(error);
    for (const call of runtime.pending.values()) { clearTimeout(call.timer); call.removeAbort(); call.reject(error); }
    runtime.pending.clear();
    if (runtime.exited) {
      // A killed worker can still be exiting after all pending RPCs have been rejected.
      const id = runtime.record.module.id, exited = runtime.exited;
      this.exiting.set(id, exited);
      void exited.then(() => { if (this.exiting.get(id) === exited) this.exiting.delete(id); });
    }
    if (immediate) { runtime.child?.kill(); return; }
    try { runtime.child?.postMessage({ type: 'dispose' }); } catch { /* Already exited. */ }
    const child = runtime.child;
    if (child) { const timer = setTimeout(() => child.kill(), 250); timer.unref(); }
  }

  /** Cancelled calls remain busy until the worker acknowledges completion or exits. */
  isBusy(moduleId: string): boolean { const runtime = this.runtimes.get(moduleId); return !!runtime && (!runtime.started || runtime.pending.size > 0); }
  private async waitForExit(moduleId: string): Promise<void> {
    const exited = this.exiting.get(moduleId);
    if (!exited) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Der bisherige Modulprozess konnte nicht sicher beendet werden. Bitte OVD neu starten.')), 2000);
      void exited.then(() => { clearTimeout(timer); resolve(); });
    });
  }
  async stopAndWait(moduleId: string): Promise<void> {
    this.stop(moduleId);
    await this.waitForExit(moduleId);
  }
  stop(moduleId: string): void { const runtime = this.runtimes.get(moduleId); if (runtime) this.terminate(runtime, new Error('Das Modul wurde beendet.'), false); }
  dispose(): void { this.disposed = true; for (const id of [...this.runtimes.keys()]) this.stop(id); }
}
