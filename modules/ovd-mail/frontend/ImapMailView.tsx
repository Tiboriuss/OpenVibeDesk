import { useUiLocale } from '../../../src/locale';
import { mailText } from './mail-locale';
import { useMailOrganization } from './MailOrganization';
import { mailFormat } from './mail-format';
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CheckSquare2, Forward, ListChecks, ReplyAll, Square, Star, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, Download, FileText, ExternalLink, Link2, Mail, MailCheck, MailOpen, MoreHorizontal, Paperclip, PenLine, Plus, RefreshCw, Reply, Search, Settings, X } from 'lucide-react';
import type { ImapFolder, ImapMessage, MailAccountSummary } from '../../../shared/mail';
import type { MailViewFilter } from '../../../shared/model';
import { HtmlMailBody } from './HtmlMailBody';
import { MailTextReader } from './MailTextReader';
import { useDocumentHandlers } from '../../../src/useDocumentHandlers';
import { writeDocumentDrag } from '../../../shared/documents';
import { documentMediaType } from '../../../shared/document-media-type';
import { mailAttachmentSource } from '../document';
import { writeMailDrag } from '../../../src/mail-reference';
import './imap-mail.css';

type Props = {
  largeText: boolean;
  accounts: MailAccountSummary[];
  folders: ImapFolder[];
  messages: ImapMessage[];
  dateBasis?: 'received' | 'sent';
  selectedAccountId: string;
  selectedFolder: string;
  selectedMessageId?: string;
  selectedMessage?: ImapMessage;
  listKey?: string;
  pageOffset?: number;
  onPreviousPage?(): void;
  previousIsFirst?: boolean;
  focusVersion?: number;
  loading: boolean;
  loadingMore?: boolean;
  bodyLoading?: boolean;
  textReadRequest?: { emailId: string; cursor?: string; limit?: number; version: number };
  error: string;
  hasMore?: boolean;
  onAccount(id: string): void;
  onFolder(path: string): void;
  onSelect(id: string): void;
  onVisibleMessages?(ids: string[]): void;
  onRefresh(): void;
  onLoadMore?(): void;
  onSettings(): void;
  onSearch?(query: string, fresh?: boolean, flaggedOnly?: boolean): void;
  onClearReadFilter(): void;
  onFilterStars(enabled: boolean, clearQuery?: boolean): void;
  flaggedOnly: boolean;
  searchState?: { read?: boolean; stale?: boolean; query: string; total: number; hasMore: boolean; scope: string; loading?: boolean; title?: string; description?: string; countExact?: boolean; complete?: boolean };
  queryControls?: ReactNode;
  inboxNoticeId?: string;
  onClearSearch?(): void;
  onCompose?(): void;
  preparingDraft: boolean;
  onReply?(message: ImapMessage, mode: 'reply' | 'reply_all' | 'forward', includeAttachments?: boolean): void;
  onDownloadAttachment?(message: ImapMessage, attachmentIndex: number): Promise<void> | void;
  onToggleRead?(message: ImapMessage): Promise<void> | void;
  onDisplay?(emailId: string, patch: { format?: 'auto' | 'html' | 'text'; remoteImages?: boolean }): Promise<void>;
  onOpenLink?(emailId: string, url: string): Promise<void>;
  onDrafts(): void;
  draftCount: number;
  draftsSelected?: boolean;
  draftsView?: ReactNode;
};

type ListPosition = { top: number; anchorId?: string; anchorOffset: number; focusId?: string };

function mailRow(list: HTMLElement, id?: string) {
  return id ? list.querySelector<HTMLButtonElement>(`[data-message-id="${CSS.escape(id)}"]`) : null;
}

function visibleAnchor(list: HTMLElement) {
  const bounds = list.getBoundingClientRect();
  const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + 1);
  if (!hit || !list.contains(hit)) return null;
  const row = hit.closest<HTMLElement>('[data-message-id], .imap-date-group');
  return row?.matches('.imap-date-group')
    ? row.nextElementSibling?.querySelector<HTMLButtonElement>('[data-message-id]')
    : row as HTMLButtonElement | null;
}

