import { useUiLocale } from '../../../src/locale';
import { useModuleAttention } from '../../../src/ModuleAttentionDot';
import { mailText } from './mail-locale';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ImapMailView } from './ImapMailView';
import { MailQueryControls } from './MailQueryControls';
import { useMailPreviews } from './use-mail-previews';
import type { ImapFolder, ImapMessage, ImapPageCursor, MailAccountSummary, MailPreview } from '../../../shared/mail';
import type { MailOrganizeResult } from '../../../shared/mail-organize';
import { mailMessageMetadata } from '../../../shared/mail';
import type { MailCountRequest, MailCountResult, MailQueryRequest, MailQueryResult } from '../../../shared/mail-query';
import { draftCollection } from '../../../shared/draft-status';
import type { Draft, MailNavigationTarget } from '../../../shared/model';
import './mail-workspace.css';

type MailOpenRequest = MailNavigationTarget & { refreshVersion: number };
type PageStart<Cursor> = { offset: number; cursor?: Cursor };
const firstPage = { offset: 0 };
const maxFolderBookmarks = 100;

type QueryView = {
  key: number;
  text: string;
  quickStar?: boolean;
  stale?: boolean;
  request: MailQueryRequest;
  result: MailQueryResult;
  offset: number;
};

function readerBody(message: ImapMessage) {
  const { id, bodyText, bodyHtml, htmlTruncated, inlineImages, bodyLoaded, truncated } = message;
  return { id, bodyText, bodyHtml, htmlTruncated, inlineImages, bodyLoaded, truncated };
}

