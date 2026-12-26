import type { AppUpdateStatus, UpdateChannel } from './app-updates';
import type { ModuleReference, ModuleReferenceInput, ModuleReferenceSummary } from './references';
import type { ChatEvidence } from './chat-evidence';
import type { MemoryRecallSnapshot } from './module-memory';
import type { AiConnection } from './ai-providers';
import type { WorkspaceSaveStatus } from './workspace-save';
export type { AiProvider, AiProtocol, AiAuthMode } from './ai-providers';
export type { ModuleReference, ModuleReferenceInput, ModuleReferenceSummary } from './references';
export type WindowKind = 'mail' | 'chat' | 'draft' | 'files' | 'settings' | 'sessions';
export interface Settings { language?: import('./locale').LanguagePreference; textSize: 'standard' | 'large'; dockAlwaysOnTop: boolean; assistantAlwaysOnTop: boolean; navigationOrder?: string[]; diagnosticsEnabled?: boolean; updateChannel?: UpdateChannel; checkUpdatesOnStartup?: boolean; ignoredUpdateVersions?: string[]; barOrientation?: 'vertical' | 'horizontal'; barSize?: number; barOpacity?: number; barPosition?: 'free' | 'left' | 'right' | 'top' | 'bottom'; barAutoHide?: boolean; }
export type Thinking = 'off' | 'low' | 'medium' | 'high';
export type ModelTier = 'smart' | 'simple';
export type ConfirmationMode = 'ask' | 'never';
export type ToolOutcome = 'completed' | 'failed' | 'cancelled' | 'uncertain';
export interface ToolEvent { name: string; status: ToolOutcome; label?: string; detail?: string; }
export interface AgentSettings { maxToolRounds: number; maxToolCalls: number; timeoutSeconds: number; requestTimeoutSeconds: number; contextTokenBudget: number; outputTokenReserve: number; maxActiveTools: number; toolSchemaBudget: number; historyMessageLimit: number; historyCharBudget: number; transportRetries: number; }
export interface AgentRunLimit { status: 'limit_reached'; reason: 'tool_rounds' | 'tool_calls' | 'timeout' | 'context_budget'; toolRounds: number; toolCalls: number; discoveryCalls: number; actionCalls: number; elapsedMs: number; limit: number; nextToolType: 'discovery' | 'action' | 'mixed' | 'none'; context?: { requestBytes: number; estimatedInputTokens: number; inputTokenBudget: number; outputTokenReserve: number }; }

