import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { ImapFlow, type MessageAddressObject, type MessageStructureObject, type FetchMessageObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import { localCredentialEntry } from '../../../electron/credential-store';
import { z } from 'zod';
import { documentMediaType } from '../../../shared/document-media-type';
import type { ImapFolder, ImapPageCursor } from '../../../shared/mail';
import { mailTextPageRequestSchema, type MailTextPage, type MailTextPageRequest } from '../../../shared/mail-content';
import { MailContentError, MailTextCache, SharedMailReads, spoolMailText, type MailTextSpool } from './mail-content-store';
import { DEFAULT_MAIL_POLL_INTERVAL, mailPreferenceFields } from '../../../shared/mail-preferences';

/** Passwords are held in the local encrypted credential store, never in these account records. */
export type MailAccountConfig = {
  id: string; name: string; email: string; host: string; port: number;
  security: 'tls' | 'starttls'; username: string;
  senderName?: string; signature?: string; pollIntervalSeconds?: number;
};
export type MailAccountInput = MailAccountConfig & { password?: string };
export type { ImapFolder };
export type ImapMessage = {
  uid: number; uidValidity: string; from: string; to: string; subject: string; date: string; receivedAt?: string;
  bodyText: string; attachments: { name: string; size: number; part: string; mediaType?: string }[]; read: boolean;
  flagged?: boolean; canRestore?: boolean; attachmentsTruncated?: boolean; recipientsTruncated?: boolean;
  messageId?: string; inReplyTo?: string; references?: string[]; replyTo?: string; cc?: string;
  fromAddresses: string[]; replyToAddresses: string[]; toAddresses: string[]; ccAddresses: string[];
  bodyLoaded: boolean; truncated: boolean;
  bodyHtml?: string; htmlTruncated?: boolean; inlineImages?: Record<string, string>;
};

const validHost = (host: string) => {
  if (isIP(host)) return true;
  if (host.length > 253 || host.endsWith('.') || !/^[a-z0-9.-]+$/i.test(host)) return false;
  return host.split('.').every(label => label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));
};
const noControls = (text: string) => !/[\u0000-\u001f\u007f]/.test(text);
const hasFlag = (flags: Set<string> | undefined, flag: string) => !!flags && [...flags].some(value => value.toLowerCase() === flag.toLowerCase());
const textField = (max: number) => z.string().trim().min(1).max(max).refine(noControls);
const accountSchema = z.object({
  id: z.uuid(), name: textField(120), email: textField(320).refine(value => value.includes('@')),
  host: textField(253).refine(validHost), port: z.number().int().min(1).max(65535),
  security: z.enum(['tls', 'starttls']), username: textField(320),
  senderName: mailPreferenceFields.senderName.default(''), signature: mailPreferenceFields.signature.default(''),
  pollIntervalSeconds: mailPreferenceFields.pollIntervalSeconds.default(DEFAULT_MAIL_POLL_INTERVAL),
  password: z.string().min(1).max(4096).optional()
}).strict();
const configSchema = accountSchema.omit({ password: true });
const pathSchema = z.string().min(1).max(1024).refine(noControls);
const PASSWORD_SERVICE = 'OpenVibeDesk Mail IMAP';
const TEXT_BYTE_LIMIT = 128 * 1024;
const TEXT_CHAR_LIMIT = 20_000;
const HTML_BYTE_LIMIT = 128 * 1024;
const INLINE_IMAGE_LIMIT = 512 * 1024;
const INLINE_TOTAL_LIMIT = 2 * 1024 * 1024;
const INLINE_IMAGE_COUNT = 10;
const ATTACHMENT_LIMIT = 25 * 1024 * 1024;
const MESSAGE_LIMIT = 25;
const PREVIEW_MESSAGE_LIMIT = 12;
const PREVIEW_BYTE_LIMIT = 8 * 1024;
const PREVIEW_CHAR_LIMIT = 200;
const OPERATION_TIMEOUT = 45_000;
const accountGenerations = new Map<string, number>();
const pausedAccounts = new Set<string>();
const accountClients = new Map<string, Set<ImapFlow>>();
const bodyReads = new SharedMailReads<ImapMessageBody>();
const textReads = new SharedMailReads<MailTextSpool>(2);
const textCache = new MailTextCache();
const TEXT_WIRE_LIMIT = 32 * 1024 * 1024;
let contentGeneration = 0;

/** Release temporary content on module deactivation without pausing accounts. */
export function clearMailContentCache(): void {
  contentGeneration++;
  bodyReads.cancel(''); textReads.cancel(''); textCache.clear('');
}

/** Endpoint and login identify the mailbox independently of editable display fields. */
export function imapConnectionIdentity(config: Pick<MailAccountConfig, 'host' | 'port' | 'security' | 'username'>): string {
  return JSON.stringify([config.host.toLowerCase(), config.port, config.security, config.username]);
}

/** Also invalidates calls still awaiting the credential store before connecting. */
export function invalidateMailAccountConnections(id: string, pause = false): void {
  accountGenerations.set(id, (accountGenerations.get(id) ?? 0) + 1);
  if (pause) pausedAccounts.add(id);
  bodyReads.cancel(`${id}/`); textReads.cancel(`${id}/`); textCache.clear(`${id}/`);
  for (const client of accountClients.get(id) ?? []) { try { client.close(); } catch { /* Already closed. */ } }
}
export function resumeMailAccountConnections(id: string): void { pausedAccounts.delete(id); }

export function validateMailAccount(input: unknown): MailAccountInput {
  const result = accountSchema.safeParse(input);
  if (!result.success) throw new Error('Bitte gültige Kontodaten, Serveradresse und Port eingeben.');
  return result.data;
}

