/**
 * The plugin contract: what a plugin's entry exports and what its `setup` is given. It holds only what the host
 * implements; each phase of the Plugin Architecture Plan adds its contribution points here.
 */
import type {Extension} from '@codemirror/state'
import type {EditorView} from '@codemirror/view'
import type {Ref} from 'vue'
import type {ActiveSession} from '#shared/types/active/sessions'
import type {ActiveWorkspaceFileIndex, UITreeNode, WorkspaceIndexListener} from '#shared/types/active/workspace'
import type {Vault} from '#shared/utils/vault'
import type {PanelViewId} from '#shared/types/app/settings'
import type {
    CodeBlockDef, EditorActionDef, EditorHost, EmbedDef, FileMenuItemDef, FileTypeDef, HomeActionDef, LinkExtractorDef,
    MarkdownSyntaxDef, NoteMenuItemDef, OverlayDef, PaletteGroupDef, PaletteWidgetDef, PaneRuleDef, PanelViewDef, PluginMenuItem, PluginWindowDef,
    PluginWindowHandle, RegisteredPaletteWidget, SettingsPageDef, StatusItemDef, TabKindDef, ViewerDef, WindowMessage,
} from './contributions'
import type {PluginManifest, WindowKind} from './manifest'

export type {ActiveSession, ActiveWorkspaceFileIndex, UITreeNode}
export type {PluginManifest, WindowKind}
export type * from './contributions'
export type * from './components'

export type PluginSource = 'core' | 'global' | 'workspace'

export type MenuSection = 'app' | 'file' | 'edit' | 'view' | 'help'

export interface PluginCommand {
    /** Unique within the plugin; it's registered as `<plugin id>:<id>`. */
    id: string
    /** i18n key. */
    label: string
    icon?: string
    run: () => unknown
    /** Evaluated whenever the menu or the palette is drawn. */
    enabled?: () => boolean
    /**
     * Its keys (`CmdOrCtrl+Shift+G`), in the menu or not, until the user picks others in Settings → Shortcuts. Keys another
     * command has go to Vertex's first, then to whichever was registered first.
     */
    accelerator?: string
    /** Shows it in the native menu: in `section`, after the kernel's items of the same group (default 100, at the end), groups separated. */
    menu?: { section: MenuSection, group?: number }
    /** Shows it in the command palette's Commands group. */
    palette?: boolean
}

/** What the vault picker shows: files or folders of the workspace, one or several, of some extensions. */
export interface VaultPickOptions {
    title: string
    kind: 'file' | 'folder'
    multiple: boolean
    /** Comma-separated extensions without the dot (`png,jpg`); empty for any. */
    extensions?: string
}

/** An Open or Save dialog's options. */
export interface DialogOptions {
    title?: string
    /** A folder to start in, a path whose name is suggested, or a bare name. */
    defaultPath?: string
    filters?: { name: string, extensions: string[] }[]
}

/** Committed changes to one indexed item. Paths are workspace-relative, including the old path of a move. */
export interface WorkspaceChange {
    readonly uuid: string
    readonly type: 'create' | 'remove' | 'rename' | 'modify'
    readonly path: string
    readonly oldPath?: string
    readonly isFolder: boolean
    readonly revision: number
    readonly text: boolean
    readonly properties: boolean
    readonly tags: boolean
    readonly links: boolean
    readonly unresolved: boolean
}

export interface DocumentSnapshot {
    readonly uuid: string
    readonly path: string
    readonly revision: string
    readonly text: string
    readonly source: 'editor' | 'viewer' | 'disk'
}

export interface DocumentEdit {
    snapshot: DocumentSnapshot
    text: string
}

export interface DocumentEditError extends Error {
    code: 'conflict' | 'write'
    uuid: string
    /** Uuids already committed, in order. A partial group remains one Files undo step. */
    applied: string[]
}

/** A text viewer that holds edits before emitting its model. Both methods must be synchronous. */
export interface DocumentBuffer {
    read(): string
    /** Cancel any pending emission, adopt this text and publish it to the tab. */
    replace(text: string): void
}

