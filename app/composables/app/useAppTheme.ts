import colors from 'tailwindcss/colors'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {defaultAppThemeConfig} from "#shared/utils/defaults/themes";
import type {AppThemeConfig} from "#shared/types/app/settings";
import {useThemeRecovery} from './useThemeRecovery'
import {parsePreset, stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {themeStyle} from '~/utils/themeStyle'

/** Tailwind's gray ramps; only these may be the neutral, and none of them the primary. */
export const NEUTRAL_COLORS = ['slate', 'gray', 'zinc', 'neutral', 'stone', 'taupe', 'mauve', 'mist', 'olive']
const NOT_A_RAMP = ['inherit', 'current', 'transparent', 'black', 'white', ...NEUTRAL_COLORS]
export const PRIMARY_COLORS = Object.keys(colors).filter(name => !NOT_A_RAMP.includes(name))
export const RADIUSES = [0, 0.125, 0.25, 0.375, 0.5, 0.75]

/** Fonts shipped in public/fonts (nuxt.config `fonts.families`); always available, unlike system fonts. */
export const BUNDLED_FONTS: FontFamily[] = [
    {name: 'Geist', monospace: false},
    {name: 'Inter', monospace: false},
    {name: 'Inter Display', monospace: false},
    {name: 'SF Pro', monospace: false},
    {name: 'Geist Mono', monospace: true},
    {name: 'SF Mono', monospace: true},
]

export interface FontFamily {
    name: string
    monospace: boolean
}

// One validated preset per webview. Layout changes never change the identity of the mounted page.
const applied = shallowRef<ThemePreset>(stockPreset)
export function useThemePreset() {
    return computed(() => applied.value)
}

function sheet(id: string, text: string) {
    const style = document.getElementById(id) ?? document.head.appendChild(Object.assign(document.createElement('style'), {id}))
    if (style.textContent !== text) style.textContent = text
}

// One scan per window; the Rust side caches across windows (src-tauri/src/fonts.rs).
let systemFonts: Promise<FontFamily[]> | undefined
export function loadSystemFonts() {
    systemFonts ??= vertexInvoke<FontFamily[]>('system_fonts').catch((error) => {
        console.error('[useAppTheme] could not list system fonts:', error)
        systemFonts = undefined
        return []
    })
    return systemFonts
}

/** Personal controls keep editing the saved values even when the window has bypassed them for recovery. */
export function useAppTheme() {
    const appConfig = useAppConfig()
    const colorMode = useColorMode()
    const scope = useSettingsScope()
    const defaults = defaultAppThemeConfig()
    const {active} = useThemeRecovery()
    const source = computed(() => active.value ? '' : scope.effective.value?.advancedThemeConfig.preset ?? '')
    const parsed = computed(() => parsePreset(source.value))

    const theme = computed(() => scope.effective.value?.themeConfig ?? defaults)
    const customCss = computed(() => scope.effective.value?.advancedThemeConfig.customCss ?? '')
    const paths = (keys: (keyof AppThemeConfig)[]) => keys.map(key => `themeConfig.${key}` as const)

    function apply() {
        const t = active.value ? defaults : theme.value
        const {preset} = parsed.value
        appConfig.ui.colors.primary = PRIMARY_COLORS.includes(t.primaryColor) ? t.primaryColor : defaults.primaryColor
        appConfig.ui.colors.neutral = NEUTRAL_COLORS.includes(t.neutralColor) ? t.neutralColor : defaults.neutralColor
        colorMode.preference = preset.palette?.mode ?? t.colorMode
        document.documentElement.dataset.vertexTheme = String(preset.version)
        sheet('vertex-preset', themeStyle(t, preset))
        sheet('vertex-custom-css', active.value ? '' : customCss.value)
        applied.value = preset
    }

    /** Saving broadcasts the settings; the init plugin's watcher re-applies them in every window, this one included. */
    async function update(patch: Partial<AppThemeConfig>) {
        await scope.set(Object.fromEntries(Object.entries(patch).map(([key, value]) => [`themeConfig.${key}`, value])))
    }

    /** Whether any of `keys` differs (User: from the stock theme; workspace: from the global one). */
    const isDirty = (keys: (keyof AppThemeConfig)[]) => scope.isDirty(paths(keys))

    const reset = (keys: (keyof AppThemeConfig)[] = Object.keys(defaults) as (keyof AppThemeConfig)[]) => scope.reset(paths(keys))

    return {theme, customCss, parsed, defaults, apply, update, isDirty, reset}
}
