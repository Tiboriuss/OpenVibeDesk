# What the OVD chat needs next

[Documentation index](README.md) · [Getting started](getting-started.md#resume-an-unsent-chat) · [Maturation plan](maturation-plan.md#r16-chat-and-desktop-interaction)

A workshop employee wants to find a supplier invoice, open the exact message and paste a price comparison into a spreadsheet. The original review on 1 December 2026 used this workflow to prioritize Chat improvements. The feature summary below covers v0.1.17.

## What already works

| Task | Available in v0.1.17 | Remaining friction |
| --- | --- | --- |
| Read a structured answer | Headings, numbered and nested lists, checklist boxes, quotes, footnotes, tables and code blocks render from Markdown. Links can be followed by keyboard. | Checklist boxes represent what the answer said. If a box should change a real task, the responsible module needs to handle that change. |
| Read a wide comparison | At a 450 px window width, a seven-column table scrolls horizontally with the arrow keys while the surrounding text fits the window. | A reader can copy a code block separately. Copying a table currently means copying the whole reply as Markdown or selecting cells by hand. |
| Read a visual explanation | Remote Markdown images show a preview control and load on request. Code blocks preserve the supplied source. | The renderer has no dedicated chart, Mermaid diagram or mathematical typesetting support. A chart would need a reliable data source as well as a renderer. |
| Open a source | A saved reply can reopen a Mail message, a note from Notes 0.5.0 or a specific PDF page. The PDF reader offers **Add this page to chat**. | Links follow verified Mail moves in OVD. Moves in another client may break the link. |
| Find an earlier answer | Search saved chats by title or message text. Keep browsing results while a reply streams. | Search opens the conversation. The reader still has to find the passage. |
| Ask a follow-up | Dictate a question or attach references from modules. **Choose a chat as a reference** adds a saved chat to the current draft. | A reader still needs to copy and paste a selected passage manually. |

The module identifies a [clickable result](../CONTRIBUTING.md#clickable-chat-results) and the host stores that identity with the reply. A filename or title alone cannot identify an invoice. See [opening a result](getting-started.md#open-a-result-from-chat) and [PDF source availability](pdf.md#availability-of-a-source).

**Starting or revisiting a task**

- **Set up AI** and **Set up model** take the user to the missing setting and preserve the question.
- **Edit request in a new chat** creates an editable draft. Unchanged references keep their saved snapshots. To use the current version of a file, remove it and attach it again. Sending starts a new task.
- **Rephrase reply** uses saved evidence. It never runs tools, even with **Without confirmations** enabled.
- **Check status** asks the module what happened without repeating an action. If the result remains uncertain, Chat keeps that visible. **Continue task** resumes [eligible interrupted work](getting-started.md#continue-an-interrupted-task) using the saved plan.

**Evidence from the original review**

The review used isolated macOS Electron profiles with fictional messages and a simulated provider. The Markdown check exercised keyboard focus, scrolling and the values passed to the copy action. A separate recovery check gave a process module two recorded actions. Using the buttons in the chat invoked two status lookups. The host journal recorded one confirmed change and one confirmed absence of a change, with zero new executions. Spreadsheet paste and native screen-reader output remain separate acceptance checks. [Chat renderer](../src/ChatMarkdown.tsx) · [Chat controls](../src/ChatView.tsx) · [Session search](../electron/workspace-view.ts)

## What other assistants demonstrate

| Documented interaction | How it applies to OVD |
| --- | --- |
| ChatGPT can copy or expand a table in an answer. Gemini puts an export to Sheets on eligible tables. | Put the first reuse action on the table itself. A clipboard operation works with local spreadsheet apps and every supported chat provider. Expansion is worth considering if horizontal scrolling makes comparisons difficult. [ChatGPT table controls](https://help.openai.com/en/articles/9213685-extracting-insights-with-chatgpt-data-analysis) · [Gemini export](https://support.google.com/gemini/answer/14184041?hl=en) |
| Selecting a citation in Google's notebook chat opens the quoted source in context. | A supplier invoice should open at the exact message. Display a source link only when the module can identify the result behind it. [Google notebook citations](https://support.google.com/gemininotebook/answer/16179559?hl=en) |
| Claude lets users select a passage in a document artifact and ask for an edit. Copilot Pages can move a response into an editable page beside the conversation. | A selected sentence could become a quote in the next question. A longer piece of work already has a natural destination in OVD, such as a saved mail draft or a note in its module window. [Claude artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) · [Copilot Pages](https://support.microsoft.com/en-us/microsoft-365-copilot/get-started-with-microsoft-365-copilot-pages) |
| Microsoft's guidance for ambiguous requests recommends resolving uncertainty or asking a focused question. The W3C describes semantic table headings and containing a wide table's scrolling within the table region. | Put the relevant next action on the affected reply. Preserve keyboard access, header cells and surrounding text flow when adding table controls. [Microsoft HAX](https://www.microsoft.com/en-us/haxtoolkit/guideline/scope-services-when-in-doubt/) · [W3C tables](https://www.w3.org/WAI/tutorials/tables/) · [W3C reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow) |

## Delivery order

These are proposals for future work.

1. **Copy one table into a spreadsheet.** Offer **Copy table** on each table by pointer and keyboard. Include headers and preserve cell boundaries, empty cells, punctuation and umlauts. Test pasting the second of two tables into a real spreadsheet. Each row and column should land in its own place, with no prose or Markdown separators. Keep **Copy reply** for the original Markdown. This small host-only change can proceed independently of module navigation.
2. **Shorten follow-ups in long conversations.** First try one scenario with a long supplier thread. A search result should take the reader to the matching message. A selected passage could be quoted in the draft of a follow-up, which the reader can edit and send. Preserve the existing draft, source message and reading position. Both ideas are candidates for a later slice.

Interactive charts, sortable grids and a separate canvas have lower priority. A comparison that gets pasted into a price sheet and a result that opens the correct invoice each have a concrete everyday use. Revisit richer views when an actual workflow needs them. [R16 in the maturation plan](maturation-plan.md#r16-chat-and-desktop-interaction)