/** What `onSession` callbacks get: the window's session once its index is built. */
export interface SessionContext {
    session: ActiveSession
    documents: {
        /** A fresh snapshot, including pending edits. Pass this same snapshot to `apply`. */
        read(uuid: string): Promise<DocumentSnapshot>
        /** A single mounted Markdown edit uses editor undo unless `files` is requested. Throws `DocumentEditError`. */
        apply(edits: readonly DocumentEdit[], label: string, undo?: 'files'): Promise<void>
        /** Register from the file viewer's setup, never an embed. Removed with the component or by the returned function. */
        registerBuffer(uuid: string, buffer: DocumentBuffer): () => void
    }
    views: {
        /** Shows a panel view in its pane (out of Hidden, the area expanded); `false` when no pane can show it. */
        show(id: PanelViewId): boolean
        /** Opens a `tab: true` view in a tab. */
        openInTab(id: PanelViewId): unknown
    }
    /**
     * The workspace's files and links (empty in a single-file window). Files by absolute path or uuid. Its entries are
     * reactive (`files`, `tree`, `byPath`, `byUuid`, `backlinks`, `forelinks`): an entry's links follow an edit, its
     * `modifiedTime` every save. `links`, `unresolved` and `resolveLink` read the link graph as it is now.
     */
    index: {
        files(): ActiveWorkspaceFileIndex[]
        /** Folders and files as Files shows them: the top level, each folder's children, sorted. */
        tree(): UITreeNode[]
        byPath(path: string): ActiveWorkspaceFileIndex | undefined
        byUuid(uuid: string): ActiveWorkspaceFileIndex | undefined
        /** The file a link target (`[[target]]`) finds, as the editor resolves it. */
        resolveLink(target: string): ActiveWorkspaceFileIndex | undefined
        /** Uuids of the files linking to it / it links to. */
        backlinks(uuid: string): string[]
        forelinks(uuid: string): string[]
        /** Every resolved link as a pair of uuids, as they are now: read it again when the entries change. */
        links(): { from: string, to: string }[]
        /** A file's link targets that find no file, as they are now. */
        unresolved(uuid: string): string[]
        /** Committed index revision; zero for a missing item. Not a document write token. */
        revision(uuid: string): number
        /** Text-backed by its viewer, and able to originate links through the index. */
        capabilities(uuid: string): {text: boolean, links: boolean}
        /** Ordered batches after index mutations, including editor saves. Not raw filesystem notifications. */
        onChange(listener: (changes: readonly WorkspaceChange[]) => void): () => void
        /**
         * Files created, removed and renamed (a move is a rename), whoever did it: Vertex (Files' New, Delete, Rename,
         * moves, their undo) or another program. A folder is one event, for the folder: `remove` lists every entry
         * removed, `rename` names the folder, and what's inside went with it (a file keeps its uuid through one).
         * `modify` is a change of a file's content from outside Vertex, or by `files.edit`; the editor's own saves
         * aren't events, they change the file's entry. A listener that throws is logged. Removed with the session.
         */
        on(listener: WorkspaceIndexListener): () => void
        /**
         * Notes (Markdown and text files) whose path or text matches `query`, in path order (Rust `search_notes`, which
         * reads them; dot folders are skipped). Plain text, case-insensitive, unless `options` says otherwise.
         */
        search(query: string, options?: NoteSearchOptions): Promise<NoteSearch>
    }
    /** The commands and palette groups, for a command palette. Reactive. */
    commands: {
        /** Vertex's menu commands that something handles now (`plugin` is `kernel`), then the registered ones. */
        list(): readonly (PluginCommand & { plugin: string })[]
        paletteGroups(): readonly PaletteGroupDef[]
    }
    /**
     * The kernel's file operations. Those a file browser runs (menu, copy, paste, delete, drops) take uuids and
     * workspace-relative folders (`''` for the top level), and report failures themselves.
     */
    files: {
        /** A URL the webview can load an absolute path from (images, media). */
        assetUrl(path: string): string
        /** Replaces a saved file's text, rejecting dirty buffers. Use documents.apply for read-modify-write. */
        write(uuid: string, text: string): Promise<void>
        /**
         * Creates an empty file named `name` in `folder` (workspace-relative, `''` for the top level; created when
         * missing) and indexes it. Throws when the path exists.
         */
        create(folder: string, name: string): Promise<ActiveWorkspaceFileIndex | undefined>
        /** Replaces saved files as one Files undo step; rejects dirty buffers. Use documents.apply for conditional edits. */
        edit(edits: { uuid: string, text: string }[], label: string): Promise<void>
        /** Moves files into `folder` (workspace-relative, `''` for the top level), with Files' clash prompts and undo. */
        move(uuids: string[], folder: string): Promise<unknown>
        /** Files' undo history: the last file operation undone, or the last undone one done again. */
        undo(): Promise<unknown>
        redo(): Promise<unknown>
        /**
         * Files from outside (a drop) as workspace uuids: ones the workspace has as they are, the rest copied into the
         * attachments folder (`fileConfig.attachmentsFolder`). Empty outside a workspace.
         */
        importAttachments(files: File[]): Promise<string[]>
        /** The vault picker: workspace-relative paths, `undefined` when it closes without a choice. */
        pick(options: VaultPickOptions): Promise<string[] | undefined>
        /**
         * The workspace as a `Vault` (`shared/plugin/vault.ts`), over workspace-relative paths: what it writes goes
         * through the index as the app's own edits do. Throws in a single-file window.
         */
        vault(): Vault
        /** The icon of a file named `name`: its file type's (`ctx.files.type`), or the folder properties file's; `undefined` for others. */
        iconFor(name: string): string | undefined
        /** The folders a file browser shows open, by uuid: saved with the session, restored with it. */
        openFolders: Ref<string[]>
        /**
         * The menu for rows of a file browser: one row's, a selection's, or the empty space's (`[]`). Plugins' items
         * (`ctx.files.menuItem`) come first. `added` gets what Paste and Duplicate made. `open`: for a file that's
         * already shown (its tab, its path above it), so without New, Open in tab and Paste.
         */
        menuFor(uuids: string[], options?: { added?(uuids: string[]): void, open?: boolean }): PluginMenuItem[][]
        /** New note, New folder, then each file type's New; each asks for a name, then creates it in `folder` (default the top level). */
        newItems(folder?: string): PluginMenuItem[]
        /** Puts the files on the system clipboard as files (Finder and Explorer paste them too). */
        copy(uuids: string[]): Promise<void>
        /** Copies the system clipboard's files into `folder`; in their own folder they're named like Keep both. The new uuids. */
        paste(folder: string): Promise<string[]>
        /** Deletes into a trash (with Undo), or asks first when deletes are for good (`fileConfig.deletedFiles`). */
        remove(uuids: string[]): Promise<unknown>
        /**
         * Drop into `folder`: move rows dragged within this window (`copy` duplicates them instead), or copy
         * files from the OS. Call inside the drop event. Returns the resulting uuids.
         */
        importDrop(transfer: DataTransfer, folder: string, options?: { copy?: boolean }): Promise<string[]>
        drag: {
            /**
             * Starts a drag of the rows (inside `dragstart`): the drag image (a card per row, from `grab`, the row's
             * icon and name), `FILES_DRAG` for the editor and chat, and in the app a native drag Finder and Explorer
             * copy from. `ended` runs when it's over, also when the page never sees `dragend`.
             */
            start(event: DragEvent, uuids: string[], grab: Element | null, ended: () => void): void
            /** The workspace-relative paths of rows dragged from Files (a folder's ends with `/`); `undefined` for any other drag. */
            rows(transfer: DataTransfer | null): string[] | undefined
            /** Whether a drag carries files: rows from Files, or the OS's. */
            carries(transfer: DataTransfer | null): boolean
        }
        /** Opens a workspace file in the app the OS gives its kind. */
        openWithDefaultApp(uuid: string): Promise<void>
        /** Shows workspace files in Finder or Explorer. */
        reveal(uuids: string[]): Promise<void>
        /**
         * Files from outside: a drop (call it inside the drop event), the system clipboard's files, or pasted images.
         * The workspace's own come back as uuids; the rest are described, and copied into the attachments folder
         * (`fileConfig.attachmentsFolder`) only by `import`, with those of `items` it's given.
         */
        outside(source: DataTransfer | 'clipboard' | File[]): Promise<OutsideFiles>
        /**
         * Moves and renames workspace items (by uuid) to workspace-relative paths, missing folders created: one step of
         * Files' undo history with its toast; links to them follow (`fileConfig.updateLinks`). Nothing is replaced: an
         * item whose target is taken, that would go into itself, or that's inside another item of the list is skipped.
         * Throws the first failure, after moving the rest.
         */
        relocate(items: { uuid: string, to: string }[]): Promise<FileOpResult>
        /** Copies workspace items (a folder with its contents) to workspace-relative paths, one undo step; skips as `relocate` does. */
        duplicate(items: { uuid: string, to: string }[]): Promise<FileOpResult>
    }
    /** The vault's property types (Obsidian's `types.json`: key → `text`, `multitext`, `number`…). Reactive. */
    properties: {
        types(): Readonly<Record<string, string>>
        /** `null`: Automatic (the type comes from the values). Saved to `.vertex/types.json`. */
        setType(key: string, type: string | null): Promise<void>
    }
    tabs: {
        /** Opens and shows a tab: a file's (by uuid), or another kind's (`kind`, `id`). */
        open(id: string, kind?: string): Promise<unknown>
        close(id: string): Promise<unknown>
        /** The shown tab's id (a file's uuid, or another kind's id). */
        active(): string | null
        list(): { kind?: string, id: string }[]
        /** The open tabs' ids, the last shown first. */
        recent(): string[]
    }
    editor: {
        /** The note editor of a tab while it's mounted (its tab is shown). */
        viewOf(tabId: string): EditorView | undefined
        /** The embed a plugin registered for files of `extension` (lowercase, no dot): how `![[file]]` draws one. */
        embedFor(extension: string): EmbedDef | undefined
        /** A mounted or pending buffer, without reading disk. Use documents.read for any text file. */
        content(tabId: string): string | undefined
        /** The note tab shown last (a chat's edits go to it while a chat tab is shown). */
        lastShownNote(): string | undefined
    }
    /**
     * Raw watcher events under a workspace-relative folder the index ignores (a dot folder: `.vertex/chats/`), each
     * batch's absolute paths. Removed with the session.
     */
    watch(prefix: string, fn: (paths: string[]) => void): () => void
}

