import {emitTo, once} from "@tauri-apps/api/event";
import {defaultAppSettings} from "#shared/utils/defaults/apps";
import type {AppSettings} from "#shared/types/app/settings";
import type {DeepPartial} from "#shared/types/types";
import {StateKey, WindowLabel} from "#shared/constants/app";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import {stateClient} from "~/utils/stateClient";

/** Sent to an open Settings window with the scope (workspace root, or `null` for User) to switch to. */
export const SETTINGS_SCOPE_EVENT = 'vertex://settings-scope'
/** Sent to an open Settings window with the page (path) to show. */
export const SETTINGS_ROUTE_EVENT = 'vertex://settings-route'
/** Sent by a new Settings window once it listens for both. */
export const SETTINGS_READY_EVENT = 'vertex://settings-ready'

/**
 * Per-window mirror of app settings. Rust (src-tauri/src/state.rs) is the only writer of settings.json
 * and broadcasts every change, so all windows converge on the latest saved value without re-reading disk.
 */
export function useAppSettings() {
    const config = useState<AppSettings | null>(StateKey.settings, () => null)
    const isLoaded = useState<boolean>(StateKey.settingsLoaded, () => false)
    const beforeDraft = useState<AppSettings | null>('settings.beforeDraft', () => null)
    const $win = useAppWebviewWindows()

    async function load() {
        if (isLoaded.value) return unref(config)
        try {
            const stored = await stateClient.getSettings()
            config.value = defaultAppSettings(stored ?? undefined)
            isLoaded.value = true
            // Create a device id on first launch. Existing files migrate only on the user's next save.
            if (!stored) await stateClient.setSettings(config.value).catch(error => console.error("[useAppSettings] initial save failed:", error))
        } catch (error) {
            console.error("[useAppSettings] failed to load settings:", error)
            // For drawing the window only. A later load or an authoritative broadcast can recover.
            config.value ??= defaultAppSettings()
        }
        return unref(config)
    }

    /**
     * Subscribe once per window (called from the init plugin). Broadcasts equal to the local value are this
     * window's own save echoing back; ignoring them keeps deep `watch(config…, save)` from looping.
     */
    function listen() {
        return stateClient.onSettingsChanged(s => {
            const next = defaultAppSettings(s)
            if (JSON.stringify(next) !== JSON.stringify(config.value)) config.value = next
            beforeDraft.value = null
            isLoaded.value = true
        })
    }

    /** Update in memory only; call `save()` to persist and broadcast. */
    function set(data: DeepPartial<AppSettings>) {
        if (!isLoaded.value || !config.value) return
        beforeDraft.value ??= config.value
        config.value = defaultAppSettings({...config.value, ...data})
    }

    /** Persists and broadcasts; `false` when Rust refused it, the window's copy then back as it was. */
    async function save(data?: DeepPartial<AppSettings>): Promise<boolean> {
        if (!isLoaded.value || !config.value) {
            // Retry the read, never the edit: it can contain an entire snapshot of fallback defaults.
            if (config.value) await load()
            return false
        }
        const before = config.value
        const next = data ? defaultAppSettings({...before, ...data}) : before
        try {
            await stateClient.setSettings(next)
            if (config.value === before) {
                config.value = next
                beforeDraft.value = null
            }
            return true
        } catch (error) {
            console.error("[useAppSettings] failed to save settings:", error)
            if (config.value === before && beforeDraft.value) {
                config.value = beforeDraft.value
                beforeDraft.value = null
            }
            return false
        }
    }

    /**
     * `scope`: a workspace root to open on (`null` = User); `path`: the Settings page to show (default: its first). An
     * open Settings window switches to both.
     */
    async function createOrFocusSettingsWindow(scope: string | null = null, path?: string) {
        if (await $win.getAppWindowWithLabel(WindowLabel.settings)) {
            await $win.showWindowWithLabel(WindowLabel.settings)
            await emitTo(WindowLabel.settings, SETTINGS_SCOPE_EVENT, scope)
            if (path) await emitTo(WindowLabel.settings, SETTINGS_ROUTE_EVENT, path)
            return
        }
        // The kernel opens pages only: a place on one (`?find=…`) is sent once the window listens.
        const [page, place] = path?.split('?') ?? []
        if (place) await once(SETTINGS_READY_EVENT, () => void emitTo(WindowLabel.settings, SETTINGS_ROUTE_EVENT, path))
        await $win.openAppWindow({kind: 'settings', path: page, scope})
    }

    async function createOrFocusAboutWindow() {
        if (await $win.getAppWindowWithLabel(WindowLabel.about)) {
            await $win.showWindowWithLabel(WindowLabel.about)
            return
        }
        await $win.openAppWindow({kind: 'about'})
    }

    return {
        config,
        isLoaded,
        load,
        listen,
        set,
        save,
        createOrFocusSettingsWindow,
        createOrFocusAboutWindow,
    }
}