export interface ChatOptions { tier: ModelTier; sessionRefId?: string; sessionId?: string; clientRequestId?: string; composerRevision?: number; references?: ModuleReferenceInput[]; }
export interface ReformulateChatOptions { tier: ModelTier; sessionId?: string; }
export interface AiConfig extends AiConnection { baseUrl: string; smartModel: string; simpleModel: string; smartThinking: Thinking; simpleThinking: Thinking; historyStart: number; workspaceTools?: boolean; confirmationMode?: ConfirmationMode; }
export interface AiSettings extends AiConnection { baseUrl: string; smartModel: string; simpleModel: string; smartThinking: Thinking; simpleThinking: Thinking; workspaceTools: boolean; confirmationMode: ConfirmationMode; hasApiKey: boolean; configured: boolean; chatGpt?: import('./chatgpt').ChatGptStatus; }
export interface AiSettingsInput extends AiConnection { baseUrl: string; smartModel: string; simpleModel: string; smartThinking: Thinking; simpleThinking: Thinking; workspaceTools?: boolean; confirmationMode?: ConfirmationMode; apiKey?: string; }
export type Folder = 'Inbox' | 'Sent' | 'Drafts' | 'Archive';
export interface WorkspaceWindow { id: string; kind: WindowKind; title: string; x: number; y: number; width: number; height: number; z: number; minimized: boolean; }
export interface Mail { id: string; folder: Folder; threadId: string; from: string; to: string; subject: string; date: string; bodyText: string; bodyHtml?: string; attachments: { name: string; size: number }[]; read: boolean; flagged?: boolean; accountName?: string; externalFolder?: string; bodyLoaded?: boolean; }
export interface Draft { id: string; mode?: import('./drafts').DraftSourceMode; replyTo?: string; accountId?: string; to: string; cc?: string; bcc?: string; subject: string; body: string; inReplyTo?: string; references?: string[]; attachments: import('./drafts').DraftAttachment[]; updatedAt: string; deliveryStatus?: 'draft' | 'sending' | 'sent' | 'uncertain'; deliveryError?: string; rejectedRecipients?: string[]; sentCopy?: import('./mail').SentCopyState; }
export interface SessionReference { id: string; title: string; excerpt: string; truncated?: boolean; capturedAt?: string; sourceUpdatedAt?: string; messageCount?: number; }
export interface EmailReferenceSummary { id: string; subject: string; from: string; accountName?: string; }
export interface EmailReference extends EmailReferenceSummary { source?: import('./mail-source').MailSourceLocator; to: string; date: string; bodyText: string; attachments: { name: string; size: number }[]; truncated?: boolean; accountId?: string; fromAddresses?: string[]; replyToAddresses?: string[]; messageId?: string; references?: string[]; }
export interface ForkChatResult { sessionId: string; text: string; emailRef?: string; emailReference?: EmailReference; sessionRefId?: string; references?: ModuleReference[]; }
export interface ChatMessage { id: string; role: 'user' | 'assistant'; text: string; clientRequestId?: string; emailRef?: string; emailReference?: EmailReference; sessionRef?: SessionReference; references?: ModuleReference[]; timestamp: string; status?: 'streaming' | 'completed' | 'cancelled' | 'failed' | 'limited'; error?: string; toolEvents?: ToolEvent[]; agentRunLimit?: AgentRunLimit; evidence?: ChatEvidence; memory?: MemoryRecallSnapshot; reformulationOf?: { sessionId: string; messageId: string }; operationRunId?: string; resultReferences?: import('./chat-results').ChatResultReference[]; continuationOf?: { sessionId: string; messageId: string; rootRunId: string }; }
export interface ChatSession { id: string; title: string; placeholderTitle?: boolean; createdAt: string; updatedAt: string; historyStart: number; messages: ChatMessage[]; }
export interface ChatSessionSummary { id: string; title: string; updatedAt: string; messageCount: number; preview: string; canReference: boolean; }
export interface ChatSessionPage { sessions: ChatSessionSummary[]; total: number; offset: number; nextOffset?: number; revision: string; hasMore: boolean; complete: boolean; }
export interface RendererWorkspaceState extends Omit<WorkspaceState, 'chatComposers'> { assistantPinSupported: boolean; locale: import('./locale').UiLocale; presentation?: { sessionRevision?: number; chatStart?: number; chatTotal?: number; chatHasEarlierUser?: boolean; streamingSessionId?: string }; }
export interface WorkspaceState { version: 1; chatComposers?: Record<string, import('./chat-composer').StoredChatComposer>; mailLayoutRevision?: number; windows: WorkspaceWindow[]; selectedMailId?: string; folder: Folder; mails: Mail[]; drafts: Draft[]; activeDraftId?: string; chat: ChatMessage[]; sessions: ChatSession[]; activeSessionId: string; provider: string; settings: Settings; ai?: AiConfig; agentSettings?: AgentSettings; }
export interface SelectedFile { path: string; name: string; size: number; }
export type WindowControl = 'minimize' | 'toggleMaximize' | 'close';
export interface SettingsNavigation { category?: string; search?: string; sectionId?: string; }
export type SettingsPreparation = import('./settings').SettingsPreparation;
export interface MailViewFilter { query?: string; unreadOnly?: boolean; flaggedOnly?: boolean; attachmentsOnly?: boolean; }
export interface MailNavigationTarget { accountId: string; folder: string; messageId?: string; refresh?: boolean; requestId?: string; }
export interface MailViewContext { accountId: string; folder: string; messageId?: string; }
export interface WorkspaceApi {
  // Workspace and windows
  loadState(): Promise<RendererWorkspaceState | null>;
  onStateChanged(callback: (state: RendererWorkspaceState) => void): () => void;
  dispatchAction(action: import('./actions').UiAction): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  getWorkspaceSaveStatus(): Promise<WorkspaceSaveStatus>;
  retryWorkspaceSave(): Promise<WorkspaceSaveStatus>;
  onWorkspaceSaveStatus(callback: (status: WorkspaceSaveStatus) => void): () => void;
  onPrepareSettings(callback: (request: SettingsPreparation) => void): () => void;
  onNavigateSettings(callback: (request: SettingsNavigation) => void): () => void;
  openExternalLink(url: string): Promise<void>;
  controlWindow(action: WindowControl): Promise<void>;
  setAssistantPinned(pinned: boolean): Promise<void>;
  quit(): Promise<void>;

