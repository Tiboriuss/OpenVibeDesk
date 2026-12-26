import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DraftAttachment, DraftAttachmentIssue } from '../../../shared/drafts';
import type { Draft } from '../../../shared/model';
import type { ImapMessage } from '../../../shared/mail';
import type { UiLocale } from '../../../shared/locale';

export const MAX_DRAFT_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const copyName = /^forward-[a-f0-9-]{36}\.bin$/;

export const attachmentDigest = (content: Buffer) => createHash('sha256').update(content).digest('hex');

/** Stage a whole forward or none of it. Never use an IMAP filename as a path. */
export async function copyForwardAttachments(
  directory: string, message: ImapMessage, read: (part: string) => Promise<Buffer>, signal: AbortSignal, locale: UiLocale
) {
  const attachments: DraftAttachment[] = [];
  if (message.attachmentsTruncated || message.attachments.length > 20) {
    throw new Error(locale === 'de' ? 'Die Anhangsliste ist unvollständig oder umfasst mehr als 20 Dateien.' : 'The attachment list is incomplete or exceeds 20 files.');
  }
  if (!message.attachments.length) return attachments;
  let total = 0;
  try {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    for (const item of message.attachments) {
      signal.throwIfAborted();
      const content = await read(item.part);
      total += content.length;
      if (total > MAX_DRAFT_ATTACHMENT_BYTES) {
        throw new Error(locale === 'de' ? 'Die Anhänge dürfen zusammen höchstens 25 MiB groß sein.' : 'The attachments exceed the combined limit of 25 MiB.');
      }
      const file = path.join(directory, 'forward-' + randomUUID() + '.bin');
      const name = item.name.replace(/[\\/\x00-\x1f\x7f]/g, '_').trim().slice(0, 255) || (locale === 'de' ? 'Anhang' : 'Attachment');
      const handle = await fs.open(file, 'wx', 0o600);
      try {
        attachments.push({ path: file, name, size: content.length, forwarded: { emailId: message.id, part: item.part, sha256: attachmentDigest(content) } });
        await handle.writeFile(content, { signal });
        await handle.sync();
      } finally { await handle.close(); }
    }
    return attachments;
  } catch (error) {
    await discardForwardAttachments(attachments);
    signal.throwIfAborted();
    if (error instanceof Error && 'code' in error) throw new Error(locale === 'de' ? 'Die Anhänge konnten nicht im Entwurf gespeichert werden.' : 'Could not save the attachments in the draft.');
    throw error;
  }
}

export async function discardForwardAttachments(staged: DraftAttachment[]) {
  await Promise.all(staged.filter(file => file.forwarded).map(file => fs.unlink(file.path).catch(() => {})));
}

/** Only collect abandoned private copies after a successful restart with persisted draft state. */
export async function pruneForwardAttachments(directory: string, drafts: Draft[]) {
  const keep = new Set(drafts.flatMap(draft => draft.attachments.map(item => item.path)));
  for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !copyName.test(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (!keep.has(file)) await fs.unlink(file).catch(() => {});
  }
}

/** Check only the selected draft on open or focus. SMTP verifies the actual outgoing bytes again. */
export async function draftAttachmentIssues(draft: Draft): Promise<DraftAttachmentIssue[]> {
  const issues: DraftAttachmentIssue[] = [];
  if (draft.deliveryStatus && draft.deliveryStatus !== 'draft') return issues;
  for (const [index, attachment] of draft.attachments.entries()) {
    try {
      const file = await fs.stat(attachment.path);
      if (!file.isFile()) issues.push({ index, reason: 'missing' });
      else if (file.size !== attachment.size || (attachment.forwarded &&
        (file.size > MAX_DRAFT_ATTACHMENT_BYTES || attachmentDigest(await fs.readFile(attachment.path)) !== attachment.forwarded.sha256))) {
        issues.push({ index, reason: 'changed' });
      }
    } catch { issues.push({ index, reason: 'missing' }); }
  }
  return issues;
}
