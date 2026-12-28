<script setup lang="ts">
import {useActiveSessions} from "~/composables/active/useActiveSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useSessionContext} from "~/composables/active/useSessionContext";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useAppSessionRecovery} from "~/composables/app/useAppSessionRecovery";
import {useAppSessionPersistence} from "~/composables/app/useAppSessionPersistence";
import {useSessionCommands} from "~/composables/app/useSessionCommands";
import {usePanels} from "~/composables/active/usePanels";
import {PANEL_DRAG, usePanelDrag} from "~/composables/utility/usePanelDrag";
import DashboardSidePanel from "~/components/LayoutComponents/DashboardSidePanel.vue";
import DashboardCenterPanel from "~/components/LayoutComponents/DashboardCenterPanel.vue";
import PanelStrip from "~/components/LayoutComponents/PanelStrip.vue";
import TabSwitcher from "~/components/TabSwitcher.vue";
import {Routes} from "#shared/constants/app";
import {pluginSession, pluginSessions} from "~/utils/plugins/runtime";
import {SESSION_SAVES} from "~/utils/sessionSaves";
import {overlays} from "~/utils/contributions";

/**
 * Frame for a session window (workspace or singlespace): builds the index, restores tabs, starts persistence,
 * registers session commands, hands the session to plugins (`onSession`), and tears everything down on unmount.
 */
const $route = useRoute()
const $sessionId = computed(() => $route.params.sessionId as string)
await until($sessionId).toMatch(v => v != undefined)

const $sesh = useActiveSessions()
const activeSesh = $sesh.getSession($sessionId)
const isWorkspace = !!activeSesh?.workspaceSession
const $asesh = useAppSessions()
const index = useActiveWorkspaceIndex(activeSesh)
const $tabs = useActiveTabs(activeSesh)
const {recoverWorkspaceTabs} = useAppSessionRecovery()
const $persistence = activeSesh ? useAppSessionPersistence(activeSesh) : undefined
const {saves} = index
provide(SESSION_SAVES, saves)
useSessionCommands(activeSesh, saves.save)
const panels = usePanels(activeSesh)
const context = activeSesh && useSessionContext(activeSesh, panels)
// One drag state for the window's panel buttons, so a view can go from one side's list to the other's.
provide(PANEL_DRAG, usePanelDrag(panels.move))
// Plugins' overlays (the command palette), drawn once the session is handed to plugins.
const shownOverlays = computed(() => [...overlays.items.values()].filter(def => !def.when || def.when(panels.context.value)))

let unregisterClose: (() => void) | undefined
let disposed = false

onMounted(async () => {
    // A webview reload drops in-memory sessions; /loading rebuilds this window from its persisted AppSession.
    if (!activeSesh?.rootPath || !context) return navigateTo(Routes.loading)
    unregisterClose = await $persistence?.registerCloseHandlers()
    if (disposed) return unregisterClose?.()
    if (isWorkspace) {
        await index.buildIndex(activeSesh.rootPath)
        if (disposed) return index.clearIndex()
        const appSesh = $asesh.getCurrentAppSession()
        if (appSesh) await recoverWorkspaceTabs(activeSesh, appSesh)
        if (disposed) return
    }
    // Singlespace: the navigator already opened the file's tab before routing here.
    await index.startWatcher(activeSesh.rootPath)
    if (disposed) return index.stopWatcher()
    // Track changes only after restore, so the restored state is never overwritten by an empty one.
    $persistence?.start()
    // Plugins' `onSession` callbacks: the index is built and the tabs are back.
    await pluginSessions.start(context, () => saves.flush(async () =>
        !disposed && await $persistence!.flush() && !disposed && $tabs.tabs.value.every(tab => tab.changesSaved)
    ))
})

onBeforeUnmount(async () => {
    disposed = true
    unregisterClose?.()
    // The route already points elsewhere during async cleanup. Don't block reopening the same path.
    if (activeSesh) $sesh.removeSession(activeSesh.uuid)
    await pluginSessions.end()
    $tabs.clearTabs()
    await index.stopWatcher()
    index.clearIndex()
})
</script>

<template>
    <UDashboardGroup class="w-full h-full transition-colors duration-200" unit="rem">
        <PanelStrip v-if="panels.style.value === 'strip'" side="left"/>
        <DashboardSidePanel side="left"/>
        <template v-if="pluginSession()">
            <PluginMount v-for="def in shownOverlays" :key="def.id" :ui="def" :props="{session: pluginSession()}"/>
        </template>
        <TabSwitcher v-if="isWorkspace && activeSesh" :session="activeSesh"/>
        <DashboardCenterPanel>
            <slot/>
        </DashboardCenterPanel>
        <DashboardSidePanel side="right"/>
        <PanelStrip v-if="panels.style.value === 'strip'" side="right"/>
    </UDashboardGroup>
</template>

<style>
@reference "~/assets/css/main.css";
:root {
    --ui-header-height: 3rem;
}
</style>
