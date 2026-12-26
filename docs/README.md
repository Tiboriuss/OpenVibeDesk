# OpenVibeDesk documentation

[Project overview](../README.md) · [Download an installer](https://github.com/Tiboriuss/OpenVibeDesk/releases) · [What changed](../CHANGELOG.md)

## Choose a starting point

| What do you want to do? | Start here |
| --- | --- |
| Try OVD for the first time | [Install the app and ask about a PDF](getting-started.md#quick-start) |
| Use your existing accounts | [Connect AI](ai-providers.md) · [Add a mailbox](getting-started.md#add-a-mail-account) · [Set up dictation](speech-input.md) |
| Extend the workspace | [Install a module](module-repositories.md#configure-a-source) · [Connect an MCP server](../modules/ovd-mcp/README.md) |
| Fix a problem | [Troubleshooting](getting-started.md#troubleshooting) · [Recover local data](getting-started.md#if-the-workspace-cannot-open) · [Export diagnostics](diagnostics.md) |
| Work on the project | [Run a checkout](getting-started.md#start-from-a-checkout) · [Build a module](#modules-and-examples) · [Contribute to the host](#develop-the-host) |

## Use OpenVibeDesk

- **Chat.** [Add a reference or open a saved result](getting-started.md#chat-and-references), [rephrase an answer](getting-started.md#reformulate-an-answer) or [continue an interrupted task](getting-started.md#continue-an-interrupted-task).
- **Mail.** [Find older messages](getting-started.md#find-older-mail), [star or move a selection](getting-started.md#star-and-organize-mail) and [reply or forward attachments](getting-started.md#reply-or-forward).
- **Files and PDF.** [Attach a file to a draft](getting-started.md#work-with-files-and-pdfs) or [ask about a page and follow a citation](pdf.md).
- **Workspace.** [Customize the OVD-Bar](ovd-bar.md), [choose the language](getting-started.md#choose-the-interface-language) and [adjust how the Assistant works](getting-started.md#adjust-agent-execution).
- **Maintenance.** [Update OVD](releases.md#check-for-updates-in-ovd), [update a module](module-repositories.md#installation-and-update-behavior) or [restart a stopped module](getting-started.md#restart-a-stopped-module).

## Modules and examples

An **OVD module** can provide windows, settings and tools. Add a public or private [repository](module-repositories.md) to browse packages. The [public catalog](https://github.com/Tiboriuss/OpenVibeDesk-Modules) includes Notes, Skill Library and Memory. An **MCP server** provides tools through the bundled MCP module. For an existing server, follow the [connection guide](../modules/ovd-mcp/README.md) or try the [local server example](../examples/mcp-server/README.md).

1. Start with the [Notes example](../examples/notes-module/README.md) and [module contract](../CONTRIBUTING.md#building-modules). The [built-in modules](../modules/) show how the host uses the same concepts.
2. Choose the [contributions](../CONTRIBUTING.md#module-authoring-guide) your module needs. See [document handoff](../CONTRIBUTING.md#document-handoff), [memory retrieval](module-memory.md), [event subscriptions](module-events.md) and [activity indicators](../CONTRIBUTING.md#module-attention-indicators).
3. [Localize the interface](localization.md), then [publish a prebuilt package](module-repositories.md#publish-a-module) in a public or private catalog.

## Develop the host

- [Contributing](../CONTRIBUTING.md) and [working rules](../AGENTS.md) cover setup, review and practical checks.
- [Architecture](architecture.md) covers processes, persistence, [module discovery](architecture.md#module-startup-and-context-budgets) and Assistant behavior. [Decision 0001](decisions/0001-local-desktop.md) explains why OVD runs locally.
- [Releases and installers](releases.md#publish-a-release) covers publishing, checking packages and validating upgrades.

## Product and visual design

Use the [desktop interaction rules](desktop-interaction.md) across the host and modules. For specific workflows, see [Chat](chat-feature-review.md), [Mail](mail-design.md) and [Settings](settings-design.md). These guides include design goals. Check the [user guide](getting-started.md) for what is available today.

[Brand guide](brand.md) · [Illustrated identity guide](../assets/brand/reference/OpenVibeDesk-CI.pdf) · [Asset provenance](../assets/brand/reference/README.txt) · [Screenshot guide](../assets/screenshots/README.md)

## Planning and evidence

The [maturation plan](maturation-plan.md) tracks remaining work and release criteria. The [November 2026 product review](project-review-2026-11.md) and [performance measurements](performance-2026-11.md) record what was checked at that time.

## Keeping documentation useful

Describe everyday steps in the user guide, implementation details in the architecture or module contract, and open work in the plan. Link to the relevant section from other pages. Keep interface labels, commands, limits and relative links in sync with the app.