  // OVD-Bar
  showBarMenu(clippedEntryIds?: string[]): Promise<import('./ovd-bar').BarMenuSelection | undefined>;
  revealBar(): Promise<void>;
  setBarInteraction(value: { hovered: boolean; focused: boolean }): void;
  getBarPresentation(): Promise<{ collapsed: boolean; error?: string }>;
  onBarPresentation(callback: (state: { collapsed: boolean; error?: string }) => void): () => void;

  // Updates and diagnostics
  getAppUpdateStatus(): Promise<AppUpdateStatus>;
  checkAppUpdates(): Promise<AppUpdateStatus>;
  openAppUpdate(version: string, destination: 'release' | 'installer'): Promise<void>;
  onAppUpdateStatus(callback: (status: AppUpdateStatus) => void): () => void;
  getDiagnosticsStatus(): Promise<import('./diagnostics').DiagnosticsStatus>;
  updateDiagnostics(input: { enabled: boolean }): Promise<import('./diagnostics').DiagnosticsStatus>;
  exportDiagnostics(): Promise<import('./diagnostics').DiagnosticsExportResult>;
  clearDiagnostics(): Promise<import('./diagnostics').DiagnosticsStatus>;

  // Modules and views
  listModules(): Promise<import('./modules').ModuleInfo[]>;
  onModulesChanged(callback: () => void): () => void;
  setModuleEnabled(id: string, enabled: boolean): Promise<void>;
  restartModule(moduleId: string): Promise<{ moduleId: string; restarted: boolean; outcome: 'completed' | 'cancelled'; status?: import('./modules').ModuleStatus }>;
  readModuleView(moduleId: string, viewId: string): Promise<string>;
  invokeModuleTool(moduleId: string, tool: string, args: unknown): Promise<unknown>;
  openModuleView(moduleId: string, viewId: string): Promise<void>;
  onModuleViewTarget(moduleId: string, viewId: string,
    show: (request: import('./references').ModuleViewTargetRequest) => Promise<boolean>): () => void;
  onModuleViewClose(moduleId: string, viewId: string,
    prepare: (action: import('./modules').ModuleViewCloseAction) => Promise<import('./modules').ModuleViewCloseStatus>,
    release: () => void): () => void;
  listModuleAttention(): Promise<import('./module-attention').ModuleAttention[]>;
  acknowledgeModuleAttention(moduleId: string, ids?: string[]): Promise<{ acknowledged: number }>;
  onModuleAttentionChanged(callback: (notices: import('./module-attention').ModuleAttention[]) => void): () => void;
  getModuleEventStatus(): Promise<import('./modules').ModuleEventStatus[]>;
  setModuleEventSubscriptions(moduleId: string, topics: string[]): Promise<void>;

