import type { ImapFolder } from './mail';
import { z } from 'zod';

export const MAX_MAIL_BATCH = 20;
export const mailOrganizeSchema = z.object({
  action: z.enum(['flag', 'unflag', 'move', 'archive', 'trash', 'restore']),
  emailIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(MAX_MAIL_BATCH)
    .describe('Exact message IDs from a Mail result, selection or reference. Use newEmailId after a move.'),
  folder: z.string().min(1).max(1024).regex(/^[^\x00-\x1f\x7f]+$/).optional()
    .describe('Exact selectable destination path in the same account. Required for move. Optional fallback for archive, trash or restore.')
}).strict().refine(value => new Set(value.emailIds).size === value.emailIds.length, 'Duplicate message ID.')
  .refine(value => value.action !== 'move' || !!value.folder, 'Choose a destination folder.')
  .refine(value => !value.folder || !['flag', 'unflag'].includes(value.action), 'Flags do not change folders.');

export type MailOrganizeRequest = z.infer<typeof mailOrganizeSchema>;
export interface MailOrganizeItem {
  emailId: string;
  status: 'completed' | 'failed' | 'cancelled' | 'uncertain';
  folder?: string;
  newEmailId?: string;
  error?: string;
}
export interface MailOrganizeResult {
  action: MailOrganizeRequest['action'];
  outcome: MailOrganizeItem['status'];
  items: MailOrganizeItem[];
  ok: boolean;
  retryBlocked?: boolean;
  message?: string;
}

const trashNames = ['trash', 'papierkorb', 'deleted messages', 'deleted items', 'gelöschte elemente', 'gelöschte nachrichten'];

/** Explicit moves into a Trash candidate still require the usual Trash confirmation. */
export function isTrashFolder(folder: ImapFolder): boolean {
  return folder.specialUse?.toLowerCase() === '\\trash' || trashNames.includes(folder.name.trim().toLowerCase());
}

/** Prefer the server's role. Ambiguous matches always require a user choice. */
export function specialMailFolder(folders: readonly ImapFolder[], action: 'archive' | 'trash'): ImapFolder | undefined {
  const available = folders.filter(folder => folder.selectable);
  const declared = available.filter(folder => folder.specialUseSource !== 'name' && folder.specialUse?.toLowerCase() === '\\' + action);
  if (declared.length) return declared.length === 1 ? declared[0] : undefined;
  const names = action === 'trash' ? trashNames : ['archive', 'archiv'];
  const candidates = available.filter(folder =>
    (!folder.specialUse || (folder.specialUseSource === 'name' && folder.specialUse.toLowerCase() === '\\' + action)) &&
    names.includes(folder.name.trim().toLowerCase()));
  return candidates.length === 1 ? candidates[0] : undefined;
}
