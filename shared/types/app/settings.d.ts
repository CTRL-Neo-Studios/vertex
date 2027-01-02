import type {FileTrustMode} from "#shared/utils/trust"
import type {PluginConfigs} from "#shared/plugin/api"

export type SessionRecoveryMode = 'none' | 'workspaces' | 'singlespaces' | 'both'

export interface AppSettings {
    /** Which session windows to reopen on launch. Replaces the old `openLastOpenedWindows` boolean. */
    recoverSessions: SessionRecoveryMode,
    /** Global only. Closing the last window leaves Vertex running (the kernel's `background.rs`). Opening at login isn't a setting: the system keeps it. */
    keepRunning: boolean,
    /** UI language code (`en`, `zh-CN`), or `system` to follow the OS language. */
    language: string,
    themeConfig: AppThemeConfig,
    advancedThemeConfig: AppAdvancedThemeConfig,
    viewConfig: AppViewConfig,
    /** Global only: what trust remembers (the trusted folders and files themselves are in `trust.json`). */
    trustConfig: AppTrustConfig,
    /** Moving and renaming files; workspace-overridable. */
    fileConfig: AppFileConfig,
    /** Plugins: which are on, and their config. Workspace-overridable as their manifests allow (`settingsAllowlist`). */
    plugins: AppPluginsConfig,
    /** Global only. Command id → the user's keys (`CmdOrCtrl+Shift+L`), or `''` for none; kept for commands this device doesn't have now. */
    shortcuts: Record<string, string>,
	deviceId: string,
    /** Update channel (stable, beta, …); sent to the updater backend as `x-updater-channel`. */
    updateChannel: string
}

export interface WorkspaceComposition {
    enabled: Record<string, boolean>
    hidden: string[]
}

export interface AppPluginsConfig {
    /**
     * Plugin id → on or off; a plugin not listed follows its manifest's `enabledByDefault` (on). A workspace may turn
     * any off; only a trusted one may turn one on.
     */
    enabled: Record<string, boolean>,
    /** Workspace only: selections layered over the ordinary switches and saved panel layout. */
    composition?: WorkspaceComposition,
    /**
     * Plugin id → its config, as stored: a plugin's schema defaults apply when it runs (`pluginConfig`). Kept for plugins
     * this device doesn't have. Typed for the plugins that declare `PluginConfigs`.
     */
    config: { [Id in keyof PluginConfigs]?: PluginConfigs[Id] },
    /**
     * Plugin id → where it was installed from: `git+https://host/owner/repo#releases` (or `#branch:<b>`, `#tag:<t>`,
     * `#commit:<sha>`), an https `.zip` URL, a `.zip` file or a folder (watched). A vault that uses it can offer to install it.
     */
    sources: Record<string, string>,
    /** Check the installed plugins' sources for updates at launch and daily; off: only when asked (Settings → Plugins). */
    checkUpdates: boolean,
}

export interface AppFileConfig {
    /**
     * After a move or rename changes links to a note (or to the notes in a folder): ask each time, update them, or
     * keep them as written. The link dialog's "Remember my decision" sets it for the workspace.
     */
    updateLinks: 'ask' | 'update' | 'keep',
    /** Where files from outside go when chat or the editor takes them (and pasted screenshots), relative to the
     *  workspace; created when first needed. */
    attachmentsFolder: string,
    /**
     * Where Files' Delete sends items: the system Trash (Recycle Bin), the workspace's `.trash/` folder (hidden from
     * Files), or nowhere (deleted for good, after a confirmation, and not undoable).
     */
    deletedFiles: 'trash' | 'workspaceTrash' | 'permanent',
}

/** Trusted folders and files aren't settings: they live in `trust.json` (`shared/utils/trust.ts`). */
export interface AppTrustConfig {
    /** What a trusted file remembers: its path, or its path and program (an edit outside Vertex asks again). */
    fileTrust: FileTrustMode,
}

export interface AppThemeConfig {
    primaryColor: string,
    neutralColor: string,
    roundedRadius: number,
    appFont: string,
    editorFont: string,
    appMonoFont: string,
    editorMonoFont: string,
    blackAsPrimary: boolean,
    /** Kept in settings (not the color-mode module's per-window storage) so every window follows it. */
    colorMode: 'light' | 'dark' | 'system'
}

export type ThemePart = 'palette' | 'type' | 'surfaces' | 'layout' | 'editor' | 'motion'
/** An appearance setting changed by hand. It stays on top of any theme picked. */
export type OwnSetting = keyof AppThemeConfig | 'layout'
export interface CssSnippet {
    name: string
    css: string
    enabled: boolean
}

export interface AppAdvancedThemeConfig {
    customCss: string,
    /** One complete JSON document. Never recursively merge a workspace layout with a user layout. */
    preset: string,
    /** Another theme by night; `preset` and `portableStyles` are then the day's. */
    night?: {preset: string, portableStyles?: {name: string, css: string}[]}
    /** Absent in older versions: whatever differs from the defaults. */
    own?: OwnSetting[]
    /** A workspace's: the parts of `preset` that follow User's. */
    inherit?: ThemePart[]
    /** `author`: a picked theme replaces the changes made by hand. Default: they stay. */
    policy?: 'keep' | 'author'
    previous?: string
    designs?: string[]
    /** User-only installed originals. A workspace can use a local copy but cannot install one. */
    themePackages?: string[]
    /** Restricted rules copied with the applied design, never mixed into personal snippets. */
    portableStyles?: {name: string, css: string}[]
    snippets?: CssSnippet[]
    stylesOff?: boolean
}

export interface AppViewConfig {
    editorPanel: {
        showStatusBar: 'show-on-hover' | 'always-shown' | 'always-hidden',
        selectionToolbar: boolean,
        slashMenu: boolean,
        blockHandle: boolean,
        /** When the arrows that fold headings, lists and code show: beside the `block` under the pointer, all while it's over the `editor`, or only beside what's `folded`. */
        foldArrows: 'always' | 'block' | 'editor' | 'folded' | 'never',
        /** Where the header shows undo/redo and the formatting buttons; `hidden` turns them off. */
        headerHistory: HeaderToolsPosition,
        headerFormatting: HeaderToolsPosition,
    },
    /** The side panels' views: which side each sits on, in what order (with separators), or hidden; and how they're switched. */
    panels: AppPanelsConfig,
}

export type HeaderToolsPosition = 'left' | 'right' | 'hidden'

/**
 * A view a side panel can show, as registered in `app/utils/panelViews.ts`; `search` is an action (it opens a search)
 * rather than a view. Any well-formed id is kept in a saved layout (`isPanelViewId`), registered or not.
 */
export type PanelViewId = string
/** `separator` draws a line between buttons; `split` starts a new pane in its area (stacked on a side, side by side at the bottom). */
export type PanelSlot = PanelViewId | 'separator' | 'split'
export type PanelSide = 'left' | 'right'
/** Where views show: the side panels, or the bottom area under the editor. */
export type PanelArea = PanelSide | 'bottom'

export interface PanelLayout {
    left: PanelSlot[],
    right: PanelSlot[],
    bottom: PanelSlot[],
    hidden: PanelViewId[],
}

export interface AppPanelsConfig extends PanelLayout {
    /** `buttons`: in the panels; `strip`: icons at the window's edges. */
    style: 'buttons' | 'strip',
    /** Left in-panel buttons only. A narrow pane may fit fewer than `columns` per row. */
    navigation: 'grid' | 'list',
    columns: number,
}
