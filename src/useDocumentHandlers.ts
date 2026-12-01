import { hasDocumentHandler } from '../shared/documents';
import { useWorkspaceModules } from './module-registry';

export function useDocumentHandlers() {
  const { modules } = useWorkspaceModules();
  return (mediaType: string) => hasDocumentHandler(modules, mediaType);
}
