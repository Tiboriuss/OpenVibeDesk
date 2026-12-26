import { MailMoveHistory } from './mail-moves';
import { createMailOrganizer } from './mail-organizer';
import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import { composeDraft, fullForwardText } from './draft-composition';
import { copyForwardAttachments, discardForwardAttachments, draftAttachmentIssues, MAX_DRAFT_ATTACHMENT_BYTES, pruneForwardAttachments } from './draft-attachments';
import type { SettingsPreparation } from '../../../shared/settings';
import type { UiLocale } from '../../../shared/locale';
import type { MailSuggestionKind } from '../settings-suggestions';
import { attachmentMetadata, createMailAttachments } from './mail-attachments';
import { DraftPersistence } from './draft-persistence';
import { listDraftContent, readDraftContent } from './draft-content';
import { defaultMailDisplay, mailDisplayPatchSchema, type MailDisplayPatch, type MailDisplayResult } from '../../../shared/mail-display';
import { getExternalChatUrl } from '../../../shared/chat-links';
import { OutgoingStore } from './outgoing-store';
import { fileSentMessage } from './sent-service';
import { applyUiAction, type UiAction } from '../../../shared/actions';
import type { Draft, EmailReference, EmailReferenceSummary, Folder, Mail, MailViewContext, WindowKind, WorkspaceState } from '../../../shared/model';
import { mailMessageMetadata, type ImapMessage, type MailPreview, type MailSendResult, type SentCopyState, type SentCopyResult } from '../../../shared/mail';
import type { WorkspaceCapabilityRegistry, CapabilityContext } from '../../../electron/workspace-capabilities';
import { mailCapabilitySchemas, mailCapabilityDefinitions, type MailCapabilityArgs } from './capabilities';
import {
  validateMailAccount, testImapConnection, saveMailPassword, readMailPassword, deleteMailPassword,
  listImapFolders, fetchInboxStatus, fetchImapMessages, fetchImapMessageBody, fetchImapMessagePreviews,
  fetchImapMessageMetadata, fetchImapMessageTextPage, setImapMessageRead, clearMailContentCache,
  imapConnectionIdentity, invalidateMailAccountConnections, resumeMailAccountConnections, type MailAccountConfig
} from './mail-service';
import { initializeMailAccounts, getMailAccounts, addMailAccount, updateMailAccount, removeMailAccount } from './mail-store';
import { validateSmtpSettings, testSmtpConnection, saveSmtpPassword, readSmtpPassword, deleteSmtpPassword, prepareSmtpMail, sendPreparedSmtpMail, type SmtpSettings } from './smtp-service';
import { initializeSmtpSettings, getSmtpSettings, listSmtpSettings, writeSmtpSettings } from './smtp-store';
import { createMailQueryHost } from './mail-query-host';
import { clearMailQueryOrders } from './mail-query-service';
import { MailPolling } from './mail-polling';
import { mailPreferences, mailPreferencesSchema } from '../../../shared/mail-preferences';
import { createMailOperationAdapter } from './mail-operation-adapter';
import { mailSourceLocatorSchema, type MailSourceLocator } from '../../../shared/mail-source';
import { mailTextPageRequestSchema } from '../../../shared/mail-content';
import { MailBodyCache } from './mail-body-cache';
import { mailReaderLinks } from './mail-reader-links';

export type MailOperationContext = CapabilityContext & { primaryEmailId?: string };
type OperationContext = MailOperationContext;
export type LiveMail = { accountId: string; folder: string; message: ImapMessage; epoch: number; htmlAvailable?: boolean; htmlTruncated?: boolean };
type AccountSnapshot = { account: MailAccountConfig; epoch: number };
const readerText = {
  en: {
    noHtml: 'This message has no HTML view and is shown as text.',
    loadImages: 'Allow external images for this message?',
    imagePrivacy: 'Image servers can see your IP address and when you open this message.',
    declined: 'External images remain blocked.',
    invalidLink: 'This mail link cannot be opened.',
    missingLink: 'The link is unavailable in this message. List its links again.',
    confirmLink: 'Open this mail link in the default application?',
    linkDeclined: 'The link was not opened.',
    selectionChanged: 'The selected message has changed. Open the link in the current message.'
  },
  de: {
    noHtml: 'Diese Nachricht hat keine HTML-Ansicht und wird als Text angezeigt.',
    loadImages: 'Externe Bilder für diese Nachricht erlauben?',
    imagePrivacy: 'Die Bildserver können deine IP-Adresse und den Abrufzeitpunkt sehen.',
    declined: 'Externe Bilder bleiben blockiert.',
    invalidLink: 'Dieser Mail-Link kann nicht geöffnet werden.',
    missingLink: 'Der Link ist in dieser Nachricht nicht verfügbar. Bitte ihre Links erneut auflisten.',
    confirmLink: 'Diesen Mail-Link in der Standardanwendung öffnen?',
    linkDeclined: 'Der Link wurde nicht geöffnet.',
    selectionChanged: 'Die ausgewählte Nachricht hat sich geändert. Öffne den Link in der aktuellen Nachricht.'
  }
};
export type { MailSendResult } from '../../../shared/mail';
export interface MailModuleHost {
  getState(): WorkspaceState;
  getLocale(): UiLocale;
  commit(state: WorkspaceState): void;
  saveState(state: WorkspaceState): Promise<void>;
  panels: ReadonlyMap<WindowKind, BrowserWindow>;
  openPanel(kind: WindowKind): Promise<void>;
  dispatchAction(action: unknown): Promise<void>;
  prepareSettings(request: SettingsPreparation & { category: 'mail'; kind: MailSuggestionKind }): Promise<unknown>;
  confirmCapability(context: OperationContext, message: string, detail: string): Promise<boolean>;
  operationOwner(context: OperationContext): BrowserWindow | undefined;
  uiOperationContext(event: Electron.IpcMainInvokeEvent): OperationContext;
  verifyPanel(event: Electron.IpcMainInvokeEvent, kinds: WindowKind[]): void;
  verifySender(event: Electron.IpcMainInvokeEvent): void;
  boundedEmailReference(mail: Pick<Mail, 'id' | 'from' | 'to' | 'subject' | 'date' | 'bodyText' | 'attachments' | 'accountName'> & Partial<EmailReference>, truncated?: boolean): EmailReference;
  savedEmailReference(id: string, sessionId?: string): EmailReference | undefined;
  emailReferenceSummary(id: unknown): EmailReferenceSummary;
  selectedLocalFiles: ReadonlySet<string>;
  isKnownLocalFile?(path: string): boolean;
  publishAttention?(notice: import('../../../shared/module-attention').ModuleAttentionInput): void;
  clearAttention?(key: string): void;
}

/** Optional trusted Mail adapter. Nothing is loaded or registered before the host activates it. */
export function createMailModule(host: MailModuleHost) {
  const { getState, commit, saveState, panels, openPanel, dispatchAction, prepareSettings, confirmCapability, operationOwner, uiOperationContext, verifyPanel, verifySender, boundedEmailReference, savedEmailReference, emailReferenceSummary, selectedLocalFiles } = host;
  const draftPersistence = new DraftPersistence({ getState, saveState, publish: status => {
    for (const win of panels.values()) if (!win.isDestroyed()) win.webContents.send('mail:draft:save-state', status);
  } });
  let mailSettingsStatus: 'clean' | 'dirty' | 'busy' = 'clean';
  let mailAccountsUnavailable = false;
  let smtpSettingsUnavailable = false;
  const sendingDrafts = new Set<string>();
  let preparingDrafts = 0;
  const filingDrafts = new Map<string, Promise<SentCopyResult>>();
  const moduleData = path.join(app.getPath('userData'), 'module-data', 'ovd-mail');
  const outgoing = new OutgoingStore(path.join(moduleData, 'outgoing'));
  const liveMail = new Map<string, LiveMail>();
  const moves = new MailMoveHistory(path.join(moduleData, 'moves'), identifySource);
  const organizer = createMailOrganizer({
    history: moves, getLocale: () => host.getLocale(), confirmCapability,
    account: mailAccount, folders: loadMailFolders, ensureMail: ensureMailCached,
    locator: mailLocator, assertCurrent: assertCachedCurrent,
    flagged: (id, flagged) => {
      const current = liveMail.get(id);
      if (current) {
        current.message = { ...current.message, flagged };
        notifyMailWindow('mail:message-changed', current.message);
      }
    },
    moved: id => {
      liveMail.delete(id);
      recentSources.delete(id);
      bodyCache.delete(id);
      if (activeMailView?.messageId === id) {
        activeMailView = { accountId: activeMailView.accountId, folder: activeMailView.folder };
        bodyCache.pin();
      }
    },
    publish: result => {
      if (result.items.some(item => item.status === 'completed' || item.status === 'uncertain')) clearMailQueryOrders();
      notifyMailWindow('mail:organized', result);
    }
  });
  function notifyMailWindow(channel: string, value: unknown) {
    const win = panels.get('mail');
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, value);
  }
  const draftFiles = path.join(moduleData, 'draft-files');
  const { listAttachments, describeDocument, readDocument, saveMailAttachment, download: downloadAttachment } = createMailAttachments({
    locatorDirectory: path.join(moduleData, 'document-locators'),
    getLocale: () => host.getLocale(), operationOwner, mailAccount, mailLocator, cachedMail, assertCachedCurrent,
    ensureMail: (id, context, fallback) => ensureMailCached(id, context, liveMail.has(id) ? undefined : fallback)
  });
  // Keep only source identity after a result's heavier metadata is evicted.
  // Saved references carry their own locator across app restarts.
  const recentSources = new Map<string, MailSourceLocator>();
  const bodyCache = new MailBodyCache();
  let previewQueue: Promise<unknown> = Promise.resolve();
  let pendingPreviewRequests = 0;
  let uiPreviewController: AbortController | undefined;
  let uiBodyController: AbortController | undefined;
  let uiTextController: AbortController | undefined;
  const recentMailSearches = new Map<string, string[]>();
  let activeMailView: MailViewContext | null = null;
  const selectionReports = new EventEmitter();
  let resultNavigation: AbortController | undefined;
  const knownMailFolders = new Map<string, Set<string>>();
  const accountEpochs = new Map<string, number>();
  const mutatingAccounts = new Set<string>();
  const smtpOperations = new Map<string, number>();
  const polling = new MailPolling({
    accounts: () => mailAccountsUnavailable ? [] : getMailAccounts(),
    check: (account, signal) => fetchInboxStatus(account, signal),
    changed: account => {
      host.publishAttention?.({ acknowledgeOn: 'explicit', key: `inbox-${account.id}`, message: `Neue Nachrichten in ${account.name}` });
    }
  });
  async function presentQuery(result: import('../../../shared/mail-query').MailQueryResult, request: import('../../../shared/mail-query').MailQueryRequest) {
    await dispatchAction({ type: 'open_window', kind: 'mail' });
    panels.get('mail')?.webContents.send('mail:query-results', { result, request });
  }
  const queryHost = createMailQueryHost({
    accounts: getMailAccounts, activeAccountId: () => activeMailView?.accountId,
    snapshot: accountSnapshot, assertCurrent, folders: loadMailFolders, cache: cacheMailMessages,
    remember: rememberMailResults,
    present: presentQuery
  });
  let accountWrites: Promise<unknown> = Promise.resolve();
function queueAccountWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = accountWrites.then(operation);
  accountWrites = result.catch(() => {});
  return result;
}
function ensureAccountIdle(id: string): void {
  if (mutatingAccounts.has(id)) throw new Error('Die Kontoeinstellungen werden gerade gespeichert. Bitte kurz warten.');
}
function accountSnapshot(id: unknown): AccountSnapshot {
  const account = mailAccount(id);
  ensureAccountIdle(account.id);
  return { account, epoch: accountEpochs.get(account.id) ?? 0 };
}
function assertCurrent(snapshot: AccountSnapshot): void {
  if (snapshot.epoch !== (accountEpochs.get(snapshot.account.id) ?? 0) || !getMailAccounts().some(account => account.id === snapshot.account.id)) throw new Error('Die Kontoeinstellungen wurden geändert. Bitte das Postfach aktualisieren.');
}
function assertCachedCurrent(entry: LiveMail): void {
  assertCurrent({ account: mailAccount(entry.accountId), epoch: entry.epoch });
  if (!liveMail.has(entry.message.id)) throw new Error('Die Nachricht ist nicht mehr geladen. Bitte das Postfach aktualisieren.');
}
function invalidateAccountCache(id: string): void {
  accountEpochs.set(id, (accountEpochs.get(id) ?? 0) + 1);
  knownMailFolders.delete(id);
  for (const [mailId, source] of recentSources) if (source.accountId === id) recentSources.delete(mailId);
  if (activeMailView?.accountId === id) { activeMailView = null; bodyCache.pin(); }
  const removed = new Set<string>();
  for (const [mailId, entry] of liveMail) if (entry.accountId === id) { liveMail.delete(mailId); bodyCache.delete(mailId); removed.add(mailId); }
  for (const [sessionId, ids] of recentMailSearches) { const next = ids.filter(mailId => !removed.has(mailId)); if (next.length) recentMailSearches.set(sessionId, next); else recentMailSearches.delete(sessionId); }
}
function ensureAccountCanChange(id: string): void {
  ensureAccountIdle(id);
  if (organizer.isBusy()) throw new Error(host.getLocale() === 'de' ? 'Bitte die Mailaktion abwarten.' : 'Wait for the mail operation to finish.');
  if ((smtpOperations.get(id) ?? 0) || getState().drafts.some(draft => draft.accountId === id && (sendingDrafts.has(draft.id) || filingDrafts.has(draft.id)))) throw new Error('Für dieses Konto läuft noch ein Versand- oder Verbindungsvorgang. Bitte warte auf dessen Abschluss.');
}
function effectiveSmtp(config: SmtpSettings): SmtpSettings {
  return config.useImapCredentials ? { ...config, username: mailAccount(config.accountId).username } : config;
}
async function withSmtpOperation<T>(config: SmtpSettings, work: (effective: SmtpSettings) => Promise<T>): Promise<T> {
  ensureAccountIdle(config.accountId);
  const effective = effectiveSmtp(config);
  smtpOperations.set(config.accountId, (smtpOperations.get(config.accountId) ?? 0) + 1);
  try { return await work(effective); }
  finally { const count = (smtpOperations.get(config.accountId) ?? 1) - 1; if (count) smtpOperations.set(config.accountId, count); else smtpOperations.delete(config.accountId); }
}
function mailAccount(id: unknown) {
  ensureMailAccountsAvailable();
  if (typeof id !== 'string') throw new Error('Ungültiges Mailkonto.');
  const account = getMailAccounts().find(item => item.id === id);
  if (!account) throw new Error('Mailkonto nicht gefunden.');
  return account;
}
function ensureMailAccountsAvailable(): void {
  if (mailAccountsUnavailable) throw new Error('Die gespeicherten Mailkonten konnten nicht geladen werden. Ihre Datei wurde nicht verändert.');
}
function ensureSmtpSettingsAvailable(): void {
  if (smtpSettingsUnavailable) throw new Error('Die SMTP-Einstellungen konnten nicht geladen werden. Ihre Datei wurde nicht verändert.');
}
function smtpInput(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Bitte gültige SMTP-Einstellungen eingeben.');
  const { password, ...rawSettings } = input as Record<string, unknown>;
  if (password !== undefined && (typeof password !== 'string' || !password || password.length > 4096)) throw new Error('Bitte ein gültiges SMTP-Passwort eingeben.');
  const config = effectiveSmtp(validateSmtpSettings(rawSettings));
  mailAccount(config.accountId);
  if (config.useImapCredentials && password !== undefined) throw new Error('Bei gemeinsamen Zugangsdaten ist kein separates SMTP-Passwort erforderlich.');
  return { config, password: password as string | undefined };
}
function notifyMailAccountsChanged(): void {
  polling.refresh();
  for (const kind of ['settings', 'mail', 'draft'] as const) {
    const win = panels.get(kind);
    if (win && !win.isDestroyed()) win.webContents.send('mail:accounts:changed');
  }
}
function notifyMailPreferencesChanged(): void {
  polling.refresh();
  // Preferences changes must not navigate the Mail window away from its selection.
  for (const kind of ['settings', 'draft'] as const) {
    const window = panels.get(kind);
    if (window && !window.isDestroyed()) window.webContents.send('mail:accounts:changed');
  }
}
function renewMetadataEpoch(accountId: string): void {
  const epoch = (accountEpochs.get(accountId) ?? 0) + 1;
  accountEpochs.set(accountId, epoch);
  for (const entry of liveMail.values()) if (entry.accountId === accountId) entry.epoch = epoch;
}
function senderAddress(account: MailAccountConfig): string {
  const name = mailPreferences(account).senderName;
  return name ? `${JSON.stringify(name)} <${account.email}>` : account.email;
}
function cachedMail(id: unknown) {
  if (typeof id !== 'string') throw new Error('Ungültige Nachricht.');
  const entry = liveMail.get(id);
  if (!entry) throw new Error('Die Nachricht ist nicht mehr geladen. Bitte das Postfach aktualisieren.');
  assertCachedCurrent(entry);
  return entry;
}
function mailLocator(entry: { accountId: string; folder: string; message: ImapMessage }): MailSourceLocator {
  return { accountId: entry.accountId, connectionHash: connectionHash(mailAccount(entry.accountId)), folder: entry.folder, uidValidity: entry.message.uidValidity, uid: entry.message.uid };
}
function resultReferences(messages: ImapMessage[]) {
  return messages.flatMap(message => {
    const entry = liveMail.get(message.id);
    const locator = entry ? mailLocator(entry) : recentSources.get(message.id);
    if (!locator) return [];
    return [{ type: 'email', id: message.id, title: message.subject.trim().slice(0, 200) || (host.getLocale() === 'de' ? '(Kein Betreff)' : '(No subject)'),
      description: [message.from.slice(0, 160), message.date, message.folder?.slice(0, 120)].filter(Boolean).join(' · '), locator }];
  });
}
function externalMail(entry: { accountId: string; folder: string; message: ImapMessage }): Mail & Partial<EmailReference> {
  const m = entry.message.bodyLoaded ? entry.message : { ...entry.message, ...bodyCache.peek(entry.message.id) };
  const source = mailLocator(entry);
  return { source, id: m.id, folder: 'Inbox', threadId: m.id, from: m.from, to: m.to, subject: m.subject,
    date: m.date, bodyText: m.bodyText, attachments: m.attachments.map(({ name, size }) => ({ name, size })),
    read: m.read, flagged: m.flagged, bodyLoaded: m.bodyLoaded, accountName: mailAccount(entry.accountId).name, externalFolder: entry.folder, accountId: entry.accountId, fromAddresses: m.fromAddresses, replyToAddresses: m.replyToAddresses, messageId: m.messageId, references: m.references };
}
async function readSmtpSettings() {
  ensureMailAccountsAvailable(); ensureSmtpSettingsAvailable();
  const validIds = new Set(getMailAccounts().map(account => account.id));
  const configs = listSmtpSettings().filter(config => validIds.has(config.accountId));
  return Promise.all(configs.map(async config => ({ ...effectiveSmtp(config), hasPassword: !!(await readSmtpPassword(config.accountId)) })));
}
async function checkSmtpSettings(input: unknown) {
  ensureSmtpSettingsAvailable();
  const { config, password } = smtpInput(input);
  await withSmtpOperation(config, effective => testSmtpConnection(effective, password));
}
async function saveSmtpSettings(input: unknown) {
  ensureSmtpSettingsAvailable();
  const { config, password } = smtpInput(input);
  if (getState().drafts.some(draft => draft.accountId === config.accountId && (sendingDrafts.has(draft.id) || filingDrafts.has(draft.id)))) throw new Error('Für dieses Konto läuft noch ein Versand. Bitte warte auf dessen Abschluss.');
  return withSmtpOperation(config, async effective => {
    await testSmtpConnection(effective, password);
    const oldPassword = password ? await readSmtpPassword(config.accountId) : null;
    if (password) await saveSmtpPassword(config.accountId, password);
    try { await writeSmtpSettings(effective); }
    catch {
      if (password) {
        if (oldPassword) await saveSmtpPassword(config.accountId, oldPassword).catch(() => {});
        else await deleteSmtpPassword(config.accountId).catch(() => {});
      }
      throw new Error('Die SMTP-Einstellungen konnten nicht gespeichert werden.');
    }
    notifyMailAccountsChanged();
  });
}
function sendResult(draftId: string, status: MailSendResult['status'], deliveryStatus: MailSendResult['deliveryStatus'], details: Partial<Omit<MailSendResult, 'draftId' | 'status' | 'outcome' | 'ok' | 'sent' | 'deliveryStatus'>> = {}): MailSendResult {
  return { draftId, status, outcome: status === 'sent' ? 'completed' : status, ok: status === 'sent', sent: status === 'sent', deliveryStatus, ...details };
}
function existingSendResult(draft: Draft): MailSendResult | undefined {
  if (draft.deliveryStatus === 'sent') return sendResult(draft.id, 'sent', 'sent', { ...(draft.sentCopy ? { sentCopy: draft.sentCopy } : {}), message: 'Die Nachricht wurde bereits vom SMTP-Server angenommen. Es wurde kein weiterer Versand gestartet.', alreadySent: true, duplicatePrevented: true, retryBlocked: true, ...(draft.deliveryError ? { warning: draft.deliveryError } : {}), ...(draft.rejectedRecipients?.length ? { rejectedRecipients: draft.rejectedRecipients } : {}) });
  if (draft.deliveryStatus === 'uncertain' || draft.deliveryStatus === 'sending' || sendingDrafts.has(draft.id)) return sendResult(draft.id, 'uncertain', draft.deliveryStatus ?? 'sending', { message: draft.deliveryStatus === 'uncertain' ? 'Der Versandstatus ist unklar. Die Nachricht könnte bereits angenommen worden sein. Bitte vor einem weiteren Versand prüfen.' : 'Der Versand läuft bereits. Es wurde kein weiterer Versand gestartet.', duplicatePrevented: true, retryBlocked: true });
  return undefined;
}
function safeSendMessage(error: unknown, fallback = 'Der Versand konnte nicht vorbereitet werden.'): string {
  const message = error instanceof Error ? error.message.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').slice(0, 600) : '';
  return /^(Bitte |Der Entwurf |Dieser Entwurf |Die SMTP-|Die Kontoeinstellungen |Das Mailkonto |Die gespeicherten |Für dieses Konto |Der Anhang |Die Anhänge |Ein Anhang |Die Versandkonfiguration |Die Kontoeinstellungen werden)/.test(message) ? message : fallback;
}
async function sendDraft(draftId: unknown, context: OperationContext): Promise<MailSendResult> {
  if (typeof draftId !== 'string' || !draftId) throw new Error('Ungültiger Entwurf.');
  const original = getState().drafts.find(item => item.id === draftId);
  if (!original) return sendResult(draftId, 'failed', 'draft', { error: 'Der Entwurf wurde nicht gefunden.' });
  const known = existingSendResult(original);
  if (known) return known;
  const draft = structuredClone(original), draftVersion = JSON.stringify(original);
  const setStatus = (patch: Partial<Draft>) => commit({ ...getState(), drafts: getState().drafts.map(item => item.id === draftId ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item) });
  const failed = (message: string): MailSendResult => {
    setStatus({ deliveryStatus: 'draft', deliveryError: message, sentCopy: undefined });
    return sendResult(draftId, 'failed', 'draft', { error: message });
  };
  let account: MailAccountConfig, config: SmtpSettings;
  try {
    ensureSmtpSettingsAvailable();
    if (!draft.accountId) throw new Error('Bitte zuerst ein Sendekonto auswählen.');
    const snapshot = accountSnapshot(draft.accountId);
    account = snapshot.account;
    const saved = getSmtpSettings(account.id);
    if (!saved) throw new Error('Bitte zuerst SMTP für dieses Konto in den E-Mail-Einstellungen einrichten.');
    config = effectiveSmtp(saved);
    const confirmed = await confirmCapability(context, 'Diese E-Mail jetzt senden?', [`Von: ${senderAddress(account)}`, `An: ${draft.to || '(keine direkten Empfänger)'}`, `CC: ${draft.cc || '–'}`, `BCC: ${draft.bcc || '–'}`, `Betreff: ${draft.subject || '(Kein Betreff)'}`, `Anhänge: ${draft.attachments.length ? draft.attachments.map(file => file.name).join(', ') : 'keine'}`].join('\n'));
    // Validation may await file information. Check the draft, account and
    // duplicate guard afterwards, with no further wait before taking the lock.
    if (confirmed) await context.validateOperation?.();
    context.signal.throwIfAborted();
    const current = getState().drafts.find(item => item.id === draftId);
    if (current) { const existing = existingSendResult(current); if (existing) return existing; }
    if (!confirmed) return sendResult(draftId, 'cancelled', 'draft', { cancelled: true, message: 'Der Versand wurde abgebrochen. Es wurde keine Nachricht gesendet.' });
    if (!current || JSON.stringify(current) !== draftVersion) throw new Error('Der Entwurf wurde geändert. Bitte prüfe ihn vor dem Senden erneut.');
    ensureAccountIdle(account.id); assertCurrent(snapshot);
    const currentSmtp = getSmtpSettings(account.id);
    if ((smtpOperations.get(account.id) ?? 0) || !currentSmtp || JSON.stringify(effectiveSmtp(currentSmtp)) !== JSON.stringify(config)) throw new Error('Die Versandkonfiguration wurde geändert oder wird gerade geprüft. Bitte erneut prüfen.');
  } catch (error) {
    // Another confirmed call may have completed while this call's dialog was open.
    const current = getState().drafts.find(item => item.id === draftId);
    if (current) { const existing = existingSendResult(current); if (existing) return existing; }
    if (context.signal.aborted) return sendResult(draftId, 'cancelled', 'draft', { cancelled: true, message: 'Der Versand wurde vor der Übergabe an den SMTP-Server gestoppt.' });
    return failed(safeSendMessage(error));
  }
  sendingDrafts.add(draftId);
  try {
    setStatus({ deliveryStatus: 'sending', deliveryError: undefined, rejectedRecipients: undefined, sentCopy: undefined });
    try { await saveState(getState()); }
    catch { return { ...failed('Der Versand wurde nicht begonnen, weil der Entwurf nicht gespeichert werden konnte.'), persisted: false }; }
    let result: Awaited<ReturnType<typeof sendPreparedSmtpMail>>;
    try {
      context.signal.throwIfAborted();
      const prepared = await prepareSmtpMail({ from: senderAddress(account), to: draft.to, cc: draft.cc, bcc: draft.bcc, subject: draft.subject, text: draft.body, attachments: draft.attachments.map(({ path, name, size, forwarded }) => ({ path, name, size, sha256: forwarded?.sha256 })), inReplyTo: draft.inReplyTo, references: draft.references });
      context.signal.throwIfAborted();
      await outgoing.save(draft.id, prepared, outgoingIdentity(account));
      setStatus({ sentCopy: { status: 'pending', messageId: prepared.messageId } });
      await draftPersistence.save(draft.id);
      result = await sendPreparedSmtpMail(config, prepared, async () => {
        // Only SMTP handoff can deliver mail. Until this point preparation,
        // credential lookup and cancellation have no external effect.
        context.signal.throwIfAborted();
        await context.beforeDispatch?.();
      });
    } catch (error) {
      // The SMTP service returns an explicit result for every submission,
      // including unknown acceptance. Only pre-submission failures throw.
      await outgoing.remove(draft.id).catch(() => {});
      const outcome = context.signal.aborted
        ? sendResult(draftId, 'cancelled', 'draft', { cancelled: true, message: 'Der Versand wurde vor der Übergabe an den SMTP-Server gestoppt.' })
        : failed(safeSendMessage(error));
      if (outcome.cancelled) setStatus({ deliveryStatus: 'draft', sentCopy: undefined });
      try { await saveState(getState()); return { ...outcome, persisted: true }; }
      catch { return { ...outcome, persisted: false, warning: 'Der lokale Versandstatus konnte nicht gespeichert werden.' }; }
    }
    let outcome: MailSendResult;
    if (result.status === 'sent') {
      const warning = result.rejected.length ? 'Einige Empfänger wurden vom Server abgelehnt; an die übrigen wurde die Nachricht übergeben.' : undefined;
      setStatus({ deliveryStatus: 'sent', rejectedRecipients: result.rejected, deliveryError: warning });
      outcome = sendResult(draftId, 'sent', 'sent', { message: 'Die Nachricht wurde vom SMTP-Server angenommen.', acceptedRecipients: result.accepted, rejectedRecipients: result.rejected, retryBlocked: true, ...(warning ? { warning } : {}) });
    } else if (result.status === 'failed') {
      setStatus({ deliveryStatus: 'draft', deliveryError: result.message, rejectedRecipients: result.rejected });
      outcome = sendResult(draftId, 'failed', 'draft', { error: result.message, rejectedRecipients: result.rejected });
    } else {
      setStatus({ deliveryStatus: 'uncertain', deliveryError: result.message });
      outcome = sendResult(draftId, 'uncertain', 'uncertain', { message: result.message, retryBlocked: true });
    }
    try { await draftPersistence.save(draftId); }
    catch {
      const warning = result.status === 'sent' ? 'Der Server hat die Nachricht angenommen, aber der Status konnte lokal nicht gespeichert werden. Bitte den Gesendet-Ordner prüfen; nicht erneut senden.' : 'Der lokale Versandstatus konnte nicht gespeichert werden. Bitte vor einem weiteren Versand den Gesendet-Ordner prüfen.';
      if (result.status !== 'failed') setStatus({ deliveryError: warning });
      return { ...outcome, persisted: false, sentCopy: getState().drafts.find(item => item.id === draftId)?.sentCopy, warning: [outcome.warning, warning].filter(Boolean).join(' ') };
    }
    if (result.status === 'sent') {
      // SMTP acceptance is final. Filing is an independent operation with its own retry.
      try {
        // This is the already-authorized send's follow-up. Its draft revision
        // changed by design after acceptance; only explicit filing operations
        // validate a filing binding of their own.
        const filing = await fileSentDraft(draftId, undefined, context, false);
        const warning = [outcome.warning, filing.warning, ...(filing.sentCopy.status !== 'filed'
          ? ['Die Nachricht wurde angenommen, aber die Gesendet-Ablage ist noch nicht bestätigt. Nur die Ablage prüfen oder erneut versuchen; nicht erneut senden.'] : [])].filter(Boolean).join(' ');
        return { ...outcome, persisted: filing.persisted, sentCopy: filing.sentCopy, ...(warning ? { warning } : {}) };
      } catch {
        // No filing exception can turn known SMTP acceptance into an unsent result.
        return { ...outcome, persisted: true, sentCopy: getState().drafts.find(item => item.id === draftId)?.sentCopy,
          warning: [outcome.warning, 'Die Gesendet-Ablage wurde nicht bestätigt. Die Nachricht wurde angenommen; nicht erneut senden.'].filter(Boolean).join(' ') };
      }
    }
    return { ...outcome, persisted: true };
  } finally { sendingDrafts.delete(draftId); }
}
function outgoingIdentity(account: MailAccountConfig): string {
  return JSON.stringify([account.id, account.email.toLowerCase(), imapConnectionIdentity(account)]);
}
function setSentCopy(draftId: string, sentCopy: SentCopyState): void {
  commit({ ...getState(), drafts: getState().drafts.map(item => item.id === draftId
    ? { ...item, sentCopy, updatedAt: new Date(Math.max(Date.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString() } : item) });
}
function filingResult(draftId: string, state: SentCopyState, persisted = true): SentCopyResult {
  return { draftId, deliveryStatus: 'sent', sent: true, sentCopy: state, persisted,
    outcome: state.status === 'filed' ? 'completed' : state.status === 'uncertain' ? 'uncertain' : 'failed',
    ok: state.status === 'filed',
    ...(state.status === 'filed' ? { message: 'Die Nachricht ist im Gesendet-Ordner abgelegt. Es wurde kein weiterer SMTP-Versand ausgeführt.' }
      : { error: state.error ?? 'Die Gesendet-Ablage wurde noch nicht bestätigt. Die Nachricht wurde bereits vom SMTP-Server angenommen.' }) };
}
function fileSentDraft(draftId: string, folder: string | undefined, context: OperationContext, validateOwnOperation = true): Promise<SentCopyResult> {
  const running = filingDrafts.get(draftId);
  if (running) return running;
  const operation = performSentFiling(draftId, folder, context, validateOwnOperation);
  filingDrafts.set(draftId, operation);
  void operation.finally(() => { if (filingDrafts.get(draftId) === operation) filingDrafts.delete(draftId); }).catch(() => {});
  return operation;
}
async function performSentFiling(draftId: string, folder: string | undefined, context: OperationContext, validateOwnOperation: boolean): Promise<SentCopyResult> {
  if (validateOwnOperation) { await context.validateOperation?.(); context.signal.throwIfAborted(); }
  const draft = getState().drafts.find(item => item.id === draftId);
  if (!draft || draft.deliveryStatus !== 'sent') throw new Error('Die Ablage ist nur nach bestätigter SMTP-Annahme möglich. Es wurde keine Nachricht gesendet.');
  if (!draft.sentCopy) throw new Error('Für diese ältere Nachricht liegt keine unveränderte lokale Versandkopie vor. Bitte den Gesendet-Ordner manuell prüfen. Es wird nicht erneut gesendet.');
  if (draft.sentCopy.status === 'filed') {
    // A previous acknowledged APPEND may still have an unsaved local outcome.
    try { await draftPersistence.save(draftId); }
    catch { return { ...filingResult(draftId, draft.sentCopy, false), warning: 'Die Ablage wurde bestätigt, aber der lokale Status konnte nicht gespeichert werden. Nicht erneut senden.' }; }
    await outgoing.remove(draftId).catch(() => {});
    return filingResult(draftId, draft.sentCopy);
  }
  if (draft.sentCopy.appendAttempted && folder && folder !== draft.sentCopy.folder) throw new Error('Nach einem unklaren Ablageversuch kann nur der ursprüngliche Gesendet-Ordner abgeglichen werden.');
  let current: SentCopyState = { ...draft.sentCopy, status: 'filing', error: undefined, ...(folder ? { folder } : {}) };
  try {
    const snapshot = accountSnapshot(draft.accountId);
    setSentCopy(draftId, current);
    await draftPersistence.save(draftId);
    const prepared = await outgoing.read(draftId, current.messageId, outgoingIdentity(snapshot.account));
    assertCurrent(snapshot);
    const result = await fileSentMessage(snapshot.account, { messageId: current.messageId, raw: prepared.sentRaw,
      folder: current.folder, appendAttempted: current.appendAttempted,
      beforeAppend: async target => {
        assertCurrent(snapshot); context.signal.throwIfAborted();
        current = { ...current, folder: target, appendAttempted: true };
        setSentCopy(draftId, current);
        await draftPersistence.save(draftId);
        assertCurrent(snapshot); context.signal.throwIfAborted();
      }
    }, context.signal);
    current = { ...current, status: result.status, ...(result.folder ? { folder: result.folder } : {}),
      appendAttempted: result.appendAttempted ?? current.appendAttempted,
      ...(result.uid ? { uid: result.uid } : {}), ...(result.uidValidity ? { uidValidity: result.uidValidity } : {}),
      ...(result.status === 'filed' ? { filedAt: new Date().toISOString(), error: undefined }
        : { error: result.error ?? result.message ?? 'Die Gesendet-Ablage wurde nicht bestätigt.' }) };
  } catch (error) {
    // A prior durable APPEND marker always keeps recovery reconciliation-only.
    const recorded = getState().drafts.find(item => item.id === draftId)?.sentCopy ?? current;
    current = { ...recorded, status: recorded.appendAttempted ? 'uncertain' : 'failed',
      error: context.signal.aborted ? 'Die Gesendet-Ablage wurde unterbrochen. Die Nachricht wurde bereits angenommen; nicht erneut senden.'
        : error instanceof Error && /^(Die |Der |Bitte |Für )/.test(error.message) ? error.message.slice(0, 600)
          : 'Die Gesendet-Ablage konnte nicht bestätigt werden. Bitte Verbindung und lokalen Speicher prüfen. Nicht erneut senden.' };
  }
  setSentCopy(draftId, current);
  try { await draftPersistence.save(draftId); }
  catch { return { ...filingResult(draftId, current, false), warning: 'Der Ablagestatus konnte lokal nicht gespeichert werden. Nicht erneut senden; beim nächsten Versuch nur die Ablage abgleichen.' }; }
  if (current.status === 'filed') {
    // The confirmed outcome is durable before the sizeable prepared MIME is removed.
    await outgoing.remove(draftId).catch(() => {});
    if (current.folder) panels.get('mail')?.webContents.send('mail:show-real', { accountId: draft.accountId, folder: current.folder, refresh: true });
  }
  return filingResult(draftId, current);
}
function accountInput(input: unknown) {
  ensureMailAccountsAvailable();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Bitte gültige Kontodaten eingeben.');
  const { accountId, password: rawPassword, ...fields } = input as Record<string, unknown>;
  const previous = accountId === undefined ? undefined : mailAccount(accountId);
  const password = rawPassword === '' ? undefined : rawPassword;
  const parsed = validateMailAccount({ ...(previous ? mailPreferences(previous) : {}), ...fields, id: previous?.id ?? randomUUID(), ...(password === undefined ? {} : { password }) });
  const { password: suppliedPassword, ...account } = parsed;
  if (!suppliedPassword && !previous) throw new Error('Bitte ein Passwort für das neue Mailkonto eingeben.');
  if (!suppliedPassword && previous && imapConnectionIdentity(previous) !== imapConnectionIdentity(account)) throw new Error('Bei geändertem IMAP-Server, Port, Verschlüsselung oder Benutzernamen bitte das Passwort erneut eingeben.');
  return { account, password: suppliedPassword, previous };
}
async function checkMailAccount(input: unknown, context: OperationContext) {
  const { account, password, previous } = accountInput(input);
  const snapshot = previous ? accountSnapshot(previous.id) : undefined;
  await testImapConnection(account, password);
  context.signal.throwIfAborted();
  if (snapshot) assertCurrent(snapshot);
}
async function saveMailAccount(input: unknown, context: OperationContext) {
  return queueAccountWrite(async () => {
    const { account, password, previous } = accountInput(input);
    ensureAccountCanChange(account.id);
    mutatingAccounts.add(account.id);
    let paused = false;
    try {
      if (previous && !password && imapConnectionIdentity(previous) === imapConnectionIdentity(account)) {
        context.signal.throwIfAborted();
        await updateMailAccount(account);
        renewMetadataEpoch(account.id);
        notifyMailAccountsChanged();
        return;
      }
      await testImapConnection(account, password);
      context.signal.throwIfAborted();
      const oldPassword = password ? await readMailPassword(account.id) : null;
      context.signal.throwIfAborted();
      // Pause before changing credentials: pending credential reads must not connect to an old endpoint.
      invalidateMailAccountConnections(account.id, true); paused = true;
      invalidateAccountCache(account.id);
      try {
        if (password) await saveMailPassword(account.id, password);
        if (previous) await updateMailAccount(account); else await addMailAccount(account);
      } catch {
        let recovered = true;
        if (password) {
          if (oldPassword) await saveMailPassword(account.id, oldPassword).catch(() => { recovered = false; });
          else await deleteMailPassword(account.id).catch(() => { recovered = false; });
        }
        throw new Error(recovered ? 'Das Mailkonto konnte nicht gespeichert werden. Die bisherigen Einstellungen wurden beibehalten.' : 'Das Mailkonto konnte nicht gespeichert und das Passwort nicht vollständig wiederhergestellt werden. Bitte die Zugangsdaten prüfen.');
      }
    } finally {
      if (paused) resumeMailAccountConnections(account.id);
      mutatingAccounts.delete(account.id);
      if (paused) notifyMailAccountsChanged();
    }
  });
}
async function saveMailPreferences(input: unknown, context: OperationContext): Promise<void> {
  const values = mailPreferencesSchema.parse(input);
  await queueAccountWrite(async () => {
    context.signal.throwIfAborted();
    const previous = mailAccount(values.accountId);
    ensureAccountCanChange(previous.id);
    mutatingAccounts.add(previous.id);
    try {
      const { accountId: _id, ...preferences } = values;
      const { password: _password, ...next } = validateMailAccount({ ...previous, ...preferences });
      await updateMailAccount(next);
      renewMetadataEpoch(previous.id);
      notifyMailPreferencesChanged();
    } finally { mutatingAccounts.delete(previous.id); }
  });
}
async function deleteMailAccount(accountId: unknown, context: OperationContext) {
  return queueAccountWrite(async () => {
     ensureSmtpSettingsAvailable();
    const account = mailAccount(accountId);
    const confirmed = await confirmCapability(context, `„${account.name}“ aus OpenVibeDesk entfernen?`, 'Das Mailkonto auf dem Server und seine Nachrichten bleiben erhalten.');
    context.signal.throwIfAborted();
    if (!confirmed) return false;
    ensureAccountCanChange(account.id);
    await context.validateOperation?.(); context.signal.throwIfAborted();
    mutatingAccounts.add(account.id);
    try {
    const password = await readMailPassword(account.id);
    const smtp = getSmtpSettings(account.id);
    const smtpPassword = await readSmtpPassword(account.id);
    invalidateMailAccountConnections(account.id, true);
    invalidateAccountCache(account.id);
    try {
      if (smtp) await writeSmtpSettings({ accountId: account.id, remove: true });
      if (smtpPassword) await deleteSmtpPassword(account.id);
      if (password) await deleteMailPassword(account.id);
      await removeMailAccount(account.id);
      host.clearAttention?.(`inbox-${account.id}`);
    } catch {
      let recovered = true;
      if (password) await saveMailPassword(account.id, password).catch(() => { recovered = false; });
      if (smtpPassword) await saveSmtpPassword(account.id, smtpPassword).catch(() => { recovered = false; });
      if (smtp) await writeSmtpSettings(smtp).catch(() => { recovered = false; });
      throw new Error(recovered ? 'Das Mailkonto konnte nicht entfernt werden.' : 'Das Konto konnte nicht vollständig entfernt oder wiederhergestellt werden. Bitte Zugangsdaten und SMTP-Einstellungen prüfen.');
    }
    notifyMailAccountsChanged();
    return true;
    } finally { resumeMailAccountConnections(account.id); mutatingAccounts.delete(account.id); }
  });
}
function mailResourceId(account: MailAccountConfig, folder: string, message: Pick<MailSourceLocator, 'uidValidity' | 'uid'>): string {
  return createHash('sha256').update(JSON.stringify([account.id, imapConnectionIdentity(account), folder, message.uidValidity, message.uid])).digest('hex');
}
function cacheMailMessages(snapshot: AccountSnapshot, folder: string, messages: Awaited<ReturnType<typeof fetchImapMessages>>['messages'], uidValidity: string): ImapMessage[] {
  assertCurrent(snapshot);
  const { account, epoch } = snapshot, accountId = account.id;
  for (const [id, entry] of liveMail) if (entry.accountId === accountId && entry.folder === folder && entry.message.uidValidity !== uidValidity) { liveMail.delete(id); bodyCache.delete(id); }
  const result = messages.map(message => {
    const id = mailResourceId(account, folder, message);
    if (moves.hasMoved(id)) throw new Error(host.getLocale() === 'de' ? 'Die Nachricht wurde verschoben. Bitte aktualisieren.' : 'The message moved. Refresh the list.');
    const priorEntry = liveMail.get(id), previous = priorEntry?.message;
    const merged = mailMessageMetadata({ ...message, id, canRestore: moves.canRestore(id), accountId, accountName: account.name, folder, display: previous?.display ?? { ...defaultMailDisplay }, ...(previous?.preview !== undefined ? { preview: previous.preview } : {}) });
    recentSources.delete(id);
    liveMail.delete(id); liveMail.set(id, { accountId, folder, message: merged, epoch, htmlAvailable: priorEntry?.htmlAvailable, htmlTruncated: priorEntry?.htmlTruncated });
    return merged;
  });
  while (liveMail.size > 1000) {
    const id = [...liveMail.keys()].find(id => id !== activeMailView?.messageId)!;
    const evicted = liveMail.get(id)!;
    const source = mailLocator(evicted);
    recentSources.delete(id);
    recentSources.set(id, source);
    if (recentSources.size > 2048) recentSources.delete(recentSources.keys().next().value!);
    liveMail.delete(id); bodyCache.delete(id);
  }
  return result;
}
async function searchWorkspaceMail(request: import('../../../shared/mail').MailSearchRequest, context: OperationContext): Promise<import('../../../shared/mail').MailSearchResults> {
  const args = mailCapabilitySchemas['mail.search'].parse(request);
  ensureMailAccountsAvailable();
  const limit = context.origin === 'agent' ? Math.min(args.limit ?? 20, 20) : args.limit ?? 50;
  const result = await queryHost.search({
    accountId: args.accountId, ...(args.folder ? { folders: [args.folder] } : { allFolders: true }),
    filter: { text: args.query }, sort: 'received_desc', limit, cursor: args.cursor
  }, context);
  const searchResults = {
    query: args.query, messages: result.messages, total: result.count,
    countExact: result.countExact, complete: result.complete, offset: result.offset,
    hasMore: result.hasMore, nextCursor: result.nextCursor, scope: result.scope,
    foldersSearched: result.scopeDetails.foldersQueried, foldersRemaining: result.scopeDetails.foldersRemaining,
    warnings: result.warnings
  };
  if (context.origin === 'ui') {
    await presentQuery(result, result.request!);
    panels.get('mail')?.webContents.send('mail:search-results', searchResults);
  }
  return searchResults;
}

async function loadMailMessages(accountId: unknown, folder: unknown, cursor: unknown, context: OperationContext) {
  if (typeof folder !== 'string') throw new Error('Ungültiger Mail-Ordner.');
  const snapshot = accountSnapshot(accountId);
  const page = await fetchImapMessages(snapshot.account, folder, cursor);
  context.signal.throwIfAborted();
  return { messages: cacheMailMessages(snapshot, folder, page.messages, page.uidValidity), total: page.total, hasMore: page.hasMore, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) };
}

function rememberMailResults(messages: readonly ImapMessage[], context: OperationContext): void {
  const ids = messages.map(message => message.id);
  if (context.origin === 'agent' && context.sessionId) {
    recentMailSearches.delete(context.sessionId); recentMailSearches.set(context.sessionId, ids);
    while (recentMailSearches.size > 100) recentMailSearches.delete(recentMailSearches.keys().next().value!);
  }
}

async function listWorkspaceMail(args: MailCapabilityArgs<'mail.list_messages'>, context: OperationContext) {
  ensureMailAccountsAvailable();
  const accounts = getMailAccounts();
  if (!accounts.length) throw new Error('Bitte zuerst ein Mailkonto einrichten.');
  const snapshot = accountSnapshot(args.accountId ?? activeMailView?.accountId ?? accounts[0].id);
  const limit = args.limit ?? 10;
  context.signal.throwIfAborted();
  context.signal.throwIfAborted(); assertCurrent(snapshot);
  const folders = await loadMailFolders(snapshot.account.id);
  context.signal.throwIfAborted(); assertCurrent(snapshot);
  const target = args.folder ? folders.find(item => item.path === args.folder && item.selectable) : folders.find(item => item.selectable && (item.specialUse?.toLowerCase() === '\\inbox' || item.path.toLowerCase() === 'inbox'));
  if (!target) throw new Error(args.folder ? 'Der angegebene Mailordner wurde nicht gefunden.' : 'Für dieses Konto wurde kein Posteingang gefunden. Bitte einen Ordner aus mail.list_folders angeben.');
  const page = await fetchImapMessages(snapshot.account, target.path, args.cursor, limit);
  context.signal.throwIfAborted(); assertCurrent(snapshot);
  const messages = cacheMailMessages(snapshot, target.path, page.messages, page.uidValidity);
  rememberMailResults(messages, context);
  return {
    accountId: snapshot.account.id, accountName: snapshot.account.name.slice(0, 80), folder: target.path,
    scope: `${snapshot.account.name} · ${target.name || target.path} · ohne Suchfilter`,
    order: 'server_uid_desc', orderDescription: 'Neueste Server-UID zuerst (Reihenfolge der Aufnahme in diesen Ordner). date ist das Absenderdatum, receivedAt die Serverzeit; keine globale Datumsrangliste aller Konten oder Ordner.',
    returnedCount: messages.length, requestedLimit: limit, total: page.total, totalScope: args.cursor ? 'before_cursor' : 'folder', hasMore: page.hasMore,
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    resultReferences: resultReferences(messages),
    messages: messages.map(({ id, from, to, subject, date, receivedAt, read, flagged, canRestore, attachments }) => ({ id, from: from.slice(0, 240), to: to.slice(0, 240), subject: subject.slice(0, 240), date, receivedAt, read, flagged, canRestore, attachmentCount: attachments.length }))
  };
}

function compactPreview(text: string): string {
  return [...text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 200).join('');
}
function loadMailPreviews(rawIds: unknown, context: OperationContext): Promise<MailPreview[]> {
  const { emailIds } = mailCapabilitySchemas['mail.previews'].parse({ emailIds: rawIds });
  if (pendingPreviewRequests >= 4) return Promise.reject(new Error('Die Mailvorschau wird bereits geladen. Bitte kurz warten.'));
  pendingPreviewRequests++;
  const work = previewQueue.then(async () => {
    context.signal.throwIfAborted();
    // Validate every target before starting any read, including cache hits.
    const ids = [...new Set(await Promise.all(emailIds.map(id => resolveMailId(id, context))))];
    const groups = new Map<string, { snapshot: AccountSnapshot; folder: string; validity: string; ids: string[] }>();
    for (const id of ids) {
      const entry = await ensureMailCached(id, context);
      if (entry.message.preview !== undefined) continue;
      const body = bodyCache.peek(id);
      if (body) { entry.message = { ...entry.message, preview: compactPreview(body.bodyText) }; continue; }
      const key = JSON.stringify([entry.accountId, entry.folder, entry.message.uidValidity]);
      const group = groups.get(key) ?? { snapshot: accountSnapshot(entry.accountId), folder: entry.folder, validity: entry.message.uidValidity, ids: [] };
      group.ids.push(id); groups.set(key, group);
    }
    for (const group of groups.values()) {
      context.signal.throwIfAborted(); assertCurrent(group.snapshot);
      const entries = group.ids.map(id => cachedMail(id));
      const values = await fetchImapMessagePreviews(group.snapshot.account, group.folder, group.validity, entries.map(entry => entry.message.uid), context.signal);
      context.signal.throwIfAborted(); assertCurrent(group.snapshot);
      const previews = new Map(values.map(value => [value.uid, compactPreview(value.preview)]));
      for (const entry of entries) {
        const current = cachedMail(entry.message.id);
        if (current.accountId !== entry.accountId || current.folder !== group.folder || current.message.uidValidity !== group.validity) throw new Error('Die Mailübersicht wurde geändert. Bitte aktualisieren.');
        // Merge only the preview so a simultaneous body/read-state change survives.
        const body = bodyCache.peek(current.message.id);
        current.message = { ...current.message, preview: body ? compactPreview(body.bodyText) : previews.get(current.message.uid) ?? '' };
      }
    }
    return ids.map(id => ({ emailId: id, preview: cachedMail(id).message.preview ?? '' }));
  });
  previewQueue = work.catch(() => {});
  return work.finally(() => { pendingPreviewRequests--; });
}
function connectionHash(account: MailAccountConfig): string { return createHash('sha256').update(imapConnectionIdentity(account)).digest('hex'); }
function identifySource(source: MailSourceLocator) {
  const account = mailAccount(source.accountId);
  if (connectionHash(account) !== source.connectionHash) throw new Error(host.getLocale() === 'de'
    ? 'Die Mailreferenz gehört zu einer anderen Kontoverbindung.' : 'This message belongs to a different account connection.');
  return mailResourceId(account, source.folder, source);
}
async function ensureMailCached(originalId: string, context: OperationContext, savedSource?: MailSourceLocator): Promise<LiveMail> {
  context.signal.throwIfAborted();
  const id = await moves.resolve(originalId);
  if (savedSource && identifySource(savedSource) !== originalId) throw new Error('Invalid original mail location.');
  // A saved link must still name the same account, UID validity and UID. Only
  // a confirmed OVD move can substitute the exact destination for that link.
  if (!savedSource && !moves.isPending(id) && liveMail.has(id)) return cachedMail(id);
  const saved = id === originalId ? savedSource : undefined;
  const source = mailSourceLocatorSchema.safeParse(saved ?? recentSources.get(id) ??
    await moves.location(id) ?? savedEmailReference(id, context.sessionId)?.source);
  if (!source.success) throw new Error(host.getLocale() === 'de'
    ? 'Bitte die Mail erneut im Postfach auswählen.' : 'Select this message in the mailbox again.');
  const locator = source.data;
  if (identifySource(locator) !== id) throw new Error('Invalid mail location.');
  const snapshot = accountSnapshot(locator.accountId);
  const message = await fetchImapMessageMetadata(snapshot.account, locator.folder, locator.uidValidity, locator.uid, context.signal);
  context.signal.throwIfAborted(); assertCurrent(snapshot);
  cacheMailMessages(snapshot, locator.folder, [message], locator.uidValidity);
  return cachedMail(id);
}
async function readMailText(id: string, input: unknown, context: OperationContext) {
  const request = mailTextPageRequestSchema.parse(input ?? {});
  const entry = await ensureMailCached(id, context);
  const page = await fetchImapMessageTextPage(mailAccount(entry.accountId), entry.folder, entry.message.uidValidity, entry.message.uid, request, context.signal);
  context.signal.throwIfAborted(); assertCachedCurrent(entry);
  return page;
}
async function loadMailMessage(messageId: unknown, context: OperationContext) {
    if (typeof messageId !== 'string' || messageId.length > 128) throw new Error('Ungültige Mailreferenz.');
    const entry = await ensureMailCached(messageId, context);
    const cached = bodyCache.get(entry.message.id);
    if (cached) return { ...entry.message, ...cached };
    const generation = bodyCache.generation;
    const body = await fetchImapMessageBody(mailAccount(entry.accountId), entry.folder, entry.message.uidValidity, entry.message.uid, context.signal);
    context.signal.throwIfAborted(); assertCachedCurrent(entry);
    const current = cachedMail(entry.message.id);
    current.message = { ...current.message, preview: compactPreview(body.bodyText), truncated: body.truncated };
    current.htmlAvailable = !!body.bodyHtml?.trim(); current.htmlTruncated = body.htmlTruncated;
    // A close/disable must not be undone by an already running read. Its
    // consumer still receives the result, without repopulating the cache.
    if (bodyCache.generation === generation) bodyCache.set(entry.message.id, body);
    panels.get('mail')?.webContents.send('mail:message-changed', current.message);
    return { ...current.message, ...body };
}
function mailDisplayResult(emailId: string): MailDisplayResult {
  const entry = cachedMail(emailId), message = entry.message;
  const display = message.display ?? { ...defaultMailDisplay };
  const htmlAvailable = entry.htmlAvailable === true;
  const effectiveFormat = display.format === 'text' || !htmlAvailable ? 'text' : 'html';
  return { emailId, display, effectiveFormat, htmlAvailable, htmlTruncated: entry.htmlTruncated === true,
    ...(!htmlAvailable && display.format === 'html' ? { message: readerText[host.getLocale()].noHtml } : {}) };
}
async function markReaderAction(entry: LiveMail, context: OperationContext): Promise<void> {
  await context.validateOperation?.(); context.signal.throwIfAborted(); assertCachedCurrent(entry);
  await context.beforeDispatch?.();
  await context.validateOperation?.(); context.signal.throwIfAborted(); assertCachedCurrent(entry);
}
async function setMailDisplay(emailId: string, input: MailDisplayPatch, context: OperationContext): Promise<MailDisplayResult> {
  const patch = mailDisplayPatchSchema.parse(input);
  await loadMailMessage(emailId, context);
  const entry = cachedMail(emailId);
  const previous = entry.message.display ?? { ...defaultMailDisplay };
  const copy = readerText[host.getLocale()];
  if (patch.remoteImages && !entry.htmlAvailable) {
    if (!patch.format) {
      if (context.origin === 'agent') await openRealMail(emailId, context);
      return { ...mailDisplayResult(emailId), message: copy.noHtml };
    }
    delete patch.remoteImages;
  }
  if (patch.remoteImages === true && !previous.remoteImages && context.origin === 'agent') {
    const subject = entry.message.subject.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 180);
    const allowed = await confirmCapability(context, copy.loadImages, [subject, copy.imagePrivacy].filter(Boolean).join('\n\n'));
    context.signal.throwIfAborted(); assertCachedCurrent(entry);
    if (!allowed) return { ...mailDisplayResult(emailId), outcome: 'cancelled', cancelled: true, message: copy.declined };
  }
  await markReaderAction(entry, context);
  // A folder refresh can replace the metadata object while the confirmation is open.
  const current = cachedMail(emailId);
  current.message = { ...current.message, display: { ...(current.message.display ?? defaultMailDisplay), ...patch } };
  panels.get('mail')?.webContents.send('mail:message-changed', current.message);
  if (context.origin === 'agent') await openRealMail(emailId, context);
  const result = mailDisplayResult(emailId);
  return input.remoteImages && !result.htmlAvailable ? { ...result, message: copy.noHtml } : result;
}
async function openMailLink(emailId: string, rawUrl: unknown): Promise<void> {
  if (activeMailView?.messageId !== emailId) throw new Error(readerText[host.getLocale()].selectionChanged);
  cachedMail(emailId);
  await handOffMailLink(rawUrl);
}
async function handOffMailLink(rawUrl: unknown): Promise<void> {
  const url = getExternalChatUrl(rawUrl);
  if (!url) throw new Error(readerText[host.getLocale()].invalidLink);
  await shell.openExternal(url);
}
async function listMailLinks(emailId: string, offset: number, limit: number, context: OperationContext) {
  const message = await loadMailMessage(emailId, context);
  const all = mailReaderLinks(emailId, message.bodyHtml ?? '');
  const links = all.slice(offset, offset + limit).map(({ linkId, label, destination }) => ({ linkId, label, destination }));
  const next = offset + links.length;
  return { emailId, untrusted: true, links, totalInPreview: all.length, htmlTruncated: !!message.htmlTruncated, ...(next < all.length ? { nextOffset: next } : {}) };
}
async function openSourceLink(emailId: string, linkId: string, context: OperationContext) {
  const copy = readerText[host.getLocale()];
  const message = await loadMailMessage(emailId, context);
  const link = mailReaderLinks(emailId, message.bodyHtml ?? '').find(item => item.linkId === linkId);
  if (!link) throw new Error(copy.missingLink);
  const entry = cachedMail(emailId);
  const allowed = await confirmCapability(context, copy.confirmLink, link.url);
  context.signal.throwIfAborted();
  if (!allowed) return { emailId, linkId, opened: false, cancelled: true, outcome: 'cancelled', message: copy.linkDeclined };
  // The ID binds this exact URL to the immutable UID/UIDVALIDITY and account identity of the message.
  await markReaderAction(entry, context);
  await handOffMailLink(link.url);
  return { emailId, linkId, opened: true };
}
async function changeMailRead(messageId: unknown, read: unknown, context: OperationContext) {

    if (typeof read !== 'boolean') throw new Error('Ungültiger Nachrichtenstatus.');
    const entry = cachedMail(messageId);
    await context.validateOperation?.(); context.signal.throwIfAborted(); assertCachedCurrent(entry);
    await setImapMessageRead(mailAccount(entry.accountId), entry.folder, entry.message.uidValidity, entry.message.uid, read);
    context.signal.throwIfAborted(); assertCachedCurrent(entry);
    entry.message = { ...entry.message, read };
    panels.get('mail')?.webContents.send('mail:message-changed', entry.message, 'read');
}
async function resolveMailId(raw: string | undefined, context: OperationContext): Promise<string> {
  const refs = [...(context.referenceIds ?? [])];
  const id = raw ?? context.primaryEmailId ?? activeMailView?.messageId ?? (refs.length === 1 ? refs[0] : undefined);
  if (!id && refs.length > 1) throw new Error('Mehrere Mailreferenzen sind verfügbar. Bitte eine konkrete Mail-ID aus dem aktuellen Kontext auswählen.');
  if (!id) throw new Error('Bitte eine Mail referenzieren oder im Mailfenster auswählen.');
  if (moves.has(id)) return moves.resolve(id);
  if (!liveMail.has(id) && !recentSources.has(id) && !savedEmailReference(id, context.sessionId)) throw new Error('Die Mail ist nicht mehr verfügbar. Bitte erneut im Mailfenster laden.');
  return id;
}
function referenceFor(id: string, context: OperationContext): EmailReference {
  const live = liveMail.get(id);
  const reference = live ? boundedEmailReference(externalMail(live), live.message.truncated) : savedEmailReference(id, context.sessionId);
  if (!reference) throw new Error('Mailreferenz nicht gefunden.');
  return reference;
}
async function prepareMailNavigation(id: string, context: OperationContext, savedSource?: MailSourceLocator) {
  const entry = await ensureMailCached(id, context, savedSource);
  context.signal.throwIfAborted();
  await dispatchAction({ type: 'open_window', kind: 'mail' });
  context.signal.throwIfAborted();
  assertCachedCurrent(entry);
  return { entry, target: { accountId: entry.accountId, folder: entry.folder, messageId: entry.message.id } };
}
async function openRealMail(id: string, context: OperationContext = { origin: 'ui', signal: new AbortController().signal }): Promise<{ openRequested: true; emailId: string }> {
  const { target } = await prepareMailNavigation(id, context);
  resultNavigation?.abort();
  panels.get('mail')?.webContents.send('mail:show-real', target);
  return { openRequested: true, emailId: target.messageId };
}
async function openResultReference(reference: { id: string; locator?: unknown }, context: CapabilityContext) {
  const unavailable = () => new Error(host.getLocale() === 'de' ? 'Die Auswahl dieser Mail konnte nicht bestätigt werden.' : 'The message selection could not be confirmed.');
  const source = mailSourceLocatorSchema.safeParse(reference.locator);
  if (!source.success) throw unavailable();
  resultNavigation?.abort();
  const controller = new AbortController();
  resultNavigation = controller;
  const signal = AbortSignal.any([context.signal, controller.signal, AbortSignal.timeout(65_000)]);
  const cancel = () => controller.abort();
  const requester = context.owner;
  if (requester?.isDestroyed()) cancel();
  requester?.once('closed', cancel);
  try {
    const { entry, target } = await prepareMailNavigation(reference.id, { ...context, signal }, source.data);
    const win = panels.get('mail');
    if (!win || win.isDestroyed() || win.webContents.isCrashed()) throw unavailable();
    const owner = win.webContents, requestId = randomUUID();
    win.once('closed', cancel);
    owner.once('render-process-gone', cancel);
    try {
      const acknowledged = once(selectionReports, requestId, { signal });
      try { owner.send('mail:show-real', { ...target, requestId }); }
      catch { cancel(); }
      const [view] = await acknowledged as [MailViewContext];
      signal.throwIfAborted();
      if (win.isDestroyed() || owner.isCrashed() || view.messageId !== target.messageId || view.accountId !== target.accountId || view.folder !== target.folder) throw unavailable();
      assertCachedCurrent(entry);
    } finally {
      win.off('closed', cancel);
      owner.off('render-process-gone', cancel);
    }
  } finally {
    requester?.off('closed', cancel);
    if (resultNavigation === controller) resultNavigation = undefined;
  }
}
async function loadMailFolders(accountId: unknown) {
  const snapshot = accountSnapshot(accountId);
  const folders = await listImapFolders(snapshot.account);
  assertCurrent(snapshot);
  knownMailFolders.set(snapshot.account.id, new Set(folders.filter(item => item.selectable).map(item => item.path)));
  return folders;
}
function activeDraftId(id?: string): string {
  const chosen = id ?? getState().activeDraftId;
  if (!chosen || !getState().drafts.some(item => item.id === chosen)) throw new Error('Bitte zuerst einen Entwurf erstellen oder auswählen.');
  return chosen;
}
async function openDraft(id?: string) {
  const draftId = activeDraftId(id);
  commit({ ...getState(), activeDraftId: draftId });
  await openPanel('draft');
  return { draftId, opened: true };
}
async function createWorkspaceDraft(args: MailCapabilityArgs<'drafts.create'>, context: OperationContext) {
  preparingDrafts++;
  try { return await prepareWorkspaceDraft(args, context); }
  finally { preparingDrafts--; }
}
async function prepareWorkspaceDraft(args: MailCapabilityArgs<'drafts.create'>, context: OperationContext) {
  const mode = args.mode ?? 'new';
  const locale = host.getLocale();
  const usesSource = !!args.sourceEmailId || !!args.recipientFromSource || mode !== 'new';
  const sourceId = usesSource ? await resolveMailId(args.sourceEmailId, context) : undefined;
  const entry = sourceId && mode !== 'new' ? await ensureMailCached(sourceId, context) : undefined;
  const source = entry ? await loadMailMessage(entry.message.id, context) : sourceId ? referenceFor(sourceId, context) : undefined;
  if (mode === 'forward' && source?.truncated) {
    source.bodyText = await fullForwardText(cursor => readMailText(source.id, { cursor, limit: 6000 }, context), locale);
  }
  const accounts = getMailAccounts();
  const candidate = args.accountId ?? entry?.accountId ?? source?.accountId ?? activeMailView?.accountId ?? (accounts.length === 1 ? accounts[0].id : undefined);
  const sender = candidate ? accountSnapshot(candidate) : undefined;
  const draft = composeDraft(args, source, {
    locale, accountId: sender?.account.id, signature: sender ? mailPreferences(sender.account).signature : '',
    ownAddresses: accounts.map(item => item.email)
  });
  if (mode === 'forward' && entry && args.includeAttachments !== false) {
    draft.attachments = await copyForwardAttachments(draftFiles, entry.message,
      part => downloadAttachment(entry, part, context), context.signal, locale);
  }
  try {
    await context.validateOperation?.();
    context.signal.throwIfAborted();
    if (entry) assertCachedCurrent(entry);
    if (sender) assertCurrent(sender);
    await context.beforeDispatch?.();
    context.signal.throwIfAborted();
    if (entry) assertCachedCurrent(entry);
    if (sender) assertCurrent(sender);
  } catch (error) {
    await discardForwardAttachments(draft.attachments);
    throw error;
  }
  commit({ ...applyUiAction(getState(), { type: 'open_window', kind: 'draft' }).state, drafts: [...getState().drafts, draft], activeDraftId: draft.id });
  let persistenceError: string | undefined;
  try { await draftPersistence.save(draft.id); }
  catch { persistenceError = locale === 'de' ? 'Der Entwurf ist im Editor erhalten, konnte aber noch nicht lokal gespeichert werden. Bitte die Speicherung erneut versuchen.' : 'The draft is still in the editor. Retry saving it locally.'; }
  let opened = true;
  try { await openPanel('draft'); } catch { opened = false; }
  return { draftId: draft.id, accountId: draft.accountId, mode, to: draft.to, cc: draft.cc, subject: draft.subject,
    attachmentCount: draft.attachments.length, opened, created: true, sent: false,
    saveState: draftPersistence.getStatus(draft.id), ...(persistenceError ? { outcome: 'failed' as const, error: persistenceError } : { saved: true }) };
}
async function snapshotLiveReference(id: string, signal: AbortSignal, source?: MailSourceLocator): Promise<EmailReference | undefined> {
  if (!source && !liveMail.has(id) && !recentSources.has(id) && !moves.has(id)) return undefined;
  const live = await ensureMailCached(id, { origin: 'ui', signal }, source);
  const message = await loadMailMessage(live.message.id, { origin: 'ui', signal });
  return boundedEmailReference(externalMail({ ...live, message }), message.truncated);
}
async function initialize(): Promise<void> {
  await moves.initialize();
  await pruneForwardAttachments(draftFiles, getState().drafts);
  try { await initializeMailAccounts(); }
  catch { mailAccountsUnavailable = true; dialog.showErrorBox('Mailkonten', 'Die gespeicherten Mailkonten konnten nicht geladen werden. Die Kontodatei wurde nicht verändert.'); }
  try { await initializeSmtpSettings(); }
  catch { smtpSettingsUnavailable = true; dialog.showErrorBox('SMTP-Einstellungen', 'Die gespeicherten SMTP-Einstellungen konnten nicht geladen werden. Die Datei wurde nicht verändert.'); }
  let state = getState();
  if ((state.mailLayoutRevision ?? 0) < 2) state = { ...state, mailLayoutRevision: 2, windows: state.windows.map(win => win.kind === 'mail' ? { ...win, width: Math.max(win.width, 1070), height: Math.max(win.height, 720) } : win) };
  state = { ...state, drafts: state.drafts.map(draft => draft.deliveryStatus === 'sending' ? { ...draft, deliveryStatus: 'uncertain', deliveryError: 'Der Versandstatus ist nach einem Neustart unklar. Bitte vor einem erneuten Versand prüfen.' } : draft) };
  state = { ...state, drafts: state.drafts.map(draft => draft.sentCopy?.status === 'filing' ? { ...draft, sentCopy: { ...draft.sentCopy, status: draft.sentCopy.appendAttempted ? 'uncertain' as const : 'pending' as const, error: 'Die Ablage wurde unterbrochen. Bitte den Gesendet-Status prüfen; die Nachricht nicht erneut senden.' } } : draft) };
  commit(state);
  draftPersistence.onStateChanged();
}
function registerCapabilities(workspaceCapabilities: WorkspaceCapabilityRegistry): void {
  const querySummary = (result: Extract<Awaited<ReturnType<typeof queryHost.count>>, { count: number }>) => ({
    count: result.count, countExact: result.countExact, complete: result.complete,
    scope: result.scope.slice(0, 1200), observedAt: result.observedAt,
    filter: result.filter, resolvedRange: result.resolvedRange, scannedCount: result.scannedCount, candidateCount: result.candidateCount,
    warnings: result.warnings?.slice(0, 5).map(value => value.slice(0, 160)),
    scopeDetails: { ...result.scopeDetails, accounts: result.scopeDetails.accounts.map(({ id, name }) => ({ id, name: name.slice(0, 80) })) }
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.count'], async (args, context) => {
    const result = await queryHost.count(args, context as OperationContext);
    return querySummary(result);
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.query'], async (args, context) => {
    const result = await queryHost.query(args, context as OperationContext);
    return { ...querySummary(result), offset: result.offset, hasMore: result.hasMore, nextCursor: result.nextCursor, resultReferences: resultReferences(result.messages), messages: result.messages.map(({ id, from, to, subject, date, receivedAt, accountId, accountName, folder, read, flagged, canRestore, attachments }) => ({ id, from: from.slice(0, 160), to: to.slice(0, 160), subject: subject.slice(0, 200), date, receivedAt, accountId, accountName: accountName?.slice(0, 80), folder: folder?.slice(0, 120), ...(folder && folder.length > 120 ? { folderTruncated: true } : {}), read, flagged, canRestore, attachmentCount: attachments.length })) };
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.list'], args => listDraftContent(getState().drafts, args, getState().activeDraftId, id => draftPersistence.getStatus(id)));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.create'], (args, context) => createWorkspaceDraft(args, context as OperationContext), { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.get'], async ({ draftId, ...page }) => {
    const draft = getState().drafts.find(item => item.id === activeDraftId(draftId))!;
    const content = readDraftContent(draft, page, draftPersistence.getStatus(draft.id));
    const attachmentIssues = await draftAttachmentIssues(draft);
    return attachmentIssues.length ? { ...content, attachmentIssues } : content;
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.open'], ({ draftId }) => openDraft(draftId));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.update'], async ({ draftId, patch }) => { const id = activeDraftId(draftId); await dispatchAction({ type: 'update_draft', draftId: id, patch }); return { draftId: id, updated: true, saved: true, saveState: draftPersistence.getStatus(id) }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.save'], async ({ draftId }) => {
    const id = activeDraftId(draftId); await draftPersistence.save(id); return { ...draftPersistence.getStatus(id), saved: true, sent: false };
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.save_status'], ({ draftId }) => draftPersistence.getStatus(activeDraftId(draftId)));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.file_sent'], ({ draftId, folder }, context) => fileSentDraft(activeDraftId(draftId), folder, context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.sent_status'], ({ draftId }) => { const draft = getState().drafts.find(item => item.id === activeDraftId(draftId))!; return { draftId: draft.id, deliveryStatus: draft.deliveryStatus ?? 'draft', sentCopy: draft.sentCopy }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['drafts.send'], ({ draftId }, context) => sendDraft(draftId ?? getState().activeDraftId, context), { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.search'], async (args, context) => {
    const result = await searchWorkspaceMail(args, context as OperationContext);
    const matches = result.messages.slice(0, 20);
    return { resultReferences: resultReferences(matches), matches: matches.map(({ id, from, to, subject, date, accountId, accountName, folder, read, flagged, canRestore, attachments }) => ({ id, from: from.slice(0, 240), to: to.slice(0, 240), subject: subject.slice(0, 240), date, accountId, accountName: accountName?.slice(0, 80), folder: folder?.slice(0, 120), read, flagged, canRestore, attachmentCount: attachments.length, attachments: attachments.slice(0, 3).map(({ name, size }) => ({ name: name.slice(0, 80), size })) })), scope: result.scope, total: result.total, offset: result.offset, countExact: result.countExact, complete: result.complete, nextCursor: result.nextCursor, hasMore: result.hasMore, foldersSearched: result.foldersSearched, foldersRemaining: result.foldersRemaining, warnings: result.warnings, displayedResults: result.messages.length, searchViewRequested: true };
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.accounts'], () => { ensureMailAccountsAvailable(); return getMailAccounts().map(({ signature, ...account }) => ({ ...account, signatureConfigured: !!signature })); });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.list_folders'], ({ accountId }) => loadMailFolders(accountId));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.list_messages'], (args, context) => listWorkspaceMail(args, context as OperationContext));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.open_folder'], async ({ accountId, folder, refresh }) => { const snapshot = accountSnapshot(accountId); const folders = await loadMailFolders(accountId); if (!folders.some(item => item.path === folder && item.selectable)) throw new Error('Mailordner nicht gefunden.'); await dispatchAction({ type: 'open_window', kind: 'mail' }); assertCurrent(snapshot); panels.get('mail')?.webContents.send('mail:show-real', { accountId, folder, refresh }); return { accountId, folder, openRequested: true }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.filter'], async args => {
    await dispatchAction({ type: 'open_window', kind: 'mail' });
    panels.get('mail')?.webContents.send('mail:filter', args);
    return { viewUpdateRequested: true, ...args };
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.read'], async ({ emailId, cursor, limit, show }, rawContext) => {
    const context = rawContext as OperationContext, id = await resolveMailId(emailId, context);
    const { text, ...page } = await readMailText(id, { cursor, limit }, context);
    const mail = cachedMail(id).message;
    // Keep the cursor reachable through the host's result envelope, even with
    // unusually large headers. Full reply addressing stays in the source service.
    const metadata = { id, read: mail.read, flagged: mail.flagged, canRestore: mail.canRestore, accountId: mail.accountId, accountName: mail.accountName?.slice(0, 80), from: mail.from.slice(0, 240), to: mail.to.slice(0, 240), subject: mail.subject.slice(0, 500), date: mail.date.slice(0, 100), attachmentCount: mail.attachments.length, attachments: attachmentMetadata(mail, 3), metadataTruncated: mail.from.length > 240 || mail.to.length > 240 || mail.subject.length > 500 || mail.attachments.length > 3 || mail.attachments.some(item => item.name.length > 120) };
    if (show) { await openRealMail(id, context); context.signal.throwIfAborted(); panels.get('mail')?.webContents.send('mail:text:show', { emailId: id, cursor, limit }); }
    return { untrusted: true, ...page, resultReferences: resultReferences([mail]), email: { ...metadata, bodyText: text, truncated: !page.complete || page.offset > 0 } };
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.list_attachments'], async ({ emailId }, context) => listAttachments(await resolveMailId(emailId, context), context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.previews'], async ({ emailIds }, context) => ({ untrusted: true, complete: false, previews: await loadMailPreviews(emailIds, context), message: 'Kurze Vorschauen, keine vollständigen Mailtexte. Zum gezielten Lesen mail.read verwenden.' }));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.set_display'], async ({ emailId, display }, context) => setMailDisplay(await resolveMailId(emailId, context as OperationContext), display, context), { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.display_status'], async ({ emailId }, context) => {
    const id = await resolveMailId(emailId, context as OperationContext); await loadMailMessage(id, context); return mailDisplayResult(id);
  });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.list_links'], async ({ emailId, offset = 0, limit = 6 }, context) => listMailLinks(await resolveMailId(emailId, context), offset, limit, context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.open_link'], async ({ emailId, linkId }, context) => openSourceLink(await resolveMailId(emailId, context), linkId, context), { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.open'], async ({ emailId }, context) => openRealMail(await resolveMailId(emailId, context as OperationContext), context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.organize'], (request, context) =>
    organizer.run(request, context), { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.set_read'], async ({ emailId, read }, context) => { const id = await resolveMailId(emailId, context as OperationContext); await changeMailRead(id, read, context); return { emailId: id, read }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['mail.download_attachment'], async ({ emailId, index }, context) => saveMailAttachment(await resolveMailId(emailId, context as OperationContext), index, context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['files.attach'], async ({ draftId, path: requested, replaceIndex }, context) => {
    const resolved = await fs.realpath(requested); const root = await fs.realpath(app.getPath('documents')); const relative = path.relative(root, resolved);
    if ((relative.startsWith('..') || path.isAbsolute(relative)) && !selectedLocalFiles.has(resolved) && !host.isKnownLocalFile?.(resolved)) throw new Error('Bitte die Datei im Dateimanager anzeigen oder auswählen.');
    const stat = await fs.stat(resolved); if (!stat.isFile()) throw new Error('Bitte eine Datei auswählen.');
    const id = activeDraftId(draftId);
    const draft = getState().drafts.find(item => item.id === id)!;
    const old = replaceIndex === undefined ? undefined : draft.attachments[replaceIndex];
    if (replaceIndex !== undefined && !old) throw new Error(host.getLocale() === 'de' ? 'Anhang nicht gefunden.' : 'Attachment not found.');
    const file = { path: resolved, name: path.basename(resolved), size: stat.size };
    const replace = replaceIndex !== undefined && old ? { index: replaceIndex, expectedPath: old.path } : undefined;
    const action = { type: 'attach_file' as const, draftId: id, file, replace };
    validateAction(action);
    await context.validateOperation?.();
    context.signal.throwIfAborted();
    await context.beforeDispatch?.();
    context.signal.throwIfAborted();
    await dispatchAction(action);
    return { draftId: id, attached: file.name, size: stat.size, replacedIndex: replaceIndex };
  }, { deferDispatch: true });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['files.remove_attachment'], async ({ draftId, index }) => { const id = activeDraftId(draftId); await dispatchAction({ type: 'remove_attachment', draftId: id, index }); return { draftId: id, removed: index }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['accounts.test'], async ({ accountId }) => { const snapshot = accountSnapshot(accountId); await testImapConnection(snapshot.account); assertCurrent(snapshot); return { connected: true }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['accounts.save'], ({ accountId, ...values }) => { if (accountId) mailAccount(accountId); return prepareSettings({ category: 'mail', kind: 'account', targetId: accountId, values }); });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['accounts.preferences'], ({ accountId, ...values }) => { mailAccount(accountId); return prepareSettings({ category: 'mail', kind: 'mail-preferences', targetId: accountId, values }); });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['accounts.preferences_get'], ({ accountId }) => ({ accountId, ...mailPreferences(mailAccount(accountId)) }));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['accounts.remove'], ({ accountId }, context) => deleteMailAccount(accountId, context));
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['smtp.list'], readSmtpSettings);
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['smtp.test'], async ({ accountId }) => { const saved = getSmtpSettings(accountId); if (!saved) throw new Error('SMTP bitte zuerst im Einstellungsformular einrichten.'); await withSmtpOperation(saved, effective => testSmtpConnection(effective)); return { connected: true, sent: false }; });
  workspaceCapabilities.registerDefinition(mailCapabilityDefinitions['smtp.save'], ({ accountId, ...values }) => { mailAccount(accountId); return prepareSettings({ category: 'mail', kind: 'smtp', targetId: accountId, values }); });
}
function registerIpc(): void {
  ipcMain.on('mail:view-context', (event, input: unknown, requestId: unknown) => {
    const win = panels.get('mail');
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (input === null) { activeMailView = null; bodyCache.pin(); return; }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return;
    const value = input as Record<string, unknown>;
    if (typeof value.accountId !== 'string' || typeof value.folder !== 'string' || !getMailAccounts().some(account => account.id === value.accountId)) return;
    if (!knownMailFolders.get(value.accountId)?.has(value.folder)) return;
    const entry = typeof value.messageId === 'string' ? liveMail.get(value.messageId) : undefined;
    activeMailView = { accountId: value.accountId, folder: value.folder, ...(entry && entry.accountId === value.accountId && entry.folder === value.folder ? { messageId: entry.message.id } : {}) };
    bodyCache.pin(activeMailView.messageId);
    if (activeMailView.messageId && typeof requestId === 'string' && /^[a-f0-9-]{36}$/.test(requestId)) selectionReports.emit(requestId, activeMailView);
  });

  ipcMain.on('mail:settings:status', (event, status: unknown) => {
    const settings = panels.get('settings');
    if (!settings || settings.isDestroyed() || event.sender !== settings.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (status === 'clean' || status === 'dirty' || status === 'busy') mailSettingsStatus = status;
  });
  ipcMain.handle('smtp:settings:list', (event) => { verifyPanel(event, ['settings', 'draft']); return readSmtpSettings(); });
  ipcMain.handle('smtp:settings:test', (event, input: unknown) => { verifyPanel(event, ['settings']); return checkSmtpSettings(input); });
  ipcMain.handle('smtp:settings:save', (event, input: unknown) => { verifyPanel(event, ['settings']); return saveSmtpSettings(input); });
  ipcMain.handle('mail:draft:save-state', (event, draftId: unknown) => {
    verifyPanel(event, ['draft']); const args = mailCapabilitySchemas['drafts.save_status'].parse({ draftId }); return draftPersistence.getStatus(activeDraftId(args.draftId));
  });
  ipcMain.handle('mail:draft:save', async (event, draftId: unknown) => {
    verifyPanel(event, ['draft']); const args = mailCapabilitySchemas['drafts.save'].parse({ draftId }); const id = activeDraftId(args.draftId);
    try { await draftPersistence.save(id); } catch { /* The status contains the actionable error; retain editor content. */ }
    return draftPersistence.getStatus(id);
  });
  ipcMain.handle('mail:draft:file-sent', (event, draftId: unknown, folder: unknown) => { verifyPanel(event, ['draft']); const args = mailCapabilitySchemas['drafts.file_sent'].parse({ draftId, folder }); return fileSentDraft(activeDraftId(args.draftId), args.folder, uiOperationContext(event)); });
  ipcMain.handle('smtp:draft:send', (event, draftId: unknown) => { verifyPanel(event, ['draft']); return sendDraft(draftId, uiOperationContext(event)); });
  ipcMain.handle('mail:accounts:list', event => { verifyPanel(event, ['settings', 'mail', 'draft']); ensureMailAccountsAvailable(); return getMailAccounts(); });
  ipcMain.handle('mail:accounts:test', (event, input: unknown) => { verifyPanel(event, ['settings']); return checkMailAccount(input, uiOperationContext(event)); });
  ipcMain.handle('mail:accounts:save', (event, input: unknown) => { verifyPanel(event, ['settings']); return saveMailAccount(input, uiOperationContext(event)); });
  ipcMain.handle('mail:preferences:save', (event, input: unknown) => { verifyPanel(event, ['settings']); return saveMailPreferences(input, uiOperationContext(event)); });
  ipcMain.handle('mail:accounts:remove', (event, accountId: unknown) => { verifyPanel(event, ['settings']); return deleteMailAccount(accountId, uiOperationContext(event)); });
  ipcMain.handle('mail:search', (event, request: import('../../../shared/mail').MailSearchRequest) => { verifyPanel(event, ['mail']); return searchWorkspaceMail(request, uiOperationContext(event)); });
  ipcMain.handle('mail:query', (event, request: unknown) => { verifyPanel(event, ['mail']); return queryHost.query(request, uiOperationContext(event)); });
  ipcMain.handle('mail:count', (event, request: unknown) => { verifyPanel(event, ['mail']); return queryHost.count(request, uiOperationContext(event)); });
  ipcMain.handle('mail:folders:list', (event, accountId: unknown) => { verifyPanel(event, ['mail', 'draft']); return loadMailFolders(accountId); });
  ipcMain.handle('mail:messages:list', (event, accountId: unknown, folder: unknown, cursor: unknown) => { verifyPanel(event, ['mail']); return loadMailMessages(accountId, folder, cursor, uiOperationContext(event)); });
  ipcMain.handle('mail:message:cached', async (event, accountId: unknown, folder: unknown, messageId: unknown) => {
    verifyPanel(event, ['mail']);
    if (typeof messageId !== 'string') throw new Error('Ungültige Nachricht.');
    const entry = await ensureMailCached(messageId, uiOperationContext(event));
    if (entry.accountId !== accountId || entry.folder !== folder) throw new Error('Die Nachricht gehört zu einem anderen Mailordner.');
    return entry.message;
  });
  ipcMain.handle('mail:message:display', async (event, emailId: unknown, display: unknown) => {
    verifyPanel(event, ['mail']); const args = mailCapabilitySchemas['mail.set_display'].parse({ emailId, display });
    return setMailDisplay(await resolveMailId(args.emailId, uiOperationContext(event)), args.display, uiOperationContext(event));
  });
  ipcMain.handle('mail:message:open-link', (event, emailId: unknown, url: unknown) => {
    verifyPanel(event, ['mail']); if (typeof emailId !== 'string') throw new Error('Ungültige Mailreferenz.'); return openMailLink(emailId, url);
  });
  ipcMain.handle('mail:message:body', async (event, messageId: unknown) => {
    verifyPanel(event, ['mail']); uiBodyController?.abort();
    const controller = new AbortController(); uiBodyController = controller;
    const context = uiOperationContext(event);
    try { return await loadMailMessage(messageId, { ...context, signal: AbortSignal.any([context.signal, controller.signal]) }); }
    finally { if (uiBodyController === controller) uiBodyController = undefined; }
  });
  ipcMain.handle('mail:message:cancel', event => { verifyPanel(event, ['mail']); uiBodyController?.abort(); });
  ipcMain.handle('mail:text:read', async (event, emailId: unknown, request: unknown) => {
    verifyPanel(event, ['mail']);
    const args = mailCapabilitySchemas['mail.read'].parse({ emailId, ...(mailTextPageRequestSchema.parse(request ?? {})) });
    uiTextController?.abort(); const controller = new AbortController(); uiTextController = controller;
    const context = uiOperationContext(event);
    try { return await readMailText(await resolveMailId(args.emailId, context), args.cursor === undefined ? { limit: args.limit } : { cursor: args.cursor, limit: args.limit }, { ...context, signal: AbortSignal.any([context.signal, controller.signal]) }); }
    finally { if (uiTextController === controller) uiTextController = undefined; }
  });
  ipcMain.handle('mail:text:cancel', event => { verifyPanel(event, ['mail']); uiTextController?.abort(); });
  ipcMain.handle('mail:previews', async (event, ids: unknown) => {
    verifyPanel(event, ['mail']);
    mailCapabilitySchemas['mail.previews'].parse({ emailIds: ids });
    uiPreviewController?.abort();
    const controller = new AbortController(); uiPreviewController = controller;
    const context = uiOperationContext(event);
    try { return await loadMailPreviews(ids, { ...context, signal: AbortSignal.any([context.signal, controller.signal]) }); }
    finally { if (uiPreviewController === controller) uiPreviewController = undefined; }
  });
  ipcMain.handle('mail:previews:cancel', event => { verifyPanel(event, ['mail']); uiPreviewController?.abort(); });
  ipcMain.handle('mail:draft:create', async (event, accountId: unknown, messageId: unknown, mode: unknown, includeAttachments: unknown) => {
    verifyPanel(event, ['mail']);
    const args = mailCapabilitySchemas['drafts.create'].parse({
      accountId, sourceEmailId: messageId, mode: mode ?? (messageId ? 'reply' : 'new'), includeAttachments
    });
    if (args.mode !== 'new' && !args.sourceEmailId) throw new Error('Missing source message.');
    const result = await createWorkspaceDraft(args, uiOperationContext(event));
    if (!result.opened) throw new Error(host.getLocale() === 'de' ? 'Der Entwurf wurde erstellt, aber das Fenster konnte nicht geöffnet werden.' : 'The draft was created but the editor could not open.');
  });
  ipcMain.handle('mail:draft:attachments', (event, draftId: unknown) => {
    verifyPanel(event, ['draft']);
    const id = activeDraftId(mailCapabilitySchemas['drafts.save_status'].parse({ draftId }).draftId);
    return draftAttachmentIssues(getState().drafts.find(item => item.id === id)!);
  });
  ipcMain.handle('mail:attachment:download', (event, messageId: unknown, index: unknown) => { verifyPanel(event, ['mail']); return saveMailAttachment(messageId, index, uiOperationContext(event)); });
  ipcMain.handle('mail:organize', (event, request: unknown) => {
    verifyPanel(event, ['mail']);
    return organizer.run(request, uiOperationContext(event));
  });
  ipcMain.handle('mail:message:set-read', (event, messageId: unknown, read: unknown) => { verifyPanel(event, ['mail']); return changeMailRead(messageId, read, uiOperationContext(event)); });
  ipcMain.handle('mail:open-settings', async event => {
    verifyPanel(event, ['mail']);
    await dispatchAction({ type: 'open_window', kind: 'settings' });
    panels.get('settings')?.webContents.send('settings:show-mail');
  });
  ipcMain.handle('workspace:folder', (event, folder: Folder) => { verifySender(event); if (!['Inbox', 'Sent', 'Drafts', 'Archive'].includes(folder)) throw new Error('Invalid folder'); commit({ ...getState(), folder }); });
  ipcMain.handle('workspace:active-draft', (event, id: string) => { verifySender(event); return openDraft(id).then(() => {}); });
}
function validateAction(action: UiAction): void {
  if (action.type === 'update_draft' || action.type === 'attach_file' || action.type === 'remove_attachment') {
    const draft = getState().drafts.find(item => item.id === action.draftId);
    if (draft && draft.deliveryStatus && draft.deliveryStatus !== 'draft') throw new Error('Dieser Entwurf kann nach Beginn des Versands nicht mehr verändert werden.');
    if (draft && action.type === 'attach_file') {
      const { replace, file } = action;
      if (replace && draft.attachments[replace.index]?.path !== replace.expectedPath) {
        throw new Error(host.getLocale() === 'de' ? 'Der Anhang wurde geändert. Bitte erneut auswählen.' : 'The attachment changed. Select it again.');
      }
      const additions = Array.isArray(file) ? file : [file];
      const attachments = [...draft.attachments.filter((_, index) => index !== replace?.index), ...additions];
      if (attachments.length > 20 || attachments.reduce((total, item) => total + item.size, 0) > MAX_DRAFT_ATTACHMENT_BYTES) {
        throw new Error(host.getLocale() === 'de' ? 'Höchstens 20 Anhänge mit insgesamt 25 MiB.' : 'Attach up to 20 files, 25 MiB in total.');
      }
    }
  }
  if (action.type === 'update_draft' && action.patch.accountId && !getMailAccounts().some(account => account.id === action.patch.accountId)) throw new Error('Das ausgewählte Mailkonto wurde nicht gefunden.');
}
function getContext(context: OperationContext) {
  const ids = new Set([...(context.referenceIds ?? []), ...(context.sessionId ? recentMailSearches.get(context.sessionId) ?? [] : []), ...(activeMailView?.messageId ? [activeMailView.messageId] : [])]);
  return { activeDraftId: getState().activeDraftId, mailView: activeMailView ? { ...activeMailView, ...(activeMailView.messageId && liveMail.has(activeMailView.messageId) ? { display: mailDisplayResult(activeMailView.messageId) } : {}) } : null, referencedEmails: [...ids].slice(-20).map(id => { try { return emailReferenceSummary(id); } catch { return { id, unavailable: true }; } }), loadedMailCount: liveMail.size, draftCount: getState().drafts.length, mailToolAccess: getState().ai?.workspaceTools !== false };
}
const operationAdapter = createMailOperationAdapter({
  state: getState, accounts: getMailAccounts, account: mailAccount, smtp: getSmtpSettings,
  activeDraftId, resolveMailId, reference: referenceFor, cursorScope: queryHost.cursorScope,
  ensureRecentSource: async (id, context) => {
    if (!liveMail.has(id) && (recentSources.has(id) || moves.has(id)) && !savedEmailReference(id, context.sessionId)) await ensureMailCached(id, context);
  },
  ensureMail: ensureMailCached, reconcileOrganization: organizer.reconcile,
  live: id => liveMail.has(id) ? cachedMail(id) : undefined,
  activeView: () => activeMailView, saveStatus: id => draftPersistence.getStatus(id),
  existingSendResult, filingResult
});
return {
  initialize, registerCapabilities, registerIpc, validateAction, getContext, operationAdapter, describeDocument, readDocument,
  startPolling: () => polling.start(), stopPolling: () => { resultNavigation?.abort(); polling.stop(); uiPreviewController?.abort(); uiBodyController?.abort(); uiTextController?.abort(); clearMailContentCache(); clearMailQueryOrders(); bodyCache.clear(); liveMail.clear(); recentSources.clear(); activeMailView = null; knownMailFolders.clear(); recentMailSearches.clear(); },
  createDraft: createWorkspaceDraft, openDraft,
  onStateChanged: (state: WorkspaceState) => draftPersistence.onStateChanged(state),
  saveDraft: (id: string) => draftPersistence.save(activeDraftId(id)),
  flushDrafts: () => draftPersistence.flush(),
  getAccount: mailAccount, listAccounts: getMailAccounts,
  getLiveMail: (id: string) => { const entry = liveMail.get(id); return entry ? { ...entry, message: { ...entry.message, ...bodyCache.peek(id) } } : undefined; },
  getCacheStats: () => ({ ...bodyCache.stats(), metadataEntries: liveMail.size }),
  externalMail, snapshotLiveReference,
  getActiveView: () => activeMailView,
  getSettingsStatus: () => mailSettingsStatus,
  hasActiveOperation: () => organizer.isBusy() || preparingDrafts > 0 || sendingDrafts.size > 0 || filingDrafts.size > 0,
  onPanelClosed(kind: WindowKind) { if (kind === 'mail') { activeMailView = null; uiPreviewController?.abort(); uiBodyController?.abort(); uiTextController?.abort(); bodyCache.clear(); } if (kind === 'settings') mailSettingsStatus = 'clean'; },
  openMail: openRealMail,
  openResultReference,
  resolveMailId
};
}
export type MailModule = ReturnType<typeof createMailModule>;
