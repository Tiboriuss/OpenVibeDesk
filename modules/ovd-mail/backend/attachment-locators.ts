import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { mailSourceLocatorSchema, type MailSourceLocator } from '../../../shared/mail-source';

const locatorSchema = z.object({
  version: z.literal(1),
  source: mailSourceLocatorSchema,
  parts: z.array(z.string().max(80).regex(/^\d+(?:\.\d+)*$/)).max(20)
}).strict();

/** Store locators for document handoffs only. Message bodies, credentials and attachment bytes stay out. */
export class AttachmentLocators {
  constructor(private readonly directory: string) {}

  private file(id: string) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid message ID.');
    return path.join(this.directory, id + '.json');
  }
  async get(id: string) {
    try { return locatorSchema.parse(JSON.parse(await fs.readFile(this.file(id), 'utf8'))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new Error('The saved attachment location is unreadable.');
    }
  }
  async remember(id: string, source: MailSourceLocator, parts: string[]) {
    const data = locatorSchema.parse({ version: 1, source, parts });
    const target = this.file(id);
    const validate = (saved: z.infer<typeof locatorSchema>) => {
      if (JSON.stringify(data) !== JSON.stringify(saved)) throw new Error('The message or its attachment parts have changed.');
    };
    const saved = await this.get(id);
    if (saved) return validate(saved);
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temp = path.join(this.directory, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
      try { await fs.link(temp, target); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const existing = await this.get(id);
        if (!existing) throw error;
        validate(existing);
      }
    } finally { await fs.rm(temp, { force: true }); }
  }
}
