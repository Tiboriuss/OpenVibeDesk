# Changelog

[Repository overview](README.md) · [Documentation](docs/README.md) · [Installer and update guide](docs/releases.md)

## v0.1.17 — 26 December 2026

Star a supplier’s quote, check the price on a PDF page, forward the original attachments and archive the email. Saved Chat results and [PDF citations](docs/pdf.md#availability-of-a-source) follow moves that OVD can verify.

- **Mail.** Filter and count starred messages independently of read status. [Archive, move, trash or restore](docs/getting-started.md#star-and-organize-mail) up to 20 messages together on supported IMAP servers. Refining a Chat search retains the account, folder and read filters. Viewing a refreshed inbox clears its own notice.
- **Drafts.** [Reply all](docs/getting-started.md#reply-or-forward) excludes your configured addresses and duplicate recipients. Forwarding saves copies of the original attachments unless you choose **Forward text only**. Drop files into a draft or replace missing and changed attachments in Mail or Chat. The cursor stays in place during saves. Delivery history distinguishes cancellation before SMTP from an uncertain handoff.
- **Chat.** References stay in the conversation that requested them. Inherited references keep their saved snapshot. Explicitly selecting a file again reads its current contents. Link another conversation from the composer, search history during a reply or open AI setup without losing your question.
- **Files, PDF and MCP.** Choose the destination draft in Files. A failed folder change keeps your current filter. Add the open PDF page to Chat. Renaming a connected MCP server preserves access to its tools.
- **Settings.** Find named accounts, signatures, MCP servers and installed modules. Browse the same four groups in wide and narrow windows. Manage [installed modules and the catalog](docs/module-repositories.md#configure-a-source) separately.
- **Module authors.** Choose when the host clears a [module notice](CONTRIBUTING.md#module-attention-indicators). Host API revision 5 remains current. Omit the optional `acknowledgeOn` field when targeting v0.1.16.

## v0.1.16 — 1 December 2026

Open a supplier quote from a mail attachment or from Files, ask the Assistant about a price, and follow the answer's citation to the exact PDF page. The PDF reader is bundled and can be turned off in **Settings → Modules**. [Reading and referencing PDFs](docs/pdf.md)

- **PDF sources in Chat.** Drag a file or an individual attachment into Chat, or ask about the attachment of a referenced email. The Assistant searches embedded text and reads individual pages on demand. Saved links reopen the cited version after restarting OVD, provided the original is still accessible. Image-only scans can be viewed; answering questions from them requires a text layer.
- **OVD-Bar.** Open **… → Settings** for workspace preferences. The same menu lists launchers that no longer fit, in your saved order. Activity notices identify the module, including modules without a launcher. An update reminder on **…** leads to **Updates** via **Settings**. Cancelling a quit keeps the bar available. [OVD-Bar guide](docs/ovd-bar.md)
- **Module authors.** Host API revision 5 adds document sources and readers. A company module can hand an invoice to the bundled reader or contribute a reader for another media type. Existing chat reference and page-link contracts handle the return trip. [Document handoff](CONTRIBUTING.md#document-handoff)

## v0.1.15 — 1 December 2026

Mail and Notes search results in Chat now open the exact message or note, including after an app restart. Saved answers keep their original result identities even when two items have the same title.

- Install **Notes 0.5.0** from the public [module catalog](https://github.com/Tiboriuss/OpenVibeDesk-Modules). Update OVD first, then open **Settings → Modules → Module catalog**, load the catalog and install or update **Notizen**. Review and approve the new module code. Existing notes keep their IDs and content. [Add a module source](docs/module-repositories.md#configure-a-source)
- Mail and Chat can page through older online search results beyond the first 500 matches. Returning to the Mail list restores your reading position. [Mail search](docs/maturation-plan.md#r13-mail-search-lists-and-conversations)
- A module can attach a reference to an unsent chat draft, protect pending edits when its window closes and reopen a specific record from a saved answer. Settings and Chat can restart a stopped module while keeping open editors. The local Notes example demonstrates draft attachment and close protection. [Module authoring](CONTRIBUTING.md#clickable-chat-results)
- Chat offers **Check status** for actions with an unknown outcome and **Continue task** for eligible interrupted work. Checking status does not repeat the action. [Task recovery](docs/getting-started.md#continue-an-interrupted-task)

## v0.1.14 — 26 November 2026

This alpha makes Mail easier to use alongside the Assistant. You can keep Chat visible while you work, review suggested account changes one field at a time and ask the Assistant to open a link from an email.

- Stopping dictation releases the microphone immediately while the captured audio finishes transcribing. Closing Chat also releases it while the draft saves. [Speech input](docs/speech-input.md#dictate-in-chat)
- The Mail reader gives the message the available space in narrow windows. Returning to the list restores the selected row and filter. Larger text also scales HTML email. The Assistant can list links in a message and open a requested link using the saved confirmation mode. [Read HTML mail](docs/getting-started.md#read-html-mail)
- Pin the Assistant above other windows from its title bar, **Settings → Appearance** or Chat. The choice survives restart and is independent of the OVD-Bar. [Arrange the workspace](docs/getting-started.md#arrange-the-workspace)
- Review Mail settings suggested by the Assistant field by field. Compare the current and proposed values, choose what to apply, then save the account section when ready. The account forms and their review controls are available in English and German. [Mail account settings](docs/getting-started.md#add-a-mail-account)
- **Upgrading MCP from v0.1.13 or earlier:** reconnect your saved server and review its previously approved tools under **Settings → MCP → Tool permissions**. Earlier releases stored approvals by name. OVD now remembers each approved definition across reconnects and restarts, and flags a tool if its definition changes. Server settings and credentials carry over. [Tool permissions](modules/ovd-mcp/README.md#reviewing-tool-changes)

The production build and all 52 existing tests passed. Practical macOS checks used fictional mail accounts, local MCP servers and a simulated microphone. An Apple Silicon upgrade from v0.1.13 to a local development package preserved the workspace and credentials. Installer targets are Apple Silicon Mac, Intel Mac and Windows x64. [Installer and update guide](docs/releases.md)

## v0.1.13 — 26 November 2026

This alpha improves recovery from interrupted Assistant replies and makes MCP connection problems easier to diagnose.

- Chat shows localized guidance for recognized provider errors. OVD can retry a temporary failure before output within the configured retry limit. Partial replies remain visible after a stream failure, and completed workspace actions stay recorded. [Diagnostics](docs/diagnostics.md)
- **Settings → MCP** displays the negotiated protocol revision. The Assistant can report it as well. Connection errors distinguish sign-in problems from recognized handshake failures. Stdio and Streamable HTTP were checked with `2025-06-18` and `2025-11-25`. Servers that require `2026-07-28` need a compatible endpoint for this release. [Compatibility matrix](modules/ovd-mcp/README.md#protocol-compatibility)
- The host checks that Mail, Settings and external module windows load the embedded documents they own. API-key management stays in Settings, while the Assistant can still inspect public connection settings, list models and prepare changes. [Host boundaries](docs/architecture.md#processes-and-trust-boundaries)

The production build and all 52 tests passed. Isolated macOS Electron checks covered Assistant streaming and recovery, MCP over both transports, HTML Mail and Chat links, module views and provider settings. The release targets Apple Silicon and Intel macOS with ad-hoc signatures and Windows x64 with an unsigned installer.

## v0.1.12 — 23 November 2026

OpenVibeDesk now checks GitHub Releases for updates on macOS and Windows.

- **Settings → Updates** shows the installed version and provides a manual check, a release channel and a startup check toggle. Startup checks and the **Preview and stable** channel are enabled by default so current alpha releases are included.
- When the matching installer and release files are ready, OVD shows a dialog with the release details and marks the Settings icon on the OVD-Bar. The dialog can open the release notes or the installer download.
- **Don’t remind me about this version again** persists across restarts and clears the notification dot. The installer remains available through a manual check. New versions receive their own notification.
- The Assistant can check for updates, read the current status and use the same saved preferences. Install the downloaded package over the existing app to update. See the [update guide](docs/releases.md#check-for-updates-in-ovd).

The production build and all 51 existing tests passed. An isolated macOS Electron profile with fictional releases covered the update dialog, both channels, incomplete and wrong-platform releases, a saved startup opt-out, per-version reminders across restart and checking through the Assistant. A separate check used the live GitHub Releases API.

## v0.1.11 — 19 November 2026

This alpha update adds English and German interface support, consistent settings controls and recovery for workspace saves and unsent chats.

### Interface and modules

- English is the default for new profiles and profiles without a saved language. A saved language or System preference carries over. The Assistant, Settings, OVD-Bar and daily workflows in Mail, Files and MCP switch language in open windows. Mail account setup retains its existing labels.
- Appearance puts language and text size in matching rows with immediate application. Native dropdowns share one visual style across host and bundled module settings while fitting their own form layouts.
- Module authors can translate manifest contributions, lazy tool descriptions and isolated views using the [localization guide](docs/localization.md). The refreshed [README gallery](README.md#a-look-inside) uses the English interface and fictional data.

### Workspace recovery

- OVD reports when a workspace write fails and can retry a recoverable write with the latest in-memory state. The Assistant can inspect and retry a pending save through the same service.
- Each chat restores its unsent draft and selected references after restart. Accepting a message and clearing its draft happen in the same workspace write.
- If the workspace file cannot be loaded, a recovery dialog can open the data folder, save a copy or retry after repair. The original file is preserved. See the [recovery and localization acceptance records](docs/maturation-plan.md).

### Verification and installers

The production build and all 51 existing tests passed. Isolated macOS Electron profiles exercised language and text size changes, keyboard navigation, narrow settings windows, Assistant access, persistence and recovery. The release provides Apple Silicon and Intel macOS installers with ad-hoc signatures and an unsigned Windows x64 installer. See the [installation guide](docs/releases.md) and [release downloads](https://github.com/Tiboriuss/OpenVibeDesk/releases/tag/v0.1.11).

## v0.1.10 — 16 November 2026

This alpha update adds separately configured speech input to the existing Assistant and groups Chat and speech settings into independently saved sections.

### Speech input

- Dictate live through a Realtime transcription endpoint or upload one recorded WAV after Stop. Speech has its own provider, endpoint, model/deployment, authentication, language and microphone settings. OpenAI, OpenAI-compatible, Azure and DeepSeek presets describe their supported transports; a chat-compatible API alone does not provide transcription. ChatGPT sign-in does not currently include transcription API access.
- Recording begins as soon as microphone access is available, while the live provider connection is prepared. A bounded queue preserves the beginning and sends it in order once the provider is ready. Stop works while connecting, and Cancel discards queued audio.
- A failed recording can be retained in memory for an explicit transcription retry without reopening the microphone. Audio is never replayed automatically. New recordings, dismissal, settings/session changes and window closure discard retained audio.
- Transcription appears as a preview and is inserted at the tracked position in the editable composer. Existing text and references remain available; dictation never automatically sends a message.
- Capture is limited to two minutes, with a 20-second pending connection buffer. Microphone access is restricted to the trusted Chat window during a user-initiated recording. The Assistant can inspect speech settings and prepare changes through the existing lazy tool-discovery flow; credentials remain in the local vault.

### Settings and documentation

- **KI & Verbindung** now contains peer **Chat** and **Spracheingabe** groups. Each owns its Save button, status and errors; edits survive category changes, search and collapsing a group.
- Added the [speech input guide](docs/speech-input.md) and updated setup, provider, architecture and settings documentation.

### Verification and compatibility

TypeScript and the production build passed. Practical checks used an isolated Electron app, synthetic microphone audio and local HTTP/WebSocket providers. They covered the interface and Assistant configuration path, independent saves, narrow layouts, permissions and restart. Ten focused connection-buffer checks verified byte-for-byte audio order, Stop/Cancel before readiness, settings/session/window cancellation, explicit retry without a new microphone, timeout handling and a single WAV upload after Stop. Temporary service checks also covered the recording/queue limits and delayed microphone permission.

Actual remote-provider accounts and physical Windows/Intel Mac speech workflows were not exercised. Installer builds run on the release workflow's native runners. App identity and profile paths remain stable; install over the existing version. Mac apps remain ad-hoc signed without Developer ID/notarization, and Windows installers remain unsigned. See the [release](https://github.com/Tiboriuss/OpenVibeDesk/releases/tag/v0.1.10) for build results and downloads.

## v0.1.9 — 11 November 2026

This alpha update matures the existing workspace and introduces the configurable OVD-Bar. It adds no bundled product modules. Earlier release notes remain on [GitHub Releases](https://github.com/Tiboriuss/OpenVibeDesk/releases).

### Desktop and everyday use

- The former sidebar/Dock is now the **OVD-Bar**: vertical or horizontal, adjustable size and background opacity, fixed screen edges or free placement, optional idle collapse and an always-on-top preference. Position survives restart and is constrained to available work areas. Its compact menu, keyboard navigation and module attention signals remain available with many modules.
- OVD-Bar settings and entry ordering share one searchable category. The Assistant can inspect and change preferences, reorder entries and position the bar through the same Host services; new capabilities are discovered only when needed.
- Chat, Chats, Mail, drafts, Files, MCP and Settings use more compact layouts with reachable actions in narrow windows. Settings retain edits across category/search changes. Session search covers the complete saved history while returning bounded pages; Chat initially shows the latest 100 messages with an explicit earlier-history action.

### Assistant and source reading

- **R02:** a validated whole-request budget covers the serialized provider request, with a separate answer reserve. Older history is removed first, then complete tool exchanges become bounded, paged result references. Reading those results does not repeat an action. An unavoidable overflow stops visibly and retains outcomes. The estimate is conservative and does not detect a provider's actual model limit.
- **R03:** Mail and local draft text can be read completely in bounded pages, including text beyond the preview. Saved Mail references carry exact source locators for reopening after restart. Changed sources fail explicitly; cancelling one reader does not cancel another reader's shared transfer. Source size limits still apply.
- Provider stream parsing, module cancellation and process recovery were corrected during the product review. Confirmed, failed and uncertain outcomes remain distinct; answer reformulation stays tool-free, and recovery does not replay completed or uncertain writes.

### Memory use and window traffic

- **R04:** native windows receive only their relevant state; unchanged projections are not broadcast again. Mail bodies and inline-image data have aggregate cache budgets, and the Mail renderer retains only the selected body.
- Files uses bounded temporary identities, pins the visible page/preview and preserves separately saved reference identities. Previous/next directory pages keep the selected preview usable.
- [Measurements](docs/performance-2026-11.md) record the fixture, before/after results and limits. These improvements do not migrate the database, provide offline Mail synchronization or impose an absolute whole-process memory cap.

### Documentation and compatibility

- Updated the architecture, settings/mail guides, module authoring and repository instructions, diagnostics and maturation plan. Added an [OVD-Bar guide](docs/ovd-bar.md) and refreshed screenshots for its actual interface.
- The downloadable catalog is separate from the bundled app and now includes Notes, Skill Library and Memory. Existing repository access, local approval, memory retrieval and event contracts remain in place.
- Application identity and profile paths remain stable. Install the new version over the existing app; there is no in-app automatic updater. Existing v0.1.8 local credentials are retained. Updating from v0.1.7 or earlier needs the previously documented one-time credential reentry/sign-in.
- The Mac upgrade fixture now reads the appropriate chat and draft windows, matching the new scoped state contract.

### Verification and remaining work

TypeScript/build, all 51 existing tests and local documentation links passed. Practical checks used synthetic profiles and local providers for UI/Assistant parity, restart, cancellation, save errors, large content, cache/paging behavior and the OVD-Bar. Native focus behavior was checked on macOS; display removal and alternate work areas were simulated. See the [review](docs/project-review-2026-11.md), [R02–R04 acceptance records](docs/maturation-plan.md) and [OVD-Bar verification](docs/ovd-bar.md#verification-scope).

An isolated, ad-hoc signed Apple Silicon package at version 0.1.9 passed launch, real UI save and replacement with a temporary 0.1.10 verification package built from the same source. Settings, chat identity, draft content, module data and the local credential survived replacement. The resource seal and all 14 nested Mach-O binaries passed signature/architecture checks. The temporary 0.1.10 package is a test fixture, not a published release; this check does not exercise browser quarantine approval or certify every older-profile migration.

**R05 is next:** visible, acknowledged save/error/retry behavior for the whole workspace. Truthful Mail-list paging remains R13; everyday Mail mutations, offline synchronization, storage migrations/backups, broader module lifecycle guarantees and full keyboard/assistive-technology coverage remain open. Passing local checks or packaging does not establish complete Windows/Linux runtime validation.

Release downloads use ad-hoc sealed Mac apps without Developer ID/notarization and unsigned Windows installers. Installer build results and assets are recorded on the [GitHub release](https://github.com/Tiboriuss/OpenVibeDesk/releases/tag/v0.1.9); a published release can appear before its build finishes.
