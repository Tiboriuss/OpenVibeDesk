import { canReferenceMessage } from '../shared/sessions';
import { chatHostText } from '../shared/chat-host-text';
import { defaultUiLocale, type UiLocale } from '../shared/locale';
import { createHash } from 'node:crypto';
import type { ChatSession, ChatSessionPage, ChatSessionSummary, RendererWorkspaceState, WindowKind, WorkspaceState } from '../shared/model';

export type WorkspaceView = WindowKind | 'dock' | 'module';
const PAGE_SIZE = 100;
const EMPTY: never[] = [];

function sessionTitle(session: ChatSession, locale: UiLocale): string {
  return session.placeholderTitle ? chatHostText[locale].newChat : session.title;
}

export function listChatSessions(state: WorkspaceState, query = '', offset = 0, limit = 50, expectedRevision?: string, locale: UiLocale = defaultUiLocale): ChatSessionPage {
  const search = query.trim().toLocaleLowerCase();
  const matches = state.sessions.filter(session => !search || sessionTitle(session, locale).toLocaleLowerCase().includes(search) || session.messages.some(message => message.text.toLocaleLowerCase().includes(search)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  // Anchor list membership/order rather than streaming timestamps: a tool's own
  // status updates must not invalidate its next page while its list position stays put.
  const revision = createHash('sha256').update(JSON.stringify([search, matches.map(session => [session.id, session.title, session.messages.length])])).digest('hex').slice(0, 24);
  if (expectedRevision && expectedRevision !== revision) throw new Error(chatHostText[locale].staleList);
  if (offset > matches.length) throw new Error(chatHostText[locale].outsideList);
  const hasMore = offset + limit < matches.length;
  return { sessions: matches.slice(offset, offset + limit).map(session => sessionSummary(session, locale)), total: matches.length, offset, revision, hasMore, complete: !hasMore, ...(hasMore ? { nextOffset: offset + limit } : {}) };
}

function sessionSummary(session: ChatSession, locale: UiLocale): ChatSessionSummary {
  let preview = '';
  for (let index = session.messages.length - 1; index >= 0; index--) if (session.messages[index].id !== 'welcome') { preview = session.messages[index].text.slice(0, 100); break; }
  return { id: session.id, title: sessionTitle(session, locale), updatedAt: session.updatedAt, messageCount: session.messages.length, preview, canReference: session.messages.some(canReferenceMessage) };
}

// Only invalidate a history search when a conversation changes, not for each
// streamed token or tool progress event. A completed answer is searchable immediately.
function sessionListChanged(previous: ChatSession[] | undefined, sessions: ChatSession[]): boolean {
  if (!previous || previous.length !== sessions.length) return true;
  return sessions.some((session, index) => {
    const before = previous[index];
    if (before === session) return false;
    const tail = session.messages.at(-1), prior = before.messages.at(-1);
    return before.id !== session.id || before.title !== session.title || before.placeholderTitle !== session.placeholderTitle
      || before.messages.length !== session.messages.length || prior?.status !== 'streaming' || tail?.status !== 'streaming' || prior.id !== tail.id;
  });
}

/** Renderer projections never replace the authoritative state used by tools/storage. */
export class WorkspaceViewProjector {
  constructor(private readonly assistantPinSupported: boolean) {}
  private previous?: { keys: unknown[]; value: RendererWorkspaceState };
  private sessionId?: string;
  private start = 0;
  private revision = 0;
  private sessions?: ChatSession[];

  older(state: WorkspaceState, locale: UiLocale): void {
    this.project(state, 'chat', locale);
    const session = state.sessions.find(item => item.id === state.activeSessionId);
    this.start = Math.max(session?.historyStart ?? 0, this.start - PAGE_SIZE);
    this.previous = undefined;
  }

  project(state: WorkspaceState, view: WorkspaceView, locale: UiLocale): RendererWorkspaceState {
    if ((view === 'chat' || view === 'sessions') && this.sessions !== state.sessions) {
      if (sessionListChanged(this.sessions, state.sessions)) this.revision++;
      this.sessions = state.sessions;
    }
    const active = view === 'chat' ? state.sessions.find(item => item.id === state.activeSessionId) : undefined;
    if (active && active.id !== this.sessionId) {
      this.sessionId = active.id;
      this.start = Math.max(active.historyStart, active.messages.length - PAGE_SIZE);
    }
    if (active) this.start = Math.min(active.messages.length, Math.max(active.historyStart, this.start));
    const draft = view === 'draft' ? state.drafts.find(item => item.id === state.activeDraftId) : undefined;
    const keys = [view, locale, state.settings, view === 'chat' ? state.ai : undefined,
      view === 'chat' ? state.sessions : view === 'sessions' ? this.revision : undefined,
      view === 'chat' || view === 'sessions' ? state.activeSessionId : undefined,
      view === 'mail' || view === 'files' ? state.drafts : draft, view === 'files' ? state.activeDraftId : undefined, view === 'chat' ? this.start : undefined];
    if (this.previous && keys.every((key, index) => key === this.previous!.keys[index])) return this.previous.value;
    const value: RendererWorkspaceState = {
      version: 1, locale, assistantPinSupported: this.assistantPinSupported, windows: EMPTY, mails: EMPTY, drafts: EMPTY, chat: EMPTY, sessions: EMPTY,
      folder: 'Inbox', activeSessionId: '', provider: '', settings: state.settings,
    };
    if (view === 'chat' || view === 'sessions') {
      value.activeSessionId = state.activeSessionId;
      value.presentation = { sessionRevision: this.revision };
    }
    if (active) {
      // References need identity/title, never the other conversations' contents.
      value.sessions = state.sessions.map(session => ({ id: session.id, title: sessionTitle(session, locale), createdAt: session.createdAt, updatedAt: session.updatedAt, historyStart: session.historyStart, messages: EMPTY }));
      value.chat = active.messages.slice(this.start).map(message => message.resultReferences?.length
        ? { ...message, resultReferences: message.resultReferences.map(({ locator: _hostOnly, ...result }) => result) }
        : message);
      value.ai = state.ai;
      value.presentation = { ...value.presentation, chatStart: this.start, chatTotal: active.messages.length,
        chatHasEarlierUser: active.messages.slice(active.historyStart, this.start).some(message => message.role === 'user'),
        streamingSessionId: state.sessions.find(session => session.messages.some(message => message.status === 'streaming'))?.id };
    }
    if (view === 'mail') value.drafts = state.drafts.map(item => ({ ...item, body: '', attachments: EMPTY }));
    else if (view === 'files') {
      value.activeDraftId = state.activeDraftId;
      value.drafts = state.drafts.filter(item => !item.deliveryStatus || item.deliveryStatus === 'draft')
        .map(({ id, subject, to, updatedAt }) => ({ id, subject, to, updatedAt, body: '', attachments: EMPTY }));
    } else if (draft) {
      value.activeDraftId = draft.id;
      value.drafts = [draft];
    }
    this.previous = { keys, value };
    return value;
  }
}
