# The session

A session window shows a workspace (a folder) or a single file. Its `SessionContext` is what a plugin works with
there: the workspace's index and files, the tabs, the editors. Views, viewers, tabs, status items and overlays get it
as their `session` prop; [`ctx.onSession`](context.md#ctxonsession) gets it for work that isn't drawn.

Files are named three ways: by **uuid** (the index's id for a file, stable across renames while Vertex runs, also its
tab's id), by **absolute path**, and by **workspace-relative path** (`notes/a.md`; `''` is the top level). Each member
says which it takes. In a single-file window the index is empty.

### `session.session`

The window's session (`ActiveSession`): its `uuid`, whether it's a workspace's (`workspaceSession`), and the
workspace's `rootPath`.

## Views

### `session.views.show`, `session.views.openInTab`

`show(id)` shows a panel view in its pane (out of Hidden, its area expanded), `false` when no pane can show it.
`openInTab(id)` opens a view registered with `tab: true` in a tab.

## The index

The workspace's files and links, kept up to date as files change, by Vertex or outside it. The entries are reactive:
a `computed` that reads `files()`, `byPath`, `byUuid`, `tree()`, `backlinks` or `forelinks` follows them, an entry's
`forelinks` and `backlinks` when a link is added or removed, its `modifiedTime` on each save. `links()`,
`unresolved()` and `resolveLink()` read the link graph as it is now: read them again when the entries change.

### `session.index.files`, `session.index.byPath`, `session.index.byUuid`

Every file and folder (`ActiveWorkspaceFileIndex`: `uuid`, `fullPath`, `relativePath`, `fileName`, `fileExt`,
`isFolder`, `size`, `properties` (a note's frontmatter), `icon` (its `icon` property, when that's text), `forelinks`, `backlinks` (uuids), `meta` (a note's tags, link
texts, embeds), `createdTime`, `modifiedTime`), and one by absolute path or uuid.

### `session.index.tree`

Folders and files as Files shows them: the top level, each folder's `children`, sorted.

### `session.index.resolveLink`

The file a link target finds (`resolveLink('Some note')` for `[[Some note]]`), as the editor resolves it.

### `session.index.backlinks`, `session.index.forelinks`, `session.index.links`, `session.index.unresolved`

A file's backlinks and forelinks (uuids), every resolved link as `{from, to}` uuids (a graph's edges), and a file's
link targets that find no file.

### `session.index.capabilities`, `session.index.revision`

`capabilities(uuid)` tells you if the file's viewer loads `text` and if the index extracts `links` from that
format. A plugin can add a link extractor for another format. Don't infer either answer from a fixed extension list.
`revision(uuid)` is the committed index revision (zero if absent). A backlink can change it without a text edit.

### `session.index.onChange`

```ts
const off = session.index.onChange(changes => {
    for (const change of changes) {
        if (change.type === 'rename') console.log(change.uuid, change.oldPath, change.path)
    }
})
```

Ordered batches after the index changes, including editor saves, plugin writes, undo, redo and external changes.
Each `WorkspaceChange` names the `uuid`, `revision`, `isFolder`, `type` (`create`, `remove`, `rename` or `modify`)
and workspace-relative `path` (last path on removal; `oldPath` too on rename). A folder move includes descendants.
Use `text`, `properties`, `tags`, `links` and `unresolved` to decide what needs refreshing. A prose save needn't
rebuild a graph. One file operation can produce several batches; a batch isn't an undo group. Subscribe after
reading the initial index. Call `off()` to stop early. Raw watcher paths aren't document changes.

### `session.index.on`

```ts
const off = session.index.on(event => {
    if (event.type === 'rename') console.log(event.oldPath, '→', event.newPath)
})
```

Files created (`create`), removed (`remove`) and renamed (`rename`: a move is one), by absolute path, whoever did it:
Vertex (Files' New, Delete, Rename and moves, and their undo) or another program (an editor, Git, a sync tool). A
folder is one event, for the folder: `remove` has every entry removed (`removedNodes`), `rename` names the folder,
and what's inside went with it. A file keeps its `uuid` through a rename or a move.

`modify` is a file's content changed outside Vertex, or by [`session.files.edit`](#sessionfilesedit). The editor's own
saves aren't events: they change the entry (its `modifiedTime`, its links). A rename doesn't change `modifiedTime`.

Returns what stops listening; it stops with the session anyway. A listener that throws is logged, and the file
operation goes on.

### `session.index.search`

```ts
const {hits, more} = await session.index.search('todo', {folder: 'projects', context: 1, limit: 50})
```

Notes (Markdown and text files) whose path or text matches, in path order, read from disk: each hit a workspace-relative
`path`, and for a line, its `line` and `snippet`. Plain text and case-insensitive unless `regex` or `caseSensitive`;
dot folders are skipped. With `text: true` a matching path is no hit: only lines are, and they get all of `limit`.

## Documents

### `session.documents.read`, `session.documents.apply`

```ts
const snapshot = await session.documents.read(uuid)
await session.documents.apply([{snapshot, text: snapshot.text + '\\nReviewed\\n'}], 'Review note')
```

`read` returns a `DocumentSnapshot` (`uuid`, relative `path`, `text`, opaque `revision`, `source`: `editor`,
`viewer` or `disk`). It includes unsaved edits and registered viewer buffers. Use this text, not cached index
properties, as the basis for changes. Pass the snapshot back unchanged; don't persist it or substitute an index revision.

`apply` checks every target before writing, rejecting duplicates, moved or missing files and stale snapshots.
One mounted Markdown edit goes into editor undo and autosave. Pass `'files'` as the third argument for Files
undo instead. Other edits, including groups, write through to disk as one Files undo step. Undo restores the
previous **live** text and skips files changed since. A no-op doesn't create a step.

This isn't an atomic filesystem transaction. Catch `DocumentEditError`: `code` is `conflict` or `write`, `uuid`
identifies the failing target, and `applied` lists the writes already made, still undoable as one step. On a
conflict, re-read and recompute or ask the user; don't re-submit stale text. An outside program can still race
the last disk check and the write.

### `session.documents.registerBuffer`

A `loadsText` viewer that delays `v-model` updates registers during setup of the **file tab**, not embeds:
`session.documents.registerBuffer(fileId, {read, replace})`. `read()` synchronously returns the current text,
including any private edits. `replace(text)` cancels delayed emission, updates the viewer and publishes that text
to the tab synchronously. Save and development reload can then include pending edits. The returned function
unregisters the buffer; the component's scope also unregisters it on disposal.

## Commands

### `session.commands.list`, `session.commands.paletteGroups`

Vertex's menu commands that something handles now (`plugin` is `kernel`), every registered command (with its plugin), each
with the keys it has now as its `accelerator`,
and the palette's groups: what a command palette of one's own lists. Its cards are
[`ctx.commands.paletteWidgets`](context.md#ctxcommandspalettewidgets).

## Files

What Files does, for a plugin: notes written through the index, files created, moved, copied and deleted with Files'
undo, dialogs and toasts. What a file browser needs is all here (menus, New, drags, drops, the clipboard).

### `session.files.assetUrl`

A URL the webview can load an absolute path from (images, media).

### `session.files.write`

Replaces a saved file by uuid and updates the index, without Files undo. Rejects unsaved changes. For a change
based on earlier text, use `session.documents.read` and `apply`.

### `session.files.create`

Creates an empty file `name` in a workspace-relative folder (made when missing) and indexes it; throws when the path
exists.

### `session.files.edit`

Replaces saved files (`[{uuid, text}]`) as one step of Files' undo history named `label`. Rejects dirty buffers;
use `session.documents.apply` to edit unsaved work.

### `session.files.move`, `session.files.relocate`, `session.files.duplicate`

`move(uuids, folder)` moves files into a folder, with Files' prompts when a name is taken, and undo. `relocate(items)`
moves and renames items to workspace-relative paths (`{uuid, to}`), and `duplicate(items)` copies them: one undo step
each, links to moved files updated as the user's setting says, nothing replaced (what can't go comes back in
`skipped` with why).

### `session.files.undo`, `session.files.redo`

Files' undo history: the last file operation undone, or redone.

### `session.files.remove`

Deletes files by uuid into the trash, with Undo; asks first when the user's deletes are for good.

### `session.files.copy`, `session.files.paste`

`copy(uuids)` puts files on the system clipboard as files (Finder and Explorer paste them). `paste(folder)` copies the
clipboard's files into a folder; their new uuids.

### `session.files.importAttachments`, `session.files.importDrop`, `session.files.outside`

Files from outside. `importAttachments(files)`: `File`s as workspace uuids, the workspace's own as they are, the rest
copied into the attachments folder. `importDrop(transfer, folder)` moves rows dragged within the current window
or copies them with `{copy: true}`. OS files are copied. Call it inside the `drop` event. `outside(source)` (a
drop, `'clipboard'`, or `File`s) describes them first (`own`, `items`, `folder`) and copies only what `import(chosen)`
is given, to ask the user before.

### `session.files.pick`

Vertex's picker of the workspace's files or folders: workspace-relative paths, `undefined` when it's closed.

```ts
const paths = await session.files.pick({title: 'Choose notes', kind: 'file', multiple: true, extensions: 'md'})
```

### `session.files.vault`

The workspace as a `Vault` (`@type32/vertex-plugin/vault`), over workspace-relative paths: `entries`, `entry`,
`linksTo`, `linksFrom`, `read`, `write`, `create`, `createFolder`, `move`; what it writes goes through the index as
Vertex's own edits do. Throws in a single-file window.

The same module writes frontmatter as Obsidian does. `setFrontmatterProperty` and `removeFrontmatterProperty` (the
key taken out, the block with it when it was the last) take the YAML tools `obsidianYaml(frontmatterRange)` makes,
`frontmatterRange` being the editor's:

```ts
import {frontmatterRange} from '@type32/codemirror-rich-obsidian-editor'
import {obsidianYaml, setFrontmatterProperty} from '@type32/vertex-plugin/vault'

const yaml = obsidianYaml(frontmatterRange)
const snapshot = await session.documents.read(file.uuid)
const text = setFrontmatterProperty(snapshot.text, 'status', 'draft', yaml)
await session.documents.apply([{snapshot, text}], 'Mark as draft')
```

### `session.files.iconFor`

The icon of a file name: its [file type's](context.md#ctxfilestype), or `undefined` for one Vertex draws itself.

### `session.files.openFolders`

The folders a file browser shows open (uuids), a `Ref` saved and restored with the session.

### `session.files.menuFor`, `session.files.newItems`

`menuFor(uuids, {added, open})` is Files' right-click menu for rows (one, a selection, or `[]` for the empty space), as
groups of `PluginMenuItem`s for a `UContextMenu`; plugins' items come first, and `added` gets the uuids Paste and
Duplicate made. `newItems(folder)` is New note, New folder and each file type's New, each asking for a name.

### `session.files.drag.start`, `session.files.drag.rows`, `session.files.drag.carries`

`start(event, uuids, grab, ended)` inside a `dragstart` makes it Files' drag: its drag image, what the editor and chat
accept, and in Vertex a drag Finder and Explorer copy from; `ended` runs when it's over. `rows(transfer)` is the
workspace-relative paths of rows dragged from Files (a folder's ends with `/`), `undefined` for another drag;
`carries(transfer)` whether a drag carries files at all.

### `session.files.openWithDefaultApp`, `session.files.reveal`

Opens a file in the app the system gives its kind; shows files in Finder or Explorer.

## Properties

### `session.properties.types`, `session.properties.setType`

The vault's property types (Obsidian's `types.json`: key → `text`, `multitext`, `number`, `checkbox`, `date`,
`datetime`…), reactive; `setType(key, type)` sets one, `null` back to Automatic.

## Tabs

### `session.tabs.open`, `session.tabs.close`, `session.tabs.active`, `session.tabs.list`, `session.tabs.recent`

`open(uuid)` opens a file in a tab and shows it; `open(id, kind)` a tab of a [kind](context.md#ctxviewstabkind).
`active()` is the shown tab's id; `list()` returns `{kind, id}` in strip order (no `kind` for a file); `recent()` the
open tabs' ids, the last shown first.
`await session.tabs.close(id)` requests a close, including a save of any registered buffer. If saving fails,
the tab stays open. Check `list()` before removing data that depends on the tab having closed.

## Editors

### `session.editor.viewOf`

The CodeMirror `EditorView` of a note's tab while it's shown (by the tab's id, the file's uuid), to read the cursor or
dispatch a change.

### `session.editor.content`

A mounted or pending text buffer, or `undefined` when there isn't one. Use `session.documents.read` to include
unmounted files on disk.

### `session.editor.lastShownNote`

The note tab shown last: where an action from elsewhere (a chat) should go.

### `session.editor.embedFor`

The embed registered for an extension: draw another plugin's `![[file]]` with `PluginMount` ([UI](ui.md)).

## Outside the index

### `session.watch`

```ts
session.watch('.hello', paths => console.log(paths))
```

Changes under a workspace-relative folder the index ignores (a dot folder), as absolute paths, a batch at a time.
