import type { ModuleReferenceInput } from '../../shared/references';

export function fileDocumentSource(id: string): ModuleReferenceInput {
  return { moduleId: 'ovd-files', type: 'file', id };
}
