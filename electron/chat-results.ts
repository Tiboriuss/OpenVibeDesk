import { randomUUID } from 'node:crypto';
import { MAX_CHAT_RESULTS, moduleResultReferenceSchema, resultHref, type ChatResultReference } from '../shared/chat-results';
import { moduleReferenceKey } from '../shared/references';
import { inspectToolResult } from './agent-tools';

/** Per-answer bindings. Only display data and host-issued links leave the host in tool results. */
export class ChatResultCollector {
  private items = new Map<string, ChatResultReference>();
  constructor(initial: ChatResultReference[], private readonly canOpen: (moduleId: string, type: string) => boolean,
    private readonly publish: (items: ChatResultReference[]) => void) {
    for (const item of initial) this.items.set(moduleReferenceKey(item), item);
  }

  prepare(moduleId: string, raw: unknown): { result: unknown; commit?: () => void } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { result: raw };
    const record = raw as Record<string, unknown>;
    if (!Object.hasOwn(record, 'resultReferences') && !Object.hasOwn(record, 'resultLinks')) return { result: raw };
    const { resultReferences, resultLinks: _reserved, ...result } = record;
    if (!Array.isArray(resultReferences) || inspectToolResult(result).status !== 'completed') return { result };
    const next = new Map(this.items);
    const links = new Map<string, { type: string; id: string; title: string; description?: string; href: string }>();
    for (const candidate of resultReferences.slice(0, MAX_CHAT_RESULTS)) {
      const parsed = moduleResultReferenceSchema.safeParse(candidate);
      if (!parsed.success || !this.canOpen(moduleId, parsed.data.type)) continue;
      const identity = moduleReferenceKey({ ...parsed.data, moduleId });
      let item = next.get(identity);
      if (!item) {
        if (next.size === MAX_CHAT_RESULTS) continue;
        item = { ...parsed.data, moduleId, key: randomUUID() };
        next.set(identity, item);
      }
      links.set(item.key, { type: item.type, id: item.id, title: item.title, ...(item.description ? { description: item.description } : {}), href: resultHref(item.key) });
    }
    const linked = links.size ? { resultLinks: [...links.values()], ...result } : result;
    if (next.size === this.items.size) return { result: linked };
    return { result: linked, commit: () => { this.items = next; this.publish([...next.values()]); } };
  }
}