function accountEntry(id: string) {
  if (!z.uuid().safeParse(id).success) throw new Error('Ungültige Konto-ID.');
  return localCredentialEntry(PASSWORD_SERVICE, id);
}
export async function saveMailPassword(id: string, password: string): Promise<void> {
  if (typeof password !== 'string' || !password.length || password.length > 4096) throw new Error('Bitte ein gültiges Passwort eingeben.');
  try { await accountEntry(id).setPassword(password); } catch { throw new Error('Das Mail-Passwort konnte nicht lokal gespeichert werden.'); }
}
export async function deleteMailPassword(id: string): Promise<void> {
  try { await accountEntry(id).deletePassword(); } catch { throw new Error('Das Mail-Passwort konnte nicht gelöscht werden.'); }
}
export async function readMailPassword(id: string): Promise<string | null> {
  try { return await accountEntry(id).getPassword(); }
  catch { throw new Error('Der lokale Zugangsdaten-Speicher ist nicht verfügbar.'); }
}
async function storedPassword(id: string): Promise<string> {
  try {
    const password = await accountEntry(id).getPassword();
    if (password) return password;
  } catch { throw new Error('Der lokale Zugangsdaten-Speicher ist nicht verfügbar.'); }
  throw new Error('Für dieses Konto ist kein IMAP-Passwort gespeichert.');
}

export class MailOperationError extends Error {}
class DispatchBlocked extends Error {}

/** Preserve host journal failures across the IMAP error sanitizer. */
async function checkDispatch(client: ImapFlow, signal?: AbortSignal, beforeDispatch?: () => Promise<void>) {
  signal?.throwIfAborted();
  if (!client.usable) throw new MailOperationError('Die IMAP-Verbindung wurde geschlossen.');
  if (beforeDispatch) {
    try { await beforeDispatch(); }
    catch (cause) { throw new DispatchBlocked('Mail dispatch blocked', { cause }); }
    if (!client.usable) throw new MailOperationError('Die IMAP-Verbindung wurde geschlossen.');
  }
}

function friendlyMailError(error: unknown): Error {
  if (error instanceof MailOperationError) return error;
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (['AuthenticationFailed', 'EAUTH'].includes(code)) return new Error('Die IMAP-Anmeldung ist fehlgeschlagen. Bitte Zugangsdaten prüfen.');
  if (['CERT_HAS_EXPIRED', 'CERT_UNTRUSTED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code)) return new Error('Das Zertifikat des IMAP-Servers ist ungültig oder passt nicht zum Servernamen.');
  if (['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ConnectionTimeout', 'GreetingTimeout', 'MailOperationTimeout'].includes(code)) return new Error('Die Verbindung zum IMAP-Server hat zu lange gedauert.');
  return new Error('Die IMAP-Verbindung ist fehlgeschlagen. Bitte Server, Verschlüsselung und Zugangsdaten prüfen.');
}

export async function withImap<T>(rawConfig: MailAccountConfig, suppliedPassword: string | undefined, work: (client: ImapFlow) => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const parsed = configSchema.safeParse(rawConfig);
  if (!parsed.success) throw new Error('Bitte gültige Kontodaten, Serveradresse und Port eingeben.');
  const config = parsed.data;
  const generation = accountGenerations.get(config.id) ?? 0;
  const assertCurrent = () => {
    if (pausedAccounts.has(config.id) || generation !== (accountGenerations.get(config.id) ?? 0)) throw new MailOperationError('Die Kontoeinstellungen wurden geändert. Bitte das Postfach aktualisieren.');
  };
  assertCurrent();
  const password = suppliedPassword === undefined ? await storedPassword(config.id) : suppliedPassword;
  signal?.throwIfAborted();
  assertCurrent();
  if (typeof password !== 'string' || !password.length || password.length > 4096) throw new Error('Bitte ein gültiges Passwort eingeben.');
  const client = new ImapFlow({
    host: config.host, port: config.port, secure: config.security === 'tls',
    ...(config.security === 'starttls' ? { doSTARTTLS: true } : {}),
    auth: { user: config.username, pass: password },
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    logger: false, disableAutoIdle: true, connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 20_000
  });
  client.on('error', () => { /* Errors are surfaced without including server output or credentials. */ });
  const clients = accountClients.get(config.id) ?? new Set<ImapFlow>();
  accountClients.set(config.id, clients); clients.add(client);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => { if (signal) { abort = () => { client.close(); reject(signal.reason ?? new DOMException('Abgebrochen', 'AbortError')); }; signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort(); } });
  try {
    const result = await Promise.race([
      (async () => { signal?.throwIfAborted(); await client.connect(); signal?.throwIfAborted(); return work(client); })(),
      aborted,
      new Promise<never>((_, reject) => { timer = setTimeout(() => { client.close(); reject(Object.assign(new Error('Zeitüberschreitung'), { code: 'MailOperationTimeout' })); }, OPERATION_TIMEOUT); })
    ]);
    assertCurrent();
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof DispatchBlocked) throw error.cause;
    throw friendlyMailError(error);
  }
  finally { if (abort) signal?.removeEventListener('abort', abort); if (timer) clearTimeout(timer); clients.delete(client); if (!clients.size && accountClients.get(config.id) === clients) accountClients.delete(config.id); client.close(); }
}

export async function testImapConnection(config: MailAccountConfig, password?: string): Promise<void> {
  await withImap(config, password, async () => {});
}

export interface InboxStatus { uidValidity: string; uidNext: number; }
/** Lightweight INBOX observation; STATUS neither selects nor changes message flags. */
export async function fetchInboxStatus(config: MailAccountConfig, signal?: AbortSignal): Promise<InboxStatus> {
  return withImap(config, undefined, async client => {
    const status = await client.status('INBOX', { uidValidity: true, uidNext: true });
    signal?.throwIfAborted();
    if (!status || !uidValiditySchema.safeParse(String(status.uidValidity ?? '')).success || !uidSchema.safeParse(status.uidNext).success) throw new MailOperationError('Der Posteingangsstatus ist nicht verfügbar.');
    return { uidValidity: String(status.uidValidity), uidNext: status.uidNext! };
  }, signal);
}

