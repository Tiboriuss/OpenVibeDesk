import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { z } from 'zod';
import { MAX_DOCUMENT_BYTES, type DocumentContent, type DocumentDescription } from '../shared/documents';
import { moduleReferenceInputSchema, type ModuleReferenceInput } from '../shared/references';
import type { ModuleHost } from './module-host';
import type { CapabilityContext } from './workspace-capabilities';

const description = z.object({ title: z.string().trim().min(1).max(300), mediaType: z.string().min(1).max(120) });
const exportedFile = description.extend({ relativePath: z.string().min(1).max(1024) }).strict();
type SourceAdapter = {
  describeDocument(id: string, context: CapabilityContext): Promise<DocumentDescription>;
  readDocument(id: string, context: CapabilityContext): Promise<DocumentContent>;
};
type Accept = (source: ModuleReferenceInput, context: CapabilityContext, content: DocumentContent) => Promise<ModuleReferenceInput>;

/** The source owns resource lookup. Only the selected reader receives the document bytes. */
export class ModuleDocuments {
  private sources = new Map<string, SourceAdapter>();
  private handlers = new Map<string, Accept>();
  constructor(private host: ModuleHost, private dataRoot: string, private locale: () => string) {}

  registerSource(moduleId: string, type: string, source: SourceAdapter) { this.sources.set(moduleId + ':' + type, source); }
  registerHandler(moduleId: string, type: string, accept: Accept) { this.handlers.set(moduleId + ':' + type, accept); }

  private owner(id: string, context: CapabilityContext) {
    context.signal.throwIfAborted();
    const record = this.host.registry.getRuntimeRecord(id);
    if (record?.module.status !== 'ready') throw new Error(this.locale() === 'en' ? 'Document module unavailable.' : 'Dokumentmodul nicht verfügbar.');
    return record;
  }

  private async source(raw: ModuleReferenceInput, context: CapabilityContext) {
    const source = moduleReferenceInputSchema.parse(raw);
    const record = this.owner(source.moduleId, context);
    const declaration = record.module.manifest?.contributions.documentSources?.find(item => item.referenceType === source.type);
    if (!declaration) throw new Error(this.locale() === 'en' ? 'This source does not provide documents.' : 'Diese Quelle stellt keine Dokumente bereit.');
    const ensureCurrent = () => {
      if (this.owner(source.moduleId, context).fingerprint !== record.fingerprint) throw new Error(this.locale() === 'en' ? 'The document source changed.' : 'Die Dokumentquelle hat sich geändert.');
    };
    const adapter = this.sources.get(source.moduleId + ':' + source.type);
    if (adapter) return { adapter, ensureCurrent };
    if (!declaration.resolveTool) throw new Error('Missing document source adapter.');
    const file = exportedFile.parse(await this.host.invokeDocumentHook(source.moduleId, declaration.resolveTool, { id: source.id }, context));
    ensureCurrent();
    return { adapter: {
      describeDocument: async () => ({ title: file.title, mediaType: file.mediaType }),
      readDocument: async () => {
        const bytes = await readExport(this.dataRoot, source.moduleId, file.relativePath, context.signal);
        return { title: file.title, mediaType: file.mediaType, bytes };
      }
    }, ensureCurrent };
  }

  async read(source: ModuleReferenceInput, context: CapabilityContext): Promise<DocumentContent> {
    const provider = await this.source(source, context);
    return this.readFrom(provider, source, context);
  }

  private async readFrom(provider: { adapter: SourceAdapter; ensureCurrent(): void }, source: ModuleReferenceInput, context: CapabilityContext) {
    const result = await provider.adapter.readDocument(source.id, context);
    provider.ensureCurrent();
    if (!(result.bytes instanceof Uint8Array) || result.bytes.length > MAX_DOCUMENT_BYTES) throw new Error(this.locale() === 'en' ? 'Document exceeds the 32 MiB limit.' : 'Das Dokument überschreitet die Grenze von 32 MiB.');
    return { ...description.parse(result), bytes: result.bytes };
  }

  async resolve(source: ModuleReferenceInput, context: CapabilityContext, allowPlainReference = false): Promise<ModuleReferenceInput> {
    const { adapter, ensureCurrent } = await this.source(source, context);
    const info = description.parse(await adapter.describeDocument(source.id, context));
    ensureCurrent();
    const candidates = this.host.registry.listModules().filter(module => module.status === 'ready')
      .flatMap(module => (module.manifest?.contributions.documentHandlers ?? [])
        .filter(handler => handler.mediaTypes.includes(info.mediaType)).map(handler => ({ module, handler })));
    // An installed extension cannot silently take over a format handled by a bundled reader.
    const candidatesBuiltIn = candidates.filter(item => item.module.source === 'builtin');
    const preferred = candidatesBuiltIn.length ? candidatesBuiltIn : candidates;
    if (!preferred.length && allowPlainReference) return source;
    if (!preferred.length) throw new Error(this.locale() === 'en' ? 'No enabled reader supports this document.' : 'Kein aktiver Leser unterstützt dieses Dokument.');
    if (preferred.length !== 1) throw new Error(this.locale() === 'en' ? 'Multiple readers support this format. Enable one reader in Settings.' : 'Mehrere Leser unterstützen dieses Format. Aktiviere einen Leser in den Einstellungen.');
    const { module, handler } = preferred[0];
    const fingerprint = this.owner(module.id, context).fingerprint;
    const accept = this.handlers.get(module.id + ':' + handler.referenceType);
    let result: ModuleReferenceInput;
    const document = await this.readFrom({ adapter, ensureCurrent }, source, context);
    if (document.mediaType !== info.mediaType) throw new Error(this.locale() === 'en' ? 'Document type changed.' : 'Der Dokumenttyp hat sich geändert.');
    if (this.owner(module.id, context).fingerprint !== fingerprint) throw new Error('Document reader changed.');
    if (accept) result = await accept(source, context, document);
    else {
      if (!handler.acceptTool) throw new Error('Missing document reader adapter.');
      const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ovd-document-'));
      try {
        const file = path.join(temp, 'content');
        await fs.writeFile(file, document.bytes, { mode: 0o600, signal: context.signal });
        ensureCurrent();
        if (this.owner(module.id, context).fingerprint !== fingerprint) throw new Error('Document reader changed.');
        const raw = await this.host.invokeDocumentHook(module.id, handler.acceptTool, { source, ...info, file }, context);
        result = moduleReferenceInputSchema.parse(raw);
      } finally { await fs.rm(temp, { recursive: true, force: true }); }
    }
    ensureCurrent();
    if (this.owner(module.id, context).fingerprint !== fingerprint || result.moduleId !== module.id || result.type !== handler.referenceType) throw new Error('Document reader returned a different target.');
    return moduleReferenceInputSchema.parse(result);
  }
}

// Process modules can publish files inside their own private data directory.
async function readExport(dataRoot: string, moduleId: string, relative: string, signal: AbortSignal) {
  if (path.isAbsolute(relative) || path.win32.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid document path.');
  const root = await fs.realpath(dataRoot);
  const own = path.join(root, moduleId);
  const file = path.join(own, relative);
  if (await fs.realpath(file) !== file) throw new Error('Document must be in the source module data directory.');
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_DOCUMENT_BYTES) throw new Error('Invalid document file or size.');
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, Math.min(256 * 1024, bytes.length - offset), offset);
      if (!bytesRead) throw new Error('Document changed while reading.');
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (stat.size !== after.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) throw new Error('Document changed while reading.');
    return bytes;
  } finally { await handle.close(); }
}
