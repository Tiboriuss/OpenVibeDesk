import type { ModuleReferenceInput } from '../../shared/references';

export function pageRef(document: string, page: number): ModuleReferenceInput {
  return { moduleId: 'ovd-pdf', type: 'page', id: document + ':' + page };
}
