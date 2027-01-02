import {vertexInvoke as invoke} from "~/utils/vertexInvoke";
import {emit, listen, type UnlistenFn} from "@tauri-apps/api/event";
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
import type {AppSession} from "#shared/types/app/sessions";
import type {AppSettings} from "#shared/types/app/settings";
import type {TrustRecords} from "#shared/utils/trust";
import type {DeepPartial} from "#shared/types/types";

/**
 * Thin, lifecycle-free client for the Rust single-writer state (the kernel plugin `vertex`, `state.rs`).
 * Safe to call from plugins, callbacks and composables alike. Names mirror the Rust commands/events.
 */
export const StateCommand = {
    sessionsList: 'sessions_list',
    sessionsUpsert: 'sessions_upsert',
    sessionsRemove: 'sessions_remove',
    settingsGet: 'settings_get',
    settingsSet: 'settings_set',
    appearanceUpdate: 'appearance_update',
    exportTheme: 'export_theme',
    stageTheme: 'stage_theme',
    trustGet: 'trust_get',
    trustSet: 'trust_set',
    trustRevoke: 'trust_revoke',
    trustClear: 'trust_clear',
    trustMove: 'trust_move',
    trustFollowEdit: 'trust_follow_edit',
    trustPin: 'trust_pin',
    workspaceSettingsGet: 'workspace_settings_get',
    workspaceSettingsUpdate: 'workspace_settings_update',
    workspaceSettingsReload: 'workspace_settings_reload',
    takeOpenRequests: 'take_open_requests',
} as const

export const StateEvent = {
    sessionsChanged: 'vertex://sessions-changed',
    settingsChanged: 'vertex://settings-changed',
    trustChanged: 'vertex://trust-changed',
    workspaceSettingsChanged: 'vertex://workspace-settings-changed',
    openRequested: 'vertex://open-requested',
    flushRequested: 'vertex://flush-requested',
    flushDone: 'vertex://flush-done',
} as const

// Installed once per session window. Loading and failed startup have no editable session to flush.
let beforeQuit: (() => Promise<boolean>) | undefined

export const stateClient = {
    listSessions: () => invoke<AppSession[]>(StateCommand.sessionsList),
    /** Insert or shallow-merge by uuid; nested objects such as `context` are replaced whole. */
    upsertSession: (session: Partial<AppSession> & { uuid: string }) => invoke<AppSession>(StateCommand.sessionsUpsert, {session}),
    removeSession: (uuid: string) => invoke(StateCommand.sessionsRemove, {uuid}),
    onSessionsChanged: (cb: (sessions: AppSession[]) => void): Promise<UnlistenFn> =>
        listen<AppSession[]>(StateEvent.sessionsChanged, e => cb(e.payload)),

    /** Raw stored settings; `null` on first launch. Normalise with `defaultAppSettings`. */
    getSettings: () => invoke<Partial<AppSettings> | null>(StateCommand.settingsGet),
    setSettings: (settings: AppSettings) => invoke(StateCommand.settingsSet, {settings}),
    onSettingsChanged: (cb: (settings: Partial<AppSettings>) => void): Promise<UnlistenFn> =>
        listen<Partial<AppSettings>>(StateEvent.settingsChanged, e => cb(e.payload)),

    /** Settings only. Round-trip the unmodified snapshot, not a serialization of the normalized mirror. */
    captureAppearance: (root: string | null) => invoke<string>(StateCommand.appearanceUpdate, {root, edit: null}),
    saveAppearance: (root: string | null, base: string, updates: [string, unknown][]) =>
        invoke(StateCommand.appearanceUpdate, {root, edit: {base, updates}}),
    /** Explicit Settings action only. No source means a single file selection, not a stored path. */
    stageTheme: (title: string, source: string | null) =>
        invoke<{text: string, source: string | null} | null>(StateCommand.stageTheme, {title, source}),
    /** One native Save dialog, no lasting file grant. `false` on cancellation. */
    exportTheme: (design: object, title: string) => invoke<boolean>(StateCommand.exportTheme, {design, title}),

    /** Raw `trust.json`; normalise with `defaultTrustRecords`. */
    getTrust: () => invoke<unknown>(StateCommand.trustGet),
    /** Trusts one entry. Never a whole-store write, so windows can't undo each other's changes. */
    setTrust: <K extends keyof TrustRecords>(kind: K, path: string, record: TrustRecords[K][string]) =>
        invoke(StateCommand.trustSet, {kind, path, record}),
    /** Revokes one entry, wherever it is (Settings → Trust lists folders this window can't reach). */
    revokeTrust: (kind: keyof TrustRecords, path: string) => invoke(StateCommand.trustRevoke, {kind, path}),
    clearTrust: () => invoke(StateCommand.trustClear),
    onTrustChanged: (cb: (trust: unknown) => void): Promise<UnlistenFn> =>
        listen<unknown>(StateEvent.trustChanged, e => cb(e.payload)),
    /** A rename or move inside an open workspace: trust at or under `from` moves to `to`. */
    moveTrust: (from: string, to: string) => invoke(StateCommand.trustMove, {from, to}),
    /** An edit in Vertex: the file stays trusted only if it was trusted with program `from`. */
    followTrustEdit: (path: string, from: string, to: string) => invoke(StateCommand.trustFollowEdit, {path, from, to}),
    /** Pins `path`'s program in trusted `folder` (`null` unpins); nothing if the folder isn't trusted. */
    pinTrust: (folder: string, path: string, hash: string | null) => invoke(StateCommand.trustPin, {folder, path, hash}),

    /** A workspace's `.vertex/settings.json`: only what it overrides; normalise with `effectiveSettings`. */
    getWorkspaceSettings: (root: string) => invoke<DeepPartial<AppSettings>>(StateCommand.workspaceSettingsGet, {root}),
    /** `[dotted path, value]` pairs; `null` removes the override. */
    updateWorkspaceSettings: (root: string, updates: [string, unknown][]) =>
        invoke(StateCommand.workspaceSettingsUpdate, {root, updates}),
    reloadWorkspaceSettings: (root: string) => invoke(StateCommand.workspaceSettingsReload, {root}),
    onWorkspaceSettingsChanged: (cb: () => void): Promise<UnlistenFn> =>
        listen(`${StateEvent.workspaceSettingsChanged}/${getCurrentWebviewWindow().label}`, cb),

    takeOpenRequests: () => invoke<string[]>(StateCommand.takeOpenRequests),
    onOpenRequested: (cb: () => void): Promise<UnlistenFn> => listen(StateEvent.openRequested, () => cb()),

    /** Quit handshake: Rust asks every session window to flush before exiting. */
    listenForQuit: () => listen<string>(StateEvent.flushRequested, async ({payload}) => {
        const saved = !beforeQuit || await beforeQuit()
        await emit(StateEvent.flushDone, [payload, getCurrentWebviewWindow().label, saved])
    }),
    onFlushRequested(cb: () => Promise<boolean>) {
        beforeQuit = cb
        return () => { if (beforeQuit === cb) beforeQuit = undefined }
    },
    quit: () => invoke<boolean>('quit_app'),
    prepareReload: () => invoke<boolean>('quit_app', {checkOnly: true}),
    /** Quits as `quit` does and starts again, reopening the session windows that were open. */
    restart: () => invoke('restart_app'),
    /** Plugins turned off that some window still runs (and may call) until the app restarts. */
    pluginsWaitingRestart: () => invoke<string[]>('plugins_waiting_restart'),
}
