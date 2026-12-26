import { useEffect, useId, useRef, useState } from 'react';
import { Archive, FolderInput, Star, Trash2, Undo2, X } from 'lucide-react';
import type { ImapFolder, ImapMessage } from '../../../shared/mail';
import { MAX_MAIL_BATCH, specialMailFolder, type MailOrganizeRequest } from '../../../shared/mail-organize';
import { useUiLocale } from '../../../src/locale';
import { mailText } from './mail-locale';

type Action = MailOrganizeRequest['action'];
type Destination = { action: Action; targets: ImapMessage[]; folders: ImapFolder[] };
type Feedback = { message: string; errors?: string[] };

function DestinationPicker({ destination, submit, close }: {
  destination: Destination;
  submit(folder: string): void;
  close(): void;
}) {
  const copy = mailText[useUiLocale()];
  const { action, folders, targets } = destination;
  const [folder, setFolder] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const title = action === 'archive' ? copy.archiveFolder : action === 'trash' ? copy.trashFolder : copy.chooseFolder;
  return <dialog ref={dialog} className="imap-destination" aria-labelledby={titleId} onCancel={close}>
    <form onSubmit={event => { event.preventDefault(); if (folder) submit(folder); }}>
      <h3 id={titleId}>{title}</h3>
      <p>{targets[0].accountName} · {targets.length === 1 ? targets[0].subject || copy.noSubject : copy.selectedCount(targets.length)}</p>
      <select aria-label={title} value={folder} onChange={event => setFolder(event.target.value)} required>
        <option value="" disabled>{copy.chooseFolder}</option>
        {folders.map(item => <option value={item.path} key={item.path}>{item.path}</option>)}
      </select>
      <div>
        <button type="button" onClick={close}>{copy.cancel}</button>
        <button type="submit" disabled={!folder}>{action === 'restore' ? copy.restore : copy.move}</button>
      </div>
    </form>
  </dialog>;
}

