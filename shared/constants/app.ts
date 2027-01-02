/**
 * Single source for window labels, routes and `useState` keys.
 * Tauri's own `tauri://*` events come from `TauriEvent` in `@tauri-apps/api/event`; Rust commands/events
 * are named in app/utils/stateClient.ts. Window labels are mirrored by `MAIN_WINDOW` / `SETTINGS_WINDOW` /
 * `ABOUT_WINDOW` / `SESSION_WINDOW_PREFIX` in the kernel crate (`src-tauri/crates/tauri-plugin-vertex`), which alone
 * creates windows; keep both in sync.
 */

export const WindowLabel = {
    main: 'main',
    settings: 'settings',
    about: 'about',
    /** The palette over other apps (the kernel's `desktop.rs`): no plugins, no workspace. */
    desktop: 'desktop',
    sessionPrefix: 'session-',
    /** `plugin:{plugin}:{window id}:{session uuid}`: `PLUGIN_WINDOW_PREFIX` in the kernel's `windows.rs`. */
    pluginPrefix: 'plugin:',
} as const

export function sessionWindowLabel(sessionUuid: string) {
    return `${WindowLabel.sessionPrefix}${sessionUuid}`
}

export function sessionUuidFromLabel(label: string): string | undefined {
    return label.startsWith(WindowLabel.sessionPrefix) ? label.slice(WindowLabel.sessionPrefix.length) : undefined
}

export const pluginWindowLabel = (plugin: string, id: string, session: string) => `${WindowLabel.pluginPrefix}${plugin}:${id}:${session}`

/** What a plugin window's label names; `undefined` for any other window's. */
export function pluginWindowFromLabel(label: string): { plugin: string, id: string, session: string } | undefined {
    if (!label.startsWith(WindowLabel.pluginPrefix)) return undefined
    const [plugin, id, ...rest] = label.slice(WindowLabel.pluginPrefix.length).split(':')
    const session = rest.join(':')
    return plugin && id && session ? {plugin, id, session} : undefined
}

/** The palette plugin's command whose keys work in every app; the kernel's `desktop.rs` registers them. */
export const DESKTOP_COMMAND = 'palette:desktop'
/** Vertex's own commands the palette over other apps offers: the start window runs them. */
export const DESKTOP_ACTIONS = ['file.newFile', 'file.newWorkspace', 'file.openFile', 'file.openFolder']

export type SessionMode = 'workspace' | 'singlespace'

export const Routes = {
    home: '/',
    loading: '/loading',
    settings: '/settings',
    about: '/about',
    error: '/error',
    sessionTabs: (sessionUuid: string, mode: SessionMode) => `/sessions/${sessionUuid}/${mode}/tabs`,
    sessionTab: (sessionUuid: string, mode: SessionMode, fileUuid: string) => `/sessions/${sessionUuid}/${mode}/tabs/${fileUuid}`,
} as const

/** Keys for Nuxt `useState`. Session-scoped keys require a real session uuid; never fall back to a random one. */
export const StateKey = {
    activeSessions: 'active.sessions',
    appSessions: 'app.sessions',
    currentAppSession: 'app.sessions.current',
    sessionsError: 'app.sessions.error',
    settings: 'settings.data',
    settingsLoaded: 'settings.is_loaded',
    tabs: (s: string) => `active.tabs.${s}`,
    activeTab: (s: string) => `active.tabs.uuid.${s}`,
    recentTabs: (s: string) => `active.tabs.recent.${s}`,
    tabContent: (s: string, f: string) => `active.tabs.currentTab.${s}.${f}.content`,
    leftPanel: (s: string) => `active.layouts.left-panel.${s}`,
    rightPanel: (s: string) => `active.layouts.right-panel.${s}`,
    bottomPanel: (s: string) => `active.layouts.bottom-panel.${s}`,
    shownPanelViews: (s: string) => `active.layouts.shown-panel-views.${s}`,
    workspaceIndex: (s: string) => `active.workspace.indexMap.${s}`,
    workspaceUuidToPath: (s: string) => `active.workspace.uuidToFilePathIndexMap.${s}`,
    expandedFolders: (s: string) => `active.workspace.expanded-file-tree-items-${s}`,
} as const

/** A plugin's `useState` key: `plugin.<id>.<name>`, per session when given. Keeps plugins' state apart from the kernel's and each other's. */
export const pluginStateKey = (plugin: string, name: string, session?: string) =>
    `plugin.${plugin}.${name}${session === undefined ? '' : `.${session}`}`

/**
 * Resolves the uuid used to scope per-session state. A missing session is a bug in the caller
 * (composable used before the ActiveSession exists); it is reported and mapped to one fixed key
 * instead of a fresh random uuid, so the bug is visible and state never silently splits.
 */
export function sessionScope(session: { uuid: string } | undefined | null, owner: string): string {
    if (session?.uuid) return session.uuid
    console.error(`[${owner}] called without an active session`)
    return '__missing-session__'
}
