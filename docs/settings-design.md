# Settings design

[Documentation index](README.md) · [Getting started](getting-started.md) · [Desktop interaction](desktop-interaction.md) · [Module authoring](../CONTRIBUTING.md#building-modules)

This guide describes the v0.1.17 interface and the rules for adding settings. A person should be able to find a control, identify what it affects and tell whether a change has been saved.

## Navigation and presentation

[SettingsView](../src/SettingsView.tsx) uses the same groups in the sidebar and the narrow-window picker. Search stays available beside or above the navigation. The OVD-Bar’s item order is independent of these groups.

| Group | Destinations | Typical task |
| --- | --- | --- |
| Assistant | AI & connection, Voice input, Agent | Choose a model, configure dictation or adjust task limits. |
| App | Appearance, OVD-Bar | Change language, text size, window pinning or the bar. |
| Modules | Manage, then module contributions in their declared order | Install a module, edit a mail account or configure an MCP server. |
| System | Updates, Diagnostics | Check versions or collect a diagnostic export. |

Use compact rows for frequent choices. Keep related fields in expandable groups with a useful summary. Allow several groups to remain open. Give icons accessible names, keep focus visible and reserve permanent help text for information needed at the control.

**AI & connection** groups connection, models and workspace access under Chat. **Save chat settings** belongs inside that form. **Voice input** saves independently. Saving one form preserves pending changes in the other.

**Email** groups settings by account. The summary identifies the name, address and connection status. Each account has **Account & incoming mail · IMAP**, **Sender, signature & mail checks** and **Outgoing mail · SMTP**. Test and save IMAP and SMTP separately. Preserve the account ID and other forms’ edits. [Mail settings workflow](getting-started.md#add-a-mail-account)

A module can publish a dot beside its category. Visiting a category acknowledges only notices that accept a settings visit. Mail clears an arrival notice after displaying the freshly loaded inbox for that account. See [module attention indicators](../CONTRIBUTING.md#module-attention-indicators).

### Selection controls

Use [SettingsChoiceRow](../src/SettingsChoiceRow.tsx) for a standalone preference with a short list of choices. **Interface language** and **Text size** in Appearance are examples. Give each control one visible, associated label. Show the current value in a native dropdown and keep native keyboard behavior.

Adjacent selects share `--settings-choice-width` and align to the same trailing edge. In a multi-field form, a select may fill its column. Use the [shared stylesheet](../src/settings-view.css) for height, type, padding, border, background, indicator and focus. Let labels and controls reflow at larger text sizes. An isolated module owns its iframe styles and should reproduce this pattern in its [HTML entry](../CONTRIBUTING.md#html-views).

## Search and extensibility

The [settings registry](../src/settings-registry.ts) matches normalized terms against category titles, entry labels, descriptions and synonyms. Installed modules also match by name or ID. A search can reveal a closed group temporarily. Changing the query, clearing it or switching categories preserves edits in mounted forms.

- **Bundled adapters** can opt into `dynamicSearch` in the [frontend registry](../src/module-registry.tsx). They match saved public labels locally and report a boolean through `onSearchMatch`. [Mail](../modules/ovd-mail/frontend/MailAccounts.tsx) finds accounts by name or address. Search for “signature” to choose an account, or include an account name to reach its field directly. [MCP](../modules/ovd-mcp/frontend/McpSettings.tsx) finds saved servers by name.
- **External modules** contribute localized titles, descriptions and keywords through their manifest. The host can match these without inspecting the module’s form. Never index secret values.
- **Module preferences** stay with their owner, including labels, defaults, storage and Assistant controls. For example, a memory module can use the [chat presentation hint](module-memory.md#chat-presentation) to control whether a successful empty retrieval appears in Chat.

The Assistant can use `settings.open` with a category, search query or stable section ID. Use a section ID without search text. The direct targets are `ai.connection`, `ai.models`, `ai.speech`, `display.language`, `modules.installed` and `modules.repositories`. These routes are internal to OVD. External deep links, changed-value filters and settings import/export remain possible future work.

### Interface language

**Appearance → Interface language** and `settings.update` share the persisted language preference. Localize visible labels, accessible names, search terms, dates and counts together. Keep stored data and routing IDs independent of display language. [Choose a language](getting-started.md#choose-the-interface-language) · [Localization guide](localization.md)

### Assistant window pin

The title-bar pin and **Appearance → Keep Assistant on top** control the same preference. It defaults to off. Pinning changes the stacking level on supported desktops, preserves focus and leaves minimized or closed windows in their existing state. Expose the pressed state visually and to screen readers. [Electron window levels](https://www.electronjs.org/docs/latest/api/browser-window#winsetalwaysontopflag-level-relativelevel) · [Apple Stickies](https://support.apple.com/en-ie/guide/stickies/welcome/mac) · [Microsoft PowerToys](https://learn.microsoft.com/en-us/windows/powertoys/always-on-top)

### OVD-Bar appearance and order

**… → Customize OVD-Bar…** opens the `dock` category. Separate orientation, size, placement and opacity from foreground and idle-collapse behavior. The Assistant uses `settings.update` for preferences, `bar.get` for actual geometry and `bar.move` for placement. [OVD-Bar guide](ovd-bar.md)

**Items and order** uses the live navigation catalog. Moving an entry preserves keyboard focus and saves its position across windows and restarts. A custom order retains temporarily unavailable entries and appends new ones. Reset order independently of bar appearance. The [order editor](../src/NavigationOrderSettings.tsx), `navigation.get` and `navigation.move` share the [navigation rules](../shared/navigation.ts) and `Settings.navigationOrder`.

### Agent execution and context

Agent separates execution limits from context and tool selection. The default total budget is 128,000 with 8,192 reserved for the answer. At least 4,096 must remain for input. The host conservatively counts one estimated input token per UTF-8 byte in the complete serialized request. Provider limits may differ.

History, references, memory snapshots, tool schemas and results share that budget. OVD can compact earlier exchanges without repeating work. If the request still does not fit, the run stops with a route back to Agent settings. Changing the budget applies to new runs. [Context contract](architecture.md#whole-request-context-budget) · [Diagnostics](diagnostics.md#context-budget-records) · [Validated defaults](../shared/agent-settings.ts)

## Saving, recovery and security

| Change | Save and recovery behavior |
| --- | --- |
| Appearance and navigation order | Save immediately. Restore the saved choice after a failure. |
| OVD-Bar layout and behavior | Sliders commit when the adjustment ends or focus leaves the control. Other changes save immediately. Retain failed edits for retry. |
| Connections, Agent, voice, mail accounts and module sources | Put Save, status, errors and relevant tests inside the form they affect. Protect pending edits through [window close handling](../electron/main.ts). |
| MCP tool access | Use **Save permissions** separately. Present the current description, inputs, outputs and behavior hints when a definition changes. [MCP guide](../modules/ovd-mcp/README.md) |

Keep saved credentials in the local encrypted store. Show whether a value exists without repopulating secret fields. Report failures visibly. A busy form can block closing, and pending edits require an explicit discard decision.

For protected settings the Assistant can prepare public fields for review. In Mail, compare each proposal with the current form. Conflicting edits start unchecked. **Apply to form** stages selected fields, **Dismiss** skips the proposal and Save persists the group. Further proposals can wait in order.

**Without confirmations** applies to individual requested Assistant actions such as sending mail. Workspace reads and navigation already work when Workspace tools are enabled. The Assistant cannot enable this mode itself, retrieve stored credentials, approve third-party code or grant MCP tools access.

## Adding or changing settings

1. Register metadata, translations, search terms and the control together. Use the [module contract](../CONTRIBUTING.md#building-modules) and [brand guide](brand.md).
2. Keep the same validated domain service available to the interface and Assistant. Distinguish immediate changes from proposals awaiting review.
3. Check keyboard navigation in English and German at larger text size and at 450 × 360 pixels. Verify pending edits across searches, category switches and collapse. Exercise a failed save and the corresponding Assistant action using synthetic data. [Review criteria](project-review-2026-11.md#criteria-used)

## Module sources and installation

Open **Modules → Manage**. **Installed** links to contributed settings and keeps **Disable** under **Details**. **Catalog** holds repositories and packages. With no saved sources, it opens **Module sources** first. After saving a source, load its catalog to see available packages, updates, conflicts and compatibility. Each source retains its own edits, save controls and errors.

The Assistant can prepare a source and request installation through the shared catalog service. Users save credentials locally and approve new or changed code separately. [Repository setup and updates](module-repositories.md)