export function useMailOrganization(messages: ImapMessage[], accountId: string, folders: ImapFolder[], pageKey: string) {
  const copy = mailText[useUiLocale()];
  const [selection, setSelection] = useState<Set<string>>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [destination, setDestination] = useState<Destination>();
  const [busy, setBusy] = useState(false);
  const [otherFolders, setOtherFolders] = useState<{ accountId: string; items: ImapFolder[] }>();
  const selectButton = useRef<HTMLButtonElement>(null);
  const selecting = !!selection;
  const checked = messages.filter(item => selection?.has(item.id));

  useEffect(() => {
    setSelection(undefined);
    setDestination(undefined);
    setFeedback(undefined);
    setOtherFolders(undefined);
  }, [pageKey]);
  useEffect(() => {
    if (!feedback || feedback.errors) return;
    const timeout = setTimeout(() => setFeedback(undefined), 3500);
    return () => clearTimeout(timeout);
  }, [feedback]);

  function closeSelection() {
    if (busy) return;
    setSelection(undefined);
    requestAnimationFrame(() => selectButton.current?.focus({ preventScroll: true }));
  }
  function toggle(id: string) {
    if (busy) return;
    const next = new Set(checked.map(message => message.id));
    if (next.has(id)) next.delete(id);
    else if (next.size < MAX_MAIL_BATCH) next.add(id);
    else { setFeedback({ message: copy.selectionLimit(MAX_MAIL_BATCH) }); return; }
    setSelection(next);
  }
  async function submit(action: Action, targets: ImapMessage[], folder?: string) {
    const result = await window.workspace.organizeMail({ action, emailIds: targets.map(item => item.id), ...(folder ? { folder } : {}) });
    const successful = result.items.filter(item => item.status === 'completed');
    const unresolved = result.items.filter(item => item.status === 'failed' || item.status === 'uncertain');
    if (unresolved.length) {
      const errors = unresolved.map(item => {
        const name = targets.find(message => message.id === item.emailId)?.subject || copy.noSubject;
        const reason = item.error || (item.status === 'uncertain' ? copy.organizeUnknown : copy.organizeFailed);
        return name + ' · ' + reason;
      });
      setFeedback({ message: copy.partialChange(successful.length, result.items.length), errors });
    } else if (successful.length && action !== 'flag' && action !== 'unflag') {
      const paths = new Set(successful.map(item => item.folder));
      setFeedback({ message: paths.size === 1 && successful[0].folder ? copy.movedTo(successful[0].folder) : copy.moved });
    }
    // Keep failed or cancelled rows selected. An uncertain change needs inspection
    // before being included in another batch, even when the row is still visible.
    if (selecting) setSelection(current => {
      if (!current) return;
      const next = new Set(current);
      for (const item of result.items) {
        if (item.status === 'completed' || item.status === 'uncertain') next.delete(item.emailId);
      }
      return next.size ? next : undefined;
    });
  }
  async function organize(action: Action, targets: ImapMessage[], folder?: string) {
    if (!targets.length || busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      if (!folder && action !== 'flag' && action !== 'unflag') {
        const id = targets[0].accountId ?? accountId;
        if (targets.some(item => (item.accountId ?? accountId) !== id)) {
          setFeedback({ message: copy.sameAccount });
          return;
        }
        const items = id === accountId ? folders : otherFolders?.accountId === id ? otherFolders.items : await window.workspace.listMailFolders(id);
        if (id !== accountId) setOtherFolders({ accountId: id, items });
        const needsPicker = action === 'move' || (action === 'restore'
          ? !targets.every(item => item.canRestore)
          : !specialMailFolder(items, action));
        if (needsPicker) {
          const choices = items.filter(item => item.selectable && targets.every(target => target.folder !== item.path));
          if (!choices.length) { setFeedback({ message: copy.noDestination }); return; }
          setDestination({ action, targets, folders: choices });
          return;
        }
      }
      await submit(action, targets, folder);
    } catch (reason) {
      setFeedback({ message: copy.organizeFailed, errors: reason instanceof Error ? [reason.message] : [] });
    } finally { setBusy(false); }
  }
  const controls = (targets: ImapMessage[], disabled: boolean) => {
    const id = targets[0]?.accountId ?? accountId;
    const items = id === accountId ? folders : otherFolders?.accountId === id ? otherFolders.items : [];
    const trash = specialMailFolder(items, 'trash')?.path;
    const archive = specialMailFolder(items, 'archive')?.path;
    const inArchive = !!archive && targets.every(item => item.folder === archive);
    const inTrash = !!trash && targets.length > 0 && targets.every(item => item.folder === trash);
    const restoreLabel = inTrash ? copy.restore : copy.undoMove;
    const canRestore = inTrash || (targets.length > 0 && targets.every(item => item.canRestore));
    const actionsDisabled = busy || disabled || !targets.length;
    return <>
      <button type="button" className="imap-organize-button" disabled={actionsDisabled || inArchive} title={copy.archiveAction} aria-label={copy.archiveAction} onClick={() => void organize('archive', targets)}><Archive size={16}/></button>
      <button type="button" className="imap-organize-button" disabled={actionsDisabled} title={copy.move} aria-label={copy.move} onClick={() => void organize('move', targets)}><FolderInput size={16}/></button>
      {!inTrash && <button type="button" className="imap-organize-button imap-trash" disabled={actionsDisabled} title={copy.trashAction} aria-label={copy.trashAction} onClick={() => void organize('trash', targets)}><Trash2 size={16}/></button>}
      {canRestore && <button type="button" className="imap-organize-button" disabled={actionsDisabled} title={restoreLabel} aria-label={restoreLabel} onClick={() => void organize('restore', targets)}><Undo2 size={16}/></button>}
    </>;
  };
  const batchFlagged = checked.length > 0 && checked.every(item => item.flagged);
  const allLabel = checked.length ? copy.deselectAll : messages.length > MAX_MAIL_BATCH ? copy.selectFirst(MAX_MAIL_BATCH) : copy.selectPage;
  const batchToolbar = (disabled: boolean) => <div className="imap-batch" role="group" aria-label={copy.selectMultiple}>
    <label title={allLabel}>
      <input type="checkbox" autoFocus checked={!!checked.length} disabled={busy || disabled || !messages.length} aria-label={allLabel}
        ref={node => { if (node) node.indeterminate = checked.length > 0 && checked.length < messages.length; }}
        onChange={() => setSelection(new Set(checked.length ? [] : messages.slice(0, MAX_MAIL_BATCH).map(item => item.id)))}/>
      <span role="status" aria-label={copy.selectedCount(checked.length)}>{checked.length}</span>
    </label>
    <button type="button" disabled={busy || disabled || !checked.length} title={batchFlagged ? copy.unflag : copy.flag} aria-label={batchFlagged ? copy.unflag : copy.flag} onClick={() => void organize(batchFlagged ? 'unflag' : 'flag', checked)}><Star size={15} fill={batchFlagged ? 'currentColor' : 'none'}/></button>
    {controls(checked, disabled)}
    <button type="button" disabled={busy} title={copy.closeSelection} aria-label={copy.closeSelection} onClick={closeSelection}><X size={16}/></button>
  </div>;
  const notice = <>
    {destination && <DestinationPicker destination={destination} close={() => setDestination(undefined)} submit={folder => {
      setDestination(undefined);
      void organize(destination.action, destination.targets, folder);
    }}/>}
    {feedback && <div className={`imap-organize-feedback${feedback.errors ? ' is-error' : ''}`} role={feedback.errors ? 'alert' : 'status'}>
      <div>{feedback.message}{feedback.errors?.map((error, i) => <div key={i}>{error}</div>)}</div>
      <button type="button" title={copy.dismiss} aria-label={copy.dismiss} onClick={() => setFeedback(undefined)}><X size={14}/></button>
    </div>}
  </>;
  return { busy, selection, selecting, toggle, start: () => setSelection(new Set<string>()), selectButton, closeSelection, controls, batchToolbar, notice,
    toggleStar: (item: ImapMessage) => void organize(item.flagged ? 'unflag' : 'flag', [item]) };
}
