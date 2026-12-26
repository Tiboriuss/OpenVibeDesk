import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ModuleViewCloseAction, ModuleViewCloseStatus } from '../shared/modules';
import type { AppUpdateStatus } from '../shared/app-updates';
import type { WorkspaceApi } from '../shared/model';
import type { WorkspaceSaveStatus } from '../shared/workspace-save';

let prepareMcpServer: ((request: import('../shared/mcp').McpPrepareRequest) => void) | undefined;
const pendingMcpPreparations: import('../shared/mcp').McpPrepareRequest[] = [];
ipcRenderer.on('mcp:prepare-server', (_event, request: import('../shared/mcp').McpPrepareRequest) => { if (prepareMcpServer) prepareMcpServer(request); else { pendingMcpPreparations.push(request); if (pendingMcpPreparations.length > 20) pendingMcpPreparations.shift(); } });
interface ModuleCloseHandler {
  prepare(action: ModuleViewCloseAction): Promise<ModuleViewCloseStatus>;
  release(): void;
}
const moduleCloseHandlers = new Map<string, ModuleCloseHandler>();
ipcRenderer.on('modules:view:prepare-close', async (_event, { moduleId, viewId, action, requestId }) => {
  const handler = moduleCloseHandlers.get(`${moduleId}:${viewId}`);
  let status: ModuleViewCloseStatus = 'unmounted';
  try { if (handler) status = await handler.prepare(action); }
  catch { status = 'failed'; }
  ipcRenderer.send('modules:view:close-result', { requestId, status });
});
ipcRenderer.on('modules:view:release-close', (_event, { moduleId, viewId }) => {
  moduleCloseHandlers.get(`${moduleId}:${viewId}`)?.release();
});
let prepareChatClose: (() => Promise<boolean>) | undefined;
ipcRenderer.on('chat:composer:prepare-close', (_event, token: string) => {
  void Promise.resolve().then(() => prepareChatClose?.() ?? true).then(
    ready => ipcRenderer.send('chat:composer:close-ready', token, ready),
    () => ipcRenderer.send('chat:composer:close-ready', token, false)
  );
});
let chatModelListener: ((tier: import('../shared/model').ModelTier) => void) | undefined;
let pendingChatModel: import('../shared/model').ModelTier | undefined;
ipcRenderer.on('chat:use-model', (_event, tier: import('../shared/model').ModelTier) => { if (chatModelListener) chatModelListener(tier); else pendingChatModel = tier; });
const pendingChatCommits = new Set<string>();
let chatCommitListener: ((requestId: string) => void) | undefined;
ipcRenderer.on('chat:request-committed', (_event, requestId: string) => { if (chatCommitListener) chatCommitListener(requestId); else pendingChatCommits.add(requestId); });
let showMailSettings: (() => void) | undefined;
let pendingMailSettings = false;
ipcRenderer.on('settings:show-mail', () => { if (showMailSettings) showMailSettings(); else pendingMailSettings = true; });
let navigateSettings: ((request: import('../shared/model').SettingsNavigation) => void) | undefined;
let pendingSettingsNavigation: import('../shared/model').SettingsNavigation | undefined;
ipcRenderer.on('settings:navigate', (_event, request: import('../shared/model').SettingsNavigation) => { if (navigateSettings) navigateSettings(request); else pendingSettingsNavigation = request; });
let prepareSettings: ((request: import('../shared/model').SettingsPreparation) => void) | undefined;
const pendingSettingsPreparations: import('../shared/model').SettingsPreparation[] = [];
ipcRenderer.on('settings:prepare', (_event, request: import('../shared/model').SettingsPreparation) => { if (prepareSettings) prepareSettings(request); else pendingSettingsPreparations.push(request); });
let showExampleMail: (() => void) | undefined;
let pendingExampleMail = false;
ipcRenderer.on('mail:show-example', () => { if (showExampleMail) showExampleMail(); else pendingExampleMail = true; });
type RealMailTarget = import('../shared/model').MailNavigationTarget;
let showRealMail: ((target: RealMailTarget) => void) | undefined;
let pendingRealMail: RealMailTarget | undefined;
ipcRenderer.on('mail:show-real', (_event, target: RealMailTarget) => { if (showRealMail) showRealMail(target); else pendingRealMail = target; });
let mailFilterListener: ((filter: import('../shared/model').MailViewFilter) => void) | undefined;
let pendingMailFilter: import('../shared/model').MailViewFilter | undefined;
ipcRenderer.on('mail:filter', (_event, filter: import('../shared/model').MailViewFilter) => { if (mailFilterListener) mailFilterListener(filter); else pendingMailFilter = { ...pendingMailFilter, ...filter }; });
type FilesTarget = string | import('../shared/files').FileNavigationTarget | undefined;
let showFiles: ((target: FilesTarget) => void) | undefined;
let pendingFilesTarget: { target: FilesTarget } | undefined;
ipcRenderer.on('files:show-folder', (_event, target: FilesTarget) => { if (showFiles) showFiles(target); else pendingFilesTarget = { target }; });

