import { useWorkspaceModules, type ModuleViewProps } from '../../../src/module-registry';
import { FilesView } from './FilesView';

export { FilesView } from './FilesView';

export function FilesModuleView({ state, onError }: ModuleViewProps) {
  const { modules, error } = useWorkspaceModules();
  const mailReady = !error && modules.some(module => module.id === 'ovd-mail' && module.status === 'ready');
  return <FilesView drafts={mailReady ? state.drafts : []} activeDraftId={state.activeDraftId}
    onOpenDraft={id => window.workspace.setActiveDraft(id).catch(error => onError(error instanceof Error ? error.message : String(error)))}
    onAttach={(draftId, file) => window.workspace.dispatchAction({ type: 'attach_file', draftId, file })} />;
}