export function ImapMailView({ largeText, accounts, folders, messages, dateBasis = 'sent', selectedAccountId, selectedFolder, selectedMessageId, selectedMessage, listKey, pageOffset = 0, onPreviousPage, previousIsFirst = false, focusVersion = 0, loading, loadingMore = false, bodyLoading = false, textReadRequest, error, hasMore = false, onAccount, onFolder, onSelect, onVisibleMessages, onRefresh, onLoadMore, onSettings, onSearch, onClearReadFilter, onFilterStars, flaggedOnly, searchState, queryControls, inboxNoticeId, onClearSearch, onCompose, preparingDraft, onReply, onDownloadAttachment, onToggleRead, onDisplay, onOpenLink, onDrafts, draftCount, draftsSelected = false, draftsView }: Props) {
  const locale = useUiLocale();
  const copy = mailText[locale];
  const { formatDate, dateGroup, formatSize, senderName, senderAddress, initials, folderDisplay } = mailFormat[locale];
  const [showDetail, setShowDetail] = useState(false);
  const [readerTarget, setReaderTarget] = useState<{ emailId: string; cursor?: string; limit?: number; version?: number }>();
  const textReaderId = readerTarget?.emailId;
  useEffect(() => { setReaderTarget(textReadRequest?.emailId === selectedMessageId ? textReadRequest : undefined); }, [selectedMessageId, textReadRequest]);
  const [showDetails, setShowDetails] = useState(false);
  const [query, setQuery] = useState('');
  const [localUnread, setUnreadOnly] = useState(false);
  const unreadOnly = localUnread && searchState?.read === undefined;
  const [attachmentsOnly, setAttachmentsOnly] = useState(false);
  const messageList = useRef<HTMLDivElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const returnFocusToList = useRef<boolean | string>(false);
  const focusedRow = useRef<string | undefined>(undefined);
  const externallyOpenedId = useRef<string | undefined>(undefined);
  const paginationTrigger = useRef<{ key: string; control: HTMLButtonElement } | undefined>(undefined);
  const lastRenderedList = useRef<{ key: string; ids: string } | undefined>(undefined);
  const positions = useRef({ folder: new Map<string, ListPosition>(), results: new Map<string, ListPosition>() });
  const activatedVersion = useRef(0);
  const moreMenu = useRef<HTMLDetailsElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [downloading, setDownloading] = useState<{ messageId: string; index: number }>();
  const [marking, setMarking] = useState<string>();
  const hasReader = useDocumentHandlers();
  const [documentBusy, setDocumentBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const selected = selectedMessage && selectedMessage.id === selectedMessageId ? selectedMessage : messages.find(message => message.id === selectedMessageId);
  const [displayBusy, setDisplayBusy] = useState<string>();
  const [remoteCount, setRemoteCount] = useState<{ id: string; count: number }>();
  const displayFormat = selected?.display?.format ?? 'auto';
  const useHtml = !!selected?.bodyHtml?.trim() && displayFormat !== 'text';
  const remoteImages = selected?.display?.remoteImages === true;
  const changeDisplay = async (patch: { format?: 'auto' | 'html' | 'text'; remoteImages?: boolean }) => {
    if (!selected || !onDisplay || displayBusy) return;
    const id = selected.id; setDisplayBusy(id); setActionError('');
    try { await onDisplay(id, patch); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : copy.readerError); }
    finally { setDisplayBusy(current => current === id ? undefined : current); }
  };
  const currentAccount = accounts.find(account => account.id === selectedAccountId);
  const selectedAccount = accounts.find(account => account.id === selected?.accountId) ?? currentAccount;
  const resultCount = searchState ? `${searchState.countExact === false ? copy.atLeast + " " : ''}${searchState.total}${searchState.countExact === undefined && searchState.hasMore ? '+' : ''}` : '';
  const jumpToFirst = previousIsFirst && !!onPreviousPage;
  const pagedList = hasMore || !!onPreviousPage;
  const partialResults = searchState?.complete === false || searchState?.countExact === false;
  const currentFolder = folders.find(folder => folder.path === selectedFolder);
  const folderName = currentFolder ? folderDisplay(currentFolder).label : selectedFolder || copy.mailbox;
  const filtering = !!query.trim() || unreadOnly || attachmentsOnly;
  const primaryFolders = folders.filter(folder => folderDisplay(folder).primary);
  const otherFolders = folders.filter(folder => !folderDisplay(folder).primary);
  const applyFilter = useEffectEvent((filter: MailViewFilter) => {
    if (!accounts.length) return;
    rememberPosition();
    if (draftsSelected) onFolder(selectedFolder);
    if (typeof filter.query === 'string') {
      const value = filter.query.trim();
      setQuery(value);
      if (value) onSearch?.(value, true, filter.flaggedOnly);
      else if (filter.flaggedOnly) onFilterStars(true, true);
      else onClearSearch?.();
    } else if (typeof filter.flaggedOnly === 'boolean' && filter.flaggedOnly !== flaggedOnly) onFilterStars(filter.flaggedOnly);
    if (typeof filter.unreadOnly === 'boolean') setUnreadOnly(filter.unreadOnly);
    if (typeof filter.attachmentsOnly === 'boolean') setAttachmentsOnly(filter.attachmentsOnly);
  });
  useEffect(() => window.workspace.onMailViewFilter(applyFilter), []);
  useEffect(() => { setQuery(searchState?.query ?? ''); }, [searchState?.query]);
  const listScope = listKey ?? JSON.stringify([selectedAccountId, selectedFolder, searchState?.query]);
  useEffect(() => { setShowDetail(false); }, [listScope, draftsSelected]);
  useEffect(() => {
    if (focusVersion !== activatedVersion.current && selectedMessageId) {
      activatedVersion.current = focusVersion;
      externallyOpenedId.current = selectedMessageId;
      // In the split view, show the matching row alongside the opened mail.
      const list = messageList.current;
      if (list?.clientHeight && !backButton.current?.getClientRects().length) {
        mailRow(list, selectedMessageId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      setShowDetail(true);
    }
  }, [focusVersion, selectedMessageId]);
  useEffect(() => { setActionError(''); setShowDetails(false); }, [selectedAccountId, selectedFolder, selectedMessageId]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => { if (moreMenu.current?.open && !moreMenu.current.contains(event.target as Node)) moreMenu.current.open = false; };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !moreMenu.current?.open) return;
      event.preventDefault(); moreMenu.current.open = false; moreMenu.current.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
  }, []);
  const filteredMessages = useMemo(() => {
    const words = searchState ? [] : query.trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
    return messages.filter(message => {
      if (unreadOnly && message.read) return false;
      if (attachmentsOnly && !message.attachments.length) return false;
      if (!words.length) return true;
      const content = `${message.from}\n${message.to}\n${message.subject}\n${message.preview ?? ''}\n${message.bodyText}`.toLocaleLowerCase(locale);
      return words.every(word => content.includes(word));
    });
  }, [messages, query, unreadOnly, attachmentsOnly, searchState, locale]);
  // A minimized window or a single-pane reader does not show the inbox.
  // Wait until its unfiltered list is actually visible before clearing the dot.
  useEffect(() => {
    const list = messageList.current;
    if (!inboxNoticeId || !list || filtering) return;
    let active = true;
    const acknowledge = () => {
      if (!active || document.hidden || !list.clientHeight) return;
      active = false;
      void window.workspace.acknowledgeModuleAttention('ovd-mail', [inboxNoticeId]).catch(() => {});
    };
    const observer = new ResizeObserver(acknowledge);
    observer.observe(list);
    document.addEventListener('visibilitychange', acknowledge);
    return () => { active = false; observer.disconnect(); document.removeEventListener('visibilitychange', acknowledge); };
  }, [inboxNoticeId, filtering]);
  const listedIds = filteredMessages.map(message => message.id).join('\n');
  useEffect(() => {
    const root = messageList.current;
    if (!root || !listedIds || draftsSelected || !onVisibleMessages) {
      onVisibleMessages?.([]);
      return;
    }
    const visible = new Set<string>();
    let reportedIds: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.messageId;
        if (id) { if (entry.isIntersecting) visible.add(id); else visible.delete(id); }
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        const ids = listedIds.split('\n').filter(id => visible.has(id));
        const key = ids.join('\n');
        if (reportedIds !== key) { reportedIds = key; onVisibleMessages(ids); }
      }, 60);
    }, { root, rootMargin: '100px 0px' });
    for (const row of root.querySelectorAll('[data-message-id]')) observer.observe(row);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [listedIds, draftsSelected, showDetail, onVisibleMessages]);
  function listDate(message: ImapMessage): string | undefined {
    const value = dateBasis === 'received' ? message.receivedAt : message.date;
    return value && !Number.isNaN(new Date(value).getTime()) ? value : undefined;
  }
  function listDateGroup(message: ImapMessage): string {
    const value = listDate(message);
    return value ? dateGroup(value) : dateBasis === 'received' ? copy.missingReceivedDate : copy.missingSentDate;
  }

  // Keep the folder bookmark even during a long detour through search results.
  // Entries retain only an ID and offsets; MailWorkspace owns the actual page.
  const history = searchState ? positions.current.results : positions.current.folder;
  const pageKey = JSON.stringify([listScope, pageOffset, unreadOnly, attachmentsOnly, searchState ? '' : query.trim()]);

  const organization = useMailOrganization(filteredMessages, selectedAccountId, folders, draftsSelected ? 'drafts' : `${pageKey}:${focusVersion}`);
  const allowAction = !loading && !loadingMore && !organization.busy;
  const showActions = !draftsSelected && !organization.selecting && !!selected;
  const canReply = !!selected?.bodyLoaded && !bodyLoading && !preparingDraft && allowAction;

  function rememberPosition(focusId?: string) {
    const list = messageList.current;
    if (!list?.clientHeight || !listedIds || lastRenderedList.current?.key !== pageKey) return;
    const anchor = visibleAnchor(list);
    const previous = history.get(pageKey);
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('[data-message-id]') : null;
    history.delete(pageKey);
    history.set(pageKey, {
      top: list.scrollTop, anchorId: anchor?.dataset.messageId,
      anchorOffset: anchor ? anchor.getBoundingClientRect().top - list.getBoundingClientRect().top : 0,
      focusId: focusId ?? (focused && list.contains(focused) ? focused.dataset.messageId : previous?.focusId)
    });
    if (history.size > 64) history.delete(history.keys().next().value!);
  }

  useLayoutEffect(() => {
    const list = messageList.current;
    if (!list?.clientHeight || (!listedIds && loading)) {
      lastRenderedList.current = undefined;
      return;
    }
    const previous = lastRenderedList.current;
    if (previous?.key === pageKey && previous.ids === listedIds && !returnFocusToList.current) return;
    // Focus the nearest remaining message when a move or star change removes a row.
    // Avoid opening it automatically, which would mark an unrelated message as read.
    if (previous?.key === pageKey && focusedRow.current && document.activeElement === document.body
      && !mailRow(list, focusedRow.current)) {
      const index = previous.ids.split('\n').indexOf(focusedRow.current);
      if (index >= 0) returnFocusToList.current = filteredMessages[Math.min(index, filteredMessages.length - 1)]?.id ?? true;
    }
    const bookmark = history.get(pageKey);
    const anchor = mailRow(list, bookmark?.anchorId);
    if (anchor && bookmark) list.scrollTop += anchor.getBoundingClientRect().top - list.getBoundingClientRect().top - bookmark.anchorOffset;
    else list.scrollTop = bookmark?.top ?? 0;
    lastRenderedList.current = { key: pageKey, ids: listedIds };
    const trigger = paginationTrigger.current;
    const paged = trigger && trigger.key !== pageKey;
    if (returnFocusToList.current || (paged && document.activeElement === trigger.control)) {
      const row = mailRow(list, bookmark?.focusId);
      const bounds = list.getBoundingClientRect(), rect = row?.getBoundingClientRect();
      const visibleRow = rect && rect.bottom > bounds.top && rect.top < bounds.bottom ? row : null;
      const requestedRow = typeof returnFocusToList.current === 'string' ? mailRow(list, returnFocusToList.current) : null;
      requestedRow?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      (requestedRow ?? visibleRow ?? anchor ?? visibleAnchor(list) ?? listHeading.current)?.focus({ preventScroll: true });
    }
    if (paged) paginationTrigger.current = undefined;
    returnFocusToList.current = false;
  }, [pageKey, listedIds, history, loading, showDetail, draftsSelected]);

  useLayoutEffect(() => {
    if (showDetail && backButton.current?.getClientRects().length) backButton.current.focus({ preventScroll: true });
  }, [showDetail, selected?.id]);

  useEffect(() => { if (!loadingMore) paginationTrigger.current = undefined; }, [loadingMore]);

  function returnToList() {
    const external = externallyOpenedId.current;
    returnFocusToList.current = external && external === selectedMessageId ? external : true;
    externallyOpenedId.current = undefined;
    setShowDetail(false);
  }
  function chooseMessage(id: string) {
    if (organization.selecting) { organization.toggle(id); return; }
    externallyOpenedId.current = undefined;
    focusedRow.current = id;
    rememberPosition(id);
    onSelect(id);
    setShowDetail(true);
  }
  function changePage(control: HTMLButtonElement, keyboard: boolean, navigate?: () => void) {
    if (!navigate || loading || loadingMore) return;
    rememberPosition();
    paginationTrigger.current = keyboard ? { key: pageKey, control } : undefined;
    navigate();
  }
  function updateQuery(value: string) { rememberPosition(); if (draftsSelected) onFolder(selectedFolder); setQuery(value); }
  function submitSearch() { rememberPosition(); if (query.trim()) onSearch?.(query.trim()); else onClearSearch?.(); }
  function clearSearch() { setQuery(''); onClearSearch?.(); }
  async function useAttachment(message: ImapMessage, index: number, action: 'open' | 'reference') {
    if (documentBusy) return;
    setDocumentBusy(true);
    setActionError('');
    const source = mailAttachmentSource(message.id, index);
    try {
      if (action === 'open') await window.workspace.openDocument(source);
      else await window.workspace.referenceDocument(source);
    } catch (reason) { setActionError(reason instanceof Error ? reason.message : copy.readerError); }
    finally { setDocumentBusy(false); }
  }
  async function downloadAttachment(message: ImapMessage, index: number) {
    if (!onDownloadAttachment || downloading) return;
    setActionError(''); setDownloading({ messageId: message.id, index });
    try { await onDownloadAttachment(message, index); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : copy.downloadFailed); }
    finally { setDownloading(undefined); }
  }
  async function toggleRead(message: ImapMessage) {
    if (!onToggleRead || marking) return;
    setActionError(''); setMarking(message.id);
    try { await onToggleRead(message); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : copy.readFailed); }
    finally { setMarking(undefined); }
  }
  if (!accounts.length) return <div className="imap-mail imap-mail--setup">
    <header className="imap-commandbar" role="group" aria-label={copy.mailActions}>
      <button type="button" className="imap-compose" onClick={onSettings}><Plus size={16} /><span>{copy.addAccount}</span></button>
    </header>
    {draftsView}
  </div>;

  const folderButton = (folder: ImapFolder) => {
    const { label, Icon } = folderDisplay(folder);
    const active = !searchState && !draftsSelected && folder.path === selectedFolder;
    return <button key={folder.path} type="button" className={active ? 'selected' : ''} aria-current={active ? 'page' : undefined} disabled={loading || !folder.selectable} title={folder.selectable ? folder.path : copy.unavailableFolder(folder.path)} onClick={() => onFolder(folder.path)}><Icon size={16} /><span>{label}</span></button>;
  };
  const accountChoice = <select aria-label={copy.accountLabel} value={selectedAccountId} onChange={event => onAccount(event.target.value)} disabled={loading}>
    {accounts.map(account => <option key={account.id} value={account.id}>{account.name || account.email} · {account.email}</option>)}
  </select>;
  const folderChoice = <select aria-label={copy.folderLabel} value={draftsSelected ? '__local_drafts__' : selectedFolder} onChange={event => event.target.value === '__local_drafts__' ? onDrafts() : onFolder(event.target.value)} disabled={loading}>
    {!folders.length && <option value="">{copy.noFolders}</option>}
    <option value="__local_drafts__">{copy.localDrafts}</option>
    {folders.map(folder => <option key={folder.path} value={folder.path} disabled={!folder.selectable}>{folderDisplay(folder).label}</option>)}
  </select>;

  return <div className={`imap-mail${showDetail && selected && !draftsSelected ? ' imap-mail--detail' : ''}${draftsSelected ? ' imap-mail--drafts' : ''}`}>
    <header className="imap-commandbar" role="group" aria-label={copy.mailActions}>
      {selected && !draftsSelected && <button ref={backButton} type="button" className="imap-back" aria-label={copy.backToMessages} title={copy.backToMessages} onClick={returnToList}><ArrowLeft size={15} /><span>{copy.messages}</span></button>}
      <button type="button" className="imap-compose" disabled={preparingDraft} aria-label={onCompose ? copy.newMessage : copy.addAccount} title={onCompose ? copy.newMessage : copy.addAccount} onClick={onCompose ?? onSettings}><PenLine size={16} /><span>{onCompose ? copy.newMessage : copy.addAccount}</span></button>
      <form className="imap-search" role="search" aria-label={copy.searchMail} onSubmit={event => { event.preventDefault(); submitSearch(); }}>
        <input ref={searchInput} type="search" aria-label={onSearch ? copy.searchMailbox : copy.searchLoaded} placeholder={onSearch ? copy.searchPlaceholder : copy.searchLoadedPlaceholder} value={query} onChange={event => updateQuery(event.target.value)} />
        {query && <button type="button" onClick={() => { clearSearch(); searchInput.current?.focus(); }} aria-label={copy.clearSearch} title={copy.clearSearch}><X size={15} /></button>}
        <button type="submit" aria-label={copy.searchMail} title={copy.searchMail}><Search size={16} /></button>
      </form>
      {showActions && <div className="imap-selected-actions" role="group" aria-label={selected.subject || copy.noSubject}>
        {onReply && <>
          <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'reply')} aria-label={copy.replyAction} title={copy.openReply}><Reply size={16}/></button>
          <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'reply_all')} aria-label={copy.replyAll} title={copy.replyAll}><ReplyAll size={16}/></button>
          <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'forward')} aria-label={copy.forward} title={copy.forward}><Forward size={16}/></button>
        </>}
        {onToggleRead && <button type="button" disabled={!!marking || !allowAction} onClick={() => void toggleRead(selected)} title={selected.read ? copy.markUnread : copy.markRead} aria-label={selected.read ? copy.markUnread : copy.markRead}>{selected.read ? <MailOpen size={16} /> : <MailCheck size={16} />}</button>}
        {organization.controls([selected], !allowAction)}
      </div>}
      <button className="imap-refresh" type="button" disabled={!allowAction || !selectedAccountId} onClick={onRefresh} title={copy.refreshMailbox} aria-label={copy.refreshMailbox}><RefreshCw size={16} className={loading ? 'imap-spin' : ''} /><span>{copy.refresh}</span></button>
      <details ref={moreMenu} className="imap-more" onBlur={event => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}><summary aria-label={copy.moreActions} title={copy.moreActions}><MoreHorizontal size={19} /></summary><div><button type="button" onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onDrafts(); }}><FileText size={15} />{copy.localDrafts}</button><button type="button" onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onSettings(); }}><Settings size={15} />{copy.manageAccounts}</button></div></details>
    </header>
    {organization.notice}
    {queryControls}
    <div className="imap-mail-body">
      <aside className="imap-sidebar" aria-label={copy.accountAndFolders}>
        <div className="imap-account">{accounts.length > 1 ? accountChoice : <div className="imap-account-single" title={currentAccount ? `${currentAccount.name} · ${currentAccount.email}` : copy.addAccount}><span className="imap-account-avatar" aria-hidden="true">{initials(currentAccount?.name || currentAccount?.email || 'Mail')}</span><strong>{currentAccount?.name || currentAccount?.email || copy.noAccount}</strong><span className="imap-account-address">{currentAccount?.email || copy.addAccount}</span></div>}</div>
        <nav className="imap-folders" aria-label={copy.folderLabel}>
          <span className="imap-section-heading">{copy.foldersHeading}</span>
          {primaryFolders.map(folderButton)}
          <button type="button" className={draftsSelected ? 'selected' : ''} aria-current={draftsSelected ? 'page' : undefined} onClick={onDrafts} title={copy.localDraftsHint}><FileText size={16} /><span>{copy.localDrafts}</span>{draftCount > 0 && <small>{draftCount}</small>}</button>
          {otherFolders.length > 0 && <span className="imap-section-heading imap-extra-heading">{copy.moreFoldersHeading}</span>}
          {otherFolders.map(folderButton)}
          {!folders.length && !loading && <p>{copy.foldersEmpty}</p>}
        </nav>
        {(loading || error) && <div className="imap-sidebar-footer" role="status"><span className={`imap-connection-dot${error ? ' has-error' : ''}`} /><span>{loading ? copy.refreshing : copy.errorOccurred}</span></div>}
      </aside>
      <div className="imap-mobile-controls">{accountChoice}{folderChoice}</div>
      {draftsSelected ? <div className="imap-drafts-panel">{draftsView}</div> : <>
        <section className="imap-list-panel" aria-label={copy.messageList} onKeyDown={event => {
          if (event.key === 'Escape' && organization.selecting) {
            event.preventDefault();
            organization.closeSelection();
          }
        }}>
          <header className="imap-list-header">
            <div>
              <h2 ref={listHeading} tabIndex={-1} title={searchState ? searchState.scope : folderName}>{searchState ? searchState.title || copy.searchResults : folderName}</h2>
              {searchState && (!pagedList || partialResults) && <p title={searchState.scope}>
                {copy.shortLoaded(messages.length)}{partialResults && ' ' + copy.partialResult}
              </p>}
              {filtering && !searchState && <p title={copy.matchesIn(filteredMessages.length, messages.length)}>{copy.matchCount(filteredMessages.length)}</p>}
            </div>
            {!searchState?.stale && (searchState || !pagedList) && <span className="imap-count" title={searchState ? copy.totalMatches(resultCount) : copy.loadedCount(filtering ? filteredMessages.length : messages.length)}>
              {searchState ? resultCount : filtering ? filteredMessages.length : messages.length}
            </span>}
          </header>
          {searchState && <div className="imap-search-result-bar"><button type="button" onClick={() => { returnFocusToList.current = true; clearSearch(); }}><ArrowLeft size={13} /> {copy.backToFolder}</button><span title={searchState.scope}>{searchState.description || searchState.query || copy.serverFilter}</span><details className="imap-result-details"><summary>{copy.scope}</summary><p>{searchState.scope}</p></details></div>}
          {organization.selecting ? organization.batchToolbar(loading || loadingMore) :
            <div className="imap-list-filters" aria-label={copy.messageFilters}>
              <div className="imap-list-tabs">
                <button type="button" aria-pressed={!unreadOnly && searchState?.read === undefined} disabled={loading || loadingMore}
                  onClick={() => { setUnreadOnly(false); onClearReadFilter(); }}>{copy.all}</button>
                <button type="button" aria-pressed={unreadOnly || searchState?.read !== undefined}
                  onClick={() => { if (searchState?.read === undefined) setUnreadOnly(true); }}>{searchState?.read ? copy.read : copy.unread}</button>
              </div>
              <button type="button" className="imap-attachment-filter" disabled={loading || loadingMore || !selectedAccountId} aria-pressed={flaggedOnly}
                onClick={() => { rememberPosition(); onFilterStars(!flaggedOnly); }} title={copy.starFilter} aria-label={copy.starFilter}><Star size={15} fill={flaggedOnly ? 'currentColor' : 'none'}/></button>
              <button type="button" className="imap-attachment-filter" aria-pressed={attachmentsOnly} onClick={() => setAttachmentsOnly(value => !value)} title={copy.attachmentsOnly} aria-label={copy.hasAttachment}><Paperclip size={15} /></button>
              <button ref={organization.selectButton} type="button" className="imap-attachment-filter" disabled={!filteredMessages.length || !allowAction} onClick={organization.start} title={copy.selectMultiple} aria-label={copy.selectMultiple}><ListChecks size={16}/></button>
            </div>}
          {searchState?.stale && !loadingMore && <button className="imap-reload-results" type="button" disabled={!allowAction} onClick={onRefresh}>{copy.resultsChanged}</button>}
          {filtering && !searchState && <p className="imap-search-scope">{filteredMessages.length} {copy.of} {messages.length} {copy.loadedMessages}{query.trim() && onSearch ? " " + copy.enterToSearch : ''}</p>}
          {searchState && (unreadOnly || attachmentsOnly) && <p className="imap-search-scope">{filteredMessages.length} {copy.of} {messages.length} {copy.loadedMatches}</p>}
          {error && <div className="imap-error" role="alert">{error}</div>}
          {(loading || searchState?.loading) && <p className="imap-list-status" role="status">{searchState?.loading ? copy.searching : copy.loadingMessages}</p>}
          {!loading && !error && !searchState?.stale && messages.length === 0 && <p className="imap-list-status">{searchState ? copy.noMatches : copy.emptyFolder}</p>}
          {!loading && !error && messages.length > 0 && filtering && filteredMessages.length === 0 && <p className="imap-list-status" role="status">{copy.emptyFiltered}</p>}
          <div className="imap-message-list" ref={messageList} onScroll={() => rememberPosition()}>
            {filteredMessages.map((message, index) => {
              const value = listDate(message), label = dateBasis === 'received' ? copy.receivedTime : copy.sentDate;
              const preview = (message.preview || (message.bodyLoaded ? message.bodyText : '')).replace(/\s+/g, ' ').trim();
              const checked = organization.selection?.has(message.id) ?? false;
              const active = organization.selecting ? checked : message.id === selectedMessageId;
              const starLabel = (message.flagged ? copy.unflag : copy.flag) + ' · ' + (message.subject || copy.noSubject);
              return <Fragment key={message.id}>
                {(index === 0 || listDateGroup(filteredMessages[index - 1]) !== listDateGroup(message)) && <div className="imap-date-group" title={label}>{listDateGroup(message)}</div>}
                <div className="imap-row" onFocus={() => { focusedRow.current = message.id; }}>
                  <button type="button" className={`imap-message-row${active ? ' selected' : ''}${!message.read ? ' unread' : ''}`} data-message-id={message.id}
                    aria-pressed={active} draggable={!organization.selecting} onDragStart={event => writeMailDrag(event.dataTransfer, message.id)}
                    title={organization.selecting ? undefined : copy.dragHint} onClick={() => chooseMessage(message.id)}>
                    <span className="imap-row-unread">{!message.read && <span className="imap-unread-dot" aria-label={copy.unread} />}</span>
                    <span className="imap-message-content"><span className="imap-message-top"><strong>{senderName(message.from)}</strong><time dateTime={value} title={value ? `${label}: ${formatDate(value, true)}` : copy.unknownDate(label)}>{value ? formatDate(value) : copy.unknown}</time></span><span className="imap-message-subject-line"><span className="imap-message-subject">{message.subject || copy.noSubject}</span>{message.attachments.length > 0 && <span className="imap-message-flags" title={`${message.attachments.length} ${message.attachments.length === 1 ? copy.attachment : copy.attachments}`}><Paperclip size={12} aria-label={copy.hasAttachment}/><span>{message.attachments.length}</span></span>}</span>{preview && <span className="imap-message-preview">{preview}</span>}</span>
                  </button>
                  {organization.selecting ? <span className="imap-row-check" aria-hidden="true">{checked ? <CheckSquare2 size={15}/> : <Square size={15}/>}</span> :
                    <button className="imap-star" type="button" aria-label={starLabel} title={starLabel} aria-pressed={!!message.flagged} aria-disabled={!allowAction}
                      onClick={() => { if (allowAction) { focusedRow.current = message.id; organization.toggleStar(message); } }}><Star size={14} fill={message.flagged ? 'currentColor' : 'none'}/></button>}
                </div>
              </Fragment>;
            })}
          </div>
          {pagedList && <nav className="imap-page-navigation" aria-label={copy.messagePages}>
            <span role="status">{loadingMore ? copy.loading : messages.length > 0 ? copy.messageRange(pageOffset + 1, pageOffset + messages.length) : copy.shortLoaded(0)}</span>
            <button type="button" aria-label={jumpToFirst ? copy.firstPage : copy.previousPage} title={jumpToFirst ? copy.firstPage : copy.previousPage} aria-disabled={!onPreviousPage || loading || loadingMore}
              onClick={event => changePage(event.currentTarget, event.detail === 0, onPreviousPage)}>{jumpToFirst ? <ChevronsLeft size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}</button>
            <button type="button" aria-label={copy.nextPage} title={copy.nextPage} aria-disabled={!hasMore || loading || loadingMore}
              onClick={event => changePage(event.currentTarget, event.detail === 0, hasMore ? onLoadMore : undefined)}><ChevronRight size={16} aria-hidden="true" /></button>
          </nav>}
        </section>
        <section className="imap-detail" aria-label={copy.openMessage}>
          {selected ? <div key={selected.id} className="imap-detail-scroll"><article className="imap-detail-body">
            {(actionError || error) && <p className="imap-error imap-action-error" role="alert">{actionError || error}</p>}
            <div className="imap-reader-title">
              <h2 draggable onDragStart={event => writeMailDrag(event.dataTransfer, selected.id)} title={copy.dragHint}>{selected.subject || copy.noSubject}</h2>
              {!organization.selecting && <button className="imap-star" type="button" aria-label={selected.flagged ? copy.unflag : copy.flag} title={selected.flagged ? copy.unflag : copy.flag}
                aria-pressed={!!selected.flagged} aria-disabled={!allowAction} onClick={() => { if (allowAction) organization.toggleStar(selected); }}><Star size={16} fill={selected.flagged ? 'currentColor' : 'none'}/></button>}
              <button type="button" className="imap-details-toggle" aria-expanded={showDetails} onClick={() => setShowDetails(value => !value)}>{copy.details} <ChevronDown size={14} className={showDetails ? 'expanded' : ''} /></button>
            </div>
            <div className="imap-sender-line"><div className="imap-avatar" aria-hidden="true">{initials(selected.from)}</div><div className="imap-sender"><strong>{senderName(selected.from)}</strong><small title={selected.from}>{senderAddress(selected.from)}</small></div><time dateTime={selected.date} title={copy.sentDate}>{formatDate(selected.date, true)}</time></div>
            <div className="imap-recipient-line"><span>{copy.to}</span><span title={selected.to}>{selected.to || copy.noRecipientSpecified}</span></div>
            {showDetails && <dl className="imap-metadata"><div><dt>{copy.from}</dt><dd>{selected.from}</dd></div><div><dt>{copy.to}</dt><dd>{selected.to || copy.unspecified}</dd></div>{selected.cc && <div><dt>CC</dt><dd>{selected.cc}</dd></div>}<div><dt>{copy.account}</dt><dd>{selectedAccount?.email}</dd></div>{selected.folder && <div><dt>{copy.folder}</dt><dd>{selected.folder}</dd></div>}{selected.receivedAt && <div><dt>{copy.received}</dt><dd>{formatDate(selected.receivedAt, true)}</dd></div>}{selected.messageId && <div><dt>{copy.messageId}</dt><dd>{selected.messageId}</dd></div>}</dl>}
            {selected.attachments.length > 0 && <div className="imap-attachments"><h3><Paperclip size={13} />{selected.attachments.length} {selected.attachments.length === 1 ? copy.attachment : copy.attachments}</h3><div className="imap-attachment-list">{selected.attachments.map((attachment, index) => {
              const available = hasReader(documentMediaType(attachment.name, attachment.mediaType));
              const name = attachment.name || copy.attachment;
              return <div className="imap-attachment" key={attachment.part} draggable={available} onDragStart={event => {
                if (available) writeDocumentDrag(event.dataTransfer, mailAttachmentSource(selected.id, index));
              }}>
                <FileText size={20} aria-hidden="true"/><div><span title={name}>{name}</span><small>{formatSize(attachment.size)}</small></div>
                {available && <>
                  <button type="button" disabled={documentBusy} onClick={() => void useAttachment(selected, index, 'open')} title={copy.openNamed(name)} aria-label={copy.openNamed(name)}><ExternalLink size={16}/></button>
                  <button type="button" disabled={documentBusy} onClick={() => void useAttachment(selected, index, 'reference')} title={copy.referenceNamed(name)} aria-label={copy.referenceNamed(name)}><Link2 size={16}/></button>
                </>}
                {onDownloadAttachment && <button type="button" disabled={!!downloading || loading} onClick={() => void downloadAttachment(selected, index)} aria-label={copy.downloadNamed(name)} title={copy.download}><Download size={16}/>{downloading?.messageId === selected.id && downloading.index === index && <span>{copy.loading}</span>}</button>}
              </div>;
            })}</div></div>}
            {textReaderId !== selected.id && selected.bodyLoaded && !bodyLoading && selected.bodyHtml?.trim() && <div className="mail-reader-controls" aria-label={copy.readingMode}>
              <div className="mail-reader-format" role="group" aria-label={copy.messageFormat}>
                <button type="button" aria-pressed={useHtml} disabled={!onDisplay || !!displayBusy} onClick={() => void changeDisplay({ format: 'html' })}>HTML</button>
                <button type="button" aria-pressed={!useHtml} disabled={!onDisplay || !!displayBusy} onClick={() => void changeDisplay({ format: 'text' })}>Text</button>
              </div>
              {useHtml && ((remoteCount?.id === selected.id && remoteCount.count > 0) || remoteImages) && <button type="button" className="mail-reader-images" disabled={!onDisplay || !!displayBusy} title={remoteImages ? undefined : copy.externalImageHint} onClick={() => void changeDisplay({ remoteImages: !remoteImages })}>{remoteImages ? copy.hideImages : `${copy.loadImages}${remoteCount?.id === selected.id ? ` (${remoteCount.count})` : ''}`}</button>}
            </div>}
            {textReaderId === selected.id ? <MailTextReader key={`${selected.id}:${readerTarget?.version ?? 0}`} emailId={selected.id} initialCursor={readerTarget?.cursor} pageSize={readerTarget?.limit} onClose={() => setReaderTarget(undefined)}/> : bodyLoading ? <div className="imap-body-text" role="status">{copy.loadingMessage}</div> : selected.bodyLoaded ? useHtml ? <HtmlMailBody largeText={largeText} html={selected.bodyHtml!} remoteImages={remoteImages} inlineImages={selected.inlineImages} onRemoteImagesCount={count => setRemoteCount(current => current?.id === selected.id && current.count === count ? current : { id: selected.id, count })} onOpenLink={onOpenLink ? url => onOpenLink(selected.id, url) : undefined} /> : <div className="imap-body-text">{selected.bodyText || copy.noText}</div> : <div className="imap-body-text">{copy.messageRetry}</div>}
            {textReaderId !== selected.id && !bodyLoading && (useHtml ? selected.htmlTruncated : selected.truncated) && <div className="mail-text-more"><button type="button" onClick={() => setReaderTarget({ emailId: selected.id })}>{copy.readFull}</button></div>}
            {onReply && !organization.selecting && selected.bodyLoaded && !bodyLoading && <div className="imap-message-footer">
              <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'reply')}><Reply size={16} />{copy.replyAction}</button>
              <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'reply_all')}><ReplyAll size={16} />{copy.replyAll}</button>
              <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'forward')}><Forward size={16} />{copy.forward}</button>
              {(selected.attachments.length > 0 || selected.attachmentsTruncated) &&
                <button type="button" disabled={!canReply} onClick={() => onReply(selected, 'forward', false)}>{copy.forwardText}</button>}
            </div>}
          </article></div> : <div className="imap-detail-empty"><span aria-hidden="true"><Mail size={24} /></span><p>{copy.selectMessage}</p></div>}
        </section>
      </>}
    </div>
  </div>;
}
