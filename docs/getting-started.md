# Getting started

[Documentation](README.md) · [Repository overview](../README.md) · [Troubleshooting](#troubleshooting)

OpenVibeDesk (OVD) brings Chat, Mail, Files and a PDF reader together in separate desktop windows. You can work in a window yourself or ask the Assistant to use the same tools.

## Quick start

1. [Install OVD](#install-or-update-the-app) or [run a checkout](#start-from-a-checkout).
2. Open **Assistant** from the OVD-Bar and choose **Set up AI**. [Connect a provider](#connect-an-ai-provider), select a model and save the chat settings.
3. Open **Files** and drag a PDF with selectable text into Chat. Ask “Summarize this document in three bullets and link each point to its page.”
4. Open a page link in the answer. In the PDF reader, turn to another page and choose **Add this page to chat** to ask a follow-up.

For other tasks, go straight to [Mail](#add-a-mail-account), [Chat and references](#chat-and-references), [module installation](#install-from-a-module-repository), [MCP](#connect-an-mcp-server) or [local data and recovery](#local-data).

## Install or update the app

Download the package for your computer from [GitHub Releases](https://github.com/Tiboriuss/OpenVibeDesk/releases).

| Computer | Download |
| --- | --- |
| Mac with Apple Silicon (M-series) | macOS `arm64` DMG |
| Mac with an Intel processor | macOS `x64` DMG |
| Windows with an Intel or AMD 64-bit processor | Windows `x64` EXE |

These early builds have no trusted publisher certificate. macOS packages use an ad-hoc signature and are not notarized. Windows installers are unsigned. The operating system may warn or block installation. Check the [release checksums and signing details](releases.md#signing-and-operating-system-approval) and proceed only if you trust the download. Linux packages can be built locally.

### macOS

1. Open the DMG and drag **OpenVibeDesk.app** into **Applications**. When updating, quit OVD first and choose **Replace**.
2. Eject the disk image and open the copy in Applications.
3. If macOS cannot verify the developer, follow [Apple’s opening instructions](https://support.apple.com/en-us/102445). If your system policy allows it, **System Settings → Privacy & Security → Open Anyway** applies to this app only.

If macOS says the app **is damaged**, download it again and [verify the package](releases.md#package-integrity-checks). If the alert persists, report the version and your Mac’s processor type. Keep Gatekeeper enabled.

### Windows

Run the installer under your usual Windows account and launch OVD from its shortcut. To update, quit OVD and run the new installer under the same account. Keep the existing location. There is no need to uninstall first.

### Data and update scope

Installed builds check GitHub Releases at startup by default. In **Settings → Updates**, choose **Check for updates now**, change startup checks or select **Preview and stable** to include alpha releases. A dot on the OVD-Bar’s **…** menu can signal an available installer. [Download and install the update](releases.md#check-for-updates-in-ovd) over the existing app. [Module updates](#install-from-a-module-repository) are separate.

Back up your [local profile](#local-data) before upgrading. Replacing the app preserves the profile. If you are upgrading from v0.1.7 or earlier, see [Credential storage](#credential-storage) for the one-time sign-in steps.

## First run

Open **… → Settings** on the OVD-Bar. The sidebar groups settings under **Assistant**, **App**, **Modules** and **System**. In a narrow window, the picker beside the search field offers the same destinations. Search by setting, saved account, MCP server or installed module name.

### Connect an AI provider

From Chat, **Set up AI** takes you to the connection form. **Set up model** takes you to model selection if another model is already configured. Your question stays in the input until you send it.

1. In **Settings → AI & connection**, expand **Chat → Connection**.
2. Choose **ChatGPT** and sign in through your browser, or select OpenAI, Azure AI Foundry or an OpenAI-compatible provider and enter the endpoint, protocol and credentials. ChatGPT requires permission to use an eligible plan. It needs no separate CLI or API key.
3. Under **Models**, choose the models for **Smart** and **Standard**. For Azure, use deployment names. Enter them manually if discovery is unavailable. Choose a Thinking level supported by the model.
4. In **Workspace access**, enable **Workspace tools** for tasks involving Mail, Files or other modules. Choose **Save chat settings**.

Chat requires streaming. For a model without tool calling, disable workspace tools and use text chat. Remote endpoints require HTTPS. Local loopback services may use HTTP. See [AI providers](ai-providers.md) for Azure URLs, authentication and plan access.

### Choose the interface language

OVD starts in English. In **Settings → Appearance → Interface language** (**Darstellung → Oberflächensprache**), choose **English**, **Deutsch** or **System**. The change applies immediately. **System** picks the first supported language from your operating system’s preferences and falls back to English. Each module supplies its own translations.

### Arrange the workspace

| To do this | Use |
| --- | --- |
| Move the bar | Drag its grip or choose a position under **… → Customize OVD-Bar…**. |
| Change its layout | **Settings → OVD-Bar** for orientation, size, opacity, foreground behavior and idle collapse. |
| Reorder icons | **OVD-Bar → Items and order** or ask “Move Files before Mail.” |
| Keep Chat visible | Click the pin in its title bar or use **Appearance → Keep Assistant on top**. Native Wayland sessions do not support this option. |

The bar and pin settings survive restart. See the [OVD-Bar guide](ovd-bar.md) for keyboard controls and display behavior.

### Enable speech input

Open **Settings → Voice input** and configure the transcription provider, URL, model or deployment, credentials and recognition language. Choose **Live** or **After recording** according to provider support. The voice connection saves separately. ChatGPT sign-in alone does not configure transcription.

In Chat, click the microphone. **Stop recording** inserts the transcript for review. **Cancel voice input** or **Esc** discards the dictation and keeps the original text. [Speech setup and permissions](speech-input.md)

## Chat and references

### Resume an unsent chat

Open **Manage chats** and choose a conversation. Its unsent text and references return, including after a restart. If a save fails, keep the window open and retry once storage is available.

- Use **Cmd+F** or **Ctrl+F** to search saved conversations, even while the Assistant is answering. Load more results at the bottom of the list. Inside a long chat, **Load earlier messages** reveals messages before the latest 100.
- To attach another conversation, use **Choose a chat as a reference** beside the input. Selecting a title adds it to the current draft. The header’s **Manage chats** button switches conversations.
- Drag an item from a module or ask “Attach the note about the workshop lift to my next message.” The Assistant adds it to the chat where you asked, even if you switch chats in the meantime. Review or remove references before sending. [Try the Notes example](../examples/notes-module/README.md)

### Open a result from Chat

Ask “Show my last ten emails in a table” and click a subject to open it in Mail. If the title is plain text, expand **Results** below the answer. You can also focus a link and press **Enter**. Notes 0.5.0 supports the same workflow.

Saved results keep their original targets when you reopen or branch a chat. If an item was removed, its server is offline or the module is disabled, the answer stays readable. Older answers without saved targets remain plain text.

### Work with files and PDFs

In **Files**, use the path bar to visit folders your operating system lets you access. Press **Enter** on a file to reach preview actions and **Esc** to return to the list. Paging through the folder keeps the selected preview.

Choose **Reference in chat** or drag the file into Chat. For a PDF, you can also open a mail attachment directly and choose **Add this page to chat** in the reader. Check the filename and page number before sending. Turning the page leaves the selected reference unchanged. Scanned pages need an embedded text layer for text questions. [PDF reader guide](pdf.md)

### Reformulate an answer

| Goal | Action |
| --- | --- |
| Copy the answer | Choose **Copy reply** below the answer. |
| Get a different wording | Choose **Rephrase reply**. The new branch uses saved results without fetching sources or running tools, even under **Without confirmations**. The completed reply shows **Rephrased · no actions**. |
| Change the request | Choose **Edit request in a new chat** on your message. **Send** starts a new task under the current permissions. |
| Finish work that stopped | Use [Check status or Continue task](#continue-an-interrupted-task). |

Unchanged context references keep their saved snapshots in an edited request. To use a newer file, remove it and attach it again. The original conversation keeps its copy.

Rephrasing needs saved evidence. If an older reply lacks that evidence, OVD leaves the original intact. A rephrasing requested through the Assistant runs only after the current task succeeds. [How rephrasing works](architecture.md#answer-reformulation)

### Continue an interrupted task

1. Expand **Task status** below the reply to see which steps completed.
2. For an uncertain action, use **Check status**. This checks the recorded outcome without repeating the action. For Mail, it checks SMTP acceptance and Sent-folder records.
3. If **Continue task** is available, choose it to open a branch. OVD reuses completed results and can retry eligible unfinished steps, including failed mail searches. Changes outside the original plan need a new request.

Uncertain writes stay blocked until their outcome is established. Tasks never restart automatically. If a required instruction has changed or disappeared, start a new request with the current instruction. Keep the operation journal with your profile. Older tasks without a journal cannot use this recovery flow. [Recovery rules and Assistant tools](architecture.md#durable-operations-and-explicit-continuation)

### Adjust agent execution

Use **Settings → Agent** for tool and time limits, retries and history. **Context** defaults to a total budget of 128,000 estimated tokens with 8,192 reserved for the answer. OVD estimates request size conservatively from serialized UTF-8 bytes. Choose limits suitable for your model. A limit stops the run and leaves the results available. Changing the setting does not replay the task. [Defaults and bounds](../shared/agent-settings.ts)

**AI & connection → Workspace access → Without confirmations** skips individual confirmations for requested Assistant actions. Only you can enable it. Tool permissions and approval of new or changed module code still apply.

## Mail

### Add a mail account

1. Open **Settings → Email → Add account**. Enter the account and incoming server details, choose **Test IMAP**, then **Create account**.
2. To send mail, open **Outgoing mail · SMTP** in that account. Choose **Test SMTP**, then **Save SMTP**. Receiving and sending have separate settings.
3. Under **Sender, signature & mail checks**, set your sender name, plain-text signature and Inbox check interval. Choose **Save settings**.

With an interval selected and Mail enabled, OVD checks Inbox status while the app runs, even with the Mail window closed. The new mail dot clears when you view the freshly loaded first page of that account’s Inbox.

To change an account later, search Settings for “signature Workshop” or ask Chat “For Workshop, suggest the sender name Workshop Service and check for mail every 15 minutes.” Review each change, choose **Apply to form**, then save the group. Fields you already edited start unchecked. Enter passwords directly in Settings.

### Find older mail

Search in Mail or ask “Find the oldest supplier invoices across all folders of my Workshop account and open the one from Keller.”

- In **Filters & count**, choose the account, folders, sender, dates and **Oldest received first**. Choose **Show messages** or **Count only**. A search opened by Chat keeps its filters when you refine it in Mail.
- Use the arrows below the list to move through results, including those beyond the first 500. Searching and paging leave unread flags untouched. If results expire, choose **First page** or **Refresh**.
- In a narrow window, **Messages** returns to the row you opened. **Back to folder** restores your previous page, selection and scroll position while the window stays open.
- Marking a message as read removes it from unread results but keeps it open in the reader. Choose **All** to clear the read filter.

### Star and organize mail

Click a star in the list or reader to change it on the server. **Only starred messages** narrows the current folder or search. For unstarred mail, use **Filters & count → Star → Unstarred**. Try “How many unread, starred messages are in my Workshop inbox?”

Open a message or use **Select messages** for up to 20 rows on a page. You can change stars, **Archive**, **Move** within the account or **Move to Trash**. If prompted, choose the archive or trash folder. Trashed messages remain on the server.

Open a moved message and choose **Restore** in Trash or **Undo move** elsewhere. If the original folder is unknown, choose a destination. Saved Chat links follow verified OVD moves after restart. If a move is uncertain, check both folders before retrying. [Server requirements and partial results](mail-design.md#7-folders-and-everyday-actions)

### Reply or forward

**Reply all** includes visible recipients and removes duplicates and configured account addresses. Check **To** and **CC**, especially if you use aliases.

**Forward** creates a draft with the original text and copies of attachments. **Forward text only** skips the files. Try “Forward this quote to Mara without attachments and leave it as a draft.”

- Use **Attach file** or drag files from Files, Finder or File Explorer into the draft. In Files, you can also select a saved draft, choose **Attach to draft**, then **Open draft** to check it. The limit is 20 files totaling 25 MiB.
- Keep linked files at their original paths. Once saved, a message appears in **Local drafts** after restart. Use **Replace attachment** if a file changed or went missing. [Draft recovery](mail-design.md#replies-and-forwarding)
- If sending stops, check **Sending and filing** or [Task status in Chat](#continue-an-interrupted-task) before trying again. If the server accepted the message but saving the Sent copy failed, use **Retry filing only**. This saves the copy without sending the email again.

### Read HTML mail

Switch between **HTML** and **Text** in the reader. **Settings → Appearance → Text size → Larger** also enlarges HTML. **Load external images** contacts external servers and may reveal your IP address and access time. **Hide external images** blocks them again. This choice applies to the loaded message for this session.

Ask “Which links are in this email?” and then “Open the workshop manual.” The Assistant uses the available HTML preview and follows your confirmation setting for opening links. In Mail, click a link or focus it and press **Enter**. [HTML mail behavior](mail-design.md#html-email)

For truncated messages, choose **Read full text**, page with **Back** and **Next**, then return with **Preview**. Chat can also read messages and local drafts in pages. Saved references need access to the original source. They do not create an offline archive.

## Configure optional modules and MCP

Open **Settings → Modules → Manage → Installed**. The Assistant is required. Mail, Files, PDF and MCP are optional and included. Use **Settings** to configure a module, **Details → Disable** to turn it off or **Enable** to bring it back. Arrange its icons in **OVD-Bar → Items and order**.

### Install from a module repository

1. Under **Manage → Catalog**, open **Module sources → Add repository**.
2. Enter a name and a repository URL, such as [OpenVibeDesk-Modules](https://github.com/Tiboriuss/OpenVibeDesk-Modules) for Notes, Skill Library and Memory. You can add multiple repositories or direct HTTPS JSON catalogs.
3. Leave the token empty for public sources. For a private repository, enter a token with read access to its contents. Choose **Add source**.
4. Choose **Load catalog**, find the module and select **Install**.
5. Choose **Approve and enable**, review the requested access and approve the code if you trust it. The module becomes available immediately.

To check for updates, load the catalog again and choose **Update**. Updates keep module data and require fresh approval. Chat can find updates, prepare source forms or install packages. You save repository access and approve code yourself, even with **Without confirmations** enabled.

See [Module repositories](module-repositories.md) for private sources, conflicts and publishing. [Manual installation](../CONTRIBUTING.md#installation-and-approval) from a prebuilt folder requires restarting OVD and approving the module.

### Connect an MCP server

MCP servers supply tools through the MCP module. Use **Settings → MCP → Add server** for a local command or remote endpoint. A module repository URL belongs in the catalog above.

1. Configure and save the connection. For HTTP with OAuth, select **OAuth · browser sign-in**, save, then **Sign in through browser**. [OAuth setup](../modules/ovd-mcp/README.md#oauth-for-http-servers) covers client registration, custom endpoints and callbacks.
2. Connect, review the tools you need and select **Save permissions**. Repeat this review after upgrading from v0.1.13 or earlier.
3. If the endpoint, credentials, command or environment changes, reconnect and [review the tools](../modules/ovd-mcp/README.md#reviewing-tool-changes). Renaming a server or editing its description leaves tools available.

See the [MCP guide](../modules/ovd-mcp/README.md) or try the [sample server](../examples/mcp-server/README.md).

### Restart a stopped module

For a module marked **Stopped**, choose **Restart** in **Settings → Modules → Manage** or ask “Restart the Notes module.” The editor keeps unsaved text. Restarting never repeats the interrupted action. If a save was interrupted, choose **Refresh** in Notes or ask Chat to find the note before saving again.

## Local data

Quit OVD before backing up the entire Electron `userData` folder. Its internal name remains `ai-workspace` for compatibility. On macOS, look here.

```text
~/Library/Application Support/ai-workspace/
```

| Path under `userData` | Purpose |
| --- | --- |
| `workspace.sqlite` | Workspace state, chat history and unsent drafts. The file is unencrypted. |
| `ovd-bar-position.json` | Free OVD-Bar placement and its display identity. Appearance preferences remain in workspace settings. |
| `operation-journal/operations.json` | Durable agent run/action records, ordinary frozen arguments and bounded redacted results. Currently unencrypted. Preserve it to retain recovery guards. |
| `modules/<module-folder>/module.json` | Custom module discovery. |
| `module-settings.json` | Module approvals and disabled module IDs. |
| `module-repositories.json` | Source URLs and installation receipts. Access tokens are stored separately in the local encrypted credential store. |
| `module-data/<moduleId>/` | Module-owned local data. |
| `module-data/ovd-mail/moves/` | Pending and verified message moves used by saved links and undo. |
| `module-data/ovd-mail/draft-files/` | Unencrypted copies of original attachments included in forwarded drafts. Keep these with the workspace backup. |
| `chatgpt/accounts.json` | Stable installation identity, saved ChatGPT registration/account metadata and selected profile. OAuth tokens remain in the local encrypted credential store. |
| `credentials/vault.json` | Authenticated AES-256-GCM encrypted credentials for built-in services. |
| `credentials/local.key` | Local encryption key. Retain it with the vault when backing up the profile. |

Other account and configuration files may also live here. Credentials are managed separately by the local encrypted credential store. See [architecture and persistence](architecture.md) before changing or migrating these locations.

Full Mail text reading also uses bounded, unencrypted temporary files under the operating system's temporary directory. They are removed on expiry/close and cleaned up after interrupted runs. They are not a persistent offline cache. See [source-reading limits](architecture.md#complete-mail-and-draft-text).

### If the workspace cannot open

Choose **Open data folder** in the recovery dialog. Check file permissions, close other apps using the database and keep any SQLite companion files with it. For a newer file format, install a compatible OVD version.

**Save a copy…** preserves the original workspace file outside the profile for troubleshooting. The copy may contain chats, drafts and reference content. Keep it private. A complete backup needs the rest of the profile as well. Choose **Reopen** after correcting the problem or **Quit** to exit.

### Credential storage

OVD encrypts API keys, mail passwords, private repository tokens, ChatGPT credentials and MCP secrets in `credentials/vault.json` using AES-256-GCM. The key sits beside it in `credentials/local.key`. Anyone who can read both files can decrypt the credentials. Back them up together privately and exclude both from support reports. POSIX permissions are `0700` for the folder and `0600` for the files. Windows uses profile access controls.

**Upgrading from v0.1.7 or earlier?** Reenter provider keys, mail passwords and private repository tokens. Sign in to ChatGPT and MCP OAuth again. OVD leaves the old OS credential store untouched. Account settings, chats, drafts and module data remain. Later updates retain the local vault.

## Install the development tools

For a checkout, use [Node.js 22.13 or newer and pnpm 11.25.0](../package.json). Check with `node --version`, `npm --version` and `pnpm --version`. If pnpm is missing, use npm to install the pinned version.

```sh
npm install --global pnpm@11.25.0
```

Open a new terminal if pnpm is missing from your `PATH`. If installation fails with a permissions error, check your Node installation or version manager.

## Start from a checkout

Run these commands in the repository directory.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` builds the app and launches Electron. A second launch reuses the running instance. To pick up source changes, fully quit OVD and run `pnpm dev` again. The generated folders are `dist/` and `dist-electron/`. Continue with [First run](#first-run).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `pnpm: command not found` | Follow [development-tool installation](#install-the-development-tools) and check your terminal's `PATH`. |
| The UI still shows the old build | Exit the running app, then run `pnpm dev` again. |
| An AI request fails on another computer | Enable and export a local [diagnostic report](diagnostics.md) on that computer before reporting the failure. |
| An agent cannot find module tools | Check the module's enabled/approval state, provider tool-calling support, and configured agent limits. |
| Mail can be read but not sent | Check and save the account's SMTP settings independently of IMAP. |
| A module does not appear | Check its `module.json`, runtime files, compatibility, and approval status — see the [module contract](../CONTRIBUTING.md#building-modules). |
| A saved repository shows no modules | Load its catalog with **Load catalog**. Reload it each session. Check the source's error/status. |
| A private repository cannot be loaded | Check the source URL and saved token's repository access. See [private sources](module-repositories.md#private-company-repositories). |
| An installed module is not active | Select **Approve and enable** after installation or an update. Downloading does not grant execution approval. |
| A module update shows a conflict | The installed ID may belong to another source or a manually modified package. OVD will not silently replace it. See [module repositories](module-repositories.md). |
| Files open at Documents | Navigate with the path bar. Documents is a starting location. Access follows OS permissions. |
| A binary file has no text preview | For a PDF, enable the [PDF reader](pdf.md) under Modules and open or reference the document. Scanned pages may have no text layer. Other unsupported binary formats provide metadata. |

For changes and local packaging commands, continue with [Contributing](../CONTRIBUTING.md#development). For incomplete features, see the [current limitations](../README.md#data-and-current-limitations).
