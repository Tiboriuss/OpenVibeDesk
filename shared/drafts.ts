export type DraftSourceMode = 'reply' | 'reply_all' | 'forward';
export interface DraftAttachment {
  name: string;
  size: number;
  path: string;
  /** A private local copy of an IMAP part. The original source is not required for sending. */
  forwarded?: { emailId: string; part: string; sha256: string };
}
export interface DraftAttachmentIssue {
  index: number;
  reason: 'missing' | 'changed';
}

/** Acknowledged local persistence of one mail draft, separate from SMTP delivery. */
export interface DraftSaveState {
  draftId: string;
  /** The draft revision described by this status, never an older completed save. */
  contentUpdatedAt: string;
  status: 'saving' | 'saved' | 'error';
  /** Present only when a write has completed in this app session. */
  savedAt?: string;
  error?: string;
}
