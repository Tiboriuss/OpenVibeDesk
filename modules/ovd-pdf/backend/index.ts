import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import type { ModuleOperationAdapter } from '../../../electron/module-host';
import type { CapabilityContext, WorkspaceCapabilityRegistry } from '../../../electron/workspace-capabilities';
import { MAX_DOCUMENT_BYTES, type DocumentContent } from '../../../shared/documents';
import type { UiLocale } from '../../../shared/locale';
import { moduleReferenceInputSchema, moduleReferenceKey, type ModuleReference, type ModuleReferenceInput, type ModuleReferenceSummary, type ModuleResultTarget } from '../../../shared/references';
import { documentIdSchema, pdfCapabilityDefinitions as tools } from './capabilities';
import type { PdfQuery, PdfTextResult } from './text-worker';

interface PdfHost {
  dataRoot: string;
  readDocument(source: ModuleReferenceInput, context: CapabilityContext): Promise<DocumentContent>;
  openResult(target: ModuleResultTarget, context: CapabilityContext): Promise<void>;
  locale(): UiLocale;
}

const recordSchema = z.object({
  source: moduleReferenceInputSchema, revision: documentIdSchema, title: z.string().max(230),
  size: z.number().int().positive().max(MAX_DOCUMENT_BYTES), pages: z.number().int().positive()
}).strict();
type DocumentRecord = z.infer<typeof recordSchema>;
const labels = {
  en: { inactive: 'The PDF module is disabled.', missing: 'This PDF reference is unavailable.', changed: 'The source PDF has changed. Select the current document to read it.',
    invalid: 'This PDF could not be read.', encrypted: 'This PDF requires a password. Open an unlocked copy.', size: 'The PDF exceeds the 32 MiB limit.',
    limit: 'The PDF exceeded the processing limit.', busy: 'Other PDFs are being processed. Try again shortly.', page: 'This page does not exist in this PDF.',
    offset: 'This position is outside the page text.', pageLabel: 'Page', noText: 'This page has no extractable text.' },
  de: { inactive: 'Das PDF-Modul ist deaktiviert.', missing: 'Diese PDF-Referenz ist nicht verfügbar.', changed: 'Die PDF-Quelle hat sich geändert. Wähle das aktuelle Dokument zum Lesen aus.',
    invalid: 'Dieses PDF konnte nicht gelesen werden.', encrypted: 'Dieses PDF benötigt ein Passwort. Öffne eine entsperrte Kopie.', size: 'Das PDF überschreitet die Grenze von 32 MiB.',
    limit: 'Das PDF überschreitet die Verarbeitungsgrenze.', busy: 'Andere PDFs werden verarbeitet. Versuche es gleich erneut.', page: 'Diese Seite gibt es in diesem PDF nicht.',
    offset: 'Diese Position liegt außerhalb des Seitentextes.', pageLabel: 'Seite', noText: 'Diese Seite enthält keinen auslesbaren Text.' }
};
const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const documentId = (source: ModuleReferenceInput, revision: string) => digest(JSON.stringify([moduleReferenceKey(source), revision]));
const documentRef = (id: string): ModuleReferenceInput => ({ moduleId: 'ovd-pdf', type: 'document', id });
const pageRef = (id: string, page: number): ModuleReferenceInput => ({ moduleId: 'ovd-pdf', type: 'page', id: id + ':' + page });
const pageIdPattern = /^([a-f0-9]{64}):([1-9][0-9]{0,7})$/;