export interface NoteSearchOptions {
    /** Only lines of text: a note whose path matches is no hit of its own, and takes none of `limit`. */
    text?: boolean
    /** `query` is a regular expression (Rust's `regex` syntax) instead of plain text. */
    regex?: boolean
    caseSensitive?: boolean
    /** Only notes under this workspace-relative folder. */
    folder?: string
    /** Lines kept before and after each matching line, 0 to 5 (default 0: the matching line, trimmed around the match). */
    context?: number
    /** At most this many hits, 1 to 200 (default 20). */
    limit?: number
}

/** A search hit: a note whose path matches (no `line`), or one matching line of its text with its context. */
export interface NoteHit {
    /** Workspace-relative. */
    path: string
    /** 1-based; absent when the path matched. */
    line?: number
    /** Absent when the path matched. */
    snippet?: string
}

export interface NoteSearch {
    hits: NoteHit[]
    /** Hits past the limit. */
    more: number
}

/** What `ctx.settings.search` finds: a page, a section or a setting, in the window's language. */
export interface SettingsHit {
    /** Unique among the hits. */
    id: string
    label: string
    /** The page it's on; the same as `label` for a page. */
    page: string
    icon?: string
    /** Shows it in the Settings window, on this window's scope. */
    open(): Promise<void>
}

