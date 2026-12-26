import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link2, Pencil, Plus, Search, X } from 'lucide-react';
import type { ChatSessionPage, RendererWorkspaceState } from '../shared/model';
import { chatDate, sessionText } from './chat-locale';
import { useUiLocale } from './locale';
import './sessions.css';

export const SESSION_DRAG_TYPE = 'application/x-openvibedesk-session';
export const SESSION_DRAG_PREFIX = 'openvibedesk-session:';

type SessionsProps = { state: RendererWorkspaceState; onReference(id: string): void } & (
  | { picking?: false; onCreate(): void; onOpen(id: string): void; onRename(id: string, title: string): Promise<void> }
  | { picking: true; onCreate?: never; onOpen?: never; onRename?: never }
);

export function SessionsView({ state, onCreate, onOpen, onRename, onReference, picking }: SessionsProps) {
  const locale = useUiLocale();
  const labels = sessionText[locale];
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string>();
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const search = useDeferredValue(query.trim().toLocaleLowerCase());
  const [page, setPage] = useState<ChatSessionPage>({ sessions: [], total: 0, offset: 0, revision: '', hasMore: false, complete: true });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestVersion = useRef(0);
  const loaded = useRef({ all: 50, query: '', filtered: 50 });
  const searchInput = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const lastListFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      (document.getElementById(pendingFocus.current) ?? searchInput.current)?.focus();
      pendingFocus.current = null;
    } else if (document.activeElement === document.body && lastListFocus.current && !lastListFocus.current.isConnected) {
      searchInput.current?.focus();
    }
  }, [editing, page]);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== 'f') return;
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);
  useEffect(() => {
    const version = ++requestVersion.current;
    setLoading(true); setLoadError('');
    if (loaded.current.query !== search) {
      loaded.current.query = search;
      loaded.current.filtered = 50;
    }
    const depth = search ? loaded.current.filtered : loaded.current.all;
    async function refresh() {
      try {
        let result = await window.workspace.listChatSessions({ query: search, limit: 50 });
        while (version === requestVersion.current && result.nextOffset !== undefined && result.nextOffset < depth) {
          const next = await window.workspace.listChatSessions({ query: search, offset: result.nextOffset, limit: 50, revision: result.revision });
          result = { ...next, sessions: [...result.sessions, ...next.sessions] };
        }
        if (version === requestVersion.current) setPage(result);
      } catch (reason) { if (version === requestVersion.current) setLoadError(String(reason)); }
      finally { if (version === requestVersion.current) setLoading(false); }
    }
    const timer = setTimeout(() => void refresh(), 150);
    return () => { clearTimeout(timer); requestVersion.current++; };
  }, [search, state.presentation?.sessionRevision, locale]);
  async function loadMore(trigger: HTMLButtonElement) {
    if (loading || page.nextOffset === undefined) return;
    const version = requestVersion.current;
    setLoading(true); setLoadError('');
    try {
      const result = await window.workspace.listChatSessions({ query: search, offset: page.nextOffset, limit: 50, revision: page.revision });
      if (version !== requestVersion.current) return;
      loaded.current[search ? 'filtered' : 'all'] = page.nextOffset + 50;
      if (document.activeElement === trigger && result.sessions.length) pendingFocus.current = `session-open-${result.sessions[0].id}`;
      setPage(current => ({ ...result, sessions: [...current.sessions, ...result.sessions] }));
    } catch (reason) { if (version === requestVersion.current) setLoadError(String(reason)); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }
  const sessions = page.sessions;
  function finishEditing(id: string) {
    if (document.activeElement === document.body || document.activeElement?.closest('.session-main form')) {
      pendingFocus.current = `session-rename-${id}`;
    }
    setEditing(undefined);
  }
  async function rename(id: string) {
    if (!title.trim() || saving || !onRename) return;
    setSaving(true); setError('');
    try { await onRename(id, title.trim()); finishEditing(id); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setSaving(false); }
  }
  return <div className="sessions-page">
    <div className="sessions-toolbar">
      {!picking && <h1 className="sr-only">Chats</h1>}
      <div className="sessions-search">
        <Search size={16} aria-hidden="true"/>
        <input ref={searchInput} autoFocus aria-label={labels.search} placeholder={labels.search + ' …'} maxLength={200} value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) { event.preventDefault(); setQuery(''); } }}/>
        {query && <button type="button" aria-label={labels.clear} title={labels.clear} onClick={() => { setQuery(''); searchInput.current?.focus(); }}><X size={14}/></button>}
      </div>
      {!picking && <button type="button" className="sessions-new" title={labels.create} aria-label={labels.create} onClick={onCreate}><Plus size={16}/><span>{labels.create}</span></button>}
    </div>
    <div className="sessions-list" role="region" aria-label={`${page.total.toLocaleString(locale)} ${page.total === 1 ? 'Chat' : 'Chats'}`} aria-busy={loading}
      onFocusCapture={event => { lastListFocus.current = event.target; }}>
      {sessions.map(session => {
        const current = session.id === state.activeSessionId;
        const isEditing = session.id === editing;
        return <article key={session.id} className={`session-card${current ? ' is-current' : ''}`} draggable={!picking && !current && !isEditing} onDragStart={event => {
          event.dataTransfer.setData(SESSION_DRAG_TYPE, session.id);
          event.dataTransfer.setData('text/plain', SESSION_DRAG_PREFIX + session.id);
          event.dataTransfer.effectAllowed = 'copy';
        }}>
          <div className="session-main">{isEditing ? <form onSubmit={event => { event.preventDefault(); void rename(session.id); }} onKeyDown={event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && !saving) { event.preventDefault(); finishEditing(session.id); }
          }}>
            <input aria-label={labels.title} value={title} maxLength={120} readOnly={saving} autoFocus onChange={event => setTitle(event.target.value)}/>
            <button type="submit" disabled={saving || !title.trim()}>{saving ? labels.saving : labels.save}</button>
            <button type="button" disabled={saving} onClick={() => finishEditing(session.id)}>{labels.cancel}</button>
            {error && <p className="session-rename-error" role="alert">{error}</p>}
          </form> : <>
            <button type="button" id={`session-open-${session.id}`} className="session-open" title={session.title} aria-label={picking ? labels.referenceChat(session.title) : labels.openChat(session.title)}
              disabled={picking && (current || !session.canReference)} aria-current={current || undefined} onClick={() => picking ? onReference(session.id) : onOpen(session.id)}>{session.title}</button>
            <small><time dateTime={session.updatedAt}>{chatDate(locale, session.updatedAt)}</time>{current && ' · ' + labels.active}</small>
            {session.preview && <p>{session.preview}</p>}
          </>}</div>
          {!isEditing && !picking && <div className="session-actions">
            <button type="button" id={`session-rename-${session.id}`} title={labels.rename} aria-label={labels.renameChat(session.title)} disabled={saving} onClick={() => { setEditing(session.id); setTitle(session.title); setError(''); }}><Pencil size={15}/></button>
            <button type="button" title={labels.reference} aria-label={labels.referenceChat(session.title)} disabled={current || !session.canReference} onClick={() => onReference(session.id)}><Link2 size={15}/></button>
          </div>}
        </article>;
      })}
      {!loading && !loadError && sessions.length === 0 && <div className="sessions-empty">{search ? labels.empty : labels.noChats}</div>}
      {loadError && <p role="alert">{loadError}</p>}
      {page.nextOffset !== undefined && <button type="button" className="chat-history-page" aria-disabled={loading} onClick={event => void loadMore(event.currentTarget)}>{loading ? labels.loading : labels.more}</button>}
    </div>
  </div>;
}

export function SessionPicker({ state, title, onReference, onDismiss }: {
  state: RendererWorkspaceState; title: string; onReference(id: string): void; onDismiss(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = sessionText[useUiLocale()];
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector('input')?.focus();
    return () => element.close();
  }, []);
  return <dialog className="session-picker" ref={dialog} aria-labelledby="session-picker-title" onCancel={onDismiss}>
    <header><h2 id="session-picker-title">{title}</h2><button type="button" className="chat-icon-button" aria-label={labels.cancel} title={labels.cancel} onClick={onDismiss}><X size={16}/></button></header>
    <SessionsView picking state={state} onReference={onReference}/>
  </dialog>;
}
