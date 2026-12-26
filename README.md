# OpenVibeDesk

![OpenVibeDesk — a desktop workspace with an integrated assistant](assets/brand/readme-header.svg)

**Mail, files and company tools in familiar desktop windows, with an assistant that works in the same windows you do.**

[Download the alpha](https://github.com/Tiboriuss/OpenVibeDesk/releases) · [Quick start](docs/getting-started.md#quick-start) · [Screenshots](#a-look-inside) · [Add modules](#install-your-first-additional-module) · [Documentation](docs/README.md) · [Changelog](CHANGELOG.md)

## Who we are building this for

Imagine a small repair shop. A supplier has sent a quote, the customer wants a price and the person at the front desk has a full inbox. They can open Mail and find the quote themselves, or ask Chat to help.

> Find the latest quote for the water pump. Show me the price in the PDF and draft a reply asking when the part can arrive.

OpenVibeDesk (OVD) can open the original email, link to the page with the price and leave an editable reply in a separate window. The person at the desk can check the numbers, change the wording and send the reply themselves.

The same idea works for company software. An IT provider can build a module to look up an order in a shop’s ERP and distribute it privately. Staff get familiar controls and can ask the Assistant to use the same functions. They can keep working in the app without learning how to configure an AI agent.

## Download and install

OVD is a single-user **alpha**. Choose the [GitHub release](https://github.com/Tiboriuss/OpenVibeDesk/releases) for your version and download the installer that matches your computer.

| Computer | Filename ending |
| --- | --- |
| Mac with Apple silicon | `mac-arm64.dmg` |
| Mac with Intel processor | `mac-x64.dmg` |
| Windows x64 | `win-x64.exe` |

The Mac app is signed ad hoc and lacks Apple notarization. Windows installers are unsigned. Read the [installation and update guide](docs/getting-started.md#install-or-update-the-app) for operating system warnings, upgrade instructions and [checksums](docs/releases.md#signing-and-operating-system-approval). Linux is a local build target.

Open **… → Settings** on the OVD-Bar. Choose **AI & connection** to [connect your provider](docs/ai-providers.md), then **Email** to [add a mailbox](docs/getting-started.md#add-a-mail-account). The interface starts in English. Choose German or the system language under **Appearance**. [Check for updates](docs/releases.md#check-for-updates-in-ovd) under **Updates**.

## A look inside

These screenshots follow Atlas Studio, a fictional team preparing a website launch, from the first email to a draft reply. Select an image to open it at full size.

[![The compact horizontal OVD-Bar with module icons and an overflow menu](assets/screenshots/ovd-bar.png)](assets/screenshots/ovd-bar.png)

Place the OVD-Bar vertically or horizontally, resize it, adjust its background opacity, or let it collapse while idle. [View its settings](assets/screenshots/ovd-bar-settings.png) or read the [OVD-Bar guide](docs/ovd-bar.md).

| Assistant | Mail |
| --- | --- |
| [![Assistant summarizing a referenced email, showing a Markdown table and completed workspace actions](assets/screenshots/assistant.png)](assets/screenshots/assistant.png) | [![Mail module with account folders, a message list and an HTML message in the reading pane](assets/screenshots/mail.png)](assets/screenshots/mail.png) |
| Ask about an email and check what the Assistant did. | Read the original message in plain text or HTML. |

| Files | MCP connections |
| --- | --- |
| [![Files module browsing fictional Project Atlas documents with a text preview and a reference-in-chat action](assets/screenshots/files.png)](assets/screenshots/files.png) | [![MCP settings with a local example server and tools awaiting permission review](assets/screenshots/mcp.png)](assets/screenshots/mcp.png) |
| Navigate local folders, preview supported text and reference files in Chat. | Connect integrations and choose which tools the Assistant may discover and use. [View tool permissions](assets/screenshots/mcp-tools.png). |

| Mail drafts | Settings and modules |
| --- | --- |
| [![Reply draft prepared by the Assistant with recipient, subject, quoted message and visible local save status](assets/screenshots/draft.png)](assets/screenshots/draft.png) | [![Grouped settings with the required Assistant and optional Files, Mail, MCP and PDF modules](assets/screenshots/settings.png)](assets/screenshots/settings.png) |
| Review the prepared reply and its save status before sending. | Find installed modules, configure them or open the catalog. |

[Screenshot details and refresh guidance](assets/screenshots/README.md)

## Available features

| I want to… | Where to start |
| --- | --- |
| Ask about a message, file or previous chat | Drag it into [Chat](docs/getting-started.md#resume-an-unsent-chat). A saved reference can take you back to its source. Use [Voice input](docs/speech-input.md) for dictation. |
| Get through the inbox | [Mail](docs/getting-started.md#find-older-mail) can search across accounts, mark messages with a star, archive, move, restore, reply to all and forward attachments. |
| Check a number in a document | Open a PDF from Mail or Files and choose [Add this page to chat](docs/pdf.md). Follow the citation in the answer back to the page. |
| Send a local file | Select it in [Files](docs/getting-started.md#work-with-files-and-pdfs), choose the destination draft and review the attachment in Mail. |
| Use an existing tool server | Configure [MCP](modules/ovd-mcp/README.md) over stdio or Streamable HTTP. Review which tools the Assistant may use. |
| Add windows and tools | Install a module from a public or private [repository](docs/module-repositories.md). Reorder launchers on the [OVD-Bar](docs/ovd-bar.md). |

## Modules and a small AI context

The Assistant is the required module. Mail, Files, PDF and MCP ship with the app. You can turn each optional module off under **Modules → Manage → Installed → Details**.

### Install your first additional module

1. Open **… → Settings → Modules → Manage → Catalog → Module sources**.
2. Choose **Add repository**, enter a name and paste `https://github.com/Tiboriuss/OpenVibeDesk-Modules`. Leave the token empty for this public source and choose **Add source**.
3. Choose **Load catalog**. Select **Notes**, **Skill Library** or **Memory** and click **Install**.
4. Choose **Approve and enable**, review the declared access and approve the package if you trust it. You can now use its contributions in the running app.

Reload the [catalog](https://github.com/Tiboriuss/OpenVibeDesk-Modules) to find module updates. Updating a module keeps its data and requires approval of the changed code. App updates are separate.

### Private modules for your company

Add a private GitHub repository or an HTTPS catalog alongside public sources. Start with the [Notes example](examples/notes-module/README.md), follow the [module contract](CONTRIBUTING.md#building-modules) and [publish a package](docs/module-repositories.md#publish-a-module). An ERP lookup is one example of a custom integration.

### Discover only what the task needs

The Assistant starts with short module descriptions. It uses `find_modules` to identify a relevant module and `get_module_tools` to load the functions it needs. References supply a small snapshot and an identity the module can use to read more. See [context budgets](docs/architecture.md#whole-request-context-budget) and [module discovery](docs/architecture.md#module-startup-and-context-budgets).

## Data and current limitations

- **Local data.** Workspace data, prepared mail copies and the action journal are unencrypted. The credential vault stores its key beside the vault. Protect the entire [local profile](docs/getting-started.md#local-data), including backups.
- **Assistant access.** Your chosen provider processes requests, selected context and tool results. With workspace tools enabled, the Assistant can read mail and local files for a task. The Files module opens in Documents and can access other locations allowed by your OS. Protected actions normally ask for confirmation. **Without confirmations** leaves module code approvals and MCP tool permissions in place.
- **Extensions.** Only approve code you trust. Local MCP servers and approved module backends run with your OS permissions.
- **Mail.** IMAP and SMTP require connectivity. Mail OAuth, full offline sync and HTML composition are pending. Remote images start blocked. If filing a sent message fails, retry filing without sending it again.
- **Recovery.** [Rephrasing a reply](docs/getting-started.md#reformulate-an-answer) uses saved evidence without repeating actions. [Continuing an interrupted task](docs/getting-started.md#continue-an-interrupted-task) follows the recorded action status. Restarting OVD does not resume a task automatically.

## Run locally

Use Node.js 22.13 or newer and pnpm 11.25.0 in a checkout of this repository.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

This builds and starts Electron without installing the app. Restart after source changes. See [environment setup](docs/getting-started.md#install-the-development-tools) and [development commands](CONTRIBUTING.md#development).

## Next steps

The [maturation plan](docs/maturation-plan.md) tracks work on everyday reliability, offline mail, recovery, accessibility and platform validation. For changes in a specific release, see the [changelog](CHANGELOG.md).

## Contributing and branding

[Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Working rules](AGENTS.md) · [Brand guide](docs/brand.md) · [Brand assets](assets/brand/)

Project code uses the [MIT license](LICENSE). The bundled Manrope font uses the [SIL Open Font License 1.1](assets/brand/fonts/OFL.txt). [Font provenance](assets/brand/fonts/SOURCE.txt)