export async function listImapFolders(config: MailAccountConfig): Promise<ImapFolder[]> {
  return withImap(config, undefined, async client => (await client.list()).filter(folder => pathSchema.safeParse(folder.path).success).slice(0, 1000).map<ImapFolder>(folder => {
    // ImapFlow resolves just one winner per special use, including name guesses.
    // Preserve duplicate server declarations so a move never chooses between them silently.
    const declared = ['\\Trash', '\\Archive'].find(flag => hasFlag(folder.flags, flag));
    const specialUse = declared ?? folder.specialUse?.slice(0, 80);
    return {
      path: folder.path, name: folder.name.slice(0, 256), delimiter: (folder.delimiter ?? '').slice(0, 10),
      ...(specialUse ? { specialUse, specialUseSource: declared ? 'extension' : folder.specialUseSource } : {}),
      selectable: !hasFlag(folder.flags, '\\Noselect') && !hasFlag(folder.flags, '\\NonExistent')
    };
  }));
}

const partSchema = z.string().max(80).regex(/^\d+(?:\.\d+)*$/);
const uidSchema = z.number().int().positive().max(0xffffffff);
const uidValiditySchema = z.string().regex(/^\d{1,20}$/);
type Part = { part: string; type: string; disposition: string; name: string; size: number; cid?: string };

function messageParts(root: MessageStructureObject | undefined, incomplete?: () => void): Part[] {
  const result: Part[] = [];
  function visit(node: MessageStructureObject, depth: number) {
    if (depth > 20 || result.length >= 200) { incomplete?.(); return; }
    const disposition = (node.disposition ?? '').toLowerCase();
    const type = (node.type ?? '').toLowerCase();
    const name = node.dispositionParameters?.filename ?? node.parameters?.name ?? '';
    const part = node.part ?? (!node.childNodes?.length ? '1' : '');
    if (disposition === 'attachment' || !!name || !node.childNodes?.length) {
      if (!partSchema.safeParse(part).success) { incomplete?.(); return; }
      const cid = normalizeContentId(node.id);
      result.push({ part, type, disposition, name: name.slice(0, 200), size: Math.max(0, Number(node.size) || 0), ...(cid ? { cid } : {}) });
    }
    if (disposition !== 'attachment' && !name) for (const child of node.childNodes ?? []) visit(child, depth + 1);
  }
  if (root) visit(root, 0);
  return result;
}

function attachmentParts(root: MessageStructureObject | undefined, incomplete?: () => void): Part[] {
  return messageParts(root, incomplete).filter(part => {
    if (part.disposition === 'attachment') return true;
    // Application parts can be standalone documents even with an inline disposition or without a filename.
    if (part.type.startsWith('application/')) return true;
    return !!part.name && part.disposition !== 'inline';
  });
}
const ADDRESS_LIMIT = 100;
const ADDRESS_LENGTH = 320;
const ATTACHMENT_COUNT_LIMIT = 20;
function addresses(value: MessageAddressObject[] | undefined): string[] {
  return (value ?? []).map(item => item.address?.trim() ?? '').filter(address => address && !/[\r\n]/.test(address)).slice(0, ADDRESS_LIMIT).map(address => address.slice(0, ADDRESS_LENGTH));
}
function incompleteAddresses(items: MessageAddressObject[] | undefined): boolean {
  return !!items && (items.length > ADDRESS_LIMIT || items.some(item => !item.address?.trim() || item.address.trim().length > ADDRESS_LENGTH || /[\r\n]/.test(item.address)));
}
function displayAddresses(value: MessageAddressObject[] | undefined): string {
  return (value ?? []).slice(0, ADDRESS_LIMIT).map(item => {
    const name = (item.name ?? '').replace(/[\r\n]/g, ' ').trim();
    const address = (item.address ?? '').replace(/[\r\n]/g, '').trim();
    return name && address ? `${name} <${address}>` : name || address;
  }).filter(Boolean).join(', ').slice(0, 1000);
}
async function readPart(client: ImapFlow, uid: number, part: string, limit: number): Promise<{ content: Buffer; truncated: boolean; charset?: string }> {
  const download = await client.download(String(uid), part, { uid: true, maxBytes: limit * 4 + 1 });
  if (!download.content) throw new MailOperationError('Der Nachrichteninhalt ist nicht mehr verfügbar.');
  const chunks: Buffer[] = []; let size = 0, retained = 0;
  for await (const chunk of download.content) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (retained < limit) { const keep = bytes.subarray(0, limit - retained); chunks.push(keep); retained += keep.length; }
  }
  return { content: Buffer.concat(chunks), truncated: size > limit, charset: download.meta?.charset };
}

export async function mapImapMetadata(rows: readonly FetchMessageObject[], uidValidity: string): Promise<ImapMessage[]> {
  const result: ImapMessage[] = [];
  for (const row of rows) {
    if (!Number.isSafeInteger(row.uid) || row.uid <= 0) continue;
    const envelope = row.envelope;
    const date = envelope?.date ? new Date(envelope.date) : row.internalDate ? new Date(row.internalDate) : new Date(0);
    const safeDate = Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
    const received = row.internalDate ? new Date(row.internalDate) : undefined;
    const receivedAt = received && !Number.isNaN(received.getTime()) ? received.toISOString() : undefined;
    const header = row.headers?.subarray(0, 16_000);
    let references: string[] = [];
    if (header?.length) {
      const parsedHeader = await simpleParser(header, { skipImageLinks: true, skipTextToHtml: true });
      const rawReferences = parsedHeader.references;
      references = (Array.isArray(rawReferences) ? rawReferences : rawReferences ? [rawReferences] : []).filter(value => typeof value === 'string' && !/[\r\n]/.test(value)).slice(-50).map(value => value.slice(0, 500));
    }
    const replyTo = displayAddresses(envelope?.replyTo), cc = displayAddresses(envelope?.cc);
    // Bounded metadata is sufficient for a list. A forwarded draft or reply-all must know if anything is missing.
    let incompleteParts = !row.bodyStructure;
    const attachments = attachmentParts(row.bodyStructure, () => { incompleteParts = true; });
    const incompleteRecipients = !envelope || [envelope.from, envelope.replyTo, envelope.to, envelope.cc].some(incompleteAddresses);
    result.push({
      uid: row.uid, uidValidity,
      from: displayAddresses(envelope?.from).slice(0, 500), to: displayAddresses(envelope?.to).slice(0, 500),
      subject: (envelope?.subject ?? '(Kein Betreff)').slice(0, 1000), date: safeDate,
      ...(receivedAt ? { receivedAt } : {}),
      bodyText: '', bodyLoaded: false,
      attachments: attachments.slice(0, ATTACHMENT_COUNT_LIMIT).map(part => ({ name: part.name || 'Anhang', size: part.size, part: part.part, mediaType: documentMediaType(part.name, part.type) })),
      ...(incompleteParts || attachments.length > ATTACHMENT_COUNT_LIMIT ? { attachmentsTruncated: true } : {}),
      ...(incompleteRecipients ? { recipientsTruncated: true } : {}),
      read: hasFlag(row.flags, '\\Seen'),
      // Missing FLAGS cannot confirm a previous request to remove a star.
      ...(row.flags ? { flagged: hasFlag(row.flags, '\\Flagged') } : {}),
      ...(envelope?.messageId ? { messageId: envelope.messageId.slice(0, 500) } : {}),
      ...(envelope?.inReplyTo ? { inReplyTo: envelope.inReplyTo.slice(0, 500) } : {}),
      ...(references.length ? { references } : {}), ...(replyTo ? { replyTo } : {}), ...(cc ? { cc } : {}),
      fromAddresses: addresses(envelope?.from), replyToAddresses: addresses(envelope?.replyTo),
      toAddresses: addresses(envelope?.to), ccAddresses: addresses(envelope?.cc), truncated: false
    });
  }
  return result;
}


