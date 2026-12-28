import {pluginWindowFromLabel, StateKey} from "#shared/constants/app";
import type {AppSession} from "#shared/types/app/sessions";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {useAppTheme} from "~/composables/app/useAppTheme";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {resolveLocale} from "#shared/utils/locale";
import {startPlugins} from "~/utils/plugins/runtime";

/**
 * Runs once per window. Only wires services: every window mirrors the Rust-owned sessions/settings via
 * change events; the main window additionally recovers saved sessions. Anything that needs component
 * context (menus, toasts, the OS open queue) starts in app.vue.
 */
export default defineNuxtPlugin({
    name: 'initialize',
    async setup(nuxtApp) {
        const $asesh = useAppSessions()
        const $win = useAppWebviewWindows()
        const $settings = useAppSettings()
        const $theme = useAppTheme()
        const $scope = useSettingsScope()

        const cfg = await $settings.load()
        $theme.apply()
        // Window lifetime == listener lifetime; Tauri drops webview listeners when the window is destroyed.
        await $settings.listen()
        let sessionsLoaded = false
        // A plugin's own window knows no sessions (the kernel grants it none): the global settings draw it.
        if (!pluginWindowFromLabel($win.getCurrentAppWindow().label)) {
            await $asesh.listen()
            let session
            try {
                session = await $asesh.initializeCurrentAppSession()
                sessionsLoaded = true
            } catch (error) {
                console.error('[initialize] sessions unavailable:', error)
            }
            // A workspace window uses its workspace's overrides; a broken `.vertex/settings.json` leaves the global ones.
            if (session?.sessionType === 'workspace' && session.rootFileOrFolderAbsolutePath) {
                await $scope.open(session.rootFileOrFolderAbsolutePath).catch(e => console.error('[initialize] workspace settings:', e))
            }
        }

        // Re-apply the theme whenever it changes: any window saving it, the workspace's overrides, trusting it.
        watch([$theme.theme, $theme.customCss], () => $theme.apply(), {deep: true, immediate: true})

        // UI language: setting (or OS language when `system`), applied in every window and on every change.
        const i18n = nuxtApp.$i18n
        const applyLocale = async () => {
            const codes = i18n.locales.value.map(l => (typeof l === 'string' ? l : l.code))
            const locale = resolveLocale($settings.config.value?.language ?? 'system', codes, navigator.languages)
            // setLocale lazy-loads the messages; await it so the first render/menu already uses them.
            if (i18n.locale.value !== locale) await i18n.setLocale(locale as typeof i18n.locale.value)
            document.documentElement.lang = locale
        }
        await applyLocale()
        watch(() => $settings.config.value?.language, applyLocale)

        // After the settings, their scope and the language: the first activation sees the right on/off and strings.
        await startPlugins((key, params) => i18n.t(key, params ?? {}))

        if (!$win.isCurrentAppWindowMain()) return

        if (sessionsLoaded && cfg && $settings.isLoaded.value) {
            useState<AppSession[]>(StateKey.recoveryMissing).value = await $asesh.recoverSavedAppSessions(cfg.recoverSessions)
        }
    }
})