  // Module repositories
  getModuleRepositories(): Promise<import('./module-repositories').RepositoryState>;
  saveModuleRepository(input: import('./module-repositories').ModuleRepositoryInput): Promise<import('./module-repositories').RepositoryState>;
  removeModuleRepository(id: string): Promise<import('./module-repositories').RepositoryState>;
  refreshModuleRepositories(sourceId?: string): Promise<import('./module-repositories').RepositoryState>;
  installRepositoryModule(input: import('./module-repositories').RepositoryInstallInput): Promise<import('./module-repositories').RepositoryInstallResult>;
  onModuleRepositoriesChanged(callback: () => void): () => void;
  setModuleRepositorySettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;

  // References and documents
  getModuleReference(reference: ModuleReferenceInput): Promise<ModuleReferenceSummary>;
  referenceModuleResource(moduleId: string, reference: ModuleReferenceInput): Promise<void>;
  openDocument(source: ModuleReferenceInput): Promise<void>;
  referenceDocument(source: ModuleReferenceInput): Promise<void>;
  resolveDocument(source: ModuleReferenceInput): Promise<ModuleReferenceInput>;
  pdfViewDocument(target: import('./references').ModuleResultTarget): Promise<{documentId: string; title: string; bytes: Uint8Array; page: number}>;

  // AI connection and agent
  getAiSettings(): Promise<AiSettings>;
  saveAiSettings(input: AiSettingsInput): Promise<void>;
  setAiSettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;
  listAiModels(): Promise<string[]>;
  clearAiKey(): Promise<void>;
  getChatGptStatus(): Promise<import('./chatgpt').ChatGptStatus>;
  startChatGptLogin(options?: { profileId?: string; newProfile?: boolean; consent?: boolean }): Promise<void>;
  cancelChatGptLogin(): Promise<void>;
  logoutChatGpt(): Promise<void>;
  selectChatGptProfile(profileId: string): Promise<void>;
  openChatGptUsage(): Promise<void>;
  onChatGptStatus(callback: (status: import('./chatgpt').ChatGptStatus) => void): () => void;
  openAiSettings(): Promise<void>;
  openAgentSettings(): Promise<void>;
  getAgentSettings(): Promise<AgentSettings>;
  saveAgentSettings(input: AgentSettings): Promise<void>;
  setAgentSettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;

  // Speech input
  reportSpeechMicrophones(devices: { id: string; label: string }[]): Promise<void>;
  getSpeechMicrophones(): Promise<{ id: string; label: string }[]>;
  onSpeechMicrophones(callback: (devices: { id: string; label: string }[]) => void): () => void;
  getSpeechSettings(): Promise<import('./speech').SpeechPublicSettings>;
  saveSpeechSettings(input: import('./speech').SpeechSettingsInput): Promise<import('./speech').SpeechPublicSettings>;
  setSpeechSettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;
  onSpeechSettings(callback: (settings: import('./speech').SpeechPublicSettings) => void): () => void;
  openSpeechSettings(): Promise<void>;
  startSpeech(): Promise<import('./speech').SpeechSessionStart>;
  appendSpeech(id: string, pcm: ArrayBuffer): Promise<void>;
  stopSpeech(id: string): Promise<void>;
  retrySpeech(id: string): Promise<import('./speech').SpeechSessionStart>;
  cancelSpeech(id?: string): Promise<void>;
  onSpeechEvent(callback: (event: import('./speech').SpeechSessionEvent) => void): () => void;

  // Chat sessions and composer
  listChatSessions(input?: { query?: string; offset?: number; limit?: number; revision?: string }): Promise<ChatSessionPage>;
  loadEarlierChat(): Promise<void>;
  createChatSession(): Promise<string>;
  selectChatSession(id: string): Promise<void>;
  renameChatSession(id: string, title: string): Promise<void>;
  referenceChatSession(id: string): Promise<void>;
  forkChat(messageId: string, replacementText?: string): Promise<ForkChatResult>;
  getChatComposer(sessionId: string): Promise<import('./chat-composer').ChatComposerSnapshot>;
  setChatComposer(write: import('./chat-composer').ChatComposerWrite, protectLocal?: boolean): Promise<import('./chat-composer').ChatComposerWriteResult>;
  onChatComposerChanged(callback: (snapshot: import('./chat-composer').ChatComposerSnapshot) => void): () => void;
  setChatComposerBlocked(blocked: boolean): void;
  onPrepareChatClose(handler: () => Promise<boolean>): () => void;
  flushChatComposer(sessionId: string, revision: number): Promise<{ acknowledged: boolean; snapshot: import('./chat-composer').ChatComposerSnapshot }>;