/** `session.files.outside`'s result. */
export interface OutsideFiles {
    /** Uuids of the workspace's own files among them. */
    own: string[]
    /** The rest, not yet in the workspace. */
    items: readonly { name: string, size: number, isFolder: boolean }[]
    /** The attachments folder `import` copies into, workspace-relative (`''`: the top level). */
    folder: string
    /** Copies `chosen` (some of `items`) into the attachments folder; their uuids, `[]` when cancelled. */
    import(chosen: OutsideFiles['items']): Promise<string[]>
}

/** What `relocate` or `duplicate` did: each item now at `to` (a copy's own uuid), and what it left alone. */
export interface FileOpResult {
    done: { uuid: string, to: string }[]
    skipped: FileOpSkip[]
}

/** An item `relocate` or `duplicate` left alone: its file is gone (or the path is bad), its target exists, or it's inside itself or another item of the list. */
export interface FileOpSkip {
    to: string
    reason: 'missing' | 'exists' | 'inside'
}

/**
 * APIs by versioned service key (e.g. `companion@1`) or plugin id. A core plugin declares its API in `app/api.ts`:
 * `declare module '#shared/plugin/api' { interface PluginApis { 'my-plugin': MyApi } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by module augmentation
export interface PluginApis {}

/**
 * Plugins' config types by plugin id, for typed `plugins.config.<id>` setting paths. A plugin declares its own in its
 * `app/api.ts`: `declare module '#shared/plugin/api' { interface PluginConfigs { 'my-plugin': MyConfig } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by module augmentation
export interface PluginConfigs {}

/** Where a config write goes: the user's settings, or the window's workspace (only what the manifest lets it override). */
export type ConfigScope = 'global' | 'workspace'

