# PDF documents

[Getting started](getting-started.md#open-a-result-from-chat) · [Document handoff for module authors](../CONTRIBUTING.md#document-handoff)

The PDF reader ships enabled. Open a file or mail attachment to launch it. You can turn it off or back on from the OVD-Bar under **… → Settings → Modules → Manage → Installed**. Open **Details** to disable the reader.

## Open a PDF or ask about it

- **Files.** Select the PDF and choose **Open document** or **Reference in chat**. You can also drag the file into a chat draft.
- **Mail.** Open the message and use the actions on the individual PDF attachment. The PDF reader can open the attachment directly from the mailbox. Drag the attachment into Chat, use its reference button, or reference the email and ask the Assistant to read the attachment.
- **Reader.** Use **Add this page to chat** beside the page number. Check the filename and page in the draft, then type your question. Turning the page leaves that reference unchanged.
- **Chat.** With the document attached, ask a question such as “What is the net price of the water pump? Link the page.” Open the page link in the answer to return to the quoted page. The Assistant can retrieve more text when a page exceeds the size of one tool result.

Use the arrows above the page to browse, or enter a page number and press **Enter**. Sources count from the first page of the file, including covers. The page number printed on the document may differ. You can view scanned pages. Questions about their text require a PDF with an embedded text layer.

The reader accepts files up to 32 MiB. Mail's attachment download limit is 25 MiB. Open an unlocked copy if a document requires a password.

## Availability of a source

The reader saves the identity and version of the source. A page link still opens the same PDF after restarting OVD, provided the source is available. Keep local files at their original path. If the PDF changes, select the new version before asking about it.

For mail attachments, OVD follows [verified moves in OVD](architecture.md#mail-actions-and-saved-links), including archive, Trash and restore. Moving a message in another app or losing the server's acknowledgement can break the link. In that case, find the message in its current folder and attach the PDF again. OVD never substitutes another attachment with the same filename.

Turning off the reader keeps existing answers readable. Re-enable it to open their page links again. Mail can still download the attachment while the reader is off.