  // Chat requests and results
  onChatModel(callback: (tier: ModelTier) => void): () => void;
  committedChatRequests(ids: string[]): Promise<string[]>;
  onChatRequestCommitted(callback: (requestId: string) => void): () => void;
  sendChat(text: string, emailRef: string | undefined, options: ChatOptions): Promise<void>;
  cancelChat(): Promise<void>;
  openChatResult(request: import('./chat-results').OpenChatResultRequest): Promise<{ opened: true }>;
  getChatRun(messageId: string, sessionId?: string): Promise<import('./operations').OperationRunSummary | null>;
  continueChat(messageId: string, options: ReformulateChatOptions): Promise<void>;
  reconcileChatAction(actionId: string): Promise<import('./operations').OperationActionSummary>;
  reformulateChat(messageId: string, options: ReformulateChatOptions): Promise<void>;

  // Files
  filesList(request: import('./files').FileListRequest): Promise<import('./files').FileListingPage>;
  filesRead(request: import('./files').FileReadRequest): Promise<import('./files').FileReadResult>;
  filesOpen(request: import('./files').FileOpenRequest): Promise<{ opened: true; path: string; selectedId?: string }>;
  filesChoose(kind: import('./files').FileChooseKind): Promise<import('./files').FileEntry | null>;
  filesReference(id: string): Promise<{ selected: true; reference: ModuleReferenceInput; title: string; sent: false }>;
  filesSetViewContext(ids: string[]): void;
  onShowFiles(callback: (target: string | import('./files').FileNavigationTarget | undefined) => void): () => void;
  chooseFile(): Promise<SelectedFile | null>;
  resolveDroppedFiles(input: File[] | ModuleReferenceInput): Promise<SelectedFile[]>;

  // Mail accounts and settings
  openMailSettings(): Promise<void>;
  onShowMailSettings(callback: () => void): () => void;
  setMailSettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;
  saveMailPreferences(input: import('./mail').MailPreferencesInput): Promise<void>;
  listMailAccounts(): Promise<import('./mail').MailAccountSummary[]>;
  onMailAccountsChanged(callback: () => void): () => void;
  testMailAccount(input: import('./mail').MailAccountInput): Promise<void>;
  saveMailAccount(input: import('./mail').MailAccountInput): Promise<void>;
  removeMailAccount(id: string): Promise<boolean>;
  listSmtpSettings(): Promise<import('./mail').SmtpConfig[]>;
  testSmtpSettings(input: import('./mail').SmtpInput): Promise<void>;
  saveSmtpSettings(input: import('./mail').SmtpInput): Promise<void>;

  // Mail navigation and queries
  setFolder(folder: Folder): Promise<void>;
  onShowExampleMail(callback: () => void): () => void;
  onShowRealMail(callback: (target: MailNavigationTarget) => void): () => void;
  onMailViewFilter(callback: (filter: MailViewFilter) => void): () => void;
  reportMailView(view: MailViewContext | null, requestId?: string): void;
  listMailFolders(accountId: string): Promise<import('./mail').ImapFolder[]>;
  listMailMessages(accountId: string, folder: string, cursor?: import('./mail').ImapPageCursor): Promise<import('./mail').ImapMessagePage>;
  searchMail(request: import('./mail').MailSearchRequest): Promise<import('./mail').MailSearchResults>;
  onMailSearchResults(callback: (results: import('./mail').MailSearchResults) => void): () => void;
  queryMail(request: import('./mail-query').MailQueryRequest): Promise<import('./mail-query').MailQueryResult>;
  countMail(request: import('./mail-query').MailCountRequest): Promise<import('./mail-query').MailCountResult>;
  onMailQueryResults(callback: (event: { result: import('./mail-query').MailQueryResult; request: import('./mail-query').MailQueryRequest }) => void): () => void;

