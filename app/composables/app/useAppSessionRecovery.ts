import {StateKey} from "#shared/constants/app";
import type {AppSession} from "#shared/types/app/sessions";
import type {ActiveSession} from "#shared/types/active/sessions";
import {useAppSessionNavigator} from "~/composables/app/useAppSessionNavigator";
import {useAppNavigator} from "~/composables/app/useAppNavigator";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveLayouts} from "~/composables/active/useActiveLayouts";
import {tabKinds} from "~/utils/views";
import {workspaceRelativePath} from "#shared/utils/fs/filenames";

/**
 * Brings a freshly created session window back to its persisted state:
 * open the root path (creates the ActiveSession), then restore tabs and expanded folders.
 */
export function useAppSessionRecovery() {
    const $open = useAppSessionNavigator()
    const $navi = useAppNavigator()

    /** Called from /loading in a `session-` window. */
    async function redirectAppSessionWindowToEditSpace(appSession: AppSession) {
        if (appSession.rootFileOrFolderAbsolutePath) {
            return $open.openFolderOrFileFromPath(appSession.rootFileOrFolderAbsolutePath, appSession.sessionType)
        }
    }

    /** Restore the strip, switch history and panels after the workspace index is built. */
    async function recoverWorkspaceTabs(activeSession: ActiveSession, appSession: AppSession) {
        const {getFilteredFiles} = useActiveWorkspaceIndex(activeSession)
        const {openTab, recent, getActiveTab, setActiveTab} = useActiveTabs(activeSession)
        const expandedFolders = useState<string[]>(StateKey.expandedFolders(activeSession.uuid), () => [])
        const context = appSession.context
        const byPath = new Map(getFilteredFiles(() => true).map(f => [f.relativePath, f.uuid]))
        // Older Windows sessions saved a leading backslash and native separators.
        const uuids = (paths: string[]) => paths.map(p => byPath.get(workspaceRelativePath(activeSession.rootPath!, p))).filter((u): u is string => !!u)

        expandedFolders.value = uuids(context.openedFolderPaths)
        const layouts = useActiveLayouts(activeSession)
        layouts.shownPanelViews.value = context.shownPanelViews ?? []
        layouts.leftPanelCollapsed.value = context.leftPanelCollapsed ?? false
        layouts.rightPanelCollapsed.value = context.rightPanelCollapsed ?? true
        layouts.bottomPanelCollapsed.value = context.bottomPanelCollapsed ?? false

        // Keep missing entries until after resolving positions so a removed file can't shift history.
        const strip: {id?: string, kind?: string}[] = context.openedFilePaths.map(path => ({
            id: byPath.get(workspaceRelativePath(activeSession.rootPath!, path)),
        }))
        for (const {kind, id, index} of context.openedTabs) {
            const def = tabKinds.get(kind)
            strip.splice(index ?? strip.length, 0, def && (def.exists?.(id) ?? true) ? {kind, id} : {})
        }
        let lastOpened
        for (const {kind, id} of strip) if (id) lastOpened = openTab(id, kind)
        if (!lastOpened) return $navi.toWorkspaceEmptyTab(activeSession.uuid)
        recent.value = (context.recentTabIndices ?? []).flatMap(i => strip[i]?.id ?? [])
        const focused = getActiveTab(context.lastFocusedTab?.id ?? uuids(context.lastFocusedFilePath ? [context.lastFocusedFilePath] : [])[0]) ?? lastOpened
        // Opening made the last tab active; a reload (a plugin's switch-off) is on the focused tab's route already, so
        // navigating there changes nothing: mark it active here.
        if (focused) setActiveTab(focused.fileUuid)
        await $navi.toWorkspaceTab(activeSession.uuid, focused)
    }

    return {
        redirectAppSessionWindowToEditSpace,
        recoverWorkspaceTabs,
    }
}
