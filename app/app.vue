<script setup lang="ts">
import colors from 'tailwindcss/colors'
import {listen} from "@tauri-apps/api/event";
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
import {relaunch} from "@tauri-apps/plugin-process";
import {useAppWindowMenu, useCommands, useShortcuts} from "~/composables/app/useAppWindowMenu";
import {useThemeRecovery} from "~/composables/app/useThemeRecovery";
import {useAppOpener} from "~/composables/app/useAppOpener";
import {useAppFileStartHandler} from "~/composables/app/useAppFileStartHandler";
import {useAppSessionActions} from "~/composables/app/useAppSessionActions";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {useAppUpdater} from "~/composables/app/useAppUpdater";
import {useThemePreset} from "~/composables/app/useAppTheme";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {DESKTOP_ACTIONS, pluginWindowFromLabel, Routes, WindowLabel} from "#shared/constants/app";
import {stateClient} from "~/utils/stateClient";
import {commandHandlers, onMac, registeredCommands, shortcuts} from "~/utils/commands";
import {useOverlayFocus} from "~/composables/app/useOverlayFocus";

const overlayProps = useOverlayFocus()
const colorMode = useColorMode()
const appConfig = useAppConfig()
const $menu = useAppWindowMenu()
const $recovery = useThemeRecovery()
const $opener = useAppOpener()
const $act = useAppSessionActions()
const $settings = useAppSettings()
const $updater = useAppUpdater()
const $route = useRoute()
const $fileStart = useAppFileStartHandler()
const REPO = 'https://github.com/CTRL-Neo-Studios/vertex'
const notInUtilityPage = () => ![Routes.settings, Routes.loading, Routes.about].some(p => $route.path.startsWith(p))

// Commands available in every window. Session layouts register more (save, new folder, tabs…).
useCommands({
    // From a workspace window, Settings opens on that workspace's scope.
    'app.settings': {run: () => $settings.createOrFocusSettingsWindow(useSettingsScope().root.value), enabled: () => !$route.path.startsWith(Routes.settings)},
    'app.about': {run: () => $settings.createOrFocusAboutWindow()},
    'app.checkUpdates': {run: () => $updater.checkForUpdates()},
    'app.quit': {run: () => stateClient.quit()},
    'file.openFile': {run: () => $act.openSinglespaceAction(), enabled: notInUtilityPage},
    'file.openFolder': {run: () => $act.openWorkspaceAction(), enabled: notInUtilityPage},
    'file.newWorkspace': {run: () => $act.newWorkspaceAction(), enabled: notInUtilityPage},
    'file.newFile': {run: () => $act.createNewFileForSinglespace(), enabled: notInUtilityPage},
    'view.reload': {run: async () => { if (await stateClient.prepareReload()) await relaunch() }},
    'view.toggleFullscreen': {run: async () => {
        const w = getCurrentWebviewWindow()
        await w.setFullscreen(!(await w.isFullscreen()))
    }},
    'view.stockTheme': {run: () => $recovery.set(true)},
    'view.closeWindow': {run: () => getCurrentWebviewWindow().close()},
    'help.docs': {run: () => $opener.openUrlInBrowser(`${REPO}/wiki`)},
    'help.reportIssue': {run: () => $opener.openUrlInBrowser(`${REPO}/issues`)},
    'help.repo': {run: () => $opener.openUrlInBrowser(REPO)},
})

// macOS has one app menu for all windows, so the focused window re-applies its own; route and
// command changes re-evaluate which items are enabled. A plugin's own window has no commands of Vertex's to give it, nor
// has the palette over other apps.
const {label} = getCurrentWebviewWindow()
const mac = onMac()
const withoutMenu = label === WindowLabel.desktop || !!pluginWindowFromLabel(label)
// The kernel's `bare` windows have no frame on any system.
const framed = !mac && label !== WindowLabel.desktop && new URLSearchParams(location.search).get('bare') !== '1'
useShortcuts()
let unlistenFocus: (() => void) | undefined
let unlistenOpen: (() => void) | undefined
let unlistenDesktop: (() => void) | undefined
// A change every window hears of (language, shortcuts) mustn't leave the menu of one behind: that one's ⌘W would close its tab.
let away = false
const rebuildMenu = useDebounceFn(() => (!mac || withoutMenu || away ? undefined : $menu.setMenu()), 50)
onMounted(async () => {
    if (withoutMenu) return
    if (mac) {
        await $menu.setMenu()
        unlistenFocus = await getCurrentWebviewWindow().onFocusChanged(({payload: focused}) => {
            away = !focused
            if (focused) rebuildMenu()
        })
    }
    // `DESKTOP_RUN_COMMAND` in the kernel's `windows.rs`, or the query when this window opened for it.
    if (label === WindowLabel.main) {
        const run = (id: string) => { if (DESKTOP_ACTIONS.includes(id)) void commandHandlers.value[id]?.run() }
        unlistenDesktop = await listen<string>('vertex://desktop-command', ({payload}) => run(payload))
        run(String($route.query.run))
    }
    unlistenOpen = await $fileStart.initializeOnMain()
})
onBeforeUnmount(() => {
    unlistenFocus?.()
    unlistenOpen?.()
    unlistenDesktop?.()
})
const {locale} = useI18n()
watch([() => $route.path, $menu.handlers, () => [...registeredCommands.keys()], shortcuts, locale], () => rebuildMenu())

const preset = useThemePreset()
const color = computed(() => {
    const dark = colorMode.value === 'dark'
    return preset.value.palette?.[dark ? 'dark' : 'light']?.surface
        ?? (dark ? (colors as unknown as Record<string, Record<number, string>>)[appConfig.ui.colors.neutral]?.[900] ?? 'white' : 'white')
})
useHead({
    meta: [
        // { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'viewport', content: 'width=1920, initial-scale=1' },
        { key: 'theme-color', name: 'theme-color', content: color }
    ],
    htmlAttrs: {
        lang: 'en'
    }
})

// A key an input method uses is its alone: the Enter that keeps what's composed sends nothing, and the Escape that drops
// it closes nothing. WebKit says so only by its code. The note's editor looks after its own.
useEventListener(window, 'keydown', event => {
    if ((event.isComposing || event.keyCode === 229) && (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) event.stopImmediatePropagation()
}, {capture: true})

// An OS file dropped where nothing takes it would make the webview open the file in place of the app. Whatever takes
// files (the Files tree) handles `dragover` first and cancels it; anywhere else gets the "not allowed" cursor, and
// the drop is stopped.
const osFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
useEventListener(window, 'dragover', (event: DragEvent) => {
    if (event.defaultPrevented || !osFiles(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'none'
})
useEventListener(window, 'drop', (event: DragEvent) => {
    if (osFiles(event)) event.preventDefault()
})

</script>

<template>
    <UTheme :props="overlayProps">
        <UApp>
            <NuxtLayout>
                <NuxtPage/>
            </NuxtLayout>
            <WindowFrame v-if="framed" :menu="!withoutMenu"/>
            <IconTooltip/>
        </UApp>
    </UTheme>
</template>