export function MailWorkspace({ drafts, largeText }: { drafts: Draft[]; largeText: boolean }) {
  const locale = useUiLocale();
  const copy = mailText[locale];
  const [mode, setMode] = useState<'loading' | 'real' | 'drafts'>('loading');
  const [accounts, setAccounts] = useState<MailAccountSummary[]>([]);
  const [accountId, setAccountId] = useState('');
  const [folders, setFolders] = useState<ImapFolder[]>([]);
  const [folder, setFolder] = useState('');
  const [messages, setMessages] = useState<ImapMessage[]>([]);
  const [selection, setSelection] = useState<ImapMessage>();
  const messageId = selection?.id;
  const [selectedBody, setSelectedBody] = useState<ReturnType<typeof readerBody>>();
  const selectedId = useRef<string | undefined>(undefined);
  const bodyRequestVersion = useRef(0);
  const setSelectionMetadata = useCallback((message?: ImapMessage) => {
    if (!message && selectedId.current) {
      bodyRequestVersion.current++;
      void window.workspace.cancelMailBody().catch(() => {});
    }
    selectedId.current = message?.id;
    setSelection(message ? mailMessageMetadata(message) : undefined);
    setSelectedBody(current => current?.id === message?.id ? current : undefined);
  }, []);
  const [bodyLoading, setBodyLoading] = useState<string>();
  const [textReadRequest, setTextReadRequest] = useState<{ emailId: string; cursor?: string; limit?: number; version: number }>();
  useEffect(() => window.workspace.onShowMailText(request => setTextReadRequest(previous => ({ ...request, version: (previous?.version ?? 0) + 1 }))), []);
  const [query, setQuery] = useState<QueryView>();
  const queryResults = query?.result;
  const folderSelection = useRef<ImapMessage | undefined>(undefined);
  const [countResult, setCountResult] = useState<MailCountResult>();
  const [queryBusy, setQueryBusy] = useState(false);
  const [queryLoadingMore, setQueryLoadingMore] = useState(false);
  const [pendingSearchQuery, setPendingSearchQuery] = useState('');
  const searchVersion = useRef(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<ImapPageCursor>();
  // Keep only the current page of rows. Bookmarks contain small opaque cursors.
  const [folderTrail, setFolderTrail] = useState<PageStart<ImapPageCursor>[]>([firstPage]);
  const folderPage = folderTrail[folderTrail.length - 1];
  const [failedPage, setFailedPage] = useState<'query' | 'folder'>();
  const pageFailed = failedPage === (query ? 'query' : 'folder');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const refreshVersion = useRef(0);
  const [foldersLoadedVersion, setFoldersLoadedVersion] = useState(0);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [foldersLoadedFor, setFoldersLoadedFor] = useState('');
  const [messagesLoadedFor, setMessagesLoadedFor] = useState<{ accountId: string; folder: string; noticeId?: string }>();
  const noticeId = useModuleAttention().find(item => item.moduleId === 'ovd-mail' && item.key === `inbox-${accountId}`)?.id;
  const [incomingOpen, setIncomingOpen] = useState<MailNavigationTarget>();
  const resultNavigation = useRef<MailNavigationTarget | undefined>(undefined);
  const [pendingOpen, setPendingOpen] = useState<MailOpenRequest>();
  const [focusVersion, setFocusVersion] = useState(0);
  const currentFolder = useRef({ accountId, folder });
  const listVersion = useRef(0);
  const loadMoreBusy = useRef(false);
  const pendingLookup = useRef<string | undefined>(undefined);
  useEffect(() => () => { bodyRequestVersion.current++; void window.workspace.cancelMailBody().catch(() => {}); }, []);
  currentFolder.current = { accountId, folder };
  const visibleMessages = queryResults?.messages ?? messages;
  const selectedMessage = selection && selectedBody?.id === selection.id ? { ...selection, ...selectedBody } : selection;

  const applyPreviews = useCallback((previews: MailPreview[]) => {
    const byId = new Map(previews.map(item => [item.emailId, item.preview]));
    const merge = (items: ImapMessage[]) => items.map(item => byId.has(item.id) ? { ...item, preview: byId.get(item.id)! } : item);
    setMessages(merge);
    setQuery(current => current && { ...current, result: { ...current.result, messages: merge(current.result.messages) } });
  }, []);
  const onVisibleMessages = useMailPreviews(visibleMessages, mode === 'real' && !loading && !queryBusy,
    JSON.stringify([accountId, folder, refresh, searchVersion.current, visibleMessages.map(message => message.id)]), applyPreviews);

  const updateMessage = useCallback((message: ImapMessage) => {
    const metadata = mailMessageMetadata(message);
    const replace = (items: ImapMessage[]) => items.map(item => item.id === message.id
      ? { ...metadata, preview: metadata.preview || item.preview } : item);
    setMessages(replace);
    if (folderSelection.current?.id === message.id) folderSelection.current = metadata;
    setQuery(current => current && { ...current, result: { ...current.result, messages: replace(current.result.messages) } });
    if (selectedId.current === message.id) {
      setSelection(metadata);
      if (message.bodyLoaded) setSelectedBody(readerBody(message));
    }
  }, []);
  const messageChanged = useEffectEvent((message: ImapMessage, reason?: 'read') => {
    updateMessage(message);
    if (reason !== 'read') return;
    if (countResult?.filter?.read !== undefined) setCountResult(undefined);
    const request = query?.request;
    if (request?.filter?.read === undefined || (request.accountId && message.accountId !== request.accountId)
      || (request.folders && (!message.folder || !request.folders.includes(message.folder)))) return;
    // Keep an open reader in place even when its row no longer matches.
    invalidateQuery(request.filter.read === message.read ? undefined : new Set([message.id]));
  });
  useEffect(() => window.workspace.onMailMessageChanged(messageChanged), []);

  const presentQuery = useEffectEvent(({ result, request }: { result: MailQueryResult; request: MailQueryRequest }) => {
    const version = ++searchVersion.current;
    if (!query) folderSelection.current = selection;
    setQuery(current => {
      const continuation = current && request.cursor && [current.result.nextCursor, current.result.previousCursor, current.request.cursor].includes(request.cursor);
      return { key: continuation ? current.key : version, text: request.filter?.text ?? '', result, request, offset: result.offset ?? 0 };
    });
    setIncomingOpen(undefined);
    setFailedPage(undefined); pendingLookup.current = undefined;
    setPendingSearchQuery(''); setCountResult(undefined); setQueryBusy(false); setQueryLoadingMore(false);
    setMode('real'); setSelectionMetadata(); setBodyLoading(undefined); setError(''); setPendingOpen(undefined);
  });
  useEffect(() => {
    const unsubscribe = window.workspace.onMailQueryResults(event => presentQuery(event));
    return () => { searchVersion.current++; pendingLookup.current = undefined; unsubscribe(); };
  }, []);

  const openRequested = useEffectEvent((request: MailNavigationTarget) => {
    resultNavigation.current = request.requestId ? request : undefined;
    pendingLookup.current = undefined;
    const found = request.messageId && visibleMessages.find(row => row.id === request.messageId);
    if (request.messageId && !request.refresh && (found || query)) {
      setMode('real'); setPendingOpen(undefined);
      const show = (message: ImapMessage) => { selectMessage(message); setFocusVersion(value => value + 1); };
      if (found) show(found);
      else {
        const token = crypto.randomUUID(); pendingLookup.current = token;
        void window.workspace.getCachedMail(request.accountId, request.folder, request.messageId).then(message => {
          if (pendingLookup.current === token) show(message);
        }).catch(reason => {
          if (pendingLookup.current === token) setError(reason instanceof Error ? reason.message : copy.messageGone);
        }).finally(() => { if (pendingLookup.current === token) pendingLookup.current = undefined; });
      }
      return;
    }
    const version = request.refresh ? ++refreshVersion.current : refreshVersion.current;
    clearSearch(false); setMode('real'); setPendingOpen({ ...request, refreshVersion: version });
    setAccountId(request.accountId);
    if (request.refresh) setRefresh(version);
  });
  // IPC can replay both a results page and an open request during mount.
  // Resolve the target against the committed page even when React batches both.
  useEffect(() => {
    if (!incomingOpen) return;
    setIncomingOpen(undefined);
    openRequested(incomingOpen);
  }, [incomingOpen]);
  useEffect(() => {
    let mounted = true;
    const load = (changed = false) => void window.workspace.listMailAccounts().then(items => {
      if (!mounted) return;
      setAccounts(items);
      setAccountsLoaded(true);
      setAccountId(current => items.some(item => item.id === current) ? current : items[0]?.id ?? '');
      setMode(current => changed && items.length ? 'real' : current === 'loading' ? 'real' : current);
      if (changed) {
        // Updates keep account IDs. Reload the visible mailbox with its new
        // connection details instead of retaining messages from the old config.
        searchVersion.current++;
        setQuery(undefined); folderSelection.current = undefined; setCountResult(undefined); setQueryBusy(false); setQueryLoadingMore(false); setPendingSearchQuery('');
        setPendingOpen(undefined); setSelectionMetadata(); setBodyLoading(undefined);
        setRefresh(++refreshVersion.current);
      }
    }).catch(() => { if (mounted) { setAccountsLoaded(true); setError(copy.accountsFailed); setMode('real'); setPendingOpen(undefined); } });
    const unsubscribe = window.workspace.onMailAccountsChanged(() => load(true));
    const unsubscribeReal = window.workspace.onShowRealMail(setIncomingOpen);
    load();
    return () => { mounted = false; unsubscribe(); unsubscribeReal(); };
  }, []);

  useEffect(() => {
    if (!accountId) { setFolders([]); setFolder(''); setMessages([]); setFoldersLoadedFor(''); setMessagesLoadedFor(undefined); return; }
    const previousFolder = foldersLoadedFor === accountId ? currentFolder.current.folder : '';
    let active = true;
    setLoading(true); setFolders([]); setMessages([]);
    if (!query) { setError(''); setSelectionMetadata(); setBodyLoading(undefined); }
    setFolder(''); setFoldersLoadedFor(''); setMessagesLoadedFor(undefined);
    void window.workspace.listMailFolders(accountId).then(items => {
      if (!active) return;
      setFolders(items);
      setFoldersLoadedFor(accountId); setFoldersLoadedVersion(refresh);
      const first = items.find(item => item.selectable && item.path === previousFolder)
        ?? items.find(item => item.selectable && (item.specialUse?.toLowerCase() === '\\inbox' || item.path.toLowerCase() === 'inbox')) ?? items.find(item => item.selectable);
      setFolder(first?.path ?? '');
      if (!first) setLoading(false);
    }).catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : copy.foldersFailed); setLoading(false); setPendingOpen(undefined); } });
    return () => { active = false; };
  }, [accountId, refresh]);

  useEffect(() => {
    const version = ++listVersion.current;
    setFolderTrail([firstPage]); setNextCursor(undefined); setFailedPage(undefined); setLoadingMore(false); loadMoreBusy.current = false;
    if (!accountId || !folder || foldersLoadedFor !== accountId) return;
    let active = true;
    setLoading(true); setMessages([]); setMessagesLoadedFor(undefined);
    if (!query) { setError(''); setSelectionMetadata(); setBodyLoading(undefined); }
    void window.workspace.listMailMessages(accountId, folder).then(page => { if (active && listVersion.current === version) { setMessages(page.messages); setNextCursor(page.nextCursor); setMessagesLoadedFor({ accountId, folder, noticeId }); setLoading(false); } })
      .catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : copy.messagesFailed); setLoading(false); setPendingOpen(undefined); } });
    return () => { active = false; listVersion.current++; };
  }, [accountId, folder, foldersLoadedFor]);

  async function fetchFolderPage(trail: PageStart<ImapPageCursor>[], action: 'page' | 'refresh' | 'background' = 'page') {
    if (loadMoreBusy.current || loading || !accountId || !folder) return;
    const version = ++listVersion.current;
    loadMoreBusy.current = true;
    if (action !== 'background') { setLoadingMore(true); setError(''); }
    try {
      if (action === 'refresh') {
        const updated = await window.workspace.listMailFolders(accountId);
        if (version !== listVersion.current) return;
        setFolders(updated);
        if (!updated.some(item => item.selectable && item.path === folder)) {
          setFolder(updated.find(item => item.selectable)?.path ?? '');
          setMessages([]); setMessagesLoadedFor(undefined); setSelectionMetadata(); setBodyLoading(undefined);
          setError(copy.folderRemoved);
          return;
        }
      }
      const start = trail[trail.length - 1];
      const page = await window.workspace.listMailMessages(accountId, folder, start.cursor);
      if (listVersion.current !== version) return;
      setMessages(page.messages); setNextCursor(page.nextCursor); setFolderTrail(trail);
      setMessagesLoadedFor({ accountId, folder, noticeId });
      setFailedPage(current => current === 'folder' ? undefined : current);
      const refreshed = page.messages.find(row => row.id === selectedId.current);
      if (refreshed) setSelectionMetadata(refreshed);
      else if (selection && selection.id === selectedId.current && page.messages.length
        && selection.folder === folder && selection.accountId === accountId && selection.uidValidity !== page.messages[0].uidValidity) {
        setSelectionMetadata(); setError(copy.messageGone);
      }
    } catch (reason) {
      if (version === listVersion.current) {
        setFailedPage('folder');
        const paging = trail[trail.length - 1].cursor || folderPage.cursor;
        setError(paging ? copy.pageUnavailable : reason instanceof Error ? reason.message : copy.messagesFailed);
      }
    } finally {
      if (version === listVersion.current) { loadMoreBusy.current = false; setLoadingMore(false); }
    }
  }
  const inboxPage = mode === 'real' && !query && !queryBusy && !loading && !loadingMore && !pendingOpen && !folderPage.cursor
    && !error && !failedPage && messagesLoadedFor?.accountId === accountId && messagesLoadedFor.folder === folder
    && (folder.toLowerCase() === 'inbox' || folders.some(item => item.path === folder && item.specialUse?.toLowerCase() === '\\inbox'));
  const needsRefresh = inboxPage && noticeId && noticeId !== messagesLoadedFor.noticeId;
  // A notice can arrive on another page or while a search is in front of the
  // inbox. Only acknowledge it after a successful, up-to-date load on return.
  useEffect(() => {
    if (needsRefresh) void fetchFolderPage(folderTrail, 'background');
  }, [needsRefresh, noticeId, accountId, messagesLoadedFor]);

  useEffect(() => {
    const accountAvailable = accounts.some(account => account.id === accountId);
    const folderAvailable = foldersLoadedFor === accountId && folders.some(item => item.path === folder && item.selectable);
    if (mode === 'loading' || !accountAvailable || !folderAvailable) {
      window.workspace.reportMailView(null);
      return;
    }
    const selected = mode === 'real' ? selection : undefined;
    const view = selected ? {
      accountId: selected.accountId ?? accountId, folder: selected.folder ?? folder, messageId: selected.id
    } : { accountId, folder };
    const target = resultNavigation.current;
    const confirmed = target && target.accountId === view.accountId && target.folder === view.folder && target.messageId === view.messageId;
    window.workspace.reportMailView(view, confirmed ? target.requestId : undefined);
    if (confirmed) resultNavigation.current = undefined;
  }, [mode, accounts, accountId, folder, folders, foldersLoadedFor, selection, focusVersion]);
  useEffect(() => () => window.workspace.reportMailView(null), []);

  const openSettings = () => void window.workspace.openMailSettings().catch(reason => setError(String(reason)));
  const [preparingDraft, setPreparingDraft] = useState(false);
  async function openDraft(message?: ImapMessage, mode?: 'reply' | 'reply_all' | 'forward', includeAttachments?: boolean) {
    if (preparingDraft) return;
    setPreparingDraft(true); setError('');
    try { await window.workspace.createMailDraft(message?.accountId ?? accountId, message?.id, mode, includeAttachments); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPreparingDraft(false); }
  }
  function selectMessage(selected: ImapMessage) {
    const id = selected.id, version = ++bodyRequestVersion.current;
    void window.workspace.cancelMailBody().catch(() => {});
    setSelectionMetadata(selected); setBodyLoading(undefined);
    if (selectedBody?.id === id && selectedBody.bodyLoaded) return;
    setBodyLoading(id); setError('');
    void window.workspace.loadMailBody(id).then(message => {
      if (version === bodyRequestVersion.current && selectedId.current === id) updateMessage(message);
    }).catch(reason => {
      if (version === bodyRequestVersion.current && selectedId.current === id) setError(reason instanceof Error ? reason.message : copy.messageFailed);
    }).finally(() => { if (version === bodyRequestVersion.current) setBodyLoading(current => current === id ? undefined : current); });
  }
  useEffect(() => {
    if (!pendingOpen || !accountsLoaded) return;
    if (!accounts.some(account => account.id === pendingOpen.accountId)) { setError(copy.accountRemoved); setPendingOpen(undefined); return; }
    if (accountId !== pendingOpen.accountId || foldersLoadedFor !== accountId || foldersLoadedVersion !== pendingOpen.refreshVersion) return;
    if (!folders.some(item => item.path === pendingOpen.folder && item.selectable)) { setError(copy.folderRemoved); setPendingOpen(undefined); return; }
    if (folder !== pendingOpen.folder) { setFolder(pendingOpen.folder); return; }
    if (messagesLoadedFor?.accountId !== accountId || messagesLoadedFor.folder !== folder) return;
    if (!pendingOpen.messageId) { setSelectionMetadata(); setBodyLoading(undefined); setPendingOpen(undefined); return; }
    const present = (message: ImapMessage) => {
      selectMessage(message);
      setFocusVersion(value => value + 1); setPendingOpen(undefined);
    };
    const row = messages.find(message => message.id === pendingOpen.messageId);
    if (row) { present(row); return; }
    // A direct Chat link can point outside this page. Pin one reader record
    // without changing the mailbox page, its cursor or the order of its rows.
    const target = pendingOpen;
    const key = JSON.stringify([target.accountId, target.folder, target.messageId]);
    if (pendingLookup.current === key) return;
    pendingLookup.current = key;
    void window.workspace.getCachedMail(target.accountId, target.folder, target.messageId!).then(message => {
      if (pendingLookup.current === key && currentFolder.current.accountId === target.accountId && currentFolder.current.folder === target.folder) present(message);
    }).catch(reason => {
      if (pendingLookup.current === key) {
        setError(reason instanceof Error ? reason.message : copy.messageGone); setPendingOpen(undefined);
      }
    }).finally(() => { if (pendingLookup.current === key) pendingLookup.current = undefined; });
  }, [pendingOpen, accountsLoaded, accounts, accountId, folder, folders, foldersLoadedFor, foldersLoadedVersion, messages, messagesLoadedFor]);

  function clearSearch(restore = true) {
    searchVersion.current++; pendingLookup.current = undefined; setIncomingOpen(undefined); setPendingOpen(undefined);
    setFailedPage(undefined); setQuery(undefined); setPendingSearchQuery(''); setCountResult(undefined); setQueryBusy(false); setQueryLoadingMore(false);
    if (query || !restore) { setSelectionMetadata(); setBodyLoading(undefined); }
    setError('');
    const previous = folderSelection.current;
    folderSelection.current = undefined;
    if (restore && previous) selectMessage(previous);
  }
  async function queryMail(request: MailQueryRequest, text = request.filter?.text ?? '', quickStar = false) {
    const version = ++searchVersion.current;
    setQueryBusy(true); setQueryLoadingMore(false); setPendingSearchQuery(text); setMode('real'); setError(''); setPendingOpen(undefined); pendingLookup.current = undefined;
    try {
      const result = await window.workspace.queryMail(request);
      if (version !== searchVersion.current) return;
      if (!query) folderSelection.current = selection;
      setQuery({ key: version, request: result.request ?? request, result, text, quickStar, offset: result.offset ?? 0 });
      setCountResult(undefined); setSelectionMetadata(); setBodyLoading(undefined); setFailedPage(undefined);
    } catch (reason) {
      if (version === searchVersion.current) throw reason;
    } finally { if (version === searchVersion.current) { setQueryBusy(false); setPendingSearchQuery(''); } }
  }
  function filterStars(enabled: boolean, clearQuery = false) {
    if (!enabled && (!query || query.quickStar)) { if (query) clearSearch(); return; }
    const current = clearQuery ? undefined : query;
    const request = current?.request ?? { accountId, folders: [folder], sort: 'received_desc', limit: 50 };
    const { flagged: _old, ...filter } = request.filter ?? {};
    void queryMail({ ...request, cursor: undefined, filter: { ...filter, ...(enabled ? { flagged: true } : {}) } }, current?.text, !current)
      .catch(reason => setError(reason instanceof Error ? reason.message : copy.searchFailed));
  }
  function clearReadFilter() {
    if (query?.request.filter?.read === undefined) return;
    const { read: _read, ...filter } = query.request.filter;
    void queryMail({ ...query.request, cursor: undefined, filter })
      .catch(reason => setError(reason instanceof Error ? reason.message : copy.searchFailed));
  }
  function searchMail(text: string, fresh = false, flaggedOnly?: boolean) {
    const value = text.trim();
    if (!value) { clearSearch(); return; }
    // Editing the search box refines the visible scope. An explicit mail.filter
    // request still starts a fresh search over the active account's folders.
    const current = fresh ? undefined : query?.request;
    const request = current ?? { accountId, allFolders: true, sort: 'received_desc', limit: 50 };
    const filter = current ? { ...current.filter, text: value }
      : { text: value, ...((flaggedOnly ?? query?.request.filter?.flagged) ? { flagged: true } : {}) };
    void queryMail({ ...request, cursor: undefined, filter })
      .catch(reason => setError(reason instanceof Error ? reason.message : copy.searchFailed));
  }
  const countMail = async (request: MailCountRequest) => {
    const version = ++searchVersion.current;
    setQueryBusy(true); setQueryLoadingMore(false); setPendingSearchQuery(''); setError('');
    try { const result = await window.workspace.countMail(request); if (version === searchVersion.current) setCountResult(result); }
    finally { if (version === searchVersion.current) setQueryBusy(false); }
  };
  async function fetchQueryPage(cursor?: string, refresh = false) {
    if (!query || (queryLoadingMore && !refresh) || queryBusy) return;
    const version = ++searchVersion.current;
    setQueryLoadingMore(true); setError('');
    try {
      const request = { ...query.request, cursor };
      const result = await window.workspace.queryMail(request);
      if (version !== searchVersion.current) return;
      setQuery({ ...query, request, result, stale: false, offset: result.offset ?? 0 }); setCountResult(undefined); setFailedPage(undefined);
      const refreshed = result.messages.find(row => row.id === selectedId.current);
      if (refreshed) setSelectionMetadata(refreshed);
    } catch (reason) {
      if (version === searchVersion.current) {
        setFailedPage('query');
        setError(cursor || query.offset ? copy.pageUnavailable : reason instanceof Error ? reason.message : copy.queryRefreshFailed);
      }
    } finally { if (version === searchVersion.current) setQueryLoadingMore(false); }
  }
  function invalidateQuery(remove?: Set<string>) {
    if (!query) return;
    setQuery(current => current && { ...current, stale: true, result: remove ? { ...current.result,
      messages: current.result.messages.filter(row => !remove.has(row.id)) } : current.result });
    // Changing the result set invalidates ranked search cursors. Keep older pages
    // readable in place and offer an explicit return to the new first page.
    if (query.offset) {
      if (queryLoadingMore) { searchVersion.current++; setQueryLoadingMore(false); }
      setFailedPage('query');
    } else void fetchQueryPage(undefined, true);
  }
  // Both the Assistant and the window publish this event after the server replies.
  // Never remove a row for a failed or uncertain mutation.
  const organized = useEffectEvent((result: MailOrganizeResult) => {
    const done = result.items.filter(item => item.status === 'completed');
    if (!done.length) return;
    const ids = new Set(done.map(item => item.emailId));
    const moved = result.action !== 'flag' && result.action !== 'unflag';
    const starred = result.action === 'flag';
    const flagFilter = query?.request.filter?.flagged;
    const leftResults = moved || (flagFilter !== undefined && flagFilter !== starred);
    setCountResult(undefined);
    if (moved) {
      setMessages(rows => rows.filter(row => !ids.has(row.id)));
      if (folderSelection.current && ids.has(folderSelection.current.id)) folderSelection.current = undefined;
      if (done.some(item => item.folder === folder) && !query && !folderPage.cursor) void fetchFolderPage(folderTrail, 'background');
    } else if (folderSelection.current && ids.has(folderSelection.current.id)) {
      folderSelection.current = { ...folderSelection.current, flagged: starred };
    }
    if (leftResults && selectedId.current && ids.has(selectedId.current)) {
      setSelectionMetadata(); setBodyLoading(undefined);
    }
    if (!query || (!moved && flagFilter === undefined)) return;
    invalidateQuery(leftResults ? ids : undefined);
  });
  useEffect(() => window.workspace.onMailOrganized(organized), []);

  function nextPage() {
    if (query?.result.nextCursor) {
      void fetchQueryPage(query.result.nextCursor);
    } else if (!query && nextCursor) {
      const bookmarks = folderTrail.slice(1 - maxFolderBookmarks);
      void fetchFolderPage([...bookmarks, { offset: folderPage.offset + messages.length, cursor: nextCursor }]);
    }
  }
  function previousPage() {
    if (query && query.offset > 0) void fetchQueryPage(pageFailed ? undefined : query.result.previousCursor);
    else if (!query && folderPage.offset > 0) void fetchFolderPage(pageFailed || folderTrail.length === 1 ? [firstPage] : folderTrail.slice(0, -1));
  }
  // The first page has no cursor. From the second page it is still an ordinary step back.
  const previousIsFirst = pageFailed || (query
    ? query.offset > (query.request.limit ?? 10) && !query.result.previousCursor
    : folderPage.offset > 0 && folderTrail.length === 1);
  function refreshView() {
    if (query) void fetchQueryPage(query.stale ? undefined : query.request.cursor);
    else if (accountId && folder && messagesLoadedFor) void fetchFolderPage(folderTrail, 'refresh');
    else { setPendingOpen(undefined); setRefresh(++refreshVersion.current); }
  }
  const changeRead = (message: ImapMessage) => window.workspace.setMailRead(message.id, !message.read);
  const scopeAccount = query?.request.allAccounts ? copy.allAccounts : accounts.find(item => item.id === query?.request.accountId)?.name;
  const scopeFolder = query?.request.allFolders ? copy.allFolders : query?.request.folders?.join(', ') || copy.inbox;
  const scopeLabel = [scopeAccount, scopeFolder].filter(Boolean).join(' · ');
  const orderedDrafts = [...drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const editableDrafts = orderedDrafts.filter(draft => draftCollection(draft) === 'drafts');
  const outgoingDrafts = orderedDrafts.filter(draft => draftCollection(draft) === 'outbox');
  const sentDrafts = orderedDrafts.filter(draft => draftCollection(draft) === 'sent');
  const draftStatus = (draft: Draft): string => {
    if (!draft.deliveryStatus || draft.deliveryStatus === 'draft') return draft.deliveryError ? copy.unsentDraft : copy.draft;
    if (draft.deliveryStatus === 'sending') return copy.sendProgress;
    if (draft.deliveryStatus === 'uncertain') return copy.sendUncertain;
    const acceptance = draft.rejectedRecipients?.length ? copy.partiallyAccepted : copy.sent;
    const sentCopy = draft.sentCopy;
    const filing = !sentCopy ? copy.filingUnchecked : { pending: copy.filingPending, filing: copy.filingActive, filed: copy.copyFiled, failed: copy.filingFailed, uncertain: copy.filingUnknown }[sentCopy.status];
    return `${acceptance} · ${filing}`;
  };
  const draftRows = (items: Draft[], label: string) => <div className="local-drafts-list" aria-label={label}>
    {items.map(draft => <button type="button" key={draft.id} onClick={() => void window.workspace.setActiveDraft(draft.id).catch(reason => setError(String(reason)))}>
      <span><strong>{draft.subject || copy.noSubject}</strong><small>{draft.to || copy.missingTo} · {accounts.find(account => account.id === draft.accountId)?.email || copy.missingAccount}</small></span>
      <span className={`local-draft-status ${draftCollection(draft)}`}>{draftStatus(draft)}</span>
    </button>)}
  </div>;
  const draftsView = <section className="local-drafts" aria-label={copy.localDrafts}>
    <header><h2>{copy.localDrafts}</h2></header>
    {!editableDrafts.length ? <p className="local-drafts-empty">{copy.noUnsent}</p> : draftRows(editableDrafts, copy.unsent)}
    {!!outgoingDrafts.length && <section className="local-drafts-group" aria-labelledby="local-outgoing-title">
      <header><h3 id="local-outgoing-title">{copy.outbox} <span>{outgoingDrafts.length}</span></h3></header>
      {draftRows(outgoingDrafts, copy.pendingOutbox)}
    </section>}
    {!!sentDrafts.length && <details className="local-sent-history">
      <summary>{copy.sentHistory} <span>{sentDrafts.length}</span></summary>
      {draftRows(sentDrafts, copy.completedSends)}
    </details>}
    {error && <p className="imap-error" role="alert">{error}</p>}
  </section>;

  return <div className="mail-workspace">
    <div className="mail-workspace-content">
      {mode === 'loading' ? <div className="mail-workspace-loading">{copy.accountsLoading}</div> :
        <ImapMailView largeText={largeText} accounts={accounts} folders={folders} messages={visibleMessages} selectedMessage={selectedMessage} selectedAccountId={accountId} selectedFolder={folder} selectedMessageId={messageId} onVisibleMessages={onVisibleMessages}
          dateBasis={queryResults && (query?.request.sort ?? queryResults.request?.sort ?? 'received_desc').startsWith('received') ? 'received' : 'sent'}
          inboxNoticeId={inboxPage && !needsRefresh ? noticeId : undefined}
          queryControls={<MailQueryControls key={query?.key ?? JSON.stringify([accountId, folder])} applied={query?.request} accounts={accounts} folders={folders} accountId={accountId} folder={folder} hidden={mode === 'drafts'} busy={queryBusy || queryLoadingMore} summary={countResult ?? (query?.stale ? undefined : queryResults)} onQuery={queryMail} onCount={countMail} onReset={clearSearch}/>}
          searchState={queryResults ? { read: query?.request.filter?.read, stale: query?.stale, title: query?.text ? undefined : copy.mailQuery, query: query?.text ?? '', description: scopeLabel, total: queryResults.count, countExact: queryResults.countExact, complete: queryResults.complete, hasMore: queryResults.hasMore, scope: queryResults.scope, loading: queryBusy } : pendingSearchQuery ? { query: pendingSearchQuery, total: 0, hasMore: false, scope: copy.searchRunning, loading: true } : undefined}
          listKey={query ? `query:${query.key}` : JSON.stringify([accountId, folder])} pageOffset={query?.offset ?? folderPage.offset}
          onSearch={searchMail} onClearSearch={clearSearch} onClearReadFilter={clearReadFilter} onFilterStars={filterStars} flaggedOnly={query?.request.filter?.flagged === true} focusVersion={focusVersion}
          loading={query ? queryBusy : loading || queryBusy}
          loadingMore={query ? queryLoadingMore : loadingMore}
          hasMore={!query?.stale && !!(query ? query.result.nextCursor : nextCursor)} onLoadMore={nextPage}
          onPreviousPage={(query?.offset ?? folderPage.offset) > 0 ? previousPage : undefined}
          previousIsFirst={previousIsFirst}
          bodyLoading={bodyLoading === messageId} error={error} textReadRequest={textReadRequest}
          onAccount={id => { clearSearch(false); setPendingOpen(undefined); setMode('real'); setAccountId(id); }}
          onFolder={path => { clearSearch(false); setPendingOpen(undefined); setMode('real'); setFolder(path); }}
          onSelect={id => { setPendingOpen(undefined); pendingLookup.current = undefined; const row = visibleMessages.find(message => message.id === id); if (row) selectMessage(row); }}
          onRefresh={refreshView}
          onSettings={openSettings} preparingDraft={preparingDraft} onCompose={accountId ? () => openDraft() : undefined} onReply={openDraft} onToggleRead={changeRead}
          onDownloadAttachment={async (message, index) => { await window.workspace.downloadMailAttachment(message.id, index); }}
          onDisplay={async (id, patch) => { await window.workspace.setMailDisplay(id, patch); }} onOpenLink={(id, url) => window.workspace.openMailLink(id, url)}
          onDrafts={() => { clearSearch(false); setPendingOpen(undefined); setMode('drafts'); }} draftCount={editableDrafts.length} draftsSelected={mode === 'drafts'} draftsView={draftsView}/>}
    </div>
  </div>;
}
