import type {ActiveSession} from "#shared/types/active/sessions";
import type {AppSessionContext, SavedTab} from "#shared/types/app/sessions";
import {StateKey} from "#shared/constants/app";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useActiveLayouts} from "~/composables/active/useActiveLayouts";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {tabKinds} from "~/utils/views";
import {stateClient} from "~/utils/stateClient";
import useQuickToasts from "~/composables/utility/useQuickToasts";

/**
 * Keeps this window's AppSession in sync with its runtime state (open tabs, focused tab, expanded folders).
 *
 * State is written whenever it changes (debounced), not on close. Closing therefore only has to wait for
 * the last pending write, and can never persist an already-cleared tab list. Call during layout setup.
 */
export function useAppSessionPersistence(session: ActiveSession) {
    const $asesh = useAppSessions()
    const $win = useAppWebviewWindows()
    const {tabs, activeTabUuid, recent} = useActiveTabs(session)
    const expandedFolders = useState<string[]>(StateKey.expandedFolders(session.uuid), () => [])
    const {getFileByUuid: pathOf, saves} = useActiveWorkspaceIndex(session)
    const {t} = useI18n()
    const toast = useQuickToasts()
    const {shownPanelViews, leftPanelCollapsed, rightPanelCollapsed, bottomPanelCollapsed} = useActiveLayouts(session)

    function snapshot(): AppSessionContext {
        const paths = (uuids: (string | null | undefined)[]) =>
            uuids.map(u => pathOf(u ?? undefined)?.relativePath).filter((p): p is string => !!p)
        const openedFilePaths: string[] = []
        const saved: SavedTab[] = []
        const positions = new Map<string, number>()
        for (const {fileUuid: id, kind} of tabs.value) {
            if (kind) {
                if (!tabKinds.get(kind)?.persist) continue
                saved.push({kind, id, index: positions.size})
            } else {
                const path = pathOf(id)?.relativePath
                if (!path) continue
                openedFilePaths.push(path)
            }
            positions.set(id, positions.size)
        }
        // Trailing plugin tabs already restore in order without an explicit position.
        saved.forEach((tab, i) => { if (tab.index === openedFilePaths.length + i) delete tab.index })
        const focused = unref(activeTabUuid)
        return {
            openedFilePaths,
            recentTabIndices: recent.value.flatMap(id => positions.get(id) ?? []),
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
        async function ready() {
            await nextTick()
            try {
                if (await saves.flush(async () => await flush() && tabs.value.every(tab => tab.changesSaved), 'close')) return true
            } catch (error) {
                console.error('[session] close blocked', error)
            }
            // An active conflict already has a persistent explanation and recovery controls.
            if (!activeTabUuid.value || !saves.failures.has(activeTabUuid.value)) toast.warning(t('app.editor.ui.closeBlocked'))
            return false
        }
        const unlistenClose = await window.onCloseRequested(async event => {
            if (await ready()) frozen = true
            else event.preventDefault()
        })
        // Another window may veto Quit. Stay writable until this window actually closes.
        const unlistenFlush = stateClient.onFlushRequested(ready)
        return () => {
            unlistenClose()
            unlistenFlush()
        }
    }

    return {start, registerCloseHandlers, flush}
}