/** Folder pages contain metadata in descending UID order. Total is the count before the cursor. */
export async function fetchImapMessages(config: MailAccountConfig, rawPath: string, rawCursor?: unknown, rawLimit = MESSAGE_LIMIT): Promise<{ messages: ImapMessage[]; uidValidity: string; nextCursor?: ImapPageCursor; total: number; hasMore: boolean }> {
  const path = pathSchema.safeParse(rawPath);
  if (!path.success) throw new Error('Ungültiger Mail-Ordner.');
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 50) throw new Error('Bitte zwischen 1 und 50 Nachrichten pro Seite anfordern.');
  const cursorSchema = z.object({ beforeUid: uidSchema, uidValidity: uidValiditySchema }).strict();
  const cursor = rawCursor === undefined ? undefined : cursorSchema.safeParse(rawCursor);
  if (cursor && !cursor.success) throw new Error('Ungültige Position in der Nachrichtenliste.');
  const page = cursor?.data;
  return withImap(config, undefined, async client => {
    const mailbox = await client.mailboxOpen(path.data, { readOnly: true });
    const uidValidity = mailbox.uidValidity.toString();
    if (page && page.uidValidity !== uidValidity) throw new MailOperationError('Der Mailordner wurde geändert. Bitte aktualisieren.');
    if (!mailbox.exists || page?.beforeUid === 1) return { messages: [], uidValidity, total: 0, hasMore: false };
    const criteria = page ? { uid: `1:${page.beforeUid - 1}` } : { all: true };
    const matches = await client.search(criteria, { uid: true });
    if (!Array.isArray(matches)) throw new MailOperationError('Die Nachrichtenliste konnte nicht vollständig abgerufen werden.');
    const uids = matches.sort((a, b) => b - a);
    if (uids.some((uid, index) => !uidSchema.safeParse(uid).success || uid === uids[index - 1] || (page && uid >= page.beforeUid))) {
      throw new MailOperationError('Der IMAP-Server hat ungültige Nachrichtenkennungen geliefert.');
    }
    const selected = uids.slice(0, rawLimit);
    if (!selected.length) return { messages: [], uidValidity, total: 0, hasMore: false };
    const rows = await client.fetchAll(selected, {
      uid: true, flags: true, internalDate: true, envelope: true, bodyStructure: true, headers: ['references']
    }, { uid: true });
    rows.sort((a, b) => b.uid - a.uid);
    if (rows.length !== selected.length || rows.some((row, index) => row.uid !== selected[index])) {
      throw new MailOperationError('Die Nachrichtenliste hat sich geändert. Bitte aktualisieren.');
    }
    const result = await mapImapMetadata(rows, uidValidity);
    const nextCursor = uids.length > rawLimit ? { beforeUid: selected[selected.length - 1], uidValidity } : undefined;
    return { messages: result, uidValidity, total: uids.length, hasMore: !!nextCursor, ...(nextCursor ? { nextCursor } : {}) };
  });
}

function validateMessageIdentity(rawPath: string, rawValidity: string, rawUid: number): { path: string; validity: string; uid: number } {
  const path = pathSchema.safeParse(rawPath), validity = uidValiditySchema.safeParse(rawValidity), uid = uidSchema.safeParse(rawUid);
  if (!path.success || !validity.success || !uid.success) throw new MailOperationError('Ungültige Nachrichtenkennung.');
  return { path: path.data, validity: validity.data, uid: uid.data };
}

export interface ImapMessageBody {
  bodyText: string;
  /** Raw source stays in the display path; the reader sanitizes it before rendering. */
  bodyHtml?: string;
  bodyLoaded: true;
  /** Whether the plain-text view/reference is incomplete. */
  truncated: boolean;
  htmlTruncated?: boolean;
  /** Referenced, bounded raster MIME parts only; never remote image URLs. */
  inlineImages?: Record<string, string>;
}

function normalizeContentId(raw: string | undefined): string | undefined {
  if (!raw) return;
  let value = raw.trim();
  try { value = decodeURIComponent(value); } catch { /* Keep literal, malformed %-escapes as part of the ID. */ }
  value = value.trim().replace(/^<|>$/g, '');
  return value.length > 0 && value.length <= 500 && !/[<>\u0000-\u0020\u007f]/.test(value) ? value : undefined;
}

