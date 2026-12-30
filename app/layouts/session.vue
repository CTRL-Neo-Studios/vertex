<script setup lang="ts">
import {useActiveSessions} from "~/composables/active/useActiveSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useSessionContext} from "~/composables/active/useSessionContext";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useThemePreset} from "~/composables/app/useAppTheme";
import {stockLayout} from "#shared/utils/themeLayout";
import {useAppSessionRecovery} from "~/composables/app/useAppSessionRecovery";
import {useAppSessionPersistence} from "~/composables/app/useAppSessionPersistence";
import {useSessionCommands} from "~/composables/app/useSessionCommands";
import {SESSION_PANELS, usePanels} from "~/composables/active/usePanels";
import {PANEL_DRAG, usePanelDrag} from "~/composables/utility/usePanelDrag";
import {usePanelMotion} from "~/composables/utility/usePanelMotion";
import SessionOpening from "~/components/SessionOpening.vue";
import SidebarCollapserButton from "~/components/SidebarCollapserButton.vue";
import {platform} from "@tauri-apps/plugin-os";
import DashboardSidePanel from "~/components/LayoutComponents/DashboardSidePanel.vue";
import DashboardCenterPanel from "~/components/LayoutComponents/DashboardCenterPanel.vue";
import PanelStrip from "~/components/LayoutComponents/PanelStrip.vue";
import TabSwitcher from "~/components/TabSwitcher.vue";
import {Routes} from "#shared/constants/app";
import {pluginSession, pluginSessions} from "~/utils/plugins/runtime";
import {SESSION_SAVES} from "~/utils/sessionSaves";
import {overlays} from "~/utils/views";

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
useSessionCommands(activeSesh, saves)
const panels = usePanels(activeSesh)
provide(SESSION_PANELS, panels)
const mac = platform() === 'macos'
const strip = computed(() => panels.style.value === 'strip')
const left = computed(() => panels.areas.value.left)
const right = computed(() => panels.areas.value.right)
const preset = useThemePreset()
// Leave at least 192px per pane, 160px for the rail and 240px for the desk. Don't change saved widths.
const railFits = useMediaQuery(() => {
    const sides = Number(left.value.open) + Number(right.value.open)
    return `(min-width: calc(${400 + 192 * sides}px + ${strip.value ? '5.5rem' : '0px'})) and (min-height: 240px)`
})
const layout = computed(() => {
    const requested = preset.value.layout ?? stockLayout
    return !isWorkspace || (requested.navigation.kind === 'rail' && !railFits.value) ? stockLayout : requested
})
const rail = computed(() => layout.value.navigation.kind === 'rail' ? layout.value.navigation : undefined)
const dockWorkspace = computed(() => left.value.open && layout.value.navigation.kind === 'row' && layout.value.navigation.items[0] === 'workspace')
const {present, settle, startResize} = usePanelMotion(panels.areas, () => rail.value?.width)
watch(layout, async () => {
    const control = document.activeElement?.closest<HTMLElement>('[data-part=workspace-switcher], [data-part=tabs-menu]')
    if (!control) return
    await nextTick()
    if (document.activeElement === document.body) {
        document.querySelector<HTMLElement>(`[data-part="${control.dataset.part}"]`)?.focus({preventScroll: true})
    }
})
const context = activeSesh && useSessionContext(activeSesh, panels)
// One drag state for the window's panel buttons, so a view can go from one side's list to the other's.
provide(PANEL_DRAG, usePanelDrag(panels.move))
// Plugins' overlays (the command palette), drawn once the session is handed to plugins.
const shownOverlays = computed(() => [...overlays.items.values()].filter(def => !def.when || def.when(panels.context.value)))

const ready = ref(false)
const failure = ref('')
let unregisterClose: (() => void) | undefined
let disposed = false

onMounted(async () => {
    // A webview reload drops in-memory sessions; /loading rebuilds this window from its persisted AppSession.
    if (!activeSesh?.rootPath || !context) return navigateTo(Routes.loading)
    try {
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
        // Closing a failed or partial restore must never persist its empty tab list.
        unregisterClose = await $persistence?.registerCloseHandlers()
        if (disposed) return unregisterClose?.()
    } catch (error) {
        failure.value = String(error)
        return
    }
    ready.value = true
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
    <SessionOpening v-if="!ready" :failure/>
    <UDashboardGroup
        v-else
        data-part="workspace"
        :data-mac="mac"
        :data-strip="strip"
        :data-left="left.open"
        :data-right="right.open"
        :data-bottom="present.bottom ? panels.areas.value.bottom.open : undefined"
        :data-rail="rail?.side"
        :style="rail ? {'--rail-width': `${rail.width}px`} : undefined"
        unit="rem"
        storage="local"
    >
        <!-- The controls don't move with their panels. A second press reverses the same edge. -->
        <template v-if="!strip">
            <SidebarCollapserButton v-if="left.panes.length" side="left"/>
            <SidebarCollapserButton v-if="right.panes.length" side="right"/>
        </template>
        <PanelStrip v-if="strip" side="left"/>
        <DashboardSidePanel v-if="present.left" side="left" :dock-workspace @resize-start="startResize('left')"/>
        <template v-if="pluginSession()">
            <PluginMount v-for="def in shownOverlays" :key="def.id" :ui="def" :props="{session: pluginSession()}"/>
        </template>
        <TabSwitcher v-if="isWorkspace && activeSesh" :session="activeSesh"/>
        <DashboardCenterPanel :layout :dock-workspace :bottom-present="present.bottom" @resize-start="settle">
            <slot/>
        </DashboardCenterPanel>
        <DashboardSidePanel v-if="present.right" side="right" @resize-start="startResize('right')"/>
        <PanelStrip v-if="strip" side="right"/>
        <TabDock v-if="isWorkspace"/>
    </UDashboardGroup>
</template>

<style>
:root {
    --ui-header-height: 3rem;
}
</style>