export interface PluginConfigAccess<Config> {
    /** The effective config in this window (the workspace's overrides applied), schema fields checked and defaulted. Reactive. */
    readonly value: Config
    /** Writes paths inside the config (`{depth: 2}`); `null` removes one. Default scope: `global`. */
    set(patch: Record<string, unknown>, scope?: ConfigScope): Promise<void>
    /** Whether this window's workspace overrides the path. */
    overridden(path: string): boolean
}

/** Only a successfully committed change has `changed: true`. A skipped update returns the current value. */
export interface StoreUpdate<T> {
    changed: boolean
    previous: T | undefined
    value: T | undefined
}

/** A plugin's JSON document in one scope (`ctx.data`), kept by the kernel; writes are atomic. */
export interface Store<T> {
    /** `undefined` when absent. An unreadable or locked document rejects instead. */
    get(): Promise<T | undefined>
    /** Whole-value replacement for a single writer. Retry a failed read before setting. */
    set(value: T): Promise<void>
    /** Synchronous, pure transform. Recomputed on a conflicting write; `undefined` skips the write. */
    update(change: (current: T | undefined) => T | undefined, options?: {signal?: AbortSignal}): Promise<StoreUpdate<T>>
    /** Observes the latest committed value after writes from any window; removed like a registration. */
    onChange(fn: (value: T | undefined) => void): () => void
}

/** The kernel's services every plugin gets (`ctx.http`, `ctx.secrets`, `ctx.data`), each kept apart per plugin. */
export interface HostServices {
    http: {
        /**
         * One GET from Rust, outside the webview's CORS, `init`'s `Accept` passed on. Redirects come back unfollowed,
         * the body stops past 2 MiB, and addresses on this computer or the local network are refused.
         */
        fetch(url: string, init?: { headers?: HeadersInit, signal?: AbortSignal | null }): Promise<Response>
    }
    /** Strings in the OS keychain, by name, this plugin's own. */
    secrets: {
        get(name: string): Promise<string | undefined>
        set(name: string, value: string): Promise<void>
        delete(name: string): Promise<void>
    }
    data: {
        /** Device-local records in the app's data folder. Keep private history here, not in the workspace. */
        global: Store<unknown>
        /** The plugin's document in the window's workspace (`.vertex/plugins-data/`); `undefined` outside a workspace window. */
        workspace: Store<unknown> | undefined
    }
    /**
     * The Open and Save dialogs; what's picked is this window's to read (open) or write (save). `null` when cancelled.
     * `readText` and `writeText` read a file this plugin picked with `open`, and write one it picked with `save`, as
     * UTF-8; any other path is refused.
     */
    dialogs: {
        open(options?: DialogOptions & { directory?: boolean }): Promise<string | null>
        save(options?: DialogOptions): Promise<string | null>
        readText(path: string): Promise<string>
        writeText(path: string, text: string): Promise<void>
    }
    /**
     * A system notification. Needs the `notifications` permission; the first one asks the user to allow Vertex's.
     * Whether it was shown (`false` when the user doesn't allow them).
     */
    notifications: {
        send(notification: { title: string, body?: string }): Promise<boolean>
    }
    /** The app's strings and language. A plugin's own are `plugins.<id>.…`, from its `locales/<locale>.json`. */
    i18n: {
        /** The string for an i18n key in the window's language, `{params}` filled in; the key itself when there's none. Reactive. */
        t(key: string, params?: Record<string, unknown>): string
        /** The window's language (`en`, `zh-CN`). Reactive. */
        readonly locale: string
    }
    ui: {
        /** The window's theme as the page draws it. Reactive: it follows light and dark, the colours, a workspace's theme. */
        theme: {
            readonly dark: boolean
            /** A CSS custom property as the page resolves it now (`--ui-primary` → a colour), for what CSS can't reach (a canvas). */
            value(property: string): string
        }
    }
    /**
     * Trust for programs from a vault (the trusted folders and files, Settings → Trust), so every plugin that runs one
     * asks the same way. Paths are absolute; `hash` names a program's content (the format's `hash`).
     */
    trust: {
        /**
         * Whether it may run without asking: its file is trusted, or a covering folder (in content mode, with this
         * program). A record of another program was changed outside Vertex, and is dropped.
         */
        allows(path: string, hash: string): Promise<boolean>
        trustFile(path: string, hash: string): Promise<void>
        /**
         * With `nested`, its subfolders too; `pin`: the program running now, which may be ahead of the disk. A folder
         * whose workspace has plugins not accepted lists them first; resolves to `false` when the user declines.
         */
        trustFolder(path: string, nested: boolean, pin?: { file: string, hash: string }): Promise<boolean>
        /** An edit made in Vertex keeps the file's trust with its new program; a new file (`before` undefined) in a trusted folder gets it pinned. */
        followEdit(path: string, before: string | undefined, after: string): Promise<void>
        /** Files whose programs a folder's trust pins (in content mode, each as it is when the folder is trusted). */
        format(def: TrustedFormatDef): () => void
    }
}

