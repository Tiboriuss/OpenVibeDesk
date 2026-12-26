import { referenceDragFormat } from './references';
import type { ModuleInfo } from './modules';

export const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;
export const DOCUMENT_DRAG_TYPE = 'application/x-openvibedesk-document';
export const { write: writeDocumentDrag, read: readDocumentDrag } =
  referenceDragFormat(DOCUMENT_DRAG_TYPE, 'openvibedesk-document:');

export interface DocumentDescription { title: string; mediaType: string; }
export interface DocumentContent extends DocumentDescription { bytes: Uint8Array; }

export function documentHandlersFor(modules: readonly ModuleInfo[], mediaType: string) {
  const candidates = modules.filter(module => module.status === 'ready')
    .flatMap(module => (module.manifest?.contributions.documentHandlers ?? [])
      .filter(handler => handler.mediaTypes.includes(mediaType)).map(handler => ({ module, handler })));
  // An installed extension cannot silently take over a format handled by a bundled reader.
  const bundled = candidates.filter(item => item.module.source === 'builtin');
  return bundled.length ? bundled : candidates;
}

export function hasDocumentHandler(modules: readonly ModuleInfo[], mediaType: string): boolean {
  return documentHandlersFor(modules, mediaType).length > 0;
}