export function createPdfModule(host: PdfHost) {
  let active: AbortController | undefined;
  let parsing = 0;
  const text = () => labels[host.locale()];
  function check(context: CapabilityContext) {
    context.signal.throwIfAborted();
    if (!active || active.signal.aborted) throw new Error(text().inactive);
    return active;
  }
  function contextFor(context: CapabilityContext) {
    return { ...context, signal: AbortSignal.any([check(context).signal, context.signal]) };
  }
  const recordPath = (id: string) => path.join(host.dataRoot, documentIdSchema.parse(id) + '.json');

  async function recordFor(id: string) {
    try {
      const row = recordSchema.parse(JSON.parse(await fs.readFile(recordPath(id), 'utf8')));
      if (documentId(row.source, row.revision) === id) return row;
    } catch { /* Missing and invalid records cannot reopen a different source. */ }
    throw new Error(text().missing);
  }
  async function sourceBytes(source: ModuleReferenceInput, context: CapabilityContext, provided?: DocumentContent) {
    check(context);
    const data = provided ?? await host.readDocument(source, context);
    check(context);
    if (data.bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error(text().size);
    if (data.mediaType !== 'application/pdf' || data.bytes.byteLength === 0 ||
      !Buffer.from(data.bytes.buffer, data.bytes.byteOffset, Math.min(1024, data.bytes.byteLength)).includes('%PDF-')) throw new Error(text().invalid);
    return data;
  }
  async function verifiedBytes(record: DocumentRecord, context: CapabilityContext) {
    const { bytes } = await sourceBytes(record.source, context);
    if (digest(bytes) !== record.revision) throw new Error(text().changed);
    return bytes;
  }
  async function parse(bytes: Uint8Array, query: PdfQuery, context: CapabilityContext): Promise<PdfTextResult> {
    check(context);
    if (parsing >= 3) throw new Error(text().busy);
    parsing++;
    try {
      return await new Promise<PdfTextResult>((resolve, reject) => {
        const input = Uint8Array.from(bytes);
        const worker = new Worker(path.join(__dirname, 'text-worker.js'), {
          workerData: { query, bytes: input }, transferList: [input.buffer],
          resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32 }
        });
        const timeout = setTimeout(() => finish(undefined, new Error(text().limit)), 25_000);
        const abort = () => finish(undefined, context.signal.reason ?? new Error(text().inactive));
        let done = false;
        function finish(value?: PdfTextResult, error?: Error) {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          context.signal.removeEventListener('abort', abort);
          void worker.terminate().catch(() => undefined);
          if (error || !value) reject(error ?? new Error(text().invalid)); else resolve(value);
        }
        worker.once('message', (message: { error?: 'encrypted' | 'page' | 'offset' | 'invalid'; result?: PdfTextResult }) => {
          finish(message.result, message.error ? new Error(text()[message.error]) : undefined);
        });
        worker.once('error', () => finish(undefined, new Error(text().limit)));
        worker.once('exit', () => finish(undefined, new Error(text().invalid)));
        context.signal.addEventListener('abort', abort, { once: true });
        if (context.signal.aborted) abort();
      });
    } finally { parsing--; }
  }
  async function accept(raw: ModuleReferenceInput, previous: CapabilityContext, content?: DocumentContent) {
    const context = contextFor(previous), source = moduleReferenceInputSchema.parse(raw);
    const data = await sourceBytes(source, context, content);
    const revision = digest(data.bytes), id = documentId(source, revision);
    try { await recordFor(id); check(context); return documentRef(id); } catch { check(context); }
    const result = await parse(data.bytes, { kind: 'inspect' }, context);
    const row: DocumentRecord = { source, revision, title: data.title.slice(0, 230) || 'PDF', size: data.bytes.length, pages: result.pageCount };
    const file = recordPath(id);
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, JSON.stringify(row), { mode: 0o600, flag: 'wx' });
      check(context);
      await fs.rename(temporary, file);
    } finally { await fs.rm(temporary, { force: true }); }
    check(context);
    return documentRef(id);
  }
  function parts(id: string) {
    const match = pageIdPattern.exec(id);
    if (match) return { document: match[1], page: Number(match[2]) };
    if (documentIdSchema.safeParse(id).success) return { document: id, page: undefined };
    throw new Error(text().missing);
  }
  async function locate(id: string) {
    const { document, page } = parts(id);
    const row = await recordFor(document);
    if (page && page > row.pages) throw new Error(text().page);
    return { document, page, row };
  }
  const pageTitle = (row: DocumentRecord, page: number) => row.title + ' · ' + text().pageLabel + ' ' + page;
  function summary(document: string, row: DocumentRecord, page?: number): ModuleReferenceSummary {
    return { ...(page ? pageRef(document, page) : documentRef(document)), title: page ? pageTitle(row, page) : row.title,
      mediaType: 'application/pdf', size: row.size, icon: 'file' };
  }
  async function getReference(id: string, previous: CapabilityContext) {
    const context = contextFor(previous);
    const { document, row, page } = await locate(id);
    check(context);
    return summary(document, row, page);
  }
  async function snapshotReference(id: string, previous: CapabilityContext): Promise<ModuleReference> {
    const context = contextFor(previous), { document, row, page } = await locate(id);
    await verifiedBytes(row, context);
    // Page reads issue the durable citation link alongside their text, including for page one.
    return { ...summary(document, row, page), capturedAt: new Date().toISOString(), sourceVersion: row.revision,
      readable: true, truncated: true, metadata: { documentId: document, pageCount: row.pages, ...(page ? { page } : {}),
        readTool: 'pdf.read_page', searchTool: 'pdf.search' } };
  }
  async function loadView(target: ModuleResultTarget, previous: CapabilityContext) {
    const context = contextFor(previous);
    if (target.moduleId !== 'ovd-pdf' || !['document', 'page'].includes(target.type)) throw new Error(text().missing);
    const { row, page } = await locate(target.id);
    if ((target.type === 'page') !== !!page) throw new Error(text().missing);
    const bytes = await verifiedBytes(row, context);
    return { title: row.title, bytes, page: page ?? 1 };
  }
  async function readOrSearch(id: string, query: Exclude<PdfQuery, { kind: 'inspect' }>, previous: CapabilityContext) {
    const context = contextFor(previous), row = await recordFor(id);
    const bytes = await verifiedBytes(row, context);
    const result = await parse(bytes, query, context);
    check(context);
    if (result.kind === 'inspect') throw new Error(text().invalid);
    const pages = result.kind === 'read' ? [result.page] : result.hits.map(hit => hit.page);
    const resultReferences = pages.map(page => ({ type: 'page', id: pageRef(id, page).id, title: pageTitle(row, page) }));
    return { ...result, documentId: id, title: row.title, resultReferences,
      ...(result.kind === 'read' && !result.hasText ? { reason: text().noText } : {}) };
  }
  function registerIpc(contextForView: (event: IpcMainInvokeEvent) => CapabilityContext) {
    ipcMain.handle('pdf:view-document', (event, raw: unknown) => {
      const context = contextForView(event);
      const target = moduleReferenceInputSchema.safeParse(raw);
      if (!target.success) throw new Error(text().missing);
      return loadView(target.data, context);
    });
  }
  function registerCapabilities(registry: WorkspaceCapabilityRegistry) {
    registry.registerDefinition(tools['pdf.read_page'], ({ documentId: id, page, offset }, context) =>
      readOrSearch(id, { kind: 'read', page, offset: offset ?? 0 }, context));
    registry.registerDefinition(tools['pdf.search'], ({ documentId: id, query, startPage }, context) =>
      readOrSearch(id, { kind: 'search', query, startPage: startPage ?? 1 }, context));
    registry.registerDefinition(tools['pdf.open_page'], async ({ documentId: id, page }, previous) => {
      const context = contextFor(previous);
      const target = pageRef(id, page);
      const { row } = await locate(target.id);
      await host.openResult(target, context);
      return { opened: true, documentId: id, page, resultReferences: [{ type: 'page', id: target.id, title: pageTitle(row, page) }] };
    });
  }
  const operationAdapter: ModuleOperationAdapter = {
    prepare(action, args, context) {
      check(context);
      const id = documentIdSchema.parse(args.documentId);
      return { args, effect: action === 'pdf.open_page' ? 'write' : 'read', resource: { id, version: id } };
    }
  };
  return { async initialize() { await fs.mkdir(host.dataRoot, { recursive: true, mode: 0o700 }); active ??= new AbortController(); },
    activate() { active ??= new AbortController(); }, deactivate() { active?.abort(); active = undefined; },
    accept, registerIpc, registerCapabilities, getReference, snapshotReference, loadView, operationAdapter };
}
export type PdfModule = ReturnType<typeof createPdfModule>;
