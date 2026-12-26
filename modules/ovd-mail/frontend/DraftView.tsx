import { useUiLocale } from '../../../src/locale';
import { mailFormat } from './mail-format';
import { mailText } from './mail-locale';
import { useEffect, useState, type DragEvent } from 'react';
import { DOCUMENT_DRAG_TYPE, readDocumentDrag } from '../../../shared/documents';
import { MODULE_REFERENCE_DRAG_TYPE, readModuleReferenceDrag, type ModuleReferenceInput } from '../../../shared/references';
import { Check, FolderCheck, LoaderCircle, Paperclip, Replace, RotateCw, Save, Send, TriangleAlert, X } from 'lucide-react';
import type { Draft } from '../../../shared/model';
import type { DraftAttachmentIssue, DraftSaveState } from '../../../shared/drafts';
import type { ImapFolder, MailSendResult, SentCopyResult } from '../../../shared/mail';
import './draft-view.css';

const attachmentText = {
  en: { missing: 'Missing', changed: 'Changed', copy: 'Local copy', replace: 'Replace attachment', drop: 'Drop files to attach', invalid: 'Choose up to 20 local files.', repair: 'Replace or remove the affected attachments.' },
  de: { missing: 'Fehlt', changed: 'Geändert', copy: 'Lokale Kopie', replace: 'Anhang ersetzen', drop: 'Dateien zum Anhängen ablegen', invalid: 'Bitte bis zu 20 lokale Dateien auswählen.', repair: 'Betroffene Anhänge ersetzen oder entfernen.' }
};

function useAttachmentIssues(draft?: Draft) {
  const id = draft?.attachments.length && (!draft.deliveryStatus || draft.deliveryStatus === 'draft') ? draft.id : undefined;
  const key = id ? JSON.stringify([id, draft?.attachments]) : '';
  const [result, setResult] = useState<{ key: string; issues: DraftAttachmentIssue[] }>();
  useEffect(() => {
    if (!id) return;
    let version = 0;
    const check = () => {
      const current = ++version;
      void window.workspace.draftAttachmentIssues(id).then(issues => {
        if (version === current) setResult({ key, issues });
      }).catch(() => { /* The send path separately checks every file before SMTP. */ });
    };
    check();
    window.addEventListener('focus', check);
    return () => { version++; window.removeEventListener('focus', check); };
  }, [id, key]);
  return result?.key === key ? result.issues : [];
}

interface DraftViewProps {
  draft?: Draft;
  accounts?: { id: string; name: string; email: string; senderName?: string }[];
  saveState?: DraftSaveState;
  onSave?(): Promise<void>;
  onUpdate(patch: Partial<Pick<Draft, 'to' | 'cc' | 'bcc' | 'subject' | 'body' | 'accountId'>>): void;
  onAttach(replaceIndex?: number): void;
  onDropFiles(input: File[] | ModuleReferenceInput): Promise<void>;
  onRemoveAttachment?(index: number): void;
  onSend?(): Promise<void | MailSendResult>;
  onFileSent?(folder?: string): Promise<SentCopyResult>;
  onListSentFolders?(): Promise<ImapFolder[]>;
}

