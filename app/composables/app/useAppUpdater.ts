import {vertexInvoke} from '~/utils/vertexInvoke'
import {check} from '@tauri-apps/plugin-updater'
import {relaunch} from '@tauri-apps/plugin-process'
import {ask} from '@tauri-apps/plugin-dialog'
import {useAppSettings} from '~/composables/app/useAppSettings'
import useQuickToasts from '~/composables/utility/useQuickToasts'

export interface UpdateChannel {
    name: string
    access: 'public' | 'restricted'
}

/** The channel token lives in the OS credential store; these Rust commands (src-tauri/src/updater.rs) own it. */
export const updaterClient = {
    getToken: () => vertexInvoke<string | null>('update_token_get'),
    /** Empty string removes the token. */
    setToken: (token: string) => vertexInvoke('update_token_set', {token}),
    /** Public channels plus the restricted ones the saved token grants. */
    listChannels: () => vertexInvoke<UpdateChannel[]>('update_channels'),
}

/**
 * Check-for-updates flow against the backend in `plugins.updater` (tauri.conf.json).
 * The selected channel and the saved token are sent as the headers our site is set up with (`tauriUpdater.headers` in
 * CTRL-Neo-Studios/prism). It ignores any others, and then says there's no update. Download + install is the plugin's job; `relaunch()` restarts on
 * macOS/Linux (Windows exits via its installer).
 */
export function useAppUpdater() {
    const $settings = useAppSettings()
    const $qt = useQuickToasts()
    const {t} = useI18n()
    const isChecking = ref(false)

    async function headers(): Promise<Record<string, string>> {
        const channel = $settings.config.value?.updateChannel || 'stable'
        const token = await updaterClient.getToken()
        return {'x-neo-channel': channel, ...(token ? {'x-neo-token': token} : {})}
    }

    async function checkForUpdates() {
        if (isChecking.value) return
        isChecking.value = true
        try {
            await $settings.load()
            const update = await check({headers: await headers()})
            if (!update) {
                $qt.info(t('app.updates.upToDate.title'), t('app.updates.upToDate.description'))
                return
            }
            const prompt = t('app.updates.available.prompt', {version: update.version})
                + (update.body ? `\n\n${update.body}` : '')
            const install = await ask(prompt, {
                title: t('app.updates.available.title'),
                kind: 'info',
                okLabel: t('app.updates.install'),
                cancelLabel: t('app.updates.later'),
            })
            if (!install) {
                await update.close()
                return
            }
            await update.downloadAndInstall()
            await relaunch()
        } catch (error) {
            $qt.error(t('app.updates.error'), error instanceof Error ? error.message : String(error))
        } finally {
            isChecking.value = false
        }
    }

    return {checkForUpdates, isChecking}
}
