import colors from 'tailwindcss/colors'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {defaultAppThemeConfig} from "#shared/utils/defaults/themes";
import {useThemeRecovery} from './useThemeRecovery'
import {stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {portableCss} from '#shared/utils/themePackage'
import {resolveAppearance, stockDesign, type Design} from '#shared/utils/appearance'
import {useAppSettings} from './useAppSettings'
import {themeStyle} from '~/utils/themeStyle'
import {fadeOver} from '#shared/plugin/motion'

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
    {name: 'IBM Plex Sans', monospace: false},
    {name: 'IBM Plex Serif', monospace: false},
    {name: 'Geist Mono', monospace: true},
    {name: 'IBM Plex Mono', monospace: true},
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
    const {config} = useAppSettings()
    /** What's saved, as it is by day or by night. */
    const resolve = (dark: boolean) => config.value && resolveAppearance(config.value,
        scope.root.value ? scope.local.value : undefined, scope.trusted.value, dark)
    const saved = computed(() => resolve(colorMode.value === 'dark'))
    const parsed = computed<Design & {error?: string}>(() => active.value ? stockDesign : saved.value ?? stockDesign)
    const portable = computed(() => {
        try {
            return saved.value?.portableStyles?.map(rule => portableCss(rule.css)).join('\n') ?? ''
        } catch {
            // A damaged local copy cannot become unrestricted CSS or block recovery.
            return ''
        }
    })

    /** What of it is drawn, and which of that is colour. */
    const look = computed(() => {
        const {theme: t, preset} = parsed.value
        const primary = PRIMARY_COLORS.includes(t.primaryColor) ? t.primaryColor : defaults.primaryColor
        const neutral = NEUTRAL_COLORS.includes(t.neutralColor) ? t.neutralColor : defaults.neutralColor
        const mode = preset.palette?.mode ?? t.colorMode
        return {
            preset, primary, neutral, mode, colors: JSON.stringify([primary, neutral, mode, preset.palette]),
            style: themeStyle(t, preset),
            portable: active.value ? '' : portable.value,
            custom: active.value || saved.value?.options.stylesOff ? '' : saved.value?.personalCss ?? '',
        }
    })
    function draw({preset, primary, neutral, mode, style, portable, custom}: typeof look.value) {
        appConfig.ui.colors.primary = primary
        appConfig.ui.colors.neutral = neutral
        colorMode.preference = mode
        document.documentElement.dataset.vertexTheme = String(preset.version)
        sheet('vertex-preset', style)
        sheet('vertex-portable-css', portable)
        sheet('vertex-custom-css', custom)
        applied.value = preset
    }

    /** Draws the theme now and whenever it changes; the window fades over to other colours, unless they follow the pointer. */
    function follow() {
        let last = 0
        watch(look, (now, was) => {
            const at = performance.now(), changed = !!was && now.colors !== was.colors
            if (changed && at - last > 400) fadeOver(() => draw(look.value))
            else draw(now)
            if (changed) last = at
        }, {immediate: true, flush: 'sync'})
    }

    return {parsed, resolve, follow}
}