let showMailSearch: ((results: import('../shared/mail').MailSearchResults) => void) | undefined;
let pendingMailSearch: import('../shared/mail').MailSearchResults | undefined;
ipcRenderer.on('mail:search-results', (_event, results: import('../shared/mail').MailSearchResults) => { if (showMailSearch) showMailSearch(results); else pendingMailSearch = results; });

let showMailQuery: ((event: { result: import('../shared/mail-query').MailQueryResult; request: import('../shared/mail-query').MailQueryRequest }) => void) | undefined;
let pendingMailQuery: { result: import('../shared/mail-query').MailQueryResult; request: import('../shared/mail-query').MailQueryRequest } | undefined;
ipcRenderer.on('mail:query-results', (_event, payload) => {
  // A newer results page supersedes an earlier buffered navigation. An open
  // received after this page is replayed by the Mail view after the query.
  pendingRealMail = undefined;
  if (showMailQuery) showMailQuery(payload); else pendingMailQuery = payload;
});

const api: WorkspaceApi = {
  getAppUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  checkAppUpdates: () => ipcRenderer.invoke('updates:check'),
  openAppUpdate: (version, destination) => ipcRenderer.invoke('updates:open', version, destination),
  onAppUpdateStatus: callback => {
    const listener = (_event: Electron.IpcRendererEvent, status: AppUpdateStatus) => callback(status);
    ipcRenderer.on('updates:status-changed', listener);
    return () => ipcRenderer.removeListener('updates:status-changed', listener);
  },
  getWorkspaceSaveStatus: () => ipcRenderer.invoke('workspace:save-status'),
  retryWorkspaceSave: () => ipcRenderer.invoke('workspace:retry-save'),
  onWorkspaceSaveStatus: callback => {
    const listener = (_event: Electron.IpcRendererEvent, status: WorkspaceSaveStatus) => callback(status);
    ipcRenderer.on('workspace:save-status', listener);
    return () => ipcRenderer.removeListener('workspace:save-status', listener);
  },
  showBarMenu: clippedEntryIds => ipcRenderer.invoke('ovd-bar:menu', clippedEntryIds),
  revealBar: () => ipcRenderer.invoke('ovd-bar:reveal'),
  setBarInteraction: value => ipcRenderer.send('ovd-bar:interaction', value),
  getBarPresentation: () => ipcRenderer.invoke('ovd-bar:presentation'),
  onBarPresentation: callback => { const listener = (_event: Electron.IpcRendererEvent, state: { collapsed: boolean; error?: string }) => callback(state); ipcRenderer.on('ovd-bar:presentation', listener); return () => { ipcRenderer.removeListener('ovd-bar:presentation', listener); }; },
  getDiagnosticsStatus: () => ipcRenderer.invoke('diagnostics:status'),
  updateDiagnostics: input => ipcRenderer.invoke('diagnostics:update', input),
  exportDiagnostics: () => ipcRenderer.invoke('diagnostics:export'),
  clearDiagnostics: () => ipcRenderer.invoke('diagnostics:clear'),
  mcpListServers: () => ipcRenderer.invoke('mcp:servers:list'),
  mcpSaveServer: input => ipcRenderer.invoke('mcp:servers:save', input),
  mcpRemoveServer: id => ipcRenderer.invoke('mcp:servers:remove', id),
  mcpConnectServer: id => ipcRenderer.invoke('mcp:servers:connect', id),
  mcpDisconnectServer: id => ipcRenderer.invoke('mcp:servers:disconnect', id),
  mcpSignIn: id => ipcRenderer.invoke('mcp:oauth:sign-in', id),
  mcpSignOut: id => ipcRenderer.invoke('mcp:oauth:sign-out', id),
  mcpCancelSignIn: id => ipcRenderer.invoke('mcp:oauth:cancel', id),
  mcpListTools: query => ipcRenderer.invoke('mcp:tools:list', query),
  mcpSetToolPermissions: input => ipcRenderer.invoke('mcp:tools:permissions', input),
  mcpAudit: query => ipcRenderer.invoke('mcp:audit', query),
  mcpCallTool: input => ipcRenderer.invoke('mcp:tools:call', input),
  onMcpChanged: callback => { const listener = () => callback(); ipcRenderer.on('mcp:changed', listener); return () => ipcRenderer.removeListener('mcp:changed', listener); },
  onPrepareMcpServer: callback => { prepareMcpServer = callback; for (const request of pendingMcpPreparations.splice(0)) callback(request); return () => { if (prepareMcpServer === callback) prepareMcpServer = undefined; }; },
  setMcpSettingsStatus: status => ipcRenderer.send('mcp:settings:status', status),
  filesList: request => ipcRenderer.invoke('files:list-page', request),
  filesRead: request => ipcRenderer.invoke('files:read', request),
  filesOpen: request => ipcRenderer.invoke('files:open', request),
  filesChoose: kind => ipcRenderer.invoke('files:choose-entry', kind),
  openDocument: source => ipcRenderer.invoke('documents:open', source),
  referenceDocument: source => ipcRenderer.invoke('documents:reference', source),
  resolveDocument: source => ipcRenderer.invoke('documents:resolve', source),
  pdfViewDocument: target => ipcRenderer.invoke('pdf:view-document', target),
  filesReference: id => ipcRenderer.invoke('files:reference', id),
  getModuleReference: reference => ipcRenderer.invoke('chat:module-reference', reference),
  referenceModuleResource: (moduleId, reference) => ipcRenderer.invoke('modules:reference', moduleId, reference),
  queryMail: request => ipcRenderer.invoke('mail:query', request),
  countMail: request => ipcRenderer.invoke('mail:count', request),
  onMailQueryResults: callback => { showMailQuery = callback; if (pendingMailQuery) { const event = pendingMailQuery; pendingMailQuery = undefined; callback(event); } return () => { if (showMailQuery === callback) showMailQuery = undefined; }; },
  openExternalLink: url => ipcRenderer.invoke('chat:open-external-link', url),
  openAiSettings: () => ipcRenderer.invoke('ai:settings:open'),
  openAgentSettings: () => ipcRenderer.invoke('agent:settings:open'),
  getAgentSettings: () => ipcRenderer.invoke('agent:settings:get'),
  saveAgentSettings: input => ipcRenderer.invoke('agent:settings:save', input),
  setAgentSettingsStatus: status => ipcRenderer.send('agent:settings:status', status),
  getModuleRepositories: () => ipcRenderer.invoke('modules:repositories:list'),
  saveModuleRepository: input => ipcRenderer.invoke('modules:repositories:save', input),
  removeModuleRepository: id => ipcRenderer.invoke('modules:repositories:remove', id),
  refreshModuleRepositories: sourceId => ipcRenderer.invoke('modules:repositories:refresh', sourceId),
  installRepositoryModule: input => ipcRenderer.invoke('modules:repositories:install', input),
  onModuleRepositoriesChanged: callback => { const listener = () => callback(); ipcRenderer.on('modules:repositories:changed', listener); return () => ipcRenderer.removeListener('modules:repositories:changed', listener); },
  setModuleRepositorySettingsStatus: status => ipcRenderer.send('modules:repositories:settings-status', status),
  getModuleEventStatus: () => ipcRenderer.invoke('modules:events:status'),
  setModuleEventSubscriptions: (moduleId, topics) => ipcRenderer.invoke('modules:events:subscriptions', moduleId, topics),
  listModules: () => ipcRenderer.invoke('modules:list'),
  listModuleAttention: () => ipcRenderer.invoke('modules:attention'),
  acknowledgeModuleAttention: (moduleId, ids) => ipcRenderer.invoke('modules:attention:acknowledge', { moduleId, ids }),
  onModuleAttentionChanged: callback => { const listener = (_event: Electron.IpcRendererEvent, notices: import('../shared/module-attention').ModuleAttention[]) => callback(notices); ipcRenderer.on('modules:attention-changed', listener); return () => ipcRenderer.removeListener('modules:attention-changed', listener); },
  onModulesChanged: callback => { const listener = () => callback(); ipcRenderer.on('modules:changed', listener); return () => ipcRenderer.removeListener('modules:changed', listener); },
  setModuleEnabled: (id, enabled) => ipcRenderer.invoke('modules:set-enabled', id, enabled),
  restartModule: moduleId => ipcRenderer.invoke('modules:restart', moduleId),
  onModuleViewTarget: (moduleId, viewId, show) => {
    let mounted = true;
    const take = async () => {
      const request: import('../shared/references').ModuleViewTargetRequest | undefined = await ipcRenderer.invoke('modules:view:take-target', moduleId, viewId);
      if (!request) return;
      let opened = false;
      try { opened = mounted && await show(request); }
      finally { ipcRenderer.send('modules:view:target-result', request.requestId, opened); }
    };
    const available = () => { void take().catch(() => { /* An unloading host document cannot accept a target. */ }); };
    ipcRenderer.on('modules:view:target-available', available);
    available();
    return () => { mounted = false; ipcRenderer.off('modules:view:target-available', available); };
  },
  onModuleViewClose: (moduleId, viewId, prepare, release) => {
    const key = `${moduleId}:${viewId}`;
    const handler = { prepare, release };
    moduleCloseHandlers.set(key, handler);
    ipcRenderer.send('modules:view:mounted', { moduleId, viewId, mounted: true });
    return () => {
      if (moduleCloseHandlers.get(key) !== handler) return;
      moduleCloseHandlers.delete(key);
      ipcRenderer.send('modules:view:mounted', { moduleId, viewId, mounted: false });
    };
  },
  readModuleView: (moduleId, viewId) => ipcRenderer.invoke('modules:read-view', moduleId, viewId),
  invokeModuleTool: (moduleId, tool, args) => ipcRenderer.invoke('modules:invoke', moduleId, tool, args),
  openModuleView: (moduleId, viewId) => ipcRenderer.invoke('modules:open-view', moduleId, viewId),
  loadState: () => ipcRenderer.invoke('workspace:load'),
  filesSetViewContext: ids => ipcRenderer.send('files:view-context', ids),
  listChatSessions: input => ipcRenderer.invoke('chat:sessions:list', input),
  loadEarlierChat: () => ipcRenderer.invoke('chat:history:earlier'),
  committedChatRequests: ids => ipcRenderer.invoke('chat:requests:committed', ids),
  getChatComposer: id => ipcRenderer.invoke('chat:composer:get', id),
  setChatComposer: (write, protectLocal) => ipcRenderer.invoke('chat:composer:set', write, protectLocal),
  flushChatComposer: (id, revision) => ipcRenderer.invoke('chat:composer:flush', id, revision),
  onPrepareChatClose: handler => {
    prepareChatClose = handler;
    return () => { if (prepareChatClose === handler) prepareChatClose = undefined; };
  },
  setChatComposerBlocked: blocked => ipcRenderer.send('chat:composer:blocked', blocked),
  onChatComposerChanged: callback => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: import('../shared/chat-composer').ChatComposerSnapshot) => callback(snapshot);
    ipcRenderer.on('chat:composer:changed', listener);
    return () => ipcRenderer.removeListener('chat:composer:changed', listener);
  },
  onStateChanged: callback => { const listener = (_event: Electron.IpcRendererEvent, state: import('../shared/model').RendererWorkspaceState) => callback(state); ipcRenderer.on('workspace:changed', listener); return () => ipcRenderer.removeListener('workspace:changed', listener); },
  dispatchAction: action => ipcRenderer.invoke('workspace:action', action),
  setAssistantPinned: pinned => ipcRenderer.invoke('window:set-assistant-pinned', pinned),
  updateSettings: patch => ipcRenderer.invoke('settings:update', patch),
  reportSpeechMicrophones: devices => ipcRenderer.invoke('speech:microphones:report', devices),
  getSpeechMicrophones: () => ipcRenderer.invoke('speech:microphones:get'),
  onSpeechMicrophones: callback => { const listener = (_event: Electron.IpcRendererEvent, devices: { id: string; label: string }[]) => callback(devices); ipcRenderer.on('speech:microphones:changed', listener); return () => ipcRenderer.removeListener('speech:microphones:changed', listener); },
  getSpeechSettings: () => ipcRenderer.invoke('speech:settings:get'),
  saveSpeechSettings: input => ipcRenderer.invoke('speech:settings:save', input),
  setSpeechSettingsStatus: status => ipcRenderer.send('speech:settings:status', status),
  onSpeechSettings: callback => { const listener = (_event: Electron.IpcRendererEvent, settings: import('../shared/speech').SpeechPublicSettings) => callback(settings); ipcRenderer.on('speech:settings:changed', listener); return () => ipcRenderer.removeListener('speech:settings:changed', listener); },
  openSpeechSettings: () => ipcRenderer.invoke('speech:settings:open'),
  startSpeech: () => ipcRenderer.invoke('speech:start'),
  appendSpeech: (id, pcm) => ipcRenderer.invoke('speech:append', id, pcm),
  stopSpeech: id => ipcRenderer.invoke('speech:stop', id),
  retrySpeech: id => ipcRenderer.invoke('speech:retry', id),
  cancelSpeech: id => ipcRenderer.invoke('speech:cancel', id),
  onSpeechEvent: callback => { const listener = (_event: Electron.IpcRendererEvent, event: import('../shared/speech').SpeechSessionEvent) => callback(event); ipcRenderer.on('speech:event', listener); return () => ipcRenderer.removeListener('speech:event', listener); },
  getAiSettings: () => ipcRenderer.invoke('ai:settings:get'),
  getChatGptStatus: () => ipcRenderer.invoke('ai:chatgpt:status'),
  startChatGptLogin: options => ipcRenderer.invoke('ai:chatgpt:login', options),
  cancelChatGptLogin: () => ipcRenderer.invoke('ai:chatgpt:cancel'),
  logoutChatGpt: () => ipcRenderer.invoke('ai:chatgpt:logout'),
  selectChatGptProfile: profileId => ipcRenderer.invoke('ai:chatgpt:select', profileId),
  openChatGptUsage: () => ipcRenderer.invoke('ai:chatgpt:usage'),
  onChatGptStatus: callback => { const listener = (_event: Electron.IpcRendererEvent, status: import('../shared/chatgpt').ChatGptStatus) => callback(status); ipcRenderer.on('ai:chatgpt:changed', listener); return () => ipcRenderer.removeListener('ai:chatgpt:changed', listener); },
  saveAiSettings: input => ipcRenderer.invoke('ai:settings:save', input),
  setAiSettingsStatus: status => ipcRenderer.send('ai:settings:status', status),
  setMailSettingsStatus: status => ipcRenderer.send('mail:settings:status', status),
  listSmtpSettings: () => ipcRenderer.invoke('smtp:settings:list'),
  testSmtpSettings: input => ipcRenderer.invoke('smtp:settings:test', input),
  saveSmtpSettings: input => ipcRenderer.invoke('smtp:settings:save', input),
  draftAttachmentIssues: draftId => ipcRenderer.invoke('mail:draft:attachments', draftId),
  getDraftSaveState: draftId => ipcRenderer.invoke('mail:draft:save-state', draftId),
  saveDraft: draftId => ipcRenderer.invoke('mail:draft:save', draftId),
  onDraftSaveState: callback => { const listener = (_event: Electron.IpcRendererEvent, state: import('../shared/drafts').DraftSaveState) => callback(state); ipcRenderer.on('mail:draft:save-state', listener); return () => ipcRenderer.removeListener('mail:draft:save-state', listener); },
  fileSentDraft: (id, folder) => ipcRenderer.invoke('mail:draft:file-sent', id, folder),
  sendDraft: id => ipcRenderer.invoke('smtp:draft:send', id),
  listMailAccounts: () => ipcRenderer.invoke('mail:accounts:list'),
  onMailAccountsChanged: callback => { const listener = () => callback(); ipcRenderer.on('mail:accounts:changed', listener); return () => ipcRenderer.removeListener('mail:accounts:changed', listener); },
  testMailAccount: input => ipcRenderer.invoke('mail:accounts:test', input),
  saveMailAccount: input => ipcRenderer.invoke('mail:accounts:save', input),
  saveMailPreferences: input => ipcRenderer.invoke('mail:preferences:save', input),
  removeMailAccount: id => ipcRenderer.invoke('mail:accounts:remove', id),
  reportMailView: (view, requestId) => ipcRenderer.send('mail:view-context', view, requestId),
  searchMail: request => ipcRenderer.invoke('mail:search', request),
  onMailSearchResults: callback => { showMailSearch = callback; if (pendingMailSearch) { const results = pendingMailSearch; pendingMailSearch = undefined; callback(results); } return () => { if (showMailSearch === callback) showMailSearch = undefined; }; },
  listMailFolders: accountId => ipcRenderer.invoke('mail:folders:list', accountId),
  listMailMessages: (accountId, folder, cursor) => ipcRenderer.invoke('mail:messages:list', accountId, folder, cursor),
  getCachedMail: (accountId, folder, messageId) => ipcRenderer.invoke('mail:message:cached', accountId, folder, messageId),
  onMailMessageChanged: callback => { const listener = (_event: Electron.IpcRendererEvent, message: import('../shared/mail').ImapMessage, reason?: 'read') => callback(message, reason); ipcRenderer.on('mail:message-changed', listener); return () => ipcRenderer.removeListener('mail:message-changed', listener); },
  setMailDisplay: (id, patch) => ipcRenderer.invoke('mail:message:display', id, patch),
  openMailLink: (id, url) => ipcRenderer.invoke('mail:message:open-link', id, url),
  onShowMailText: callback => { const listener = (_event: Electron.IpcRendererEvent, request: { emailId: string; cursor?: string; limit?: number }) => callback(request); ipcRenderer.on('mail:text:show', listener); return () => ipcRenderer.removeListener('mail:text:show', listener); },
  readMailText: (emailId, request) => ipcRenderer.invoke('mail:text:read', emailId, request),
  cancelMailText: () => ipcRenderer.invoke('mail:text:cancel'),
  cancelMailBody: () => ipcRenderer.invoke('mail:message:cancel'),
  loadMailBody: messageId => ipcRenderer.invoke('mail:message:body', messageId),
  loadMailPreviews: messageIds => ipcRenderer.invoke('mail:previews', messageIds),
  cancelMailPreviews: () => ipcRenderer.invoke('mail:previews:cancel'),
  createMailDraft: (accountId, messageId, mode, includeAttachments) => ipcRenderer.invoke('mail:draft:create', accountId, messageId, mode, includeAttachments),
  downloadMailAttachment: (messageId, index) => ipcRenderer.invoke('mail:attachment:download', messageId, index),
  organizeMail: request => ipcRenderer.invoke('mail:organize', request),
  onMailOrganized: callback => {
    const listener = (_event: Electron.IpcRendererEvent, result: import('../shared/mail-organize').MailOrganizeResult) => callback(result);
    ipcRenderer.on('mail:organized', listener);
    return () => ipcRenderer.removeListener('mail:organized', listener);
  },
  setMailRead: (messageId, read) => ipcRenderer.invoke('mail:message:set-read', messageId, read),
  openMailSettings: () => ipcRenderer.invoke('mail:open-settings'),
  onShowMailSettings: callback => { showMailSettings = callback; if (pendingMailSettings) { pendingMailSettings = false; callback(); } return () => { if (showMailSettings === callback) showMailSettings = undefined; }; },
  onNavigateSettings: callback => { navigateSettings = callback; if (pendingSettingsNavigation) { const request = pendingSettingsNavigation; pendingSettingsNavigation = undefined; callback(request); } return () => { if (navigateSettings === callback) navigateSettings = undefined; }; },
  onPrepareSettings: callback => { prepareSettings = callback; for (const request of pendingSettingsPreparations.splice(0)) callback(request); return () => { if (prepareSettings === callback) prepareSettings = undefined; }; },
  onShowExampleMail: callback => { showExampleMail = callback; if (pendingExampleMail) { pendingExampleMail = false; callback(); } return () => { if (showExampleMail === callback) showExampleMail = undefined; }; },
  onMailViewFilter: callback => { mailFilterListener = callback; if (pendingMailFilter) { const filter = pendingMailFilter; pendingMailFilter = undefined; callback(filter); } return () => { if (mailFilterListener === callback) mailFilterListener = undefined; }; },
  onShowRealMail: callback => { showRealMail = callback; if (pendingRealMail) { const target = pendingRealMail; pendingRealMail = undefined; callback(target); } return () => { if (showRealMail === callback) showRealMail = undefined; }; },
  listAiModels: () => ipcRenderer.invoke('ai:models:list'),
  clearAiKey: () => ipcRenderer.invoke('ai:key:clear'),
  controlWindow: action => ipcRenderer.invoke('window:control', action),
  quit: () => ipcRenderer.invoke('workspace:quit'),
  setFolder: folder => ipcRenderer.invoke('workspace:folder', folder),
  setActiveDraft: id => ipcRenderer.invoke('workspace:active-draft', id),
  createChatSession: () => ipcRenderer.invoke('chat:session:create'),
  selectChatSession: id => ipcRenderer.invoke('chat:session:select', id),
  renameChatSession: (id, title) => ipcRenderer.invoke('chat:session:rename', id, title),
  forkChat: (id, replacementText) => ipcRenderer.invoke('chat:session:fork', id, replacementText),
  referenceChatSession: id => ipcRenderer.invoke('chat:session:reference', id),
  onChatModel: callback => { chatModelListener = callback; if (pendingChatModel) { const tier = pendingChatModel; pendingChatModel = undefined; callback(tier); } return () => { if (chatModelListener === callback) chatModelListener = undefined; }; },
  onChatRequestCommitted: callback => { chatCommitListener = callback; for (const id of pendingChatCommits) callback(id); pendingChatCommits.clear(); return () => { if (chatCommitListener === callback) chatCommitListener = undefined; }; },
  getMailReference: id => ipcRenderer.invoke('chat:mail-reference', id),
  sendChat: (text, emailRef, options) => ipcRenderer.invoke('chat:send', text, emailRef, options),
  reformulateChat: (messageId, options) => ipcRenderer.invoke('chat:reformulate', messageId, options),
  openChatResult: request => ipcRenderer.invoke('chat:open-result', request),
  getChatRun: (messageId, sessionId) => ipcRenderer.invoke('chat:run', messageId, sessionId),
  continueChat: (messageId, options) => ipcRenderer.invoke('chat:continue', messageId, options),
  reconcileChatAction: actionId => ipcRenderer.invoke('chat:action:reconcile', actionId),
  cancelChat: () => ipcRenderer.invoke('chat:cancel'),
  onShowFiles: callback => { showFiles = callback; if (pendingFilesTarget) { const { target } = pendingFilesTarget; pendingFilesTarget = undefined; callback(target); } return () => { if (showFiles === callback) showFiles = undefined; }; },
  chooseFile: () => ipcRenderer.invoke('files:choose'),
  resolveDroppedFiles: input => ipcRenderer.invoke('files:drop', Array.isArray(input)
    ? { paths: input.map(file => webUtils.getPathForFile(file)) }
    : { reference: input })
};
contextBridge.exposeInMainWorld('workspace', api);
