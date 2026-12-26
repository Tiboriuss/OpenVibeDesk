import { randomUUID } from 'node:crypto';
import addressParser from 'nodemailer/lib/addressparser';
import { draftTextWithSignature } from '../../../shared/mail-preferences';
import type { Draft } from '../../../shared/model';
import type { UiLocale } from '../../../shared/locale';
import type { ImapMessage } from '../../../shared/mail';
import type { MailTextPage } from '../../../shared/mail-content';
import type { MailCapabilityArgs } from './capabilities';

type CreateDraft = MailCapabilityArgs<'drafts.create'>;
type Source = Pick<ImapMessage, 'id' | 'from' | 'to' | 'cc' | 'date' | 'subject' | 'bodyText' | 'messageId' |
  'references' | 'inReplyTo' | 'fromAddresses' | 'replyToAddresses' | 'toAddresses' | 'ccAddresses' | 'recipientsTruncated'>;

const text = {
  en: {
    invalid: 'Check the recipient addresses in the original message.',
    ambiguous: 'The message has more than one reply address. Choose Reply all or enter the addresses in a new draft.',
    noOthers: 'There are no other recipients to reply to.',
    tooMany: 'The complete recipient list does not fit in a draft. Choose the recipients in a new message.',
    tooLong: 'The full forwarded message exceeds the draft limit of 100,000 characters.',
    incomplete: 'The entire original message could not be loaded. No forward was created.',
    heading: 'Forwarded message', from: 'From', to: 'To', subject: 'Subject', date: 'Date'
  },
  de: {
    invalid: 'Bitte die Empfängeradressen in der ursprünglichen Nachricht prüfen.',
    ambiguous: 'Die Mail hat mehrere Antwortadressen. Bitte „Allen antworten“ wählen oder die Adressen in einer neuen Nachricht eintragen.',
    noOthers: 'Es gibt keine weiteren Empfänger für diese Antwort.',
    tooMany: 'Die vollständige Empfängerliste passt nicht in einen Entwurf. Bitte die Empfänger in einer neuen Nachricht auswählen.',
    tooLong: 'Die vollständige Weiterleitung überschreitet die Entwurfsgrenze von 100.000 Zeichen.',
    incomplete: 'Die Nachricht konnte nicht vollständig geladen werden. Es wurde keine Weiterleitung erstellt.',
    heading: 'Weitergeleitete Nachricht', from: 'Von', to: 'An', subject: 'Betreff', date: 'Datum'
  }
};

const maxBody = 100_000;
const header = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const messageId = (value: string) => value.length <= 500 && /^<[^<>\s]+@[^<>\s]+>$/.test(value);
const parseAddresses = (value: string) => addressParser(value, { flatten: true }).map(item => item.address);

/** Use full envelope addresses, never the truncated display names for a group reply. */
function recipients(args: CreateDraft, source: Source, ownAddresses: string[], locale: UiLocale) {
  const copy = text[locale];
  const all = args.mode === 'reply_all';
  if (all && source.recipientsTruncated) throw new Error(copy.tooMany);
  const preferred = args.recipientFromSource !== 'sender' && source.replyToAddresses?.length
    ? source.replyToAddresses : source.fromAddresses ?? parseAddresses(source.from);
  const seen = new Set(all ? ownAddresses.map(address => address.trim().toLowerCase()) : []);
  function unique(addresses: string[]): string[] {
    const result: string[] = [];
    for (const raw of addresses) {
      const address = raw.trim();
      if (address.length > 320 || !/^[^\s@<>(),;:"\[\]\\\x00-\x1f\x7f]+@[^\s@<>(),;:"\[\]\\\x00-\x1f\x7f]+$/.test(address)) throw new Error(copy.invalid);
      const key = address.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(address);
    }
    return result;
  }
  const to = unique(preferred);
  if (!all) {
    if (!to.length) throw new Error(copy.invalid);
    if (to.length > 1) throw new Error(copy.ambiguous);
    return { to: to[0], cc: args.cc ?? '' };
  }
  to.push(...unique(source.toAddresses ?? parseAddresses(source.to)));
  const cc = unique(source.ccAddresses ?? parseAddresses(source.cc ?? ''));
  if (!to.length && cc.length) to.push(cc.shift()!);
  if (!to.length) throw new Error(copy.noOthers);
  const fields = { to: to.join(', '), cc: cc.join(', ') };
  if (to.length + cc.length > 100 || fields.to.length > 5000 || fields.cc.length > 5000) throw new Error(copy.tooMany);
  return fields;
}