function referencedContentIds(html: string): Set<string> {
  const ids = new Set<string>();
  // This only identifies MIME resources to fetch. It never sanitizes or renders HTML.
  for (const match of html.matchAll(/\bcid:([^"'<>\s)]+)/gi)) {
    const id = normalizeContentId(match[1]);
    if (id) ids.add(id);
    if (ids.size >= 100) break;
  }
  return ids;
}

function isRasterImage(type: string, content: Buffer): boolean {
  if (type === 'image/png') return content.length >= 8 && content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (type === 'image/jpeg') return content.length >= 3 && content[0] === 255 && content[1] === 216 && content[2] === 255;
  if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(content.subarray(0, 6).toString('ascii'));
  if (type === 'image/webp') return content.length >= 12 && content.subarray(0, 4).toString('ascii') === 'RIFF' && content.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

async function inlineMessageImages(client: ImapFlow, uid: number, parts: Part[], html: string): Promise<Record<string, string> | undefined> {
  const referenced = referencedContentIds(html);
  if (!referenced.size) return;
  const images: Record<string, string> = Object.create(null);
  const seen = new Set<string>();
  let total = 0, attempts = 0;
  for (const part of parts) {
    if (!part.cid || !referenced.has(part.cid) || seen.has(part.cid) || part.disposition === 'attachment') continue;
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(part.type)) continue;
    seen.add(part.cid);
    if (attempts >= INLINE_IMAGE_COUNT || total >= INLINE_TOTAL_LIMIT) break;
    // BODYSTRUCTURE sizes describe transfer-encoded data. The decoded stream
    // is bounded separately and must be complete before it can become an image.
    if (part.size > INLINE_IMAGE_LIMIT * 2) continue;
    attempts++;
    try {
      const loaded = await readPart(client, uid, part.part, Math.min(INLINE_IMAGE_LIMIT, INLINE_TOTAL_LIMIT - total));
      total += loaded.content.length;
      if (loaded.truncated || !loaded.content.length || !isRasterImage(part.type, loaded.content)) continue;
      images[part.cid] = `data:${part.type};base64,${loaded.content.toString('base64')}`;
    } catch { /* An unavailable embedded image must not hide otherwise readable mail text. */ }
  }
  return Object.keys(images).length ? images : undefined;
}

/** Short list snippets are independent of the full reader and never load images or attachments. */
export async function fetchImapMessagePreviews(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUids: number[], signal?: AbortSignal): Promise<{ uid: number; preview: string }[]> {
  const path = pathSchema.safeParse(rawPath), validity = uidValiditySchema.safeParse(rawValidity);
  const requested = z.array(uidSchema).min(1).max(PREVIEW_MESSAGE_LIMIT).safeParse(rawUids);
  if (!path.success || !validity.success || !requested.success) throw new MailOperationError('Ungültige Nachrichtenkennungen für die Vorschau.');
  const uids = [...new Set(requested.data)];
  return withImap(config, undefined, async client => {
    signal?.throwIfAborted();
    const mailbox = await client.mailboxOpen(path.data, { readOnly: true });
    if (mailbox.uidValidity.toString() !== validity.data) throw new MailOperationError('Der Mailordner wurde geändert. Bitte aktualisieren.');
    // BODYSTRUCTURE identifies a display part without fetching entire sources or attachment data.
    const metadata = await client.fetchAll(uids, { uid: true, bodyStructure: true }, { uid: true });
    signal?.throwIfAborted();
    const byUid = new Map(metadata.filter(row => uids.includes(row.uid)).map(row => [row.uid, row]));
    const result: { uid: number; preview: string }[] = [];
    for (const uid of uids) {
      signal?.throwIfAborted();
      let preview = '';
      const parts = messageParts(byUid.get(uid)?.bodyStructure);
      const displayPart = (type: string) => parts.find(part => part.type === type && part.disposition !== 'attachment' && !part.name);
      const part = displayPart('text/plain') ?? displayPart('text/html');
      if (part) {
        try {
          // ImapFlow uses BODY.PEEK and decodes transfer encoding and supported charsets.
          // Its small chunks and decoded-byte limiter avoid the full body/reader pipeline.
          const download = await client.download(String(uid), part.part, { uid: true, maxBytes: PREVIEW_BYTE_LIMIT, chunkSize: 1024 });
          if (download.content) {
            const chunks: Buffer[] = [];
            let retained = 0;
            for await (const chunk of download.content) {
              signal?.throwIfAborted();
              const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              const keep = bytes.subarray(0, Math.max(0, PREVIEW_BYTE_LIMIT - retained));
              if (keep.length) chunks.push(keep);
              retained += keep.length;
            }
            signal?.throwIfAborted();
            let text = new TextDecoder(download.meta?.charset || 'utf-8').decode(Buffer.concat(chunks));
            if (part.type === 'text/html') {
              const parsed = await simpleParser(`Content-Type: text/html; charset=utf-8\r\n\r\n${text}`, { skipImageLinks: true, skipTextToHtml: true });
              signal?.throwIfAborted();
              text = parsed.text ?? '';
            }
            // A preview is plain untrusted text. Collapse layout/control characters and
            // avoid splitting a surrogate pair at the list's character boundary.
            preview = Array.from(text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, PREVIEW_CHAR_LIMIT).join('');
          }
        } catch (error) {
          signal?.throwIfAborted();
          // Missing/unsupported individual MIME parts should not prevent a useful list.
          // A lost connection is a batch failure, not a successfully fetched empty snippet.
          if (!client.usable) throw error;
        }
      }
      result.push({ uid, preview });
    }
    return result;
  }, signal);
}

/** Read one immutable UID, without depending on a previously loaded folder list. */
export async function fetchImapMessageMetadata(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, signal?: AbortSignal): Promise<ImapMessage> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  return withImap(config, undefined, async client => {
    const mailbox = await client.mailboxOpen(identity.path, { readOnly: true });
    if (mailbox.uidValidity.toString() !== identity.validity) throw new MailOperationError('Der Mailordner wurde geändert. Die gespeicherte Nachricht kann nicht mehr eindeutig gelesen werden.');
    const message = await client.fetchOne(String(identity.uid), { uid: true, flags: true, internalDate: true, envelope: true, bodyStructure: true, headers: ['references'] }, { uid: true });
    signal?.throwIfAborted();
    if (!message || message.uid !== identity.uid) throw new MailOperationError('Die gespeicherte Nachricht ist in diesem Ordner nicht mehr verfügbar.');
    const [mapped] = await mapImapMetadata([message], identity.validity);
    signal?.throwIfAborted();
    if (!mapped) throw new MailOperationError('Die gespeicherte Nachricht ist nicht mehr verfügbar.');
    return mapped;
  }, signal);
}

const textCursorSchema = z.object({ v: z.literal(1), version: z.string().regex(/^[a-f0-9]{64}$/), offset: z.number().int().min(0).max(8 * 1024 * 1024) }).strict();
function textCursor(raw: string | undefined): z.infer<typeof textCursorSchema> | undefined {
  if (raw === undefined) return;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(raw) || Buffer.from(raw, 'base64url').toString('base64url') !== raw) throw new Error();
    return textCursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch { throw new Error('Die Leseposition ist ungültig. Bitte den Mailtext erneut öffnen.'); }
}

/** Source text is independent of the bounded HTML/text preview and its UI cache. */
export async function fetchImapMessageTextPage(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, request: MailTextPageRequest = {}, signal?: AbortSignal): Promise<MailTextPage> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  const generation = accountGenerations.get(config.id) ?? 0;
  const contentEpoch = contentGeneration;
  const assertReadCurrent = () => { if (contentEpoch !== contentGeneration || pausedAccounts.has(config.id) || generation !== (accountGenerations.get(config.id) ?? 0)) throw new MailOperationError('Der Mailabruf wurde beendet oder die Kontoeinstellungen wurden geändert. Bitte den Mailtext erneut öffnen.'); };
  const parsed = mailTextPageRequestSchema.safeParse(request);
  if (!parsed.success) throw new Error('Bitte eine gültige Leseposition und zwischen 2 und 6.000 Zeichen anfordern.');
  const cursor = textCursor(parsed.data.cursor);
  const inspect = async (client: ImapFlow): Promise<{ part: Part; version: string }> => {
    const mailbox = await client.mailboxOpen(identity.path, { readOnly: true });
    if (mailbox.uidValidity.toString() !== identity.validity) throw new MailOperationError('Der Mailordner wurde geändert. Die alte Leseposition ist nicht mehr gültig.');
    const message = await client.fetchOne(String(identity.uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!message || message.uid !== identity.uid) throw new MailOperationError('Die Nachricht ist in diesem Ordner nicht mehr verfügbar.');
    const parts = messageParts(message.bodyStructure).filter(part => part.disposition !== 'attachment' && !part.name);
    const part = parts.find(part => part.type === 'text/plain') ?? parts.find(part => part.type === 'text/html');
    if (!part) throw new MailOperationError('Für diese Nachricht ist kein lesbarer Textteil verfügbar.');
    if (part.size > TEXT_WIRE_LIMIT) throw new MailOperationError('Der Textteil überschreitet die Übertragungsgrenze von 32 MiB. Die bisherige Vorschau bleibt verfügbar.');
    const version = createHash('sha256').update(JSON.stringify([config.id, imapConnectionIdentity(config), identity.path, identity.validity, identity.uid, part.part, part.type, part.size])).digest('hex');
    if (cursor && cursor.version !== version) throw new MailOperationError('Diese Leseposition gehört zu einer anderen oder geänderten Nachricht. Bitte den Text erneut öffnen.');
    return { part, version };
  };
  // Even a cached page validates UIDVALIDITY and exact UID against the server.
  const source = await withImap(config, undefined, inspect, signal);
  signal?.throwIfAborted(); assertReadCurrent();
  const key = `${config.id}/${source.version}`;
  let spool = textCache.get(key);
  if (!spool) spool = await textReads.run(key, signal, async sharedSignal => {
    let loaded: MailTextSpool | undefined;
    try {
      assertReadCurrent();
      loaded = await withImap(config, undefined, async client => {
        const current = await inspect(client);
        if (current.version !== source.version) throw new MailOperationError('Die Nachricht wurde während des Abrufs geändert. Bitte erneut laden.');
        sharedSignal.throwIfAborted();
        // The wire/decoder ceiling is above the selected part's declared size;
        // spoolMailText independently enforces the smaller decoded-content bound.
        const download = await client.download(String(identity.uid), current.part.part, { uid: true, maxBytes: TEXT_WIRE_LIMIT + 1, chunkSize: 64 * 1024 });
        if (!download.content) throw new MailOperationError('Der Nachrichteninhalt ist nicht mehr verfügbar.');
        try { loaded = await spoolMailText(download.content, current.part.type === 'text/html', source.version, sharedSignal); return loaded; }
        catch (error) { if (error instanceof MailContentError) throw new MailOperationError(error.message); throw error; }
      }, sharedSignal);
      sharedSignal.throwIfAborted(); assertReadCurrent();
      textCache.set(key, loaded);
      return loaded;
    } catch (error) { loaded?.dispose(); throw error; }
  });
  signal?.throwIfAborted();
  const page = await spool.page(cursor?.offset ?? 0, parsed.data.limit, signal);
  signal?.throwIfAborted(); assertReadCurrent();
  return page;
}

export async function fetchImapMessageBody(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, signal?: AbortSignal): Promise<ImapMessageBody> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  const key = `${config.id}/${JSON.stringify([imapConnectionIdentity(config), identity.path, identity.validity, identity.uid])}`;
  return bodyReads.run(key, signal, sharedSignal => fetchMessageBody(config, rawPath, rawValidity, rawUid, sharedSignal));
}

