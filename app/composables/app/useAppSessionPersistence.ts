import type {ActiveSession} from "#shared/types/active/sessions";
import type {AppSessionContext} from "#shared/types/app/sessions";
import {StateKey} from "#shared/constants/app";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useActiveLayouts} from "~/composables/active/useActiveLayouts";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {tabKinds} from "~/utils/contributions";
import {stateClient} from "~/utils/stateClient";

/**
 * Keeps this window's AppSession in sync with its runtime state (open tabs, focused tab, expanded folders).
 *
 * State is written whenever it changes (debounced), not on close. Closing therefore only has to wait for
 * the last pending write, and can never persist an already-cleared tab list. Call during layout setup.
 */
export function useAppSessionPersistence(session: ActiveSession) {
    const $asesh = useAppSessions()
    const $win = useAppWebviewWindows()
    const {tabs, activeTabUuid} = useActiveTabs(session)
    const expandedFolders = useState<string[]>(StateKey.expandedFolders(session.uuid), () => [])
    const pathOf = useActiveWorkspaceIndex(session).getFileByUuid
    const {shownPanelViews, leftPanelCollapsed, rightPanelCollapsed, bottomPanelCollapsed} = useActiveLayouts(session)

    function snapshot(): AppSessionContext {
        const paths = (uuids: (string | null | undefined)[]) =>
            uuids.map(u => pathOf(u ?? undefined)?.relativePath).filter((p): p is string => !!p)
        // Other tabs only when their kind says so (`TabKindDef.persist`).
        const saved = unref(tabs).flatMap(t => (t.kind && tabKinds.get(t.kind)?.persist ? [{kind: t.kind, id: t.fileUuid}] : []))
        const focused = unref(activeTabUuid)
        return {
            openedFilePaths: paths(unref(tabs).filter(t => !t.kind).map(t => t.fileUuid)),
            openedFolderPaths: session.workspaceSession ? paths(unref(expandedFolders)) : [],
            lastFocusedFilePath: paths([focused])[0],
            openedTabs: saved,
            lastFocusedTab: saved.find(t => t.id === focused),
            shownPanelViews: [...unref(shownPanelViews)],
            leftPanelCollapsed: unref(leftPanelCollapsed),
            rightPanelCollapsed: unref(rightPanelCollapsed),
            bottomPanelCollapsed: unref(bottomPanelCollapsed),
        }
    }

    let pending = Promise.resolve(true)
    let lastQueued = ''
    // Set once the window starts closing so teardown (clearTabs/clearIndex) cannot overwrite the saved state.
    let frozen = false

    function persist() {
        const appSession = $asesh.getCurrentAppSession()
        if (frozen || !appSession) return Promise.resolve(false)
        const context = snapshot()
        const serialized = JSON.stringify(context)
        if (serialized === lastQueued) return pending
        lastQueued = serialized
        const request: Promise<boolean> = pending
            .then(() => $asesh.updateAppSession(appSession.uuid, {context}))
            .then(() => true, error => {
                if (pending === request) lastQueued = ''
                console.error('[useAppSessionPersistence] failed to persist session', error)
                return false
            })
        pending = request
        return request
    }

    /** A reload needs a successful write, and the tabs must still match what that write captured. */
    async function flush() {
        const request = persist()
        if (!await request) throw new Error('Could not persist the session before reloading')
        return !frozen && pending === request && JSON.stringify(snapshot()) === lastQueued
    }

    const persistSoon = useDebounceFn(persist, 300)

    /** Begin tracking. Call after tabs have been restored so the restored state is not overwritten by an empty one. */
    function start() {
        watch([tabs, activeTabUuid, expandedFolders, shownPanelViews, leftPanelCollapsed, rightPanelCollapsed, bottomPanelCollapsed], () => persistSoon(), {deep: true})
    }
    /**
     * Single close path for session windows: flush the latest state, then let Tauri destroy the window.
     * Rust shows `main` when the last session window is destroyed. Also answers the quit handshake.
     * Returns one unlisten for both.
     */
    async function registerCloseHandlers() {
        const window = $win.getCurrentAppWindow()
        const unlistenClose = await window.onCloseRequested(async () => {
            await persist()
            frozen = true
        })
        const unlistenFlush = await stateClient.onFlushRequested(async () => {
            await persist()
            frozen = true
            await stateClient.flushDone(window.label)
        })
        return () => {
            unlistenClose()
            unlistenFlush()
        }
    }

    return {start, registerCloseHandlers, flush}
}