  // Mail content and drafts
  getCachedMail(accountId: string, folder: string, messageId: string): Promise<import('./mail').ImapMessage>;
  setMailDisplay(emailId: string, patch: import('./mail-display').MailDisplayPatch): Promise<import('./mail-display').MailDisplayResult>;
  openMailLink(emailId: string, url: string): Promise<void>;
  onShowMailText(callback: (request: { emailId: string; cursor?: string; limit?: number }) => void): () => void;
  readMailText(emailId: string, request?: { cursor?: string; limit?: number }): Promise<import('./mail-content').MailTextPage>;
  cancelMailText(): Promise<void>;
  cancelMailBody(): Promise<void>;
  loadMailBody(messageId: string): Promise<import('./mail').ImapMessage>;
  loadMailPreviews(messageIds: string[]): Promise<import('./mail').MailPreview[]>;
  cancelMailPreviews(): Promise<void>;
  onMailMessageChanged(callback: (message: import('./mail').ImapMessage, reason?: 'read') => void): () => void;
  createMailDraft(accountId: string, messageId?: string, mode?: import('./drafts').DraftSourceMode, includeAttachments?: boolean): Promise<void>;
  draftAttachmentIssues(draftId: string): Promise<import('./drafts').DraftAttachmentIssue[]>;
  downloadMailAttachment(messageId: string, index: number): Promise<boolean>;
  organizeMail(request: import('./mail-organize').MailOrganizeRequest): Promise<import('./mail-organize').MailOrganizeResult>;
  onMailOrganized(callback: (result: import('./mail-organize').MailOrganizeResult) => void): () => void;
  setMailRead(messageId: string, read: boolean): Promise<void>;
  getMailReference(id: string): Promise<EmailReferenceSummary>;
  setActiveDraft(id: string): Promise<void>;
  getDraftSaveState(draftId: string): Promise<import('./drafts').DraftSaveState>;
  saveDraft(draftId: string): Promise<import('./drafts').DraftSaveState>;
  onDraftSaveState(callback: (state: import('./drafts').DraftSaveState) => void): () => void;
  sendDraft(draftId: string): Promise<import('./mail').MailSendResult>;
  fileSentDraft(draftId: string, folder?: string): Promise<import('./mail').SentCopyResult>;

  // MCP
  setMcpSettingsStatus(status: 'clean' | 'dirty' | 'busy'): void;
  mcpListServers(): Promise<import('./mcp').McpServerSummary[]>;
  mcpSaveServer(input: import('./mcp').McpServerInput): Promise<import('./mcp').McpServerSummary>;
  mcpRemoveServer(id: string): Promise<boolean>;
  mcpConnectServer(id: string): Promise<import('./mcp').McpServerSummary>;
  mcpDisconnectServer(id: string): Promise<import('./mcp').McpServerSummary>;
  mcpSignIn(id: string): Promise<import('./mcp').McpServerSummary>;
  mcpSignOut(id: string): Promise<import('./mcp').McpServerSummary>;
  mcpCancelSignIn(id: string): Promise<import('./mcp').McpServerSummary>;
  mcpListTools(query: import('./mcp').McpToolQuery): Promise<import('./mcp').McpToolPage>;
  mcpSetToolPermissions(input: import('./mcp').McpToolPermissions): Promise<import('./mcp').McpServerSummary>;
  mcpAudit(query: { serverId?: string; offset?: number; limit?: number }): Promise<import('./mcp').McpAuditPage>;
  mcpCallTool(input: { serverId: string; name: string; args: Record<string, unknown> }): Promise<import('./mcp').McpCallResult>;
  onMcpChanged(callback: () => void): () => void;
  onPrepareMcpServer(callback: (request: import('./mcp').McpPrepareRequest) => void): () => void;
}