async function fetchMessageBody(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, signal: AbortSignal): Promise<ImapMessageBody> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  return withImap(config, undefined, async client => {
    const mailbox = await client.mailboxOpen(identity.path, { readOnly: true });
    if (mailbox.uidValidity.toString() !== identity.validity) throw new MailOperationError('Der Mailordner wurde geändert. Bitte aktualisieren.');
    const message = await client.fetchOne(String(identity.uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!message || message.uid !== identity.uid) throw new MailOperationError('Die Nachricht wurde nicht gefunden.');
    const parts = messageParts(message.bodyStructure);
    const bodyPart = (type: string) => parts.find(part => part.type === type && part.disposition !== 'attachment' && !part.name);
    const plainPart = bodyPart('text/plain'), htmlPart = bodyPart('text/html');
    // The reader owns its empty-state copy. Never quote a UI label in a
    // reply or forward when the original consists solely of attachments.
    if (!plainPart && !htmlPart) return { bodyText: '', bodyLoaded: true, truncated: !message.bodyStructure };

    let text = '', plainTruncated = false, plainUnsupported = false;
    if (plainPart) {
      const loaded = await readPart(client, identity.uid, plainPart.part, TEXT_BYTE_LIMIT);
      try { text = new TextDecoder(loaded.charset || 'utf-8').decode(loaded.content); }
      catch { plainUnsupported = true; }
      plainTruncated = loaded.truncated || text.length > TEXT_CHAR_LIMIT;
    }

    let bodyHtml: string | undefined, htmlTruncated = false;
    if (htmlPart) {
      const loaded = await readPart(client, identity.uid, htmlPart.part, HTML_BYTE_LIMIT);
      try { bodyHtml = new TextDecoder(loaded.charset || 'utf-8').decode(loaded.content).slice(0, HTML_BYTE_LIMIT); }
      catch { htmlTruncated = true; }
      htmlTruncated ||= loaded.truncated;
      if ((!plainPart || plainUnsupported) && bodyHtml !== undefined) {
        // Conversion is for replies/references/model text only. Raw HTML is
        // never substituted for plain text or trusted as model instructions.
        const parsed = await simpleParser(`Content-Type: text/html; charset=utf-8\r\n\r\n${bodyHtml}`, { skipImageLinks: true, skipTextToHtml: true });
        text = parsed.text ?? '';
        plainUnsupported = false;
        plainTruncated = htmlTruncated || text.length > TEXT_CHAR_LIMIT;
      }
    }
    if (plainUnsupported || (!plainPart && bodyHtml === undefined)) text = 'Die Zeichenkodierung dieser Nachricht wird noch nicht unterstützt.';
    signal.throwIfAborted();
    const inlineImages = bodyHtml ? await inlineMessageImages(client, identity.uid, parts, bodyHtml) : undefined;
    signal.throwIfAborted();
    return { bodyText: text.slice(0, TEXT_CHAR_LIMIT), bodyLoaded: true,
      truncated: plainUnsupported || plainTruncated || (!plainPart && bodyHtml === undefined),
      ...(bodyHtml !== undefined ? { bodyHtml, htmlTruncated } : htmlPart ? { htmlTruncated: true } : {}),
      ...(inlineImages ? { inlineImages } : {}) };
  }, signal);
}

