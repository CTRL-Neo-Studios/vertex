import {sessionWindowLabel, StateKey} from "#shared/constants/app";
import type {PossiblyRef} from "#shared/types/types";
import type {AppSession} from "#shared/types/app/sessions";
import type {SessionRecoveryMode} from "#shared/types/app/settings";
import {defaultAppSession} from "#shared/utils/defaults/apps";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {fileNameFromPath} from "#shared/utils/fs/filenames";
import {exists} from "@tauri-apps/plugin-fs";
import {stateClient} from "~/utils/stateClient";

/*
Window model
- `main` is the anchor: hidden when a session takes focus, shown when the last one closes.
- `session-{uuid}` windows edit one workspace/singlespace; the uuid in the label is the AppSession uuid.
- `settings` is a singleton utility window, never persisted.

Persistence
- Rust (src-tauri/src/state.rs) is the only writer of sessions.json. This composable is a per-window
  mirror kept fresh by the `sessions-changed` event; it never reads or writes disk itself.
- Rust owns `open` and `lastOpened` (from window events), migrates old entries and caps the list.
*/
export function useAppSessions() {
    const $win = useAppWebviewWindows()

    const appSessions = useState<AppSession[]>(StateKey.appSessions, () => [])
    const sessionsError = useState<string>(StateKey.sessionsError, () => '')
    const currentAppSession = useState<AppSession | null>(StateKey.currentAppSession, () => null)

    /** Replace the local mirror with Rust's authoritative list, most recent first. */
    function applySessions(list: AppSession[]) {
        appSessions.value = list.map(defaultAppSession).sort((a, b) => b.lastOpened - a.lastOpened)
        sessionsError.value = ''
        const current = currentAppSession.value
        if (current) currentAppSession.value = appSessions.value.find(s => s.uuid === current.uuid) ?? current
    }

    async function load() {
        try {
            applySessions(await stateClient.listSessions())
        } catch (error) {
            sessionsError.value = String(error)
            throw error
        }
    }

    /** Subscribe once per window (called from the init plugin). */
    function listen() {
        return stateClient.onSessionsChanged(applySessions)
    }

    async function addAppSession(session: AppSession) {
        await stateClient.upsertSession(session)
        return session
    }

    async function removeAppSession(sessionId: PossiblyRef<string>) {
        await stateClient.removeSession(unref(sessionId))
    }

    /** Writes `patch` over the session (`open` and `lastOpened` are Rust's and ignored). */
    async function updateAppSession(sessionId: PossiblyRef<string>, patch: Partial<AppSession>) {
        await stateClient.upsertSession({...patch, uuid: unref(sessionId)})
    }

    function getAppSession(sessionId: PossiblyRef<string>) {
        return unref(appSessions).find(s => s.uuid === unref(sessionId))
    }

    function getAppSessionFromAbsolutePath(absolutePath: string, type: AppSession['sessionType']) {
        return appSessions.value.find(s => s.rootFileOrFolderAbsolutePath === absolutePath && s.sessionType === type)
    }

    /** Resolve this window's AppSession from its `session-{uuid}` label. */
    async function initializeCurrentAppSession() {
        await load()
        const uuid = $win.getCurrentAppWindowSessionIdFromLabel()
        if (!uuid) {
            currentAppSession.value = null
            return
        }
        const found = getAppSession(uuid)
        if (!found) console.error(`[useAppSessions] window session-${uuid} has no persisted AppSession`)
        currentAppSession.value = found ?? null
        return found
    }

    function getCurrentAppSession() {
        return unref(currentAppSession)
    }

    function shouldRecover(mode: SessionRecoveryMode, session: AppSession) {
        if (!session.rootFileOrFolderAbsolutePath) return false
        if (mode === 'both') return true
        if (mode === 'workspaces') return session.sessionType === 'workspace'
        if (mode === 'singlespaces') return session.sessionType === 'singlespace'
        return false
    }

    /** Use the launch snapshot, oldest first. One blocked path must not cancel the remaining windows. */
    async function recoverSavedAppSessions(mode: SessionRecoveryMode) {
        const missing: AppSession[] = []
        const failed: string[] = []
        if ($win.isCurrentAppWindowMain()) {
            for (const session of [...appSessions.value].reverse()) {
                if (!session.reopen || session.open || !shouldRecover(mode, session)) continue
                const path = session.rootFileOrFolderAbsolutePath!
                try {
                    if (await exists(path)) await createWindowFromAppSession(session)
                    else missing.push(session)
                } catch (error) {
                    failed.push(`${path}: ${error}`)
                }
            }
        }
        return {missing, failed}
    }

    async function createWindowFromAppSession(session: AppSession) {
        if (!session?.rootFileOrFolderAbsolutePath) return
        await $win.openAppWindow({kind: 'session', uuid: session.uuid, title: fileNameFromPath(session.rootFileOrFolderAbsolutePath)})
    }

    function getWebviewWindowWithAppSession(session: PossiblyRef<AppSession>) {
        return $win.getAppWindowWithLabel(sessionWindowLabel(unref(session).uuid))
    }

    return {
        appSessions,
        sessionsError,
        currentAppSession,
        load,
        listen,
        addAppSession,
        removeAppSession,
        updateAppSession,
        getAppSession,
        getAppSessionFromAbsolutePath,
        initializeCurrentAppSession,
        getCurrentAppSession,
        recoverSavedAppSessions,
        createWindowFromAppSession,
        getWebviewWindowWithAppSession,
    }
}
