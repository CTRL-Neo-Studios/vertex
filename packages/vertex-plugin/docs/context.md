# The plugin's context

`main.js` default-exports `definePlugin({setup})`. Vertex calls `setup(ctx)` once per activation in a window
(`plugin.json`'s `windows`), with `ctx: PluginContext`. Required services must be ready before Vertex imports the
entry. Losing one ends that activation; its replacement starts a fresh one. Keep side effects in `setup`, not
at module scope. Independent plugins can finish loading in either order.

```ts
import {definePlugin} from '@type32/vertex-plugin'

interface Config {
    depth: number
}

export default definePlugin<Config>({
    setup(ctx) {
        ctx.commands.register({id: 'hello', label: 'plugins.hello.command', run: () => console.log(ctx.config.value.depth)})
    },
})
```

- **`setup` is synchronous.** What it registers belongs to the plugin and is removed when the plugin stops. Start
  async work with [`ctx.lifetime.task`](#lifetimes) or `onSession`. A `setup` that throws, or
  returns a promise, fails the plugin: it's stopped and the user is told "{name} couldn't start".
- **Every registration returns what removes it.** Rarely needed: everything goes when the plugin stops, and what's
  registered in an `onSession` callback goes with the session.
- **Ids are global.** Panel views and tab kinds are saved in layouts and sessions by id, so start yours with the
  plugin's id (`hello`, `hello-stats`). A command's id is the plugin's own (`<plugin id>:<id>`).
- **Labels are i18n keys** of the plugin's (`plugins.hello.view`) unless the type says "already translated"
  ([strings](package.md#strings)).
- **UI** is a `component` (a lazily loaded Vue component that gets the props) or a `mount(el, props)` that draws into
  `el` and returns what undoes it ([UI](ui.md)). Either draws inside an error boundary that names the plugin.
- `definePlugin<Config>` types [`ctx.config`](config.md#ctxconfig).

## About the plugin and the window

### `ctx.plugin.id`, `ctx.plugin.name`, `ctx.plugin.version`, `ctx.plugin.source`, `ctx.plugin.assetUrl`

Its id, name and version as its manifest says, and `source`: `global` (installed for every workspace), `workspace` (a
workspace's own) or `core`. `assetUrl(path)` is a URL for a file of the plugin's folder (`logo.svg`, `data/words.json`,
nothing outside it), for an `<img>`, `fetch` or `import()`; the build puts `public/` at the folder's top.

### `ctx.window.kind`, `ctx.window.label`

The window it runs in: `main` (the start page), `session` (a workspace or a single file), `settings`; and the window's
label, unique among the open windows.

### `ctx.i18n.t`, `ctx.i18n.locale`

`t(key, params?)` is a string in the window's language (`t('plugins.hello.count', {n: 3})`), the key itself when
there's none; `locale` is the language (`en`, `zh-CN`). Both are reactive: a template or a `computed` that reads them
follows a change of language.

### `ctx.ui.theme.dark`, `ctx.ui.theme.value`

The window's theme, for what CSS can't reach (a `<canvas>`, a chart library). `dark` is whether it's dark; `value(name)`
reads a CSS custom property as the page resolves it now (`value('--ui-primary')`, `value('--ui-text-muted')`). Both
are reactive: a `watchEffect` that reads them runs again when the user changes light and dark, the colours, or a
workspace's theme. CSS and Tailwind classes follow the theme by themselves ([styles](ui.md#styles)).
The [v1 theme contract](ui.md#theme-presets-v1) lists named parts, states and `--vertex-*` values.
Existing readers of `--ui-primary` and other semantic colors do not have to switch APIs.

## Commands

### `ctx.commands.register`

```ts
ctx.commands.register({
    id: 'open-graph',
    label: 'plugins.hello.openGraph',
    icon: 'i-lucide-waypoints',
    accelerator: 'CmdOrCtrl+Shift+G',
    menu: {section: 'view'},
    palette: true,
    enabled: () => true,
    run: () => {},
})
```

Registered as `<plugin id>:<id>`. `menu` puts it in the menu bar's (☰ on Windows and Linux) section (`app`, `file`, `edit`, `view`, `help`),
after Vertex's items; `group` (default 100: the end) places it among Vertex's groups. `palette` lists it in the command
palette's Commands. `enabled` is asked whenever the menu or the palette is drawn.

`accelerator` is the keys it comes with: `CmdOrCtrl` or `Ctrl`, with `Alt` and `Shift`, and a letter, digit, one of
`; = , - . / [ \ ] '` or the backquote, an arrow, `Enter`, `Space`…, or an F key alone. They work whether or not it's in the menu. The user
can change them in Settings → Shortcuts, or give keys to a command without any, so most commands need none.
Keys another command has already don't work for it: Vertex's come first. What has the focus (an editor's ⌘B) comes before all.

### `ctx.commands.keys`

`keys('open-graph')`: the keys a command has now, as `kbds` takes them (`['meta', 'shift', 'g']`), or `undefined`. A
hint reads it rather than repeating `accelerator`: `:kbds="ctx.commands.keys('open-graph')"`. Reactive. Another
plugin's or Vertex's command goes by its full id: `keys('graph:open')`, `keys('file.save')`.

### `ctx.commands.paletteGroup`

A group of items in the command palette: the open base's commands, each workflow.

```ts
ctx.commands.paletteGroup({
    id: 'hello-recent',
    label: () => ctx.i18n.t('plugins.hello.recent'),
    items: () => [{id: 'a', label: 'A note', icon: 'i-lucide-file', meta: 'Drafts', verb: 'Open', onSelect: () => {}}],
    order: 40,
})
```

`label()` and the items' texts are already translated. `items()` is read while the palette is open, and the palette
matches the labels to what's typed. The group shows under All (a few of its items) and Commands (all of them), after
Vertex's commands; groups sort by `order`, default 50.

An item can also have:

- `kbds` (`['meta', 'n']`): its keys, or `meta`: where it is ("Drafts"), quietly at the row's end. `description` shows
  there when it has neither.
- `verb`: what Enter does, in one word, for the bar at the bottom ("Open"). Default "Run".
- `actions()`: more to do with it, in the Actions menu (⌘K), as groups of menu items.
- `disabled`: dimmed, and Enter does nothing.

Just before an item runs, the palette checks that the group is still registered and `items()` still has it, enabled.
A group that throws is left out and named in the console.

For more than `items()` can hold (the text of every chat), add `search`; for a tab of its own beside Notes, Text,
Commands and Settings, `tab: true`:

```ts
ctx.commands.paletteGroup({
    id: 'hello-letters',
    label: () => ctx.i18n.t('plugins.hello.letters'),
    tab: true,
    items: () => latestLetters(),
    search: async (query, {signal, limit}) => findLetters(query, limit, signal),
})
```

`search` is called once typing pauses, and its rows show as they come, so put the best first. `items()` is then what
the group shows without a query. `signal` aborts when the query changes or the palette closes; an answer after that is
dropped. `bestMatches` ([`/text`](package.md#what-the-plugin-shares-with-vertex)) ranks names as the palette does.

### `ctx.commands.paletteWidget`

A small card that answers what's typed, above the palette's results: a sum, a note's word count, a unit.

```ts
ctx.commands.paletteWidget({
    id: 'fathoms',
    label: () => ctx.i18n.t('plugins.hello.fathoms'),
    answer(query) {
        const fathoms = /^(\d+) fathoms$/.exec(query)?.[1]
        if (!fathoms) return
        const metres = (Number(fathoms) * 1.8288).toFixed(1)
        return {from: {title: query, note: 'Depth'}, to: {title: `${metres} m`, note: 'Metres'}, copy: metres}
    },
})
```

- `answer(query, signal)` is asked for every query, trimmed and never empty: return `undefined` fast for one that isn't
  yours. It may be async. An answer that takes over a second, throws or comes after the query changed isn't shown.
- The answer is a card of two parts, or of one without `from`. With `run`, Enter runs it (`verb` names it: "Open");
  with only `copy`, Enter copies that.
- For a card of your own, add a `component` or `mount` ([UI](ui.md)) and answer `{data}` with what it needs (and
  `run`, `copy`). It gets `{answer}`.
- With results under it the first result is selected, so a card never takes Enter from one; the up arrow reaches it.
- Users turn a card off from its Actions menu or on Settings → Command palette, which lists the cards of plugins that
  also run in the Settings window, and those turned off. `description()` says there what to type for it.

### `ctx.commands.paletteWidgets`

Every card registered in the window, each with its plugin's id and name: what a command palette of one's own asks.
Reactive.

## Views

### `ctx.views.panel`

A view in a sidebar or the bottom panel.

```ts
ctx.views.panel({
    id: 'hello',
    label: 'plugins.hello.view',
    icon: 'i-lucide-hand',
    defaultArea: 'right',
    tab: true,
    component: () => import('./View.vue'),
})
```

The component gets `PanelViewProps`: `session` (the window's [session](session.md)), `placement` (`panel`, or `tab`
when it's open in a tab) and `actions(list)`, which sets the buttons in the panel's header (refresh, collapse all):

```ts
props.actions([{id: 'refresh', label: ctx.i18n.t('plugins.hello.refresh'), icon: 'i-lucide-refresh-cw', onSelect: () => {}}])
```

- `defaultArea`: where it first goes (`left`, `right`, `bottom`, `hidden`) while the user's layout doesn't place it.
  The user moves it from there.
  Supply a distinctive icon and a translated label: the same view can appear in an icon grid, list or edge strip.
  A closing panel stops taking input immediately and unmounts after the reveal finishes unless reopened.
  Clean up view-specific work on unmount; keep document edits in the session rather than in a sidebar.
- `tab: true`: it may also open in a tab ([`session.views.openInTab`](session.md#sessionviewsshow-sessionviewsopenintab)),
  so it must work mounted twice at once.
- `when(context)`: whether it can show in this window (`context.isWorkspace`, `context.activeFile`, `context.settings`).
- `scroll: true` wraps it in the panel's fading scroll area, for a view that doesn't scroll by itself.
- `search(context)`: what the panel's Search button does while it's shown; `kbds(context)`: a shortcut hint.
- `action(context)` instead of a component: the view is a button that runs it (Search is one).

### `ctx.views.tabKind`

A kind of tab that isn't a file's (a chat, a diff). Its tabs are opened with
[`session.tabs.open(id, kind)`](session.md#sessiontabsopen-sessiontabsclose-sessiontabsactive-sessiontabslist).

```ts
ctx.views.tabKind({
    kind: 'hello-report',
    describe: id => ({label: ctx.i18n.t('plugins.hello.report', {id}), icon: 'i-lucide-file-chart-column'}),
    persist: true,
    exists: id => id !== '',
    component: () => import('./Report.vue'),
})
```

The component gets `TabProps`: `session` and `id`, the tab's id within the kind. `describe(id)` names the tab in the
tab bar (already translated), `undefined` when what it shows is gone. `persist` reopens it after a relaunch, once
`exists(id)` says it still has something to show. Persistent tabs keep their position among the file tabs
and participate in the window's recent-tab order. Mounts do not survive a tab switch.

Three more are optional. `menu(id)` adds groups to the tab's right-click menu. `preview(id)` is the start of what it
holds (Markdown is fine), shown under the pointer; it may be a promise. `panel: {view, show(id)}` names a panel view that
can show it instead: dragging the tab to a side opens that view there and calls `show`.

### `ctx.views.fileViewer`

What a tab of a file draws, for the extensions it matches.

```ts
ctx.views.fileViewer({
    id: 'board',
    match: ext => ext === 'board',
    loadsText: true,
    component: () => import('./BoardViewer.vue'),
})
```

The component gets `ViewerProps`. With `loadsText`, the tab reads the file as UTF-8 into `modelValue`, and a
`v-model` update autosaves it (undo, the unsaved dot and reloads on an outside change are the tab's). Without it, the
viewer reads the file itself, from `assetUrl` or through the session. `fileName` (`v-model:fileName`) is the editable
title; draw the header, title and status bar with `ViewerLayout` ([UI](ui.md#vertexs-components)), passing its
`on-rename` to `onRename`. `modes` limits it to `workspace` or `singlespace` windows; the highest `priority` wins when
several viewers match (default 0; Vertex's code editor, the fallback, is -100).

If the viewer buffers edits before publishing `modelValue`, [register its buffer](session.md#sessiondocumentsregisterbuffer)
so other plugins, Save and reload see the pending text.

### `ctx.views.statusItem`

Something a viewer shows besides its content: in its status bar (a counter), or over its right edge (`placement:
'side'`).

```ts
ctx.views.statusItem({
    id: 'hello-chars',
    viewers: ['markdown'],
    mount(el, props) {
        el.textContent = `${props.text.length}`
        return () => el.replaceChildren()
    },
})
```

It gets `StatusItemProps`: the shown file's `text`, `filePath`, `fileId` and `session`. `viewers` lists the viewers it
shows for (Vertex's note editor is `markdown`); default every viewer that loads text.

### `ctx.views.overlay`

UI drawn once in each session window, over everything (the command palette is one). It gets `{session}`; `when`
limits it to some windows.

### `ctx.views.paneRule`

What fills the rest of each pane's action row, where Vertex draws a hairline (Now Playing's line is one). Vertex's own
plugins only: an installed plugin's call throws, and its setup fails. It gets `{area, session}`; the row is a window
drag region, so only the rule's own elements take the pointer.

## Files

### `ctx.files.type`

A kind of file: its icon in Files, and with `new`, a New item in File → New, Files' menus and the palette.

```ts
ctx.files.type({
    id: 'board',
    extensions: ['board'],
    icon: 'i-lucide-square-kanban',
    label: 'plugins.board.fileType',
    new: {label: 'plugins.board.new', command: 'plugins.board.newCommand', description: 'plugins.board.newDescription'},
})
```

New asks for a name and makes an empty file, so the file's viewer reads empty text as a new one. Pair it with a
[viewer](#ctxviewsfileviewer) and, when the format holds links, a [link extractor](#ctxindexlinkextractor).

### `ctx.files.menuItem`

A group of items in the right-click menu of a file or a selection, at the top.

```ts
ctx.files.menuItem({
    id: 'hello-count',
    items: ({files}) => [{label: ctx.i18n.t('plugins.hello.count', {n: files.length}), icon: 'i-lucide-hash', onSelect: () => {}}],
})
```

## Settings and the start page

### `ctx.settings.page`

A page of the Settings window, at `/settings/<id>`, in the nav under the plugin. The plugin must run in the Settings
window (`"windows": ["session", "settings"]`). A plugin with only a schema doesn't need one: Settings draws it from
the manifest ([Config](config.md#the-schema)). A plugin has one settings page: with a schema too, Settings draws the
schema's fields at the top of this page (at `/settings/<id>`, not below it), and the nav and the plugin's gear on
Settings → Plugins lead here.

```ts
ctx.settings.page({
    id: 'hello',
    label: 'plugins.hello.settings',
    component: () => import('./SettingsPage.vue'),
})
```

The component gets `SettingsPageProps`: `path` (the route below the page: `/settings/hello/a/b` → `['a', 'b']`) and
`config` (`ScopedConfig`: the plugin's config in the scope Settings is editing, the user's or a workspace's). Draw it
with `SettingsScrollLayout`, `SettingsSection` and `SettingsRow` ([UI](ui.md#vertexs-components)) so it looks and
behaves like Vertex's pages: Settings lays the page out (the plugin's icon, the schema), and the page's
`SettingsScrollLayout` draws inside it, its `title` and header buttons in the page's header. `children` adds
sub-entries to the nav (`{label, icon, path}`); `icon` defaults to the manifest's. Settings search finds the plugin
by name, the page and its sub-entries by their labels, and the schema's fields; not the rows the page draws itself.

### `ctx.settings.open`

Opens the Settings window (or brings it forward) at `/settings/<path>`, on the calling window's scope.

### `ctx.settings.search`

```ts
const [first] = await ctx.settings.search('language', 5)
await first?.open()
```

What the Settings window's own search finds, best first: pages, sections and settings, by their text in either
language, each with its `label`, `page`, `icon` and `open()`, which shows it in the Settings window. An empty query gives
every page. Plugins that only run in the Settings window aren't started for it: their schema's fields and their row
on Plugins are found, a page they register themselves isn't.

### `ctx.home.action`

A button on the start page, after New Workspace (Clone Workspace… is one). The plugin must run in the main window
(`"windows": ["main"]`). `run(home)` gets `home.openWorkspace(path)`.

## The editor

What's added to the note editor, Vertex's Markdown editor (CodeMirror 6, `@type32/codemirror-rich-obsidian-editor`).

### `ctx.editor.extension`

A CodeMirror extension, in every note editor. `{nested: true}` puts it also in the editors inside callouts, table
cells and canvas cards.

```ts
import {EditorView} from '@codemirror/view'

const theme = EditorView.theme({'.cm-line': {letterSpacing: '0.01em'}})
ctx.editor.extension(theme, {nested: true})
```

A function `(host) => extension` gets each editor's `EditorHost` (`session`, `notePath`). What it returns must be the
same objects on every call (module constants; options through a facet), or CodeMirror remounts them.

### `ctx.editor.codeBlock`

A fenced code block drawn as a widget, in notes, callouts, table cells and canvas cards.

````ts
ctx.editor.codeBlock({
    language: 'statblock',
    mount(el, {codeContent, host, source}) {
        const button = document.createElement('button')
        button.textContent = `${host.notePath}: ${codeContent.length} characters`
        button.disabled = !source.editable
        button.onclick = () => source.focus()
        el.append(button)
        return () => button.remove()
    },
})
````

`CodeBlockProps` contains `codeContent` (the body without its final separator), `host` and `source`. The source
follows this widget when text above it changes, even when another block has identical contents.

- `source.editable` is false for a detached block, a read-only preview or a callout or table copy.
- `source.focus()` reveals the source and places the cursor on its first body line.
- `source.replace(text)` edits only the body, keeping both fences, as a separate editor undo step. Vertex supplies
  the line break before the closing fence. Use `text` ending in a newline for a blank line before it.

Both actions check again when called and return `false` if unavailable. Don't fall back to writing a copy.
A replacement can unmount the widget. Use the handle from the new mount for the next edit.

### `ctx.editor.embed`

How `![[file]]` draws the files it matches, in notes and canvas cards.

```ts
ctx.editor.embed({
    id: 'board',
    match: ext => ext === 'board',
    linkName: 'name',
    component: () => import('./BoardEmbed.vue'),
})
```

It gets `EmbedProps`: `filePath` (workspace-relative), `subpath` (after `#`), `display` (after `|`), `assetUrl`,
`host`, and `card: true` in a canvas card, where it fills the box.

### `ctx.editor.markdown`

Syntax the editor's parser reads, in notes and everything nested in them: a Lezer `MarkdownConfig`
(`@lezer/markdown`).

```ts
import type {MarkdownConfig} from '@lezer/markdown'

const roll: MarkdownConfig = {
    defineNodes: [{name: 'DiceRoll'}],
    parseInline: [{
        name: 'DiceRoll',
        parse(cx, next, pos) {
            if (next !== 123 /* { */) return -1
            const end = /^\{\d*d\d+(?:[+-]\d+)?\}/.exec(cx.slice(pos, cx.end))?.[0].length
            return end ? cx.addElement(cx.elt('DiceRoll', pos, pos + end)) : -1
        },
    }],
}
ctx.editor.markdown(roll)
```

Parsing gives the syntax a node; drawing it (a decoration, a widget) is an [extension](#ctxeditorextension)'s job,
which finds the nodes with `syntaxTree(state)` (`@codemirror/language`).

### `ctx.editor.slashItem`, `ctx.editor.toolbarItem`

An item in the slash menu (`/` in a note), or in the toolbar over a selection: the editor's `EditorAction`.

```ts
ctx.editor.slashItem({
    id: 'hello-statblock',
    label: 'plugins.hello.statblock',
    icon: 'i-lucide-swords',
    keywords: ['creature', 'monster'],
    run: view => {
        const at = view.state.selection.main.head
        view.dispatch({changes: {from: at, insert: '```statblock\nname: Goblin\n```\n'}})
    },
})
```

### `ctx.editor.noteMenuItem`

A group of items in a note's right-click menu, after Cut, Copy, Paste and Select all. `items({host, selection})` gets
the selected text; an item's `onSelect` runs once the menu has closed.

## The index

### `ctx.index.linkExtractor`

The links in a file format that isn't Markdown, so its files count in backlinks and the graph, and renames update
them.

```ts
import {getInternalLinks, rewriteLinks} from '@type32/vertex-plugin/links'

ctx.index.linkExtractor({
    id: 'board',
    match: ext => ext === 'board',
    targets: text => getInternalLinks(text).map(link => link.path),
    rewrite: (text, rename) => rewriteLinks(text, rename),
})
```

`targets(text)` returns the link targets as written (`target` of `[[target]]`). `rewrite(text, rename)` returns the
text with each renamed target replaced (`rename`: old target → new) and how many changed; without it, links in these
files aren't updated on a rename. For a format that holds Markdown inside JSON, read and rewrite the Markdown parts.

## Lifetimes

### `ctx.lifetime`

`ctx.lifetime` belongs to the plugin in this window. `onSession` and `whenPlugin` each get a shorter lifetime as
their second argument. Use that argument for work that depends on the session or service, even after an `await`.

```ts
ctx.onSession(async (session, owner) => {
    const saved = await ctx.data.workspace?.get()
    owner.run(() => {
        // Only while this same session is live. Its listeners and Vue watchers end with it.
        session.index.on(event => console.log(saved, event.type))
        const timer = setInterval(() => console.log(session.index.files().length), 60_000)
        owner.onDispose(() => clearInterval(timer))
    })
})
```

- `owner.run(fn)` enters this owner's scope for synchronous registrations. After cancellation it skips `fn`.
  Re-enter after each `await`; a bare `ctx` call outside any scope belongs to the window plugin.
- `owner.onDispose(fn)` releases a resource when the scope ends, immediately if already cancelled.
- `owner.task(signal => …)` starts supervised work. Pass its `AbortSignal` (also `owner.signal`) to cancellable
  operations. The host also supervises promises returned by `onSession` and `whenPlugin`. A rejection fails the
  plugin only while its execution is current. On shutdown Vertex signals cancellation and waits for the work to
  settle before releasing dependencies. Don't wait for disposal inside the task.

## Sessions

### `ctx.onSession`

```ts
ctx.onSession(session => {
    session.index.on(event => console.log(event.type))
})
```

Runs in a session window once its workspace's index is built, with the
[session](session.md). What it registers and listens to ends with the session. Views, viewers and the rest get the
session as a prop; `onSession` is for work that isn't drawn (an index listener, a palette group of the workspace's).

## Other plugins

### `ctx.provide`, `ctx.use`, `ctx.whenPlugin`

Call `provide(api)` once during setup. Without `provides` the API is addressed by plugin id. With
`"provides": "companion@1"` it is addressed **only** by that service key. Omitting a promised API fails setup.
`use(key)` is a reactive lookup, `undefined` when unavailable. `whenPlugin(key, fn)` schedules `fn` whenever a
compatible API becomes available. Its scope ends when either side stops. A replacement gets a fresh callback.
Don't expect an optional provider to start first, or a callback to run before `whenPlugin` returns.

```ts
ctx.whenPlugin('bases', bases => {
    bases.registerView({type: 'calendar', label: 'plugins.hello.calendar', icon: 'i-lucide-calendar', component: () => import('./Calendar.vue')})
})
```

Put the plugin you use in `requires` (`"requires": ["bases"]`, or `"bases?"` when it's optional). The SDK types the
APIs of Vertex's own plugins: `bases` (`registerView`, `Value`), `ai`, `chat`, `mermaid` (`Diagram`), `workflows`
(`run`, `dryRun`, `registerNodes`, `Ops`: a run's changes drawn), and exports their types by name: a layout's
component takes `BaseViewProps` (`defineProps<BaseViewProps>()`, from `@type32/vertex-plugin`), whose `context` has
the base's rows (`result`), the view's options (`view`), `commit` for the base and `newItem`.

**Steps for workflows.** `registerNodes` adds steps and values to workflows. A workflow is read as sentences, so a node's
`label` is one, with its inputs where they belong, and an input's `label` is what its empty place says:

```ts
import {t} from '@type32/workflows/core'

ctx.whenPlugin('workflows', (workflows, owner) => {
    owner.onDispose(workflows.registerNodes(language => language
        .category({id: 'hello.tides', label: 'Tides', color: 'cyan', icon: 'i-lucide-waves', order: -1})
        .node({
            type: 'hello.logTide', version: 1, mode: 'exec', category: 'hello.tides', icon: 'i-lucide-waves',
            label: 'Log a tide of {height} in {note}',
            description: 'Adds a line at the end.',
            exec: {out: ['then']},
            inputs: {height: {type: t('number'), required: true, label: 'height'}, note: {type: t('vertex.Note'), required: true, label: 'note'}},
            requires: ['fs'],
            async run(step) {
                const {height, note} = await step.inputs()
                await step.effects.fs.append(note, `- ${height} m`)
                return 'then'
            },
        })))
})
```

- A step that does something is `mode: 'exec'`; one that only works out a value is `'pure'`, and is chosen inside other steps.
- `property: true` on a value that's a part of its one required input ("Name of {file}") makes it read "File › name".
- With several ways on, `exec.labels` names them ("Then", "Otherwise"), and `scopes: {ok: ['note']}` says which results
  exist only on one of them. A way called `done` is what follows all others.
- An error's message is shown to the user as it is, on the step and in the run's report: write it as a sentence.

**Community contracts.** A provider can distribute declarations separately, without a Vertex SDK release or any
provider code in the consumer. For example, `npm pack` in Furball's `api/` produces `type32-vertex-furball-api-1.0.0.tgz`.
Install that archive as a dev dependency. In `plugin.json` use `"requires": ["companion@1?"]`, then:

```ts
import type {} from '@type32/vertex-furball-api'
import {definePlugin} from '@type32/vertex-plugin'

export default definePlugin({
    setup(ctx) {
        ctx.whenPlugin('companion@1', (companion, owner) => {
            owner.onDispose(companion.onNudge(text => console.log(text)))
        })
    },
})
```

In the declaration package, start with `import type {} from '@type32/vertex-plugin'` so TypeScript resolves
the SDK's re-exports even when the contract is imported first. Export `FurballApi` and augment the SDK with
`declare module '@type32/vertex-plugin' { interface PluginApis { 'companion@1': FurballApi } }`.
Use a `types` export only, the SDK as a peer, and `import type` on both sides. Check the provider object with
`satisfies FurballApi`. The manifest major is the run-time compatibility promise, not a structural check of JS.
An undeclared versioned lookup throws. Use the exact key without `?` in code.

To list public event methods in the [runtime snapshot](start.md#inspect-the-running-window), use
`ctx.provide(api, {events: ['onNudge']})`. Optional; names must be own methods like `onChange` (not getters).
No callback is invoked by inspection. Don't put data in identifiers.

Services own their events. `onNudge` observes a committed message in registration order. It cannot veto or edit
the message. Dispatch doesn't wait for promises; Furball logs individual exceptions and rejections and continues.
Register the unsubscribe function with the binding's lifetime. For many contributors use the service's registration
list (e.g. `companion.source`), not several providers competing for the same key.

### Provider and consumer from the template

Make two copies of the template with ids `greeting-hello` and `greeting-reader`. Use the matching
[SDK and Vertex builds](versions.md), `apiVersion: 1` and `minAppVersion: "1.0.0-beta.2"`. Remove the
sample panel's `locales/` (no UI here). Put this contract in `src/greeting.d.ts` in each, or distribute
it as a type-only package as above:

```ts
import type {} from '@type32/vertex-plugin'
export interface Greeting {
    greet(name: string): string
    onGreeting(listener: (text: string) => void): () => void
}
declare module '@type32/vertex-plugin' {
    interface PluginApis { 'greeting@1': Greeting }
}
```

Reader: add `"requires": ["greeting@1"]` to `plugin.json`. Replace `src/main.ts`:

```ts
import {definePlugin} from '@type32/vertex-plugin'
export default definePlugin({setup(ctx) {
    ctx.whenPlugin('greeting@1', (api, owner) => {
        owner.onDispose(api.onGreeting(text => console.log(text)))
        api.greet('Vertex')
    })
}})
```

Run `bun run typecheck` and `bun run build`, then install the reader's `dist/` first. Inspect the
workspace: `greeting-reader` waits with `missing` for `greeting@1`. Its entry hasn't run.

Provider: add `"provides": "greeting@1"` and replace `src/main.ts`:

```ts
import {definePlugin} from '@type32/vertex-plugin'
import type {Greeting} from './greeting'
export default definePlugin({setup(ctx) {
    const listeners = new Set<(text: string) => void>()
    const api: Greeting = {
        greet(name) {
            const text = 'Hello, ' + name
            for (const listener of listeners) listener(text)
            return text
        },
        onGreeting(listener) {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
        },
    }
    ctx.provide(api, {events: ['onGreeting']})
}})
```

Build and install it the same way. Refresh: `greeting@1` lists the provider, reader and `onGreeting`.
This example calls listeners synchronously in order; a throw interrupts the call. To replace it, build
a separate `greeting-howdy` with the same service key and a different greeting, disable the first,
enable the second and restart. The reader doesn't change. No Cordis dependency or kernel edit is needed.

### Chat tools

Chat's `registerTool(ctx.plugin, def)` gives chats' models a tool, as `<plugin id>_<name>`. The model finds it
through the chat's tool search by its `description`'s words; its card in the chat says the plugin's name and its
`label`. `inputSchema` is a JSON Schema the model fills (not checked: check `input` yourself); `execute(input,
{session, signal})` returns JSON, cut at 20,000 characters, and a throw reaches the model as `{error}`. A tool with
`writes: true` runs in Suggest and Write mode, each call approved by the user first; Read mode refuses it. Tools are
in chats only, not in the inline assistant or workflows.

```ts
ctx.whenPlugin('chat', chat => {
    chat.registerTool(ctx.plugin, {
        name: 'count', label: 'plugins.hello.tools.count', description: 'Count the notes in a folder.',
        inputSchema: {type: 'object', properties: {folder: {type: 'string'}}, additionalProperties: false},
        execute: (input, {session}) => {
            const {folder = ''} = input as { folder?: string }
            return {notes: session.index.files().filter(f => f.fileExt === 'md' && f.relativePath.startsWith(folder)).length}
        },
    })
})
```

A tool that changes something should show what, before it's approved: its `preview` (`component` or `mount`, as any
plugin UI) draws under the tool's row while the user is asked, with `ChatToolPreviewProps` (`input`, `session`).
Work it out with the same code `execute` runs, from the workspace as it is, so what's approved is what's done.
Without one, the row lists the input.

```ts
chat.registerTool(ctx.plugin, {
    name: 'archive', label: 'plugins.hello.tools.archive', description: 'Archive a note.', writes: true,
    inputSchema: {type: 'object', properties: {path: {type: 'string'}}, required: ['path']},
    preview: {component: () => import('./ArchivePreview.vue')}, // defineProps<ChatToolPreviewProps>()
    execute: (input, {session}) => archive(session, (input as { path: string }).path),
})
```

## Dialogs

### `ctx.dialogs.open`, `ctx.dialogs.save`

The system's Open and Save dialogs: an absolute path, `null` when cancelled. What's picked is this window's to read
(open) or write (save), even outside the workspace.

```ts
const path = await ctx.dialogs.open({title: 'Import', filters: [{name: 'CSV', extensions: ['csv']}]})
```

`directory: true` picks a folder. Files inside the workspace are the session's ([session](session.md#files)).

### `ctx.dialogs.readText`, `ctx.dialogs.writeText`

The text of a file the plugin picked with `open`, and new text for one it picked with `save` (UTF-8). Any other path
is refused: another plugin's picks, a folder's files, the workspace's (read and write those through the session).

```ts
const to = await ctx.dialogs.save({defaultPath: 'Tasks.ics', filters: [{name: 'iCalendar', extensions: ['ics']}]})
if (to) await ctx.dialogs.writeText(to, ics)
```

## Notifications

### `ctx.notifications.send`

A system notification, `{title, body?}`. It needs the [`notifications` permission](config.md#permissions); without
it, the call throws. The first one asks the user to allow Vertex's notifications; it resolves `false` when they don't.
Vertex shows them only while it runs: one for later needs a window open then.

```ts
await ctx.notifications.send({title: 'Due now', body: 'Ship invoice'})
```

## Windows of its own

### `ctx.windows.define`, `ctx.windows.open`, `ctx.windows.isOpen`

A window of the plugin's own beside the workspace's (a list to keep on top, a timer, a preview). Declare each in
`plugin.json`'s `ownWindows` ([manifest](package.md#pluginjson)): an `id` and its size. Vertex makes it, from a session
window where the plugin is on, and refuses any other.

```json
"ownWindows": [{"id": "list", "width": 360, "height": 560, "minWidth": 280}]
```

```ts
ctx.windows.define({id: 'list', component: () => import('./ListWindow.vue')})

ctx.commands.register({id: 'open-list', label: 'plugins.hello.openList', palette: true, run: async () => {
    type Items = {type: 'items', items: string[]}
    type Request = {type: 'open', id: string}
    const list = await ctx.windows.open<Items, Request>('list', {params: {filter: 'today'}, signal: ctx.lifetime.signal})
    list.on(message => {
        if (message?.type === 'open' && typeof message.id === 'string') console.log('requested', message.id)
    })
    if (await list.ready) await list.post({type: 'items', items: ['a', 'b']})
}})
```

- **`define`** says what the window draws: a `component` or `mount` with `WindowProps`. Call it in `setup`, which runs
  in the window too, so the window finds it.
- **`open(id, {params, signal})`** opens the window or brings the existing one forward. `params` is initial JSON
  (16 KB at most), not a message queue. Use `focus()` and `close()` on the handle. `isOpen` isn't a readiness check.
- Install `on(fn)` first. `ready` resolves `true` when the child has a listener or `false` if the handle ends first.
  `post(message)` waits for readiness. The handle's `signal` aborts and `closed` resolves on native close,
  cancellation or scope disposal. Stop watchers and pending work there. Releasing a handle does not close other
  handles. The native window closes with its session window.
- `open<ToWindow, ToSession>` and `WindowProps<ToWindow, ToSession>` take the same two JSON message types.
  Validate incoming messages at runtime too. Have the session own the data and actions: send a fresh snapshot
  when ready, never replay an old request on reopen.
- **`isOpen(id)`**: whether this session window has it open.

In the window, only the plugin runs (`ctx.window.kind` is `plugin`), with the app's settings, theme and language, and
nothing of the workspace: no session (`onSession` doesn't run), no files, no index, no `ctx.data`. What it shows comes
from the plugin in the session window, and what it wants done there it asks for over the channel, so everything the
window does to the workspace goes through the plugin and the contract. The plugin's `permissions` hold there too
(`ctx.http` with `network`). A plugin it `requires` isn't running in the window.

The component gets `WindowProps`: `params`, `channel` (`post`, `on`, `signal`: to and from the plugin in the session
window that opened it, and nothing else), and `window` (`setTitle`, `setSize`, `setAlwaysOnTop`, `position`, `setPosition`,
`workArea`, `close`; positions and the work area, the screen without the menu bar, Dock or taskbar, in logical
pixels). Vertex draws a bar at its top with its title, to drag it by.

A window declared `bare` has no bar, frame, title bar or shadow, nothing behind the plugin's UI, and isn't in the
taskbar or the Dock's window list: the plugin draws all of it, and moves it with `setPosition` (a desktop pet that
walks the screen's bottom edge, a sticky note). Its first click is the plugin's, even while Vertex is in the
background.