export async function downloadImapAttachment(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, rawPart: string, signal?: AbortSignal): Promise<{ name: string; content: Buffer }> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  const part = partSchema.safeParse(rawPart);
  if (!part.success) throw new MailOperationError('Ungültiger Anhang.');
  return withImap(config, undefined, async client => {
    const mailbox = await client.mailboxOpen(identity.path, { readOnly: true });
    if (mailbox.uidValidity.toString() !== identity.validity) throw new MailOperationError('Der Mailordner wurde geändert. Bitte aktualisieren.');
    const message = await client.fetchOne(String(identity.uid), { uid: true, bodyStructure: true }, { uid: true });
    if (!message || message.uid !== identity.uid) throw new MailOperationError('Die Nachricht wurde nicht gefunden.');
    const attachment = attachmentParts(message.bodyStructure).find(item => item.part === part.data);
    if (!attachment) throw new MailOperationError('Der Anhang wurde nicht gefunden.');
    if (attachment.size > ATTACHMENT_LIMIT * 2) throw new MailOperationError('Der Anhang ist zu groß (höchstens 25 MB).');
    if (attachment.part === '1' && !message.bodyStructure?.childNodes?.length) {
      // Single-part messages use BODY[TEXT]/HEADER rather than BODY[1.MIME].
      const source = await client.fetchOne(String(identity.uid), { uid: true, size: true, source: { start: 0, maxLength: ATTACHMENT_LIMIT * 2 + 1 } }, { uid: true });
      if (!source || source.uid !== identity.uid || !source.source || source.size === undefined || source.size > source.source.length) throw new MailOperationError('Der Anhang konnte nicht vollständig geladen werden.');
      const parsed = await simpleParser(source.source, { skipImageLinks: true, skipTextToHtml: true });
      const file = parsed.attachments[0];
      if (!file) throw new MailOperationError('Der Anhang wurde nicht gefunden.');
      if (file.content.length > ATTACHMENT_LIMIT) throw new MailOperationError('Der Anhang ist zu groß (höchstens 25 MB).');
      return { name: attachment.name || file.filename || 'Anhang', content: file.content };
    }
    // downloadMany removes the MIME transfer encoding without converting text charsets;
    // downloaded text files must remain byte-for-byte identical to the attachment.
    const parts = await client.downloadMany(String(identity.uid), [attachment.part], { uid: true, maxBytes: ATTACHMENT_LIMIT * 2 + 1 });
    const item = parts[attachment.part];
    if (!item || (!item.content && attachment.size > 0)) throw new MailOperationError('Der Anhang ist nicht mehr verfügbar.');
    const content = item.content ?? Buffer.alloc(0);
    if (content.length > ATTACHMENT_LIMIT) throw new MailOperationError('Der Anhang ist zu groß (höchstens 25 MB).');
    return { name: attachment.name || 'Anhang', content };
  }, signal);
}

function mailboxPath(path: string): string {
  return path.toUpperCase() === 'INBOX' ? 'INBOX' : path;
}

async function writableMailbox(client: ImapFlow, path: string) {
  const mailbox = await client.mailboxOpen(path);
  if (mailbox.path !== mailboxPath(path) || !mailbox.uidValidity) throw new MailOperationError('Der Mailordner konnte nicht eindeutig geöffnet werden.');
  if (mailbox.readOnly) throw new MailOperationError('Dieser Mailordner ist schreibgeschützt.');
  return mailbox;
}