export function DraftView({
  draft, accounts = [], saveState, onSave, onUpdate, onAttach, onDropFiles,
  onRemoveAttachment, onSend, onFileSent, onListSentFolders
}: DraftViewProps) {
  const locale = useUiLocale();
  const copy = mailText[locale];
  const attachmentCopy = attachmentText[locale];
  const issues = useAttachmentIssues(draft);
  const [dragging, setDragging] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [dropError, setDropError] = useState('');
  useEffect(() => { setDragging(false); setDropError(''); }, [draft?.id]);
  useEffect(() => {
    if (!dropError) return;
    const timeout = setTimeout(() => setDropError(''), 5500);
    return () => clearTimeout(timeout);
  }, [dropError]);
  const [showCopies, setShowCopies] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [filingDraftId, setFilingDraftId] = useState<string>();
  const [folderOptions, setFolderOptions] = useState<{ draftId: string; items: ImapFolder[] }>();
  const [folderSelection, setFolderSelection] = useState<{ draftId: string; path: string }>();
  const [loadingFoldersId, setLoadingFoldersId] = useState<string>();
  const [filingError, setFilingError] = useState<{ draftId: string; message: string }>();
  useEffect(() => { setShowCopies(!!(draft?.cc || draft?.bcc)); }, [draft?.id]);
  useEffect(() => { if (draft?.cc || draft?.bcc) setShowCopies(true); }, [draft?.cc, draft?.bcc]);
  useEffect(() => { setSendError(''); setFilingError(undefined); }, [draft?.id]);
  useEffect(() => {
    if (!draft || !onSave) return;
    const saveShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (saveState?.status !== 'saving' && !sending) void onSave();
    };
    window.addEventListener('keydown', saveShortcut);
    return () => window.removeEventListener('keydown', saveShortcut);
  }, [draft?.id, onSave, saveState?.status, sending]);
  if (!draft) return <div className="empty-detail">{copy.noDraft}</div>;
  const deliveryStatus = draft.deliveryStatus ?? 'draft';
  const locked = sending || deliveryStatus !== 'draft' || dropping;
  function acceptsDrop(event: DragEvent) {
    return event.dataTransfer.types.some(type => type === 'Files' || type === DOCUMENT_DRAG_TYPE || type === MODULE_REFERENCE_DRAG_TYPE);
  }
  async function drop(event: DragEvent) {
    if (!acceptsDrop(event)) return;
    event.preventDefault();
    setDragging(false);
    if (locked) return;
    const files = Array.from(event.dataTransfer.files);
    const input = files.length ? files : readDocumentDrag(event.dataTransfer) ?? readModuleReferenceDrag(event.dataTransfer);
    if (!input || files.length > 20) { setDropError(attachmentCopy.invalid); return; }
    setDropError('');
    setDropping(true);
    try { await onDropFiles(input); }
    catch { setDropError(attachmentCopy.invalid); }
    finally { setDropping(false); }
  }
  const heading = deliveryStatus === 'sent' ? copy.sentMessage
    : draft.mode === 'forward' ? copy.forward
    : draft.mode === 'reply_all' ? copy.replyAll
    : draft.mode === 'reply' || draft.replyTo || draft.inReplyTo ? copy.reply : copy.newMessage;
  const sendMessage = async () => {
    if (!onSend || locked) return;
    setSending(true); setSendError('');
    try { const result = await onSend(); if (result && result.status !== 'sent' && result.status !== 'cancelled') setSendError(result.error ?? result.message ?? copy.sendUnconfirmed); }
    catch (error) { setSendError(error instanceof Error ? error.message : copy.sendFailed); }
    finally { setSending(false); }
  };
  const sentCopy = draft.sentCopy;
  const filing = filingDraftId === draft.id || sentCopy?.status === 'filing';
  const fileSentCopy = async () => {
    if (!onFileSent || deliveryStatus !== 'sent' || filing || sentCopy?.status === 'filed') return;
    const id = draft.id;
    setFilingDraftId(id); setFilingError(undefined);
    try {
      const result = await onFileSent(folderSelection?.draftId === id ? folderSelection.path || undefined : undefined);
      if (!result.ok && result.error) setFilingError({ draftId: id, message: result.error });
    } catch (error) {
      setFilingError({ draftId: id, message: error instanceof Error ? error.message : copy.filingUnconfirmed });
    } finally { setFilingDraftId(current => current === id ? undefined : current); }
  };
  const chooseSentFolder = async () => {
    if (!onListSentFolders || sentCopy?.appendAttempted || filing) return;
    const id = draft.id; setLoadingFoldersId(id); setFilingError(undefined);
    try {
      const items = (await onListSentFolders()).filter(folder => folder.selectable);
      setFolderOptions({ draftId: id, items });
      setFolderSelection({ draftId: id, path: items.some(folder => folder.path === sentCopy?.folder) ? sentCopy!.folder! : '' });
      if (!items.length) setFilingError({ draftId: id, message: copy.noFilingFolders });
    } catch (error) { setFilingError({ draftId: id, message: error instanceof Error ? error.message : copy.filingFoldersError }); }
    finally { setLoadingFoldersId(current => current === id ? undefined : current); }
  };
  const visibleFolders = folderOptions?.draftId === draft.id ? folderOptions.items : undefined;
  const chosenFolder = folderSelection?.draftId === draft.id ? folderSelection.path : '';
  const copyError = (filingError?.draftId === draft.id ? filingError.message : undefined) || sentCopy?.error;
  const filingLabel = filing ? copy.filingChecking : sentCopy?.status === 'filed' ? copy.filed : sentCopy?.status === 'failed' ? copy.filingFailed : sentCopy?.status === 'uncertain' ? copy.filingUncertain : copy.filingPending;
  const { formatSize } = mailFormat[locale];
  const savedDate = saveState?.savedAt ? new Date(saveState.savedAt) : undefined;
  const savedTime = savedDate && Number.isFinite(savedDate.getTime()) ? savedDate.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : undefined;
  const saveLabel = saveState?.status === 'saved' ? `${copy.savedLocally}${savedTime ? ` · ${savedTime}` : ''}` : saveState?.status === 'saving' ? copy.saving : saveState?.status === 'error' ? copy.saveUnconfirmed : copy.loadingSave;
  return <div className={`draft-layout${deliveryStatus === 'sent' ? ' has-sent-copy' : ''}`}
    onDragOver={event => {
      if (!acceptsDrop(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = locked ? 'none' : 'copy';
      if (!locked) setDragging(true);
    }}
    onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
    onDrop={event => void drop(event)}>
    {dragging && <div className="draft-drop-zone"><Paperclip size={18}/>{attachmentCopy.drop}</div>}
    {dropError && <p className="draft-delivery-error" role="alert">{dropError}</p>}
    <div className="draft-toolbar"><div><h2>{heading}</h2></div><div className={`draft-save-controls ${saveState?.status ?? 'loading'}`}>
      <span className="draft-save-status" role="status" aria-live="polite" title={savedDate && Number.isFinite(savedDate.getTime()) ? `${copy.lastSaved}: ${savedDate.toLocaleString(locale)}` : undefined}>
        {saveState?.status === 'saved' ? <Check size={14} aria-hidden="true" /> : saveState?.status === 'error' ? <TriangleAlert size={14} aria-hidden="true" /> : <LoaderCircle size={14} className="draft-save-spinner" aria-hidden="true" />}
        <span>{saveLabel}</span>
      </span>
      {onSave && <button className="draft-save-button" type="button" onClick={() => void onSave()} disabled={saveState?.status === 'saving' || sending || deliveryStatus === 'sending'} aria-label={saveState?.status === 'error' ? copy.retryLocalSave : copy.saveLocal} title={copy.saveShortcut}><Save size={15} aria-hidden="true" /></button>}
    </div></div>
    {saveState?.status === 'error' && <p className="draft-save-error" role="alert">{saveState.error || copy.lastSaveFailed} {copy.retryDraftHint}</p>}
    <div className="draft-fields">
      <label htmlFor="draft-account">{copy.from}<select id="draft-account" disabled={locked} value={draft.accountId ?? ''} onChange={event => onUpdate({ accountId: event.target.value })}><option value="">{accounts.length ? copy.sendingAccount : copy.noMailAccount}</option>{accounts.map(account => <option value={account.id} key={account.id}>{account.senderName || account.name} · {account.email}</option>)}</select></label>
      <div className="draft-to-row"><label htmlFor="draft-to">{copy.to}<input id="draft-to" disabled={locked} value={draft.to} onChange={event => onUpdate({ to: event.target.value })} placeholder={locale === 'de' ? 'name@beispiel.de' : 'name@example.com'} /></label><button type="button" className="draft-copy-toggle" onClick={() => setShowCopies(value => !value)} aria-expanded={showCopies} aria-controls="draft-copy-fields">CC / BCC</button></div>
      <div id="draft-copy-fields" hidden={!showCopies}>
        <label htmlFor="draft-cc">CC<input id="draft-cc" disabled={locked} value={draft.cc ?? ''} onChange={event => onUpdate({ cc: event.target.value })} placeholder={copy.ccPlaceholder} /></label>
        <label htmlFor="draft-bcc">BCC<input id="draft-bcc" disabled={locked} value={draft.bcc ?? ''} onChange={event => onUpdate({ bcc: event.target.value })} placeholder={copy.bccPlaceholder} /></label>
      </div>
      <label htmlFor="draft-subject">{copy.subject}<input id="draft-subject" disabled={locked} value={draft.subject} onChange={event => onUpdate({ subject: event.target.value })} placeholder={copy.enterSubject} /></label>
    </div>
    <textarea className="draft-body" aria-label={copy.messageBody} disabled={locked} value={draft.body} onChange={event => onUpdate({ body: event.target.value })} placeholder={copy.writeMessage} />
    {draft.attachments.length > 0 && <section className="draft-attachments" aria-label={copy.attachments}>
      <div className="draft-attachments-heading">{copy.attachmentsCount} {draft.attachments.length}</div>
      <ul>{draft.attachments.map((attachment, index) => {
        const problem = issues.find(item => item.index === index);
        return <li className={problem ? 'draft-attachment-row has-error' : 'draft-attachment-row'} key={`${attachment.path}-${index}`}>
          <Paperclip size={15} aria-hidden="true" />
          <span className="draft-attachment-name" title={attachment.forwarded ? attachment.name + ' · ' + attachmentCopy.copy : attachment.name}>{attachment.name}</span>
          <small>{problem ? attachmentCopy[problem.reason] : formatSize(attachment.size)}</small>
          {problem && !locked && <button type="button" onClick={() => onAttach(index)} aria-label={attachmentCopy.replace + ' · ' + attachment.name} title={attachmentCopy.replace}><Replace size={15} /></button>}
          {onRemoveAttachment && !locked && <button type="button" onClick={() => onRemoveAttachment(index)} aria-label={copy.removeNamed(attachment.name)} title={copy.removeAttachment}><X size={15} /></button>}
        </li>;
      })}</ul>
      {issues.length > 0 && <p className="draft-delivery-error" role="alert">{attachmentCopy.repair}</p>}
    </section>}
    {(sendError || draft.deliveryError) && <p className="draft-delivery-error" role="alert">{sendError || draft.deliveryError}</p>}
    {deliveryStatus === 'sent' && !!draft.rejectedRecipients?.length && <div className="draft-delivery-error" role="alert">{copy.rejected} {draft.rejectedRecipients.join(', ')}{copy.othersAccepted}</div>}
    {deliveryStatus === 'sent' && <section className={`draft-sent-copy ${sentCopy?.status ?? 'legacy'}`} aria-label={copy.sentCopy}>
      <div className="draft-sent-copy-heading"><span role="status" aria-live="polite">
        {filing ? <LoaderCircle size={15} className="draft-save-spinner" aria-hidden="true" /> : sentCopy?.status === 'filed' ? <FolderCheck size={15} aria-hidden="true" /> : sentCopy?.status === 'failed' || sentCopy?.status === 'uncertain' ? <TriangleAlert size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
        {sentCopy ? filingLabel : copy.smtpAccepted}
      </span>{sentCopy?.folder && <small title={sentCopy.folder}>{sentCopy.folder}</small>}</div>
      {!sentCopy ? <p>{copy.noOlderCopy}</p> : <>
        {sentCopy.status !== 'filed' && <p>{sentCopy.status === 'uncertain' ? copy.checkBeforeRetry : copy.alreadySent}</p>}
        {copyError && sentCopy.status !== 'filed' && <p className="draft-sent-copy-error" role="alert">{copyError}</p>}
        {sentCopy.status !== 'filed' && !sentCopy.appendAttempted && onListSentFolders && <>
          <button type="button" className="draft-choose-sent-folder" onClick={() => void chooseSentFolder()} disabled={filing || loadingFoldersId === draft.id}>{loadingFoldersId === draft.id ? copy.loadingFolders : visibleFolders ? copy.refreshFolders : copy.chooseFilingFolder}</button>
          {visibleFolders && visibleFolders.length > 0 && <label className="draft-sent-folder-label" htmlFor="draft-sent-folder">{copy.filingFolder}<select id="draft-sent-folder" value={chosenFolder} disabled={filing} onChange={event => setFolderSelection({ draftId: draft.id, path: event.target.value })}><option value="">{copy.automatic}</option>{visibleFolders.map(folder => <option key={folder.path} value={folder.path}>{folder.path}</option>)}</select></label>}
        </>}
        {sentCopy.status !== 'filed' && onFileSent && <button type="button" className="draft-file-sent-button" onClick={() => void fileSentCopy()} disabled={filing || sending}><RotateCw size={14} aria-hidden="true" />{filing ? copy.filingChecking : sentCopy.status === 'uncertain' ? copy.checkFiling : copy.retryFiling}</button>}
      </>}
    </section>}
    <div className="draft-footer"><button className="attach-button" type="button" onClick={() => onAttach()} disabled={locked}><Paperclip size={16} /> {copy.attachFile}</button><button className="draft-send-button" type="button" disabled={!onSend || locked || issues.length > 0} onClick={() => void sendMessage()} aria-describedby={deliveryStatus === 'uncertain' || !onSend ? 'draft-send-note' : undefined}><Send size={15} /> {sending || deliveryStatus === 'sending' ? copy.sending : deliveryStatus === 'sent' ? copy.sent : copy.send}</button></div>
    {(deliveryStatus === 'uncertain' || !onSend) && <p id="draft-send-note" className="draft-send-note">{deliveryStatus === 'uncertain' ? copy.uncertainSendHint : copy.sendNotConfigured}</p>}
  </div>;
}
