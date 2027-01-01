import {pluginWindowFromLabel, WindowLabel} from "#shared/constants/app";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {useAppTheme} from "~/composables/app/useAppTheme";
import {useThemeRecovery} from '~/composables/app/useThemeRecovery'
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {resolveLocale} from "#shared/utils/locale";
import {startPlugins} from "~/utils/plugins/runtime";
import {stateClient} from "~/utils/stateClient";

/**
 * Runs once per window. Only wires services: every window mirrors the Rust-owned sessions/settings via
 * change events. Home restores saved sessions once mounted so it can show progress.
 */
export default defineNuxtPlugin({
    name: 'initialize',
    async setup(nuxtApp) {
        const $asesh = useAppSessions()
        const $win = useAppWebviewWindows()
        const $settings = useAppSettings()
        const $theme = useAppTheme()
        const $scope = useSettingsScope()

        if ($win.isCurrentAppWindowSession()) await stateClient.listenForQuit()
        await Promise.all([$settings.load(), useThemeRecovery().initialize()])
        // Window lifetime == listener lifetime; Tauri drops webview listeners when the window is destroyed.
        await $settings.listen()
        // A plugin's own window and the palette over other apps know no sessions (the kernel grants them none): the
        // global settings draw them.
        const {label} = $win.getCurrentAppWindow()
        if (label !== WindowLabel.desktop && !pluginWindowFromLabel(label)) {
            await $asesh.listen()
            let session
            try {
                session = await $asesh.initializeCurrentAppSession()
            } catch (error) {
                console.error('[initialize] sessions unavailable:', error)
            }
            // A workspace window uses its workspace's overrides; a broken `.vertex/settings.json` leaves the global ones.
            if (session?.sessionType === 'workspace' && session.rootFileOrFolderAbsolutePath) {
                await $scope.open(session.rootFileOrFolderAbsolutePath).catch(e => console.error('[initialize] workspace settings:', e))
            }
        }

        // Re-apply the theme whenever it changes: any window saving it, the workspace's overrides, trusting it.
        $theme.follow()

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
        const toast = useToast()
        watch(() => $theme.parsed.value.error, reason => {
            if (reason) toast.add({color: 'warning', title: i18n.t('app.settings.theme.invalid', {reason})})
        }, {immediate: true})
        watch(() => $settings.config.value?.language, applyLocale)

        // After the settings, their scope and the language: the first activation sees the right on/off and strings.
        await startPlugins((key, params) => i18n.t(key, params ?? {}))

        // These windows start hidden. Don't expose the webview's cached color mode or the
        // user's global theme before workspace overrides and the first page are in place.
        if ($win.isCurrentAppWindowMain() || $win.isCurrentAppWindowSession()) {
            nuxtApp.hook('app:mounted', async () => {
                // With a session open the start window stays back, unless it was asked for (`build_main` in the kernel's `windows.rs`).
                if ($win.isCurrentAppWindowMain() && !location.search && $asesh.appSessions.value.some(s => s.open)) return
                const window = $win.getCurrentAppWindow()
                if (await window.isVisible()) return
                await window.show()
                await window.setFocus()
            })
        }
    }
})