/** A kind of file holding a program trust pins (`.workflow`). */
export interface TrustedFormatDef {
    /** Lowercase, without the dot. */
    extensions: string[]
    /** The program's hash; `undefined` for a file that doesn't load, which isn't pinned and asks when it runs. */
    hash(text: string): Promise<string | undefined>
}

/** The lifetime of one setup, session or service binding. Capture this before an await. */
export interface PluginLifetime {
    readonly signal: AbortSignal
    /** Run synchronous registrations and Vue effects under this owner. Skipped once cancelled. */
    run<T>(fn: () => T): T | undefined
    /** Clean up on disposal, or immediately if already cancelled. */
    onDispose(dispose: () => void): void
    /** Start supervised work. A live rejection fails the plugin; shutdown signals and drains the work. */
    task(fn: (signal: AbortSignal) => unknown): void
}

export interface PluginContext<Config = Record<string, unknown>> extends HostServices {
    /** Window-level plugin lifetime. A session or optional service callback gets its own shorter one. */
    readonly lifetime: PluginLifetime
    plugin: {
        id: string
        /** Its manifest's `name`, as Vertex shows it. */
        name: string
        version: string
        source: PluginSource
        /**
         * A URL for a file of this plugin's installed folder (`assets/icon.png`; nothing outside it): images, `fetch`, or
         * `import()` of a part loaded later. A core plugin has no folder: its files are bundled.
         */
        assetUrl(path: string): string
    }
    /** The window it runs in: one of Vertex's kinds, or `plugin`, one of its own windows (where it runs alone). */
    window: { kind: WindowKind | 'plugin', label: string }
    config: PluginConfigAccess<Config>
    commands: {
        /** Removed when the plugin stops, or with the session when called from an `onSession` callback. */
        register(command: PluginCommand): () => void
        /**
         * The keys a command has now, for a hint (`kbds`): the plugin's own by its id, another by its full one
         * (`file.save`, `graph:open`). `undefined` for none. Reactive.
         */
        keys(command: string): string[] | undefined
        /** A group in the command palette. */
        paletteGroup(def: PaletteGroupDef): () => void
        /** A card that answers a query, above the command palette's results. */
        paletteWidget(def: PaletteWidgetDef): () => void
        /** Every widget registered in this window, for a palette or its settings. Reactive. */
        paletteWidgets(): readonly RegisteredPaletteWidget[]
    }
    views: {
        panel(def: PanelViewDef): () => void
        tabKind(def: TabKindDef): () => void
        fileViewer(def: ViewerDef): () => void
        statusItem(def: StatusItemDef): () => void
        overlay(def: OverlayDef): () => void
        /** The rest of each pane's action row, for Vertex's own plugins: an installed plugin's call throws. */
        paneRule(def: PaneRuleDef): () => void
    }
    files: {
        type(def: FileTypeDef): () => void
        /** Items in the file menu of a row or a selection (`session.files.menuFor`). */
        menuItem(def: FileMenuItemDef): () => void
    }
    settings: {
        page(def: SettingsPageDef): () => void
        /** Opens the Settings window (or brings it forward) on this window's scope, at `/settings/<path>`. */
        open(path: string): Promise<void>
        /**
         * What the Settings window's own search finds, best first, at most `limit` (default 20); every page for an empty
         * `query`. It starts no plugin that only runs in the Settings window.
         */
        search(query: string, limit?: number): Promise<SettingsHit[]>
    }
    home: {
        action(def: HomeActionDef): () => void
    }
    editor: {
        /** Also in callouts, table cells and canvas cards with `{nested: true}`. */
        extension(extension: Extension | ((host: EditorHost) => Extension), options?: { nested?: boolean }): () => void
        codeBlock(def: CodeBlockDef): () => void
        embed(def: EmbedDef): () => void
        /** Markdown syntax the editor parses, in notes and everything nested in them. */
        markdown(syntax: MarkdownSyntaxDef): () => void
        slashItem(def: EditorActionDef): () => void
        toolbarItem(def: EditorActionDef): () => void
        /** Items in the note's right-click menu. */
        noteMenuItem(def: NoteMenuItemDef): () => void
    }
    index: {
        linkExtractor(def: LinkExtractorDef): () => void
    }
    /**
     * Windows of the plugin's own, each declared in its manifest's `ownWindows`. `define` says what one draws (in
     * every window, so the plugin's window finds it); `open` opens it from a session window (or brings it forward)
     * and gives its channel; `isOpen` says whether this session window has it open. Nothing of the workspace is in
     * the window: what it needs, it asks the plugin here for, over the channel.
     */
    windows: {
        define(def: PluginWindowDef): () => void
        open<ToWindow = WindowMessage, ToSession = WindowMessage>(id: string, options?: {
            params?: Record<string, WindowMessage>
            signal?: AbortSignal
        }): Promise<PluginWindowHandle<ToWindow, ToSession>>
        isOpen(id: string): Promise<boolean>
    }
    /** Runs for each ready session. A returned promise is supervised by the session lifetime. */
    onSession(fn: (session: SessionContext, lifetime: PluginLifetime) => unknown): void
    /** Offer one API during setup. List its public subscription methods for inspection, never their payloads. */
    provide<T extends object>(api: T, options?: {events: readonly (keyof T & `on${string}`)[]}): void
    /** Reactive lookup. Use the exact key in `requires` without `?`; undefined when unavailable here. */
    use<K extends keyof PluginApis>(key: K): PluginApis[K] | undefined
    /** Runs when an API is available, until the provider or caller stops. Rebinds on replacement. */
    whenPlugin<K extends keyof PluginApis>(key: K, fn: (api: PluginApis[K], lifetime: PluginLifetime) => unknown): void
}

export interface PluginDefinition<Config = Record<string, unknown>> {
    /**
     * Runs synchronously once per activation, after required services are available. Use `ctx.lifetime.task`
     * or `onSession` for async work. A required service replacement starts a fresh activation.
     */
    setup(ctx: PluginContext<Config>): void
}

/** A plugin's entry (`app/plugin.ts`) default-exports `definePlugin({setup(ctx) {…}})`; `Config` types `ctx.config`. */
export const definePlugin = <Config = Record<string, unknown>>(definition: PluginDefinition<Config>): PluginDefinition<Config> => definition

/** A loaded entry, before activation installs any of its contributions. */
export interface PluginModule {
    default: PluginDefinition
    styles?: string | null
}

/** A plugin the host can start: its manifest and how to load its entry. */
export interface PluginEntry {
    manifest: PluginManifest
    source: PluginSource
    load(signal: AbortSignal): Promise<PluginModule>
}
