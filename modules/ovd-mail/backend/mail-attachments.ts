import { dialog } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { documentMediaType } from '../../../shared/document-media-type';
import type { ImapMessage } from '../../../shared/mail';
import type { MailSourceLocator } from '../../../shared/mail-source';
import { mailAttachmentSource } from '../document';
import { AttachmentLocators } from './attachment-locators';
import type { LiveMail, MailModuleHost, MailOperationContext } from './index';
import { downloadImapAttachment, type MailAccountConfig } from './mail-service';

interface Dependencies extends Pick<MailModuleHost, 'getLocale' | 'operationOwner'> {
  locatorDirectory: string;
  mailAccount(id: string): MailAccountConfig;
  mailLocator(entry: LiveMail): MailSourceLocator;
  cachedMail(id: unknown): LiveMail;
  ensureMail(id: string, context: MailOperationContext, fallback?: MailSourceLocator): Promise<LiveMail>;
  assertCachedCurrent(entry: LiveMail): void;
}

export function attachmentMetadata(message: ImapMessage, limit = message.attachments.length) {
  return message.attachments.slice(0, limit).map((attachment, index) => ({
    index, name: attachment.name.slice(0, 120), size: attachment.size,
    mediaType: documentMediaType(attachment.name, attachment.mediaType),
    source: mailAttachmentSource(message.id, index)
  }));
}

/** The mail window and assistant share attachment identity, document reads and Save As. */
export function createMailAttachments(deps: Dependencies) {
  const locators = new AttachmentLocators(deps.locatorDirectory);

  function assertCurrent(entry: LiveMail, context: MailOperationContext) {
    context.signal.throwIfAborted();
    deps.assertCachedCurrent(entry);
  }

  async function rememberParts(entry: LiveMail) {
    const { id, attachments } = entry.message;
    if (attachments.length) await locators.remember(id, deps.mailLocator(entry), attachments.map(item => item.part));
  }

  async function listAttachments(emailId: string, context: MailOperationContext) {
    const entry = await deps.ensureMail(emailId, context);
    await rememberParts(entry);
    assertCurrent(entry, context);
    return { emailId: entry.message.id, attachments: attachmentMetadata(entry.message) };
  }

  async function resolveAttachment(id: string, context: MailOperationContext) {
    const match = /^([a-f0-9]{64}):(0|[1-9][0-9]?)$/.exec(id);
    if (!match) throw new Error(deps.getLocale() === 'de' ? 'Ungültige Anhangsreferenz.' : 'Invalid attachment reference.');
    const [, messageId, rawIndex] = match;
    const index = Number(rawIndex);
    const saved = await locators.get(messageId);
    const entry = await deps.ensureMail(messageId, context, saved?.source);
    const attachment = entry.message.attachments[index];
    if (!attachment || (saved && saved.parts[index] !== attachment.part)) {
      throw new Error(deps.getLocale() === 'de' ? 'Der ursprüngliche Anhang ist nicht mehr verfügbar.' : 'The original attachment is no longer available.');
    }
    await rememberParts(entry);
    assertCurrent(entry, context);
    return { entry, attachment, title: attachment.name, mediaType: documentMediaType(attachment.name, attachment.mediaType) };
  }

  async function describeDocument(id: string, context: MailOperationContext) {
    const { title, mediaType } = await resolveAttachment(id, context);
    return { title, mediaType };
  }

  async function download(entry: LiveMail, part: string, context: MailOperationContext) {
    assertCurrent(entry, context);
    const { accountId, folder, message } = entry;
    const data = await downloadImapAttachment(deps.mailAccount(accountId), folder, message.uidValidity, message.uid, part, context.signal);
    assertCurrent(entry, context);
    return data.content;
  }

  async function readDocument(id: string, context: MailOperationContext) {
    const { entry, attachment, title, mediaType } = await resolveAttachment(id, context);
    return { title, mediaType, bytes: await download(entry, attachment.part, context) };
  }

  async function saveMailAttachment(messageId: unknown, index: unknown, context: MailOperationContext) {
    const entry = deps.cachedMail(messageId);
    const german = deps.getLocale() === 'de';
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= entry.message.attachments.length) {
      throw new Error(german ? 'Anhang nicht gefunden.' : 'Attachment not found.');
    }
    const attachment = entry.message.attachments[index];
    const owner = deps.operationOwner(context);
    if (!owner) throw new Error(german ? 'Mailfenster nicht gefunden.' : 'Mail window not found.');
    const suggested = path.basename(attachment.name.replace(/[\\/\x00-\x1f\x7f]/g, '_')).slice(0, 180) || (german ? 'Anhang' : 'Attachment');
    const choice = await dialog.showSaveDialog(owner, { title: german ? 'Anhang speichern' : 'Save attachment', defaultPath: suggested });
    context.signal.throwIfAborted();
    if (choice.canceled || !choice.filePath) return false;
    const content = await download(entry, attachment.part, context);
    await context.validateOperation?.();
    assertCurrent(entry, context);
    await fs.writeFile(choice.filePath, content);
    return true;
  }

  return { listAttachments, describeDocument, readDocument, saveMailAttachment, download };
}
