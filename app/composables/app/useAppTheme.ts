import colors from 'tailwindcss/colors'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {defaultAppThemeConfig} from "#shared/utils/defaults/themes";
import {useThemeRecovery} from './useThemeRecovery'
import {stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {portableCss, type ThemePackage} from '#shared/utils/themePackage'
import {resolveAppearance, stockDesign, type Design} from '#shared/utils/appearance'
import {useAppSettings} from './useAppSettings'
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
// A webview-local draft, never part of persisted settings or a cross-window event.
export const themePreview = shallowRef<(Design & {stylesOff: boolean, portableStyles?: ThemePackage['snippets']}) | null>(null)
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
    const {config} = useAppSettings()
    const saved = computed(() => config.value && resolveAppearance(config.value,
        scope.root.value ? scope.local.value : undefined, scope.trusted.value))
    const parsed = computed<Design & {error?: string}>(() => active.value ? stockDesign : saved.value ?? stockDesign)
    let previewing = false
    const portable = computed(() => {
        const rules = themePreview.value ? themePreview.value.portableStyles : saved.value?.portableStyles
        try {
            return rules?.map(rule => portableCss(rule.css)).join('\n') ?? ''
        } catch {
            // A damaged local copy cannot become unrestricted CSS or block recovery.
            return ''
        }
    })

    function apply() {
        const preview = !active.value && themePreview.value
        const {theme: t, preset} = preview || parsed.value
        appConfig.ui.colors.primary = PRIMARY_COLORS.includes(t.primaryColor) ? t.primaryColor : defaults.primaryColor
        appConfig.ui.colors.neutral = NEUTRAL_COLORS.includes(t.neutralColor) ? t.neutralColor : defaults.neutralColor
        const mode = preset.palette?.mode ?? t.colorMode
        if (!preview) colorMode.preference = mode
        // Writing colorMode.preference would also write the preview into shared browser storage.
        if (preview || previewing) {
            const dark = mode === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : mode === 'dark'
            document.documentElement.classList.toggle('dark', dark)
            document.documentElement.classList.toggle('light', !dark)
        }
        previewing = !!preview
        document.documentElement.dataset.vertexTheme = String(preset.version)
        sheet('vertex-preset', themeStyle(t, preset))
        sheet('vertex-portable-css', active.value ? '' : portable.value)
        const stylesOff = active.value || (preview ? preview.stylesOff : saved.value?.options.stylesOff)
        sheet('vertex-custom-css', stylesOff ? '' : saved.value?.personalCss ?? '')
        applied.value = preset
    }

    return {parsed, saved, apply}
}
