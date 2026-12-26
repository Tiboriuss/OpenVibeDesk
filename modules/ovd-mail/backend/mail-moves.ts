import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { mailSourceLocatorSchema, type MailSourceLocator } from '../../../shared/mail-source';

const idPattern = /^[a-f0-9]{64}$/;
const receiptName = /^([a-f0-9]{64})\.([a-f0-9]{64})\.json$/;
const receipt = z.object({
  version: z.literal(1),
  from: mailSourceLocatorSchema,
  to: mailSourceLocatorSchema,
  attemptId: z.string().max(128).optional()
}).strict();
type Receipt = z.infer<typeof receipt>;

/**
 * Each successful UID MOVE creates one immutable edge. Keep only the two IDs in
 * memory and read locators on demand. No message headers or bytes are copied.
 * A pending marker survives a lost connection or crash before the receipt.
 */
export class MailMoveHistory {
  private next = new Map<string, string>();
  private previous = new Map<string, string>();
  private pending = new Set<string>();
  private conflicts = new Set<string>();
  constructor(private directory: string, private identify: (locator: MailSourceLocator) => string) {}

  async initialize() {
    const files = await fs.readdir(this.directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files) {
      const match = receiptName.exec(file);
      if (match) {
        const [, from, to] = match;
        if (from === to || this.next.has(from) || this.previous.has(to)) {
          // Isolate conflicting paths. One damaged move must not stop all accounts.
          this.conflicts.add(from);
          this.conflicts.add(to);
        } else this.index(from, to);
      }
      else if (file.endsWith('.pending') && idPattern.test(file.slice(0, -8))) this.pending.add(file.slice(0, -8));
    }
    for (const id of this.next.keys()) this.pending.delete(id);
  }

  private index(from: string, to: string) {
    if (this.next.has(from) || this.previous.has(to) || from === to) throw new Error('Conflicting mail move receipts.');
    this.next.set(from, to);
    this.previous.set(to, from);
  }

  hasMoved(id: string) { return this.next.has(id); }

  async resolve(id: string) {
    let count = 0;
    while (this.hasMoved(id)) {
      if (++count > this.next.size) throw new Error('Invalid mail move chain.');
      // Filenames are only an index. Verify every edge even on a cache hit.
      const step = await this.read(id);
      if (!step) throw new Error('Missing mail move receipt.');
      id = step.destinationId;
    }
    if (this.conflicts.has(id)) throw new Error('Conflicting mail move receipts.');
    return id;
  }

  canRestore(id: string) { return this.previous.has(id) && !this.next.has(id); }
  isPending(id: string) { return this.pending.has(id); }
  has(id: string) { return this.previous.has(id) || this.next.has(id) || this.pending.has(id); }

  private file(id: string, suffix: string) {
    if (!idPattern.test(id)) throw new Error('Invalid mail ID.');
    return path.join(this.directory, id + '.' + suffix);
  }

  async read(id: string): Promise<(Receipt & { destinationId: string }) | undefined> {
    const target = this.next.get(id);
    if (!target) return;
    if (this.conflicts.has(id) || this.conflicts.has(target)) throw new Error('Conflicting mail move receipts.');
    const value = receipt.parse(JSON.parse(await fs.readFile(this.file(id, target + '.json'), 'utf8')));
    if (value.from.accountId !== value.to.accountId || value.from.connectionHash !== value.to.connectionHash ||
        this.identify(value.from) !== id || this.identify(value.to) !== target) throw new Error('Invalid mail move receipt.');
    return { ...value, destinationId: target };
  }

  async previousMove(id: string) {
    const original = this.previous.get(id);
    return original ? this.read(original) : undefined;
  }

  async location(id: string): Promise<MailSourceLocator | undefined> {
    if (this.pending.has(id)) {
      const source = mailSourceLocatorSchema.parse(JSON.parse(await fs.readFile(this.file(id, 'pending'), 'utf8')));
      if (this.identify(source) !== id) throw new Error('Invalid pending mail move.');
      return source;
    }
    return (await this.previousMove(id))?.to;
  }

  async begin(id: string, from: MailSourceLocator) {
    if (this.next.has(id) || this.conflicts.has(id) || this.identify(from) !== id) throw new Error('Mail location changed.');
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await fs.writeFile(this.file(id, 'pending'), JSON.stringify(from), { flag: 'wx', mode: 0o600, flush: true });
    this.pending.add(id);
  }

  async clearPending(id: string) {
    await fs.rm(this.file(id, 'pending'), { force: true });
    this.pending.delete(id);
  }

  async complete(from: MailSourceLocator, to: MailSourceLocator, attemptId?: string) {
    const id = this.identify(from), target = this.identify(to);
    if (!this.pending.has(id) || this.previous.has(target) || this.next.has(target) || target === id) throw new Error('Invalid MOVE destination.');
    const data = receipt.parse({ version: 1, from, to, attemptId });
    const temp = this.file(id, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true });
      await fs.rename(temp, this.file(id, target + '.json'));
    } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
    this.index(id, target);
    this.pending.delete(id);
    // A durable receipt wins over an orphaned pending marker on the next launch.
    await this.clearPending(id).catch(() => {});
    return target;
  }
}
