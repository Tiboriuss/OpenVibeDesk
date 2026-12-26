# Build a notes module

[Documentation](../../docs/README.md) · [Building modules](../../CONTRIBUTING.md#building-modules) · [Repository distribution](../../docs/module-repositories.md) · [Architecture](../../docs/architecture.md)

This optional module requires host API revision 4. It supplies chat result links to saved notes and supports attaching a note to the next message. Use the current OVD development checkout to try it.

## Try it

For installation through the app, add the [OpenVibeDesk Modules catalog](https://github.com/Tiboriuss/OpenVibeDesk-Modules) and select the entry with module ID `sample-notes`. Follow the [repository setup guide](../../docs/module-repositories.md#configure-a-source). The catalog contains a separately published copy; this directory is the local authoring example.

For local development:

1. Copy the entire `notes-module` directory into `<userData>/modules/`; the containing directory name is your choice. See the [module setup instructions](../../CONTRIBUTING.md#building-modules) for the user-data location.
2. Restart OVD.
3. Review and enable the **Notes** module (**Notizen** in German) under **Settings → Modules → Manage** (**Einstellungen → Module → Verwalten**). OVD requests approval for the local module code's fingerprint before its first execution.
4. Open **Notes** from the OVD-Bar to add or search notes. The assistant can use the same functions, for example: “Save a note: Prepare the presentation for Friday.”

Both copies use the ID `sample-notes`. Use one installation method per profile: a repository package cannot overwrite a manually installed module with the same ID.

### Attach a note to a chat draft

Use the local example from this checkout for this workflow. Save a note such as “Workshop lift inspection” in Notes and select **Attach to chat** beside it. The draft shows the note's first line as a reference chip. To try the Assistant route independently, remove the chip and send “Find my workshop lift inspection note and attach it to my next message.” The same note appears in the composer. Leave that draft unsent and restart OVD. Opening the conversation restores the chip and any draft text.

### Open a search result

Save two notes with the same first line and different details on the second line. Ask the Assistant to list them in a table. Open a linked title in the answer, then choose **Back to notes** to return to the existing list and unsaved editor. Reopening the link after an OVD restart resolves the saved note ID again. A deleted note is unavailable even if another note has the same title.

The list tool returns `resultReferences` alongside the page of notes. The `note` reference type declares `openView: "notes"`. The isolated view receives `ovd:open-reference`, reads the record through `sample-notes.reference` and acknowledges the exact identity after focusing it. The original note text is inserted as plain text.

### Close Notes during a save

Enter a note, select **Save note**, then close Notes. The host waits for the pending write. Reopen Notes after restarting OVD to see the saved note. If storage reports an error, the window stays open and the editor keeps its text. If you type something new while the original save is running, those edits stay in the editor and are included in the next close decision. Closing with unsaved edits lets you return to the editor, save, or discard them.

### Recover an open Notes editor

After a Notes process failure, leave the editor open. Select **Restart** under **Settings → Modules → Manage → Notes**, or ask Chat to “Restart Notes.” A draft remains available in the same editor. If a save was interrupted, refresh the list to see whether it reached storage. Restarting never invokes `sample-notes.add`. [Module recovery](../../docs/getting-started.md#restart-a-stopped-module)

## How it works

[`module.json`](module.json) contains metadata, contributions and tool schemas only. After approval and activation, the host loads [`backend.cjs`](backend.cjs) in a separate process and calls `activate({ moduleId, dataDirectory })`. The result supplies named handlers in `tools`; each receives `(args, { signal })`.

The backend validates inputs, honors cancellation, limits listed note data to 24 KiB per page, and writes updates atomically to `notes.json` in the host-provided data directory. It stores at most 500 notes of up to 2,000 characters each. Listing uses `query`, `offset` and `limit` (default 20, maximum 50), with `hasMore` and `nextOffset` for continuation.

[`notes.html`](notes.html) and [`settings.html`](settings.html) run in separate isolated iframes. Their HTML, CSS and JavaScript are self-contained. The UI calls tools with `parent.postMessage({ type: 'ovd:invoke', requestId, tool, args }, '*')` and receives `ovd:result` with the matching `requestId`, `ok`, and either `result` or `error`. Both sides check the sender window. Module views have no direct access to the workspace API.

The Notes view declares `lifecycle: true`. When its iframe receives `ovd:prepare-close`, it waits for an in-progress save. A save requested by the host calls the same function as the Save button. Both paths use the same pending promise. The view replies with `ovd:close-result` after the module has acknowledged the write, or reports unsaved edits or failure. Refreshing the list is independent of saving. The read-only Settings view needs no close handler.

The list and add tools return a `reference` with each note. Its fields are `moduleId: "sample-notes"`, `type: "note"` and the stored note ID. The window passes this object through the `ovd:reference` bridge. The Assistant passes the same object to the host's `chats.attach_reference` tool. OVD asks the module's declared `sample-notes.reference` function for the note. This read returns the full plain text, its content revision and the title used for the chip. Existing notes keep their original IDs. [Resource references](../../CONTRIBUTING.md#resource-references)

The local example includes German and English. Set **Settings → Appearance → Interface language** to **English** with Notes open. The window title, OVD-Bar entry, Settings category and note controls switch language. An unsaved note keeps its text. Searching for “memo” finds the module and “lookup” finds its list tool. The [catalog and iframe contract](../../CONTRIBUTING.md#localized-contributions) describes how to support another module.

A separate process is not an OS sandbox. Approval is for trusted local code. The declared `storage.module-data` permission describes the example's intended access; the host supplies a dedicated data directory, but the module process still has the current user's OS permissions.

Disable the module under **Settings → Modules → Manage**. Its note data remains in the module data directory.

## Adapt and publish it

Choose your own module ID and rename the `sample-notes.*` tool names consistently in the manifest, backend and UI. Keep the ID stable after release so existing data remains associated with the module. Add the functions your users need to both the interface and Assistant through the shared tool contract.

From the OVD checkout, after installing its development dependencies:

```sh
pnpm build
node scripts/prepare-module-repository.cjs examples/notes-module /path/to/your-module-catalog
```

For a customized module, replace the example path with its prebuilt folder. The helper generates an immutable version directory and a catalog listing; it does not publish to Git or execute the module. Exercise the installed package through its window and the Assistant in a separate profile before publishing. Increment the manifest version for every update, including documentation changes shipped inside the package. See [publishing a module](../../docs/module-repositories.md#publish-a-module) for private catalogs, hashes, compatibility and update behavior.

For additional module features, see the [full module contract](../../CONTRIBUTING.md#building-modules) and the [Skill Library example](https://github.com/Tiboriuss/OpenVibeDesk-Modules/tree/main/modules/skill-library).