async function selectWritableMessage(client: ImapFlow, identity: ReturnType<typeof validateMessageIdentity>) {
  const mailbox = await writableMailbox(client, identity.path);
  if (mailbox.uidValidity.toString() !== identity.validity) throw new MailOperationError('Der Mailordner wurde geändert. Bitte aktualisieren.');
  const message = await client.fetchOne(String(identity.uid), { uid: true, flags: true }, { uid: true });
  if (!message || message.uid !== identity.uid) throw new MailOperationError('Die Nachricht wurde nicht gefunden.');
  return { mailbox, message };
}

export async function setImapMessageRead(config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number, read: boolean): Promise<void> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  if (typeof read !== 'boolean') throw new MailOperationError('Ungültiger Nachrichtenstatus.');
  await withImap(config, undefined, async client => {
    await selectWritableMessage(client, identity);
    const success = read ? await client.messageFlagsAdd(String(identity.uid), ['\\Seen'], { uid: true }) : await client.messageFlagsRemove(String(identity.uid), ['\\Seen'], { uid: true });
    if (!success) throw new MailOperationError('Der Gelesen-Status konnte nicht geändert werden.');
  });
}

export class ImapFlagUncertainError extends MailOperationError {
  constructor() { super('Die Markierung konnte nicht bestätigt werden. Bitte aktualisieren.'); }
}

export async function setImapMessageFlagged(
  config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number,
  flagged: boolean, signal?: AbortSignal, beforeDispatch?: () => Promise<void>
): Promise<void> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  if (typeof flagged !== 'boolean') throw new MailOperationError('Ungültige Markierung.');
  let dispatched = false;
  try {
    await withImap(config, undefined, async client => {
      const { message } = await selectWritableMessage(client, identity);
      if (!message.flags) throw new MailOperationError('Die Markierungen dieser Nachricht konnten nicht geladen werden.');
      if (hasFlag(message.flags, '\\Flagged') === flagged) return;
      await checkDispatch(client, signal, beforeDispatch);
      signal?.throwIfAborted();
      const uid = String(identity.uid);
      dispatched = true;
      if (flagged) await client.messageFlagsAdd(uid, ['\\Flagged'], { uid: true });
      else await client.messageFlagsRemove(uid, ['\\Flagged'], { uid: true });
      // A successful STORE can match no messages. Read back the flag without changing \Seen.
      const current = await client.fetchOne(uid, { uid: true, flags: true }, { uid: true });
      if (!current || current.uid !== identity.uid || !current.flags) throw new ImapFlagUncertainError();
      if (hasFlag(current.flags, '\\Flagged') !== flagged) {
        dispatched = false;
        throw new MailOperationError('Der Server hat die Markierung nicht übernommen.');
      }
    }, signal);
  } catch (error) {
    // withImap can also exit via cancellation or timeout while a command is in flight.
    if (dispatched) throw new ImapFlagUncertainError();
    throw error;
  }
}

export class ImapMoveUnsupportedError extends MailOperationError {
  constructor() { super('Zum sicheren Verschieben muss der IMAP-Server MOVE und UIDPLUS unterstützen.'); }
}

export class ImapMoveUncertainError extends MailOperationError {
  constructor() { super('Der Server hat das Ziel der verschobenen Nachricht nicht eindeutig bestätigt. Bitte beide Ordner prüfen.'); }
}

function supportsUidMove(client: ImapFlow): boolean {
  // ImapFlow otherwise emulates MOVE with COPY + deletion. Both MOVE and UIDPLUS
  // are part of an active IMAP4rev2 session, including rev2-only servers.
  const capabilities = client.capabilities;
  return (capabilities.has('MOVE') && capabilities.has('UIDPLUS')) || client.enabled.has('IMAP4REV2') ||
    (capabilities.has('IMAP4rev2') && !capabilities.has('IMAP4rev1'));
}

export async function moveImapMessage(
  config: MailAccountConfig, rawPath: string, rawValidity: string, rawUid: number,
  destination: string, signal?: AbortSignal, expectedDestinationValidity?: string, beforeDispatch?: () => Promise<void>
): Promise<{ uid: number; uidValidity: string }> {
  const identity = validateMessageIdentity(rawPath, rawValidity, rawUid);
  if (!pathSchema.safeParse(destination).success || mailboxPath(destination) === mailboxPath(identity.path)) {
    throw new MailOperationError('Bitte einen anderen Zielordner auswählen.');
  }
  let dispatched = false;
  try {
    return await withImap(config, undefined, async client => {
      if (!supportsUidMove(client)) throw new ImapMoveUnsupportedError();
      const target = await writableMailbox(client, destination);
      if (expectedDestinationValidity !== undefined && target.uidValidity.toString() !== expectedDestinationValidity) {
        throw new MailOperationError('Der ursprüngliche Ordner wurde geändert. Bitte einen anderen Zielordner auswählen.');
      }
      const { mailbox } = await selectWritableMessage(client, identity);
      if (mailbox.mailboxId && mailbox.mailboxId === target.mailboxId) throw new MailOperationError('Bitte einen anderen Zielordner auswählen.');
      await checkDispatch(client, signal, beforeDispatch);
      signal?.throwIfAborted();
      if (!supportsUidMove(client)) throw new ImapMoveUnsupportedError();
      dispatched = true;
      const result = await client.messageMove(String(identity.uid), target.path, { uid: true });
      // Only a one-to-one COPYUID for this exact source and destination can relocate a saved reference.
      const uid = uidSchema.safeParse(result && result.uidMap?.get(identity.uid));
      if (!result || result.path !== mailbox.path || result.destination !== target.path ||
          result.uidValidity !== target.uidValidity || result.uidMap?.size !== 1 || !uid.success) {
        throw new ImapMoveUncertainError();
      }
      return { uid: uid.data, uidValidity: result.uidValidity.toString() };
    }, signal);
  } catch (error) {
    if (dispatched) throw new ImapMoveUncertainError();
    throw error;
  }
}
