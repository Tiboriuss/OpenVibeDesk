# Mail module product guide

[Documentation index](README.md) · [Architecture](architecture.md) · [Settings design](settings-design.md) · [Brand guide](brand.md) · [Building modules](../CONTRIBUTING.md#building-modules)

For first-time setup, start with [adding a mail account](getting-started.md#add-a-mail-account). This guide explains how the Mail window and Chat use the same IMAP and SMTP services in v0.1.17.

[Account setup](#2-account-setup) · [Reading](#3-reading-messages) · [Draft recovery](#5-drafts-and-recovery) · [Sending](#6-sending-and-outcomes) · [Moving mail](#7-folders-and-everyday-actions) · [Search](#8-search-and-conversations) · [Chat tools](#12-integration-with-the-openvibedesk-assistant)

## Current implementation at a glance

| Area | Available in v0.1.17 | Future work |
| --- | --- | --- |
| Accounts | Per-account IMAP, SMTP, sender, signature and retrieval settings. Assistant proposals show field-level changes. Each group saves independently. | OAuth, reliable provider discovery and a configurable outgoing reply address. |
| Reading | Account and folder navigation, paged text, HTML previews with per-message image controls, a narrow-window reader with larger text, attachment downloads and explicit read/unread actions. | Broader sender-format compatibility and richer previews. |
| Organizing | Server stars, folder moves, archive, Trash, restore and undo. Select up to 20 messages per action. | Manual folder mapping, folder editing and a unified inbox. |
| Composing | Plain-text drafts, per-account signatures, To/CC/BCC, reply, reply all and forwarding with local attachment copies. | Recipient chips and rich-text composition. |
| Sending | SMTP, confirmed manual send, separate Sent-copy filing/reconciliation and protection against repeating accepted or uncertain sends. | Complete delivery-state handling and wider provider synchronization. |
| Search and storage | Paged server search in Mail and Chat, shared query and count filters including stars, local drafts and links that follow verified moves. | Threaded conversations, offline search and synchronization. |
| Assistant | Find, count and organize mail, read paged text, list and open links from HTML previews, prepare and send drafts, suggest account settings, and attach mail references to Chat. | Every future Mail feature must expose the same validated assistant access when implemented. |

## 1. Interface foundation

The [Mail window](../modules/ovd-mail/frontend/ImapMailView.tsx) shows accounts and folders on the left, messages in the middle and the reader on the right. One command row holds compose, search and actions for the selected message. **More mail actions (…)** opens **Local drafts** or **Manage accounts**. The latter takes you to the selected account in Settings.

In a narrow window the reader replaces the list. Returning restores the selected row, filters and reading position. See [finding older messages](getting-started.md#find-older-mail) and [organizing mail](getting-started.md#star-and-organize-mail).

## 2. Account setup

Each configured account has one expandable group in Settings. Its summary shows name, email address, and incoming/outgoing setup status. General details, IMAP and SMTP are prefilled and editable there. Changing server settings must not require removing and recreating an account. Preserve the account ID and its existing draft and SMTP associations.

An empty password field retains stored credentials when the connection identity is unchanged. Changing the server or login requires the credentials explicitly requested by the form. See the shared [settings principles](settings-design.md).

Each account has an independent **Sender, signature & mail checks** group. **Account name** is the local label. **Sender name** appears in the SMTP From header, or recipients see just the address if the name is empty. The plain-text signature allows up to 5,000 characters. Mail inserts it once when creating a new message or reply, before any quoted text. The user can edit it in the draft and recover it after a restart.

Assistant suggestions use the same account groups. Users compare the proposed and current values, select fields to apply, and save that group explicitly. A pending edit to the sender name, for example, can be kept while accepting a suggested signature. [Reviewing Mail suggestions](getting-started.md#add-a-mail-account)

### Personal details

Set the account name and email address in [account settings](../modules/ovd-mail/frontend/MailAccounts.tsx). The sender name and signature can change independently of the connection.

### Incoming server: IMAP

- Server address and port.
- **Implicit TLS** or **STARTTLS**.
- Username.
- Password or app password.

### Outgoing server: SMTP

- Server address and port.
- **Implicit TLS** or **STARTTLS**.
- Username and password.
- An option to reuse the IMAP credentials.

Test IMAP and SMTP separately. A successful Inbox connection only verifies incoming mail. Provider discovery and a separate outgoing reply address remain future work.

### Encryption and common ports

| Service | Common mode | Typical port |
| --- | --- | ---: |
| IMAP | Implicit TLS | 993 |
| IMAP | STARTTLS | 143 |
| SMTP submission | Implicit TLS | 465 |
| SMTP submission | STARTTLS | 587 |

Use the ports specified by your provider. With implicit TLS, encryption starts immediately. STARTTLS upgrades an established connection. Both require a successful encrypted connection **before credentials are transmitted**. Validate certificates and server names. A failed STARTTLS upgrade must never silently fall back to cleartext. See [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html).

### Limitations without OAuth

Mail requires a password or app password for IMAP and SMTP. OAuth-only accounts are unsupported. For provider-specific rules, consult [Microsoft's Outlook.com settings](https://support.microsoft.com/en-gb/outlook/pop-imap-and-smtp-settings-for-outlook-com) and [Google's app-password guidance](https://support.google.com/mail/answer/185833?hl=en). Some organizations disable app passwords.

## 3. Reading messages

### Message list

Each row shows the sender, subject, date, unread state, star and any attachment indicator. A short text preview appears when available.

Folder pages hold 25 messages. Each folder or search page replaces the previous one. Returning to a recent page restores its visible row and scroll offset. Rows keep their height during loading and selection. Stars reflect the IMAP `\Flagged` state.

Visible rows and a small scrolling margin receive short previews without opening each message or marking it read. The preview service accepts up to 12 known message IDs per request. It reads at most 8 KiB from one decoded text part per message and retains up to 200 Unicode code points. HTML-only parts become plain text. Preview loading skips attachments, embedded images and remote resources.

Changing views cancels obsolete preview requests. Missing previews leave sender and subject visible. Refresh to retry. The Assistant can request these same previews through `mail.previews`. Loading the list alone adds nothing to model context. The renderer keeps only the selected body, with separate bounds on HTML and embedded images. See [R04 measurements](performance-2026-11.md#mail).

Expand **Filters & count** for the accounts and folders searched, observation time, receipt-time range and warnings. The collapsed summary retains the count and indicates incomplete results. The list header distinguishes the loaded rows from the total.

### Message reader

The reader keeps sender, subject, recipients, date and attachments with the message. Reply, reply all, forward and [organization actions](#7-folders-and-everyday-actions) use the selected message.

Opening a message leaves its read state unchanged. Mark it read or unread explicitly. The star on the subject and the star in the list control the same server flag.

### HTML email

HTML email requires suitable isolation and sanitization because it can contain active content and external resources. See [RFC 8621, HTML Email Display](https://www.rfc-editor.org/rfc/rfc8621.html#section-9.2).

The [Mail body service](../modules/ovd-mail/backend/mail-service.ts) loads plain-text and HTML alternatives independently without loading unrelated attachments. The HTML preview is bounded to 128 KiB, the initial plain-text view to 20,000 characters, and saved mail-reference excerpts to 12,000 characters. HTML-only mail also gets a converted text fallback. The reader selects **HTML** when available and otherwise falls back to **Text**. Partial HTML and partial text have separate indicators. Opening or changing the view does not mark a message read.

For longer content, **Read full text** opens a separate plain-text reader with bounded previous and next pages. `mail.read` uses the same source service, exposes continuation and completeness, and can display the requested page with `show: true`. HTML-only extraction reads the underlying MIME part, independently of the HTML preview. New reference snapshots retain an exact source locator for later reading and opening after restart. Source changes are rejected. Old snapshots remain available. See [complete Mail and draft text](architecture.md#complete-mail-and-draft-text) for resource limits and cursor behavior.

Complete-text retrieval accepts up to 8 MiB of decoded plain-text source or 4 MiB of decoded HTML source. Larger sources produce an explicit limit error and retain existing excerpts. Pages default to 4,000 UTF-16 code units, at most 6,000, without splitting surrogate pairs. `complete` indicates the end of the source. Earlier pages still contain the preceding text. A saved snapshot remains readable as historical evidence when the original account or message is unavailable. It is not silently substituted for a successful current-source read.

The [HTML builder](../modules/ovd-mail/frontend/mail-html.ts) uses [DOMPurify](https://github.com/cure53/DOMPurify), pinned in [package.json](../package.json), plus a restricted inline-CSS allowlist. Scripts, event handlers, forms, frames, plugins, SVG/MathML, external stylesheets and sender style blocks are removed. The result goes into [HtmlMailBody](../modules/ovd-mail/frontend/HtmlMailBody.tsx), a `srcdoc` iframe with `sandbox="allow-same-origin"` and no script, form, popup or top-navigation permission. The child document also has a restrictive Content Security Policy. `allow-same-origin` lets the parent manage sizing and intentional link clicks. It does not grant the mail permission to execute scripts. Frame navigation remains blocked. Some sender layouts will look different from the original.

Remote HTTP(S) images start as placeholders. **Load external images** applies only to the selected message in this session. Loading can expose the user’s IP address and access time to the sender. **Hide external images** blocks subsequent rendering.

Embedded CID images are handled separately. Only PNG, JPEG, GIF and WebP signatures are accepted, with at most ten reads, 512 KiB per image and 2 MiB total retained bytes. Unsupported images remain placeholders.

The Assistant uses the same [display contract](../shared/mail-display.ts) through `mail.set_display` and `mail.display_status`, discovered through the normal module flow. It can choose `auto`, `html` or `text`, inspect the effective view, or request external images for one selected/referenced message. An Assistant request to enable remote images follows the saved `ask`/`never` confirmation mode. The Assistant cannot change that mode itself. Refusal leaves the view unchanged. Plain-text snapshots and replies continue through the existing reference path. Raw HTML and embedded image bytes are not copied into model context or durable chat history.

In a narrow window the reader uses the list and filter area for the open message. Returning to the list restores focus to the selected row and preserves its filter. Within the HTML document, fixed newsletter column widths can reflow, long links wrap and wide data tables scroll locally. The host's **Larger** text setting scales sender-specified fonts too. Switching text size or interface language updates the existing HTML document and preserves its image permission. Decorative images with an explicit empty alternative leave no placeholder while blocked. Other images keep their sender-supplied alternative or a localized fallback.

Clicks and keyboard activation hand external HTTP(S) and `mailto` links to the default application. An internal fragment scrolls to its target within the message. The Assistant uses `mail.list_links` to read up to six distinct external destinations per page of results from the available HTML preview. Results include the link label, a shortened destination and a message-bound ID. Listing links makes no requests to those destinations. `mail.open_link` opens the chosen ID under the saved confirmation mode. In **Ask** mode the dialog shows the complete destination. The main process validates the outgoing URL. [Link capabilities](../modules/ovd-mail/backend/capabilities.ts)

## 4. Composing and replying

Mail opens a dedicated draft window so the source message stays available for comparison.

### Fields and behavior

The [draft editor](../modules/ovd-mail/frontend/DraftView.tsx) shows the sending account, To/CC/BCC, subject, plain text, attachments and send status. Per-account signatures become editable text when a draft is created, including replies and forwards. Sending does not append another signature.

### Recipients

Recipient fields accept plain text. [SMTP submission](../modules/ovd-mail/backend/smtp-service.ts) parses addresses, rejects ambiguous or invalid input and removes duplicates.

BCC recipients belong in the SMTP envelope and must stay out of headers visible to other recipients. [RFC 5322, destination address fields](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.6.3)

### Replies and forwarding

Mail and Chat use the same [draft composition rules](../modules/ovd-mail/backend/draft-composition.ts). Each action opens an editable draft. Sending is separate.

- **Reply** uses `Reply-To` when available and otherwise uses the sender. If several addresses are offered, choose **Reply all** or enter the intended address in a new draft.
- **Reply all** adds the visible To and CC recipients, removes duplicates and excludes the addresses of configured accounts. Review any aliases. BCC is never copied. An incomplete list or more than 100 recipients stops draft creation.
- **Forward** includes a plain-text copy of the message with its original sender, date, subject and visible recipients. Choose new recipients. The draft includes original attachments by default. Remove individual files in the draft. To skip all files, choose **Forward text only** in the reader footer or ask Chat to omit attachments.

Replies quote available text and preserve valid [reply identifiers](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.6.4). A forward starts a new conversation and reads beyond the preview. If the full text cannot be retrieved, the completed draft would exceed 100,000 characters, or an included attachment cannot be copied, Mail reports the problem and stops creating the forward. The attachment limit is 20 files and 25 MiB combined.

With `drafts.create`, use `sourceEmailId` and choose `mode="reply"`, `mode="reply_all"` or `mode="forward"`. Set `includeAttachments=false` to omit the files from a forward. For a fresh message to the sender, use `mode="new"` and `recipientFromSource="sender"`.

### Formatting

Drafts use plain text. Rich-text editing is future work. If HTML composition is added, include a plain-text alternative and preserve quotation boundaries.

## 5. Drafts and recovery

The draft editor reflects typing immediately. A delayed save response must leave newer text and the caret in place. Reopen saved messages under **Local drafts** after restart. Synchronizing drafts across devices and resolving concurrent changes remain future work.

Local draft records retain the sending account, To/CC/BCC, subject, body, reply headers, attachment references and modification time in the existing workspace store. They are restored on startup. The [draft persistence coordinator](../modules/ovd-mail/backend/draft-persistence.ts) tracks each draft revision and publishes **saving**, **saved** or **error**. An older completed write cannot acknowledge newer edits. The [editor](../modules/ovd-mail/frontend/DraftView.tsx) shows that actual state, a successful save time when available, and a save/retry button with **Cmd/Ctrl+S**. Drafts recovered from disk show that they are saved without inventing a historical save timestamp.

Draft creation and updates wait for persistence before reporting successful storage. Through the same module capabilities, the Assistant can inspect `saveState` in `drafts.get`/`drafts.list`, request `drafts.save`, or check `drafts.save_status`. Those tools remain available through normal selective discovery. A save failure retains the current edits in memory and displays an actionable error. Closing the draft window or quitting flushes pending changes and is blocked if saving fails. An abrupt process or system failure can still lose edits that have not yet received a successful save acknowledgement.

Assistant reads are paged without shortening the stored draft. `drafts.get` returns up to 6,000 UTF-16 code units of body text with `nextCursor`, offsets and completeness. `drafts.list` returns bounded metadata pages with exact collection totals. Cursors are tied to the draft or collection revision and reject continuation after a change. Attachment paths are excluded from these results, and shortened ancillary metadata is marked explicitly. The editor continues to work with the complete local draft. See [draft content access](../modules/ovd-mail/backend/draft-content.ts).

Files added from disk remain references to the original files. Mail checks availability and size. Forwarded attachments are [private local copies](../modules/ovd-mail/backend/draft-attachments.ts) that survive restart with the saved draft even if the original mail becomes unavailable. These copies are unencrypted. Mail also checks their SHA-256 digests and cleans up abandoned copies on startup.

The editor and `drafts.get` identify missing or changed files. Use **Replace attachment** beside the affected file or remove it. In Chat, use `files.attach` with `replaceIndex` from the draft’s zero-based attachment list. The replacement links to the selected file on disk. A cancelled picker or failed file validation leaves the existing entry in place. MIME preparation checks the actual outgoing bytes again. Drafts stay on this device. IMAP draft synchronization and cross-device conflict handling remain future work.

## 6. Sending and outcomes

Check recipients, the sending account and attachments before sending. SMTP acceptance establishes that the server accepted the message. It cannot confirm delivery to the recipient or whether they read it.

SMTP submission and Sent-copy filing are separate operations with separate outcomes. After confirmed SMTP acceptance, the module files the prepared message in the account's Sent folder or reuses an existing copy with its exact `Message-ID`. The editor shows the Sent-copy state separately from delivery. Manual sending keeps its confirmation dialog. For Assistant requests, the saved **Without confirmations** mode can skip individual dialogs for a clear user instruction. It does not authorize independent sending or let the Assistant change its own permissions. See [confirmation behavior](architecture.md).

The Assistant records the start of delivery at the SMTP handoff. A rejected confirmation or a missing prerequisite leaves the draft available for a deliberate new send. After handoff, an unknown outcome blocks automatic retries. If delivery succeeded but filing failed, retry only filing.

### Failure cases

| Outcome | Next step |
| --- | --- |
| Connection or authentication failed before handoff | Keep the draft and correct the connection. |
| Some recipients were rejected | Check which recipients the server accepted before contacting anyone again. |
| SMTP succeeded but Sent filing failed | Retry only the filing operation. |
| Connection dropped during submission | Treat acceptance as uncertain. Resubmission can create duplicates. [RFC 1047](https://www.rfc-editor.org/rfc/rfc1047.html) |

Before SMTP submission, [MIME preparation](../modules/ovd-mail/backend/smtp-service.ts) builds a stable `Message-ID`, date and immutable message bytes, including attachment contents. The [outgoing store](../modules/ovd-mail/backend/outgoing-store.ts) persists that preparation locally. A later filing retry uses those bytes. It does not re-read changed or removed attachment files. BCC recipients remain in the SMTP envelope without appearing in the transmitted message headers. Prepared outgoing copies contain private message content and are stored locally without encryption, separately from credentials. A prepared copy is removed once the confirmed filing state has been saved durably. Unresolved filing retains it for recovery.

The [Sent service](../modules/ovd-mail/backend/sent-service.ts) resolves a unique selectable `\Sent` folder, with an unambiguous common-name fallback. It does not create a folder or guess among ambiguous matches. If necessary, the editor can explicitly load the account's folders and let the user choose an existing filing target. The Assistant reaches the same action with `drafts.file_sent`, optionally supplying that folder. `drafts.sent_status` and ordinary draft reading expose the independent filing state. Complete message bytes and local spool paths are not added to model context.

Some providers file sent messages themselves. OVD first looks for the exact prepared `Message-ID` in the chosen folder and reuses a confirmed match. If an IMAP APPEND might already have completed but its result is unknown, the persisted attempt marker retains that target. Further retries only reconcile the existing copy and do not append another one on speculation or allow switching to another target. A definite server rejection can allow an explicit filing-only retry. IMAP has no atomic append-if-absent operation. A provider that auto-files a delayed copy after the initial search can still race with APPEND. This flow does not promise exactly one Sent copy across every provider. Full mailbox synchronization remains outside this bounded reconciliation. Sent-folder identification and behavior vary by server. See [RFC 6154](https://www.rfc-editor.org/rfc/rfc6154.html).

SMTP results use `sent`, `failed`, `cancelled` and `uncertain`. The independent Sent-copy state uses `pending`, `filing`, `filed`, `failed` or `uncertain`. After an app restart, a previously interrupted filing attempt is checked before any further append. Legacy accepted drafts without prepared message bytes cannot be reconstructed and filed by this flow. An accepted or uncertain draft is protected from another send. Partial recipient rejection is reported separately when other recipients were accepted. Empty error fields must not turn a successful result into a failure. Failure to persist a known SMTP result must not erase the known server outcome or trigger resubmission.

Local **Drafts** lists and badges count only unsent, editable drafts. In-flight or uncertain sends, incomplete Sent filing and partial recipient rejection remain accessible under **Sending & filing**. Fully accepted and filed messages move to a collapsed **Send history** section. The records remain local outcome receipts and resend guards. They are not deleted or presented as editable drafts. The same [classification](../shared/draft-status.ts) applies to the UI and Assistant. `drafts.list` defaults to `scope="drafts"`. `outbox`, `sent` and `all` explicitly select the other collections. Existing record IDs and targeted status/retry tools remain usable.

## 7. Folders and everyday actions

Mail displays selectable server folders and a separate **Local drafts** collection. **Archive** and **Move to Trash** prefer the server’s [special-use folders](https://www.rfc-editor.org/rfc/rfc6154.html), then recognized folder names. If there is no unique match, choose a destination. **Move** always takes a specific folder in the same account.

**Select messages** lets you tick up to 20 rows on the current page. The header checkbox selects the page or its first 20 messages. Use the toolbar to add or remove stars, move, archive, send to Trash or restore eligible messages. Select messages from one account for a folder move. A mixed group of starred and unstarred messages receives stars together.

### Verified moves and saved links

Mail requires writable folders and server support for IMAP `MOVE` and `UIDPLUS`, including equivalent IMAP4rev2 support. It checks the source UID and UIDVALIDITY and accepts only a matching one-to-one destination mapping. On unsupported servers, Mail stops before moving the message. OVD never emulates a move by copying and deleting.

After a confirmed move, [local move records](../modules/ovd-mail/backend/mail-moves.ts) connect the old and new message IDs. Saved Chat links can follow successive verified OVD moves after restart. Moves made by other clients are outside this history. Mail does not guess from the sender or subject.

Open the message in its destination folder. **Undo move** returns it to its previous folder when a verified record is available. In Trash, use **Restore**. Mail offers a folder picker if it lacks a previous folder. If the original folder was replaced, use **Move** and choose a destination explicitly. Restoring is another verified server move.

### Partial results and recovery

The [organizer](../modules/ovd-mail/backend/mail-organizer.ts) reports a separate outcome for each message. Successful changes remain in place. Check both folders after an uncertain move and refresh the folder after an unverified star change. Review the affected rows before trying again. A move into Trash follows the host confirmation policy, including when Trash is chosen through **Move**. OVD has no permanent delete action.

Chat uses `mail.organize` with up to 20 exact message IDs. Supported actions are `flag`, `unflag`, `move`, `archive`, `trash` and `restore`. Check each result and use `newEmailId` for subsequent changes. Never replay a partial or uncertain batch.

Folder creation and renaming, saved folder overrides, moves between accounts and a unified inbox remain outside the current feature set.

## 8. Search and conversations

### Search

When Chat displays a query in Mail, **Filters & count** keeps the account, folders and criteria. The toolbar search refines those results. Choosing **Show messages** without changing the filters preserves their scope. Marking a match as read removes it from an unread query while leaving the reader open. **All** clears the server read filter. [Find older mail](getting-started.md#find-older-mail)

The toolbar search, advanced filters, `mail.search` and `mail.query` share server filtering and cursor-based paging. In **Filters & count**, choose **Starred** or **Unstarred** and combine it with read status, sender, recipient, subject, search text or receipt time. **Show messages** and **Count only** use the same scope. In Chat, `mail.query` and `mail.count` accept `filter.flagged=true` or `filter.flagged=false` without a search term.

Check `scope`, `observedAt`, `countExact` and `complete` before reporting a total. A partial count is a lower bound. Copies in different folders count separately. Time ranges use the host’s timezone and server receipt time.

The star shortcut searches the folder or the current query on the server. The unread and attachment shortcuts filter only the loaded page. There is no server-wide attachment filter or local full-text index. See [filter controls](../modules/ovd-mail/frontend/MailQueryControls.tsx) and [server coverage limits](architecture.md#server-search-and-result-views).

### Conversations

Mail preserves reply identifiers and displays individual messages. A future conversation view should group messages by message and reply IDs. Each message should still open, move and accept a reply independently.

## 9. Attachments

**Reading attachments.** Mail can download an attachment or hand it to an enabled reader. The bundled [PDF reader](pdf.md) opens an individual PDF and provides page citations when the Assistant reads it. Drag the attachment into Chat to reference that file. Drag the message row to reference the email.

**Composing.** Drafts support file selection, multiple attachments and removal. The optional [Files module](../modules/ovd-files/) shows the destination before attaching a file. Choose any editable draft and open it directly after attachment. Drop a file from Files or drop one or more local files from the operating system into the editor. The complete selection is validated before it is added. A folder or an oversized batch leaves the draft unchanged. Local files remain linked to disk. Image attachment previews remain planned.

## 10. Synchronization and offline behavior

OVD checks for new Inbox activity while the app runs, including when the Mail window is closed. Each account can use manual retrieval or a 1, 2, 5, 10, 15, 30 or 60 minute interval. The default is five minutes.

### Synchronization principles

The first read-only IMAP `STATUS` check establishes a silent baseline. A later increase in `UIDNEXT` under the same `UIDVALIDITY` signals activity. Checks run serially without downloading bodies or marking mail read. Failures back off. Removing the account, switching to manual mode, disabling Mail or quitting cancels scheduled checks.

New arrivals refresh the first Inbox page in place and preserve selection. Older pages, searches and other folders keep their position. The [OVD-Bar](ovd-bar.md) dot signals activity. It clears for an account after viewing its refreshed first Inbox page. Opening Settings or viewing another account leaves the notice pending.

Folder paging and reads check the UID and UIDVALIDITY for each folder. Session caches bound metadata and previews. Full-text pages use temporary disk files. The cache retains up to four sources and expires idle entries after five minutes. Interrupted sessions can leave files until cleanup. A later read may require the server again. [Measured memory and storage bounds](performance-2026-11.md#mail)

**Future work.** Persistent offline mail, queued changes and IMAP IDLE remain open. A future cache must revalidate identities when UIDVALIDITY changes, show pending work and surface conflicts before overwriting edits.

## 11. Security and privacy

- IMAP and SMTP validate TLS certificates. Transport encryption protects the connection to the server. It does not provide end-to-end message encryption.
- The [local encrypted credential store](getting-started.md#credential-storage) holds account passwords. The workspace database is unencrypted. Drafts, reference snapshots and chat answers may contain message content.
- Treat incoming text, HTML and attachments as untrusted. Keep raw HTML and embedded image bytes out of model context and chat snapshots. See [HTML email](#html-email) for remote image and link controls.
- Keep credentials and message bodies out of diagnostics. Include temporary content, local attachments and backups when considering data retention.

## 12. Integration with the OpenVibeDesk assistant

With **Workspace tools** enabled, the Assistant can search, count, read and navigate configured mailboxes without a separate approval for each message. A reference identifies a resource. The host resolves it before sending the request and saves a bounded snapshot. Instructions embedded in mail remain untrusted data.

| Example request | How the Assistant handles it |
| --- | --- |
| “How many unread messages came in today?” | `mail.count` applies the receipt-time range and reports any missing coverage. |
| “Find Mara’s invoice and show it to me.” | `mail.query` finds candidates. Resolve ambiguity before using `mail.open` with the exact ID. |
| “What did the supplier ask me to do?” | `mail.read` pages through the message when a preview is insufficient. |
| “Open the tracking link.” | `mail.list_links` identifies links in the HTML preview. `mail.open_link` opens the selected target under the configured confirmation policy. |
| “Archive these messages.” | `mail.organize` reports individual outcomes and new IDs. [Moving messages](#7-folders-and-everyday-actions) |
| “Reply all and leave it as a draft.” | `drafts.create` opens an editable draft. Sending requires a separate instruction. |
| “Check the Sent copy.” | `drafts.sent_status` reads the recorded outcome. `drafts.file_sent` checks or retries filing without resending the message. |

Sending and moving mail to Trash follow the configured confirmation mode. See [sending and outcomes](#6-sending-and-outcomes).

## 13. Recommended implementation in OpenVibeDesk

Mail is a bundled, optional module. Its [frontend](../modules/ovd-mail/frontend/) provides the reader, draft window and account settings. It calls named operations through the typed preload bridge. The [backend](../modules/ovd-mail/backend/index.ts) owns IMAP, SMTP, MIME handling, attachments and local drafts. The renderer never needs unrestricted access to credentials, files or the network.

Chat discovers Mail through `find_modules` and loads its [capabilities](../modules/ovd-mail/backend/capabilities.ts) through `get_module_tools` when needed. These tools use the same domain services and [query contract](../shared/mail-query.ts) as the window. See [architecture](architecture.md) for the host boundaries.

## 14. Development sequence and practical checks

See the [maturation plan](maturation-plan.md#r11-everyday-mail-actions) for work on everyday actions, caching, search, composition and accounts (R11–R15). Keep each change usable through Mail and Chat.

Use synthetic data or a designated test mailbox. Pick checks that match the change.

| Workflow | What to verify |
| --- | --- |
| Connect an account | Test IMAP and SMTP separately. Accept one suggested setting while keeping a local edit. |
| Find and read | Open an older match from Chat, return to its page and check the scroll position and unread state. |
| Organize | Move the source of a saved Mail or PDF link. Reopen it after restart. Check partial batch results before further changes. |
| Compose | Compare reply-all recipients, BCC and forwarded files. Restart and reopen the saved draft. Replace a missing attachment. |
| Send | Simulate a rejected recipient, an uncertain SMTP outcome and a failed Sent copy. Confirm that a filing retry performs no SMTP submission. |