/** Never silently forward only the cached reader preview. The cursor pins the original version. */
export async function fullForwardText(
  read: (cursor?: string) => Promise<MailTextPage>, locale: UiLocale
): Promise<string> {
  const copy = text[locale];
  let body = '', cursor: string | undefined;
  for (;;) {
    const page = await read(cursor);
    if (page.totalCharacters > maxBody || body.length + page.text.length > maxBody) throw new Error(copy.tooLong);
    if (page.offset !== body.length) throw new Error(copy.incomplete);
    body += page.text;
    if (page.complete && body.length === page.totalCharacters) return body;
    if (!page.nextCursor || !page.text.length) throw new Error(copy.incomplete);
    cursor = page.nextCursor;
  }
}

function forwardedBody(source: Source, locale: UiLocale) {
  const copy = text[locale];
  return [
    '', '', '---------- ' + copy.heading + ' ----------',
    copy.from + ': ' + header(source.from),
    copy.date + ': ' + new Date(source.date).toLocaleString(locale),
    copy.subject + ': ' + header(source.subject),
    copy.to + ': ' + header(source.to),
    ...(source.cc ? ['Cc: ' + header(source.cc)] : []),
    '', source.bodyText
  ].join('\n');
}

export function composeDraft(args: CreateDraft, source: Source | undefined, options: {
  locale: UiLocale; accountId?: string; signature: string; ownAddresses: string[];
}): Draft {
  const { locale, accountId, signature, ownAddresses } = options;
  const mode = args.mode ?? 'new';
  const reply = mode === 'reply' || mode === 'reply_all';
  const forward = mode === 'forward';
  const addresses = source && (reply || !forward && args.recipientFromSource)
    ? recipients(args, source, ownAddresses, locale) : { to: args.to ?? '', cc: args.cc ?? '' };
  const originalId = reply && source?.messageId && messageId(source.messageId) ? source.messageId : undefined;
  const parents = source?.references?.length ? source.references : source?.inReplyTo ? [source.inReplyTo] : [];
  const references = reply ? [...parents.filter(value => messageId(value) && value !== originalId), ...(originalId ? [originalId] : [])].slice(-20) : [];
  const title = header(source?.subject ?? '');
  const subject = reply ? 'Re: ' + title.replace(/^(?:(?:re|aw):\s*)+/i, '') : forward ? 'Fwd: ' + title.replace(/^(?:(?:fwd?|wg):\s*)+/i, '') : '';
  const quote = reply && source?.bodyText ? '\n\n' + source.bodyText.replace(/\r\n?/g, '\n').replace(/^/gm, '> ') : '';
  const body = draftTextWithSignature(args.body ?? '', signature) + (forward && source ? forwardedBody(source, locale) : quote);
  if (forward && body.length > maxBody) throw new Error(text[locale].tooLong);
  return {
    id: randomUUID(), ...(accountId ? { accountId } : {}), ...(mode !== 'new' ? { mode } : {}),
    ...addresses, bcc: args.bcc ?? '', subject: args.subject ?? subject.slice(0, 1000), body: body.slice(0, maxBody),
    updatedAt: new Date().toISOString(), attachments: [],
    ...(originalId ? { inReplyTo: originalId } : {}), ...(references.length ? { references } : {})
  };
}
