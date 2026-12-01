import type { ModuleReferenceInput } from '../../shared/references';

/** The message ID binds the immutable UID, UIDVALIDITY, account connection and folder. */
export function mailAttachmentSource(emailId: string, index: number): ModuleReferenceInput {
  return { moduleId: 'ovd-mail', type: 'attachment', id: emailId + ':' + index };
}
