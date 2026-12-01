# Settings design

[Documentation index](README.md) · [Architecture](architecture.md) · [Desktop interaction rules](desktop-interaction.md) · [Brand guide](brand.md) · [Mail design](mail-design.md) · [Building modules](../CONTRIBUTING.md#building-modules)

The settings concept comes from the shared user-supplied design guide: a compact desktop interface informed by the task-focused navigation of Raycast and VS Code. Show current state and frequently used options first; reveal detail when needed.

This is a continuing product contract. **Current implementation** notes describe existing behavior; explicitly listed future additions are not available features. This document does not translate or rename the application's current UI labels.

## Navigation and presentation

- Use a separate, resizable settings window with a global search, icon-based category navigation and compact setting rows. Adapt navigation and controls to narrow windows.
- Organize categories around the user's tasks. Add Mail, Agent, MCP or another category when the corresponding feature exists, rather than displaying empty placeholders.
- Put related settings in expandable groups. Summaries show useful current state without exposing secrets. Allow several groups to remain open, preserve their state during use, and temporarily reveal relevant groups during search.
- Group Mail settings **per account**: name and email identify the account, followed by editable IMAP incoming and SMTP outgoing details. Prefill existing accounts; test and save incoming/outgoing connections separately. Preserve other accounts' unsaved edits.
- Use clear labels and short help text. Reveal technical detail when useful. Support keyboard operation, visible focus and accessible icon labels.
- Keep persistent help tied to the current task or a setting the user can change. Put migration history and background implementation details in documentation rather than adding unrelated information groups.

**Current implementation:** [SettingsView](../src/SettingsView.tsx) combines core categories with available module contributions from the [frontend registry](../src/module-registry.tsx). The core covers AI connection/access, Agent, display, OVD-Bar appearance/behavior, Diagnostics, app Updates and module management. Mail and MCP contribute their own settings through their manifests and frontend adapters. Wide windows keep a scrollable category list beside the form. Narrow windows put a native category picker beside global search. Both use the same registry, including installed module categories, and preserve draft form values.

Settings for an optional module's chat presentation belong in that module's contributed settings and use its own validated functions for UI and Assistant access. Keep their labels, defaults and persistence in the module rather than adding domain-specific controls to core settings. For example, a memory provider can read its own saved display preference and return the standard [memory presentation hint](module-memory.md#chat-presentation). Successful empty retrievals are silent by default; failure and truncation warnings remain visible. The host supplies the presentation contract, not a built-in memory preference.

Mail's current account forms live in [MailAccounts](../modules/ovd-mail/frontend/MailAccounts.tsx). MCP server forms live in [McpSettings](../modules/ovd-mcp/frontend/McpSettings.tsx). These domain forms remain with their modules rather than expanding a monolithic core settings page.

Each Mail account groups **Account & incoming mail · IMAP**, **Sender, signature & mail checks** and **Outgoing mail · SMTP**. Save and connection-test actions sit inside the group they affect. Changing the outgoing sender name, signature or polling interval has its own save action. Other account and connection edits stay in their forms.

Mail shows Assistant suggestions inside the affected account and group. Each changed field shows its current form value and the proposal. Conflicts with manual edits start unchecked. **Apply to form** stages the selected values, **Dismiss** skips the proposal, and the group's Save action persists the form. Additional proposals for the same group can be reviewed in order while Settings is open. The suggestion view only accepts fields declared by the module. Credentials stay in the account form. [Mail settings workflow](getting-started.md#add-a-mail-account)

Module-contributed category icons can show a small attention dot, shared with the OVD-Bar. A new hint breathes briefly, then remains static; reduced motion disables breathing. Visiting a concrete module category acknowledges its currently captured hints, while later arrivals remain. See the [module attention contract](../CONTRIBUTING.md#module-attention-indicators).

Under **AI & connection**, **Chat** and **Voice input** are expandable groups with independent forms. Chat contains the connection, models and workspace-access sections, followed by **Save chat settings** inside its border. Speech settings have their own save action inside their group. Saving one preserves pending changes in the other. Search and Assistant preparation reveal the relevant group; ordinary category navigation and collapse keep unsaved inputs intact.

### Selection controls

In **Appearance**, **Interface language** and **Text size** use the same compact row. Each has one visible label and a native dropdown showing the current value. The choice applies immediately. Use this pattern for other independent preferences with a short list of options. Use an expandable group when several related fields belong together, as in an account’s connection settings.

Inside the host renderer, use [SettingsChoiceRow](../src/SettingsChoiceRow.tsx) for standalone choices. Adjacent selects align to the same trailing edge and share `--settings-choice-width`. In a multi-field form, a select may fill its field column. Host and bundled module settings share [the settings stylesheet](../src/settings-view.css), which defines the control’s height, typography, padding, border, background, indicator and focus treatment. Allow the label and control to reflow when translated text or a larger font needs more space.

Associate each label with its select and preserve native keyboard interaction. Check the rows together in English and German at the largest supported text size and in a narrow window. For an isolated module settings page, reproduce the same pattern inside its [self-contained HTML entry](../CONTRIBUTING.md#html-views). The iframe owns its styles.

## Search and extensibility

- Search across categories, including closed groups. Use labels, descriptions, IDs and common synonyms.
- Register new settings with the shared navigation/search metadata. Module providers, Mail and integrations contribute real controls; do not imply that a missing integration exists.
- Keep the settings category order separate from workspace navigation order.
- Filters for changed/advanced values, externally shareable deep links, and settings import/export are possible future additions.

**Current implementation:** [settings-registry](../src/settings-registry.ts) supplies core categories, setting metadata and normalized matching. Module settings add manifest titles, descriptions and keywords to that search. Matching groups can open temporarily while their ordinary expanded state remains separate. A module form is mounted when first visited and retained while its category is hidden, so navigation/search does not routinely discard its draft values. Disabling a module is a separate lifecycle action, not an ordinary category switch.

Internal navigation already supports opening a category or a search through the host. That should not be described as a completed external URL/deep-link or import/export feature.

### Interface language

The immediate **Interface language** control belongs to **Appearance**. UI actions and the Assistant’s `settings.update` capability share the same persisted preference. Use stable category and section IDs for navigation from other windows, including the microphone shortcut to `ai.speech`. Localize visible labels, accessible names, search terms and displayed dates or counts together. Keep the stored data and routing IDs independent of the display language. See [choosing the interface language](getting-started.md#choose-the-interface-language).

### Assistant window pin

The Assistant title bar has its own reversible pin, also available under **Appearance → Keep Assistant on top**. Its pressed state is visible and available to screen readers. Pinning changes the window's stacking level. It preserves the current keyboard focus and the minimized or closed state. The setting defaults to off. Apple Stickies and Microsoft PowerToys use a comparable per-window action. Electron supplies the native window level on supported desktops. [Apple Stickies](https://support.apple.com/en-ie/guide/stickies/welcome/mac) · [Microsoft PowerToys](https://learn.microsoft.com/en-us/windows/powertoys/always-on-top) · [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window#winsetalwaysontopflag-level-relativelevel)

### OVD-Bar appearance and order

The **OVD-Bar** category groups orientation, size, placement and background opacity separately from foreground/idle-collapse behavior. Controls are compact, searchable and backed by the same validated settings service as the Assistant. **… → Customize OVD-Bar…** opens this category directly. See the [OVD-Bar guide](ovd-bar.md) for behavior, defaults and platform limits.

The sliders save at the end of a pointer or keyboard adjustment, or on blur; other bar controls save immediately. Failed saves retain the edited values with a retry action. Appearance/behavior and entry order have separate resets. The Assistant can change preferences through `settings.update`, inspect actual geometry through `bar.get`, and place the bar through `bar.move`; internal category ID `dock` remains stable.

Its **Items and order** group arranges the **actual available workspace navigation entries** with Up/Down actions. It uses the same catalog as the live OVD-Bar.

- Save a custom order immediately and apply it across windows and after restart.
- Append newly available contributions after saved entries when a custom order exists.
- Retain positions for disabled or temporarily unavailable entries, so reactivation restores their place.
- Reset to the module/core defaults with the standard-order action.
- Preserve keyboard focus during movement, show saving/failure state and restore the actual saved order after a failure.

**Current implementation:** [NavigationOrderSettings](../src/NavigationOrderSettings.tsx) and [shared navigation logic](../shared/navigation.ts) provide this behavior through `Settings.navigationOrder`. The assistant can use `navigation.get` and `navigation.move` through the same validated persistence path. This does not reorder the settings categories or enable disabled modules.

### Agent execution and context

The Agent category separates execution limits from context and tool selection. Its global context controls default to a total budget of 128,000 and an answer reserve of 8,192. At least 4,096 must remain for input. The Host measures the complete serialized request conservatively as one UTF-8 byte per estimated input token; it does not discover a deployment's real context window or promise a provider-enforced output limit.

The same allocation covers history, reference and memory snapshots, tool schemas and accumulated results. Older history and completed result exchanges can be compacted without repeating actions. A request that still cannot fit stops visibly with a route back to Agent settings. Saving a larger budget applies to new runs; it does not resume a stopped run. See the [context contract](architecture.md#whole-request-context-budget), [diagnostic measurements](diagnostics.md#context-budget-records) and [validated defaults](../shared/agent-settings.ts).

## Saving, recovery and security

- Apply simple preferences immediately, with errors shown and the actual saved state restored on failure.
- Save credentials and related connection settings explicitly as a coherent operation. Keep each independent form’s save controls and feedback inside its visible group boundary; never place a category-wide-looking Save button between independent groups.
- Preserve unsaved input across category navigation, search and group collapse. Do not silently lose it when closing the window. Make dirty, busy, saved and failed states understandable.
- Where useful, let users reset an individual changed value or group to its default.
- Keep secrets in the local encrypted credential store. Do not include them in summaries, search data or model context, and do not read stored values back into ordinary forms.

**Current implementation:** display preferences, OVD-Bar controls and navigation order use immediate saves, with the slider commit points described above. Navigation-order failures restore the saved order; OVD-Bar form failures retain pending values for retry. AI, Agent, Mail connections and MCP server/tool settings use their respective explicit save controls. [Main-process persistence and close handling](../electron/main.ts) combine the reported dirty/busy states of those forms. In-progress operations block closing; unsaved edits use a visible discard decision. Existing password/token fields indicate stored state without returning their secret value. A save operation that fails must not be presented as completed.

A prepared assistant change is not an applied setting. For protected configuration, the assistant opens the appropriate form and supplies allowed public fields; the user reviews and saves them. Existing unsaved inputs must survive that preparation flow. MCP tool permissions use a separate **Save permissions** action. When a tool definition changes, its review shows the current description, inputs, outputs and behavior hints. See [MCP module behavior](../modules/ovd-mcp/README.md) and [architecture](architecture.md).

The saved “Without confirmations” mode (`Ohne Abfragen` in the current UI) governs individual confirmations for requested assistant actions that need approval, such as sending, destructive actions and protected settings. Ordinary requested domain reads and view navigation already work autonomously with Workspace tools enabled, including in the default confirmation mode; do not add a separate Mail access toggle or per-message read approval. The mode does not let the assistant enable itself, read credentials, approve new/changed third-party module code or expand configured MCP tool permissions. Explain immediate changes, prepared changes and user-saved access settings distinctly.

## Adding or changing settings

Follow the [module contribution contract](../CONTRIBUTING.md#building-modules) and [brand guide](brand.md). Add metadata and the matching control together, use the existing category/group structure, keep technical detail proportional, and preserve pending edits. Verify narrow-window and keyboard use, a save failure, and the corresponding assistant workflow with synthetic data. Broader filters, external deep links or import/export remain future work until their actual behavior is implemented and checked.

## Module sources and installation

The Modules category shows installed modules first, followed by [repository sources/catalogs](module-repositories.md). Technical module descriptions are under Details. Sources/catalogs start collapsed; search or an Assistant-prepared source reveals the relevant controls. Source editors preserve independent unsaved changes across category/search navigation and keep save/remove actions inside their own form. Access tokens use password fields and are never repopulated. Catalogs show per-source loading/errors and distinguish available, installed, update, conflict and incompatible states. Installation and code approval remain separate visible steps. The assistant can prepare source settings and use the same catalog/install service, without receiving credentials or bypassing fingerprint approval.

Use the [November review](project-review-2026-11.md#criteria-used) as a concrete density and reflow baseline: verify 450×360, larger text and keyboard navigation. Remove repeated explanations before shrinking useful control targets. Keep save errors, pending changes and relevant recovery controls visible.
