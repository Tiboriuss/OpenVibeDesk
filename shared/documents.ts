import { moduleReferenceInput, moduleReferenceInputSchema, type ModuleReferenceInput } from './references';
import type { ModuleInfo } from './modules';

export const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;
export const DOCUMENT_DRAG_TYPE = 'application/x-openvibedesk-document';
const dragPrefix = 'openvibedesk-document:';

export interface DocumentDescription { title: string; mediaType: string; }
export interface DocumentContent extends DocumentDescription { bytes: Uint8Array; }

export function hasDocumentHandler(modules: readonly ModuleInfo[], mediaType: string): boolean {
  return modules.some(module => module.status === 'ready' &&
    module.manifest?.contributions.documentHandlers?.some(handler => handler.mediaTypes.includes(mediaType)));
}

export function writeDocumentDrag(data: Pick<DataTransfer, 'setData' | 'effectAllowed'>, source: ModuleReferenceInput) {
  const identity = JSON.stringify(moduleReferenceInputSchema.parse(moduleReferenceInput(source)));
  data.setData(DOCUMENT_DRAG_TYPE, identity);
  data.setData('text/plain', dragPrefix + identity);
  data.effectAllowed = 'copy';
}

export function readDocumentDrag(data: Pick<DataTransfer, 'getData'>): ModuleReferenceInput | undefined {
  const text = data.getData('text/plain');
  const raw = data.getData(DOCUMENT_DRAG_TYPE) || (text.startsWith(dragPrefix) ? text.slice(dragPrefix.length) : '');
  if (!raw || raw.length > 1024) return;
  try { return moduleReferenceInputSchema.parse(JSON.parse(raw)); } catch { return; }
}
