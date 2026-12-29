import type {AppAdvancedThemeConfig, AppSettings, AppThemeConfig, MixPolicy, ThemePart} from '../types/app/settings'
import type {DeepPartial} from '../types/types'
import type {AppSettingPath} from './settings/scopes'
import {defaultAppAdvancedThemeConfig, defaultAppThemeConfig, themeParts} from './defaults/themes'
import {parsePreset, stockPreset, type ThemePreset} from './themePreset'

export type AppearanceSettings = Pick<AppSettings, 'themeConfig' | 'advancedThemeConfig'>
export type AppearancePatch = Partial<Record<AppSettingPath, unknown>>
export type Design = {preset: ThemePreset, theme: AppThemeConfig}
export type Appearance = Design & {
    pins: ThemePart[]
    inherit: ThemePart[]
    options: AppAdvancedThemeConfig
    css: string
    personalCss: string
    portableStyles?: AppAdvancedThemeConfig['portableStyles']
    error?: string
}
export const personalKeys: Record<ThemePart, (keyof AppThemeConfig)[]> = {
    palette: ['primaryColor', 'neutralColor', 'blackAsPrimary', 'colorMode'], type: ['appFont', 'appMonoFont'],
    editor: ['editorFont', 'editorMonoFont'], surfaces: ['roundedRadius'], layout: [], motion: [],
}
export const stockDesign: Design = {preset: stockPreset, theme: defaultAppThemeConfig()}

/** A part includes its traditional fallbacks and only its own author-defined controls. */
export function replacePart(current: Design, source: Design, part: ThemePart): Design {
    const preset = {...current.preset, [part]: source.preset[part]}, theme = {...current.theme}
    for (const key of personalKeys[part]) Object.assign(theme, {[key]: source.theme[key]})
    const fields = [...(preset.fields ?? []).filter(f => !f.target.startsWith(`${part}.`)),
        ...(source.preset.fields ?? []).filter(f => f.target.startsWith(`${part}.`))]
    if (fields.length) preset.fields = fields
    else delete preset.fields
    return {preset, theme}
}

/** A legacy control edits its actual value, not a hidden fallback under an authored value. */
export function clearPresetFields(preset: ThemePreset, keys: (keyof AppThemeConfig)[]): ThemePreset {
    const result = {...preset}
    if (preset.palette) {
        const palette = {...preset.palette}
        if (keys.includes('colorMode')) delete palette.mode
        for (const mode of ['light', 'dark'] as const) {
            if (!palette[mode]) continue
            const colors = {...palette[mode]}
            if (keys.includes('primaryColor') || keys.includes('blackAsPrimary')) delete colors.accent
            if (keys.includes('neutralColor')) {
                delete colors.surface
                delete colors.ink
            }
            palette[mode] = colors
        }
        result.palette = palette
    }
    if (preset.type) {
        result.type = {...preset.type}
        if (keys.includes('appFont')) delete result.type.font
        if (keys.includes('appMonoFont')) delete result.type.mono
    }
    if (preset.editor) {
        result.editor = {...preset.editor}
        if (keys.includes('editorFont')) delete result.editor.font
        if (keys.includes('editorMonoFont')) delete result.editor.mono
    }
    if (preset.surfaces && keys.includes('roundedRadius')) {
        result.surfaces = {...preset.surfaces}
        delete result.surfaces.radius
    }
    return result
}

function cssOf(options: AppAdvancedThemeConfig) {
    return [options.customCss, ...(options.snippets ?? []).filter(s => s.enabled).map(s => s.css)].filter(Boolean).join('\n')
}

/** Never infer a pin from a normalized default when explicit pin metadata exists. */
export function resolveAppearance(user: AppearanceSettings, local?: DeepPartial<AppearanceSettings>, trusted = false): Appearance {
    const options = local ? defaultAppAdvancedThemeConfig(trusted ? local.advancedThemeConfig : undefined) : user.advancedThemeConfig
    const parsed = parsePreset(options.preset)
    if (!local) {
        const pins = options.pins ?? themeParts.filter(part => personalKeys[part].some(key => user.themeConfig[key] !== stockDesign.theme[key]) ||
            (parsed.preset[part] !== undefined && JSON.stringify(parsed.preset[part]) !== JSON.stringify(stockDesign.preset[part])))
        const personalCss = cssOf(options)
        return {...parsed, theme: user.themeConfig, pins, inherit: [], options, portableStyles: options.portableStyles, personalCss, css: options.stylesOff ? '' : personalCss}
    }
    const parent = resolveAppearance(user)
    const ownKeys = Object.keys(local.themeConfig ?? {}) as (keyof AppThemeConfig)[]
    const inherits = options.preset ? options.inherit ?? [] : themeParts
    const inherited = inherits.filter(part => !personalKeys[part].some(key => ownKeys.includes(key)))
    const theme = ownKeys.length ? defaultAppThemeConfig({...parent.theme, ...local.themeConfig}) : parent.theme
    let preset = options.preset ? parsed.preset : parent.preset
    if (options.preset) {
        for (const part of inherits) preset = replacePart({preset, theme}, parent, part).preset
    }
    if (ownKeys.length) {
        const changed = inherits.flatMap(part => personalKeys[part].filter(key => ownKeys.includes(key)))
        if (changed.length) preset = clearPresetFields(preset, changed)
    }
    const pins = options.pins ?? themeParts.filter(part => inherited.includes(part) ? parent.pins.includes(part) :
        personalKeys[part].some(key => ownKeys.includes(key)) || !!options.preset)
    // A legacy workspace stylesheet replaced the global stylesheet. New snippets layer in user → workspace order.
    const base = parent.css && trusted && typeof local.advancedThemeConfig?.customCss === 'string'
        ? cssOf({...parent.options, customCss: ''}) : parent.css
    const personalCss = [base, cssOf(options)].filter(Boolean).join('\n')
    return {theme, preset, error: parsed.error ?? (!options.preset ? parent.error : undefined), options, pins, inherit: inherited,
        portableStyles: options.preset ? options.portableStyles : parent.portableStyles,
        personalCss, css: options.stylesOff ? '' : personalCss}
}

export function switchSources(current: Appearance, policy: MixPolicy, incoming: string) {
    const choices: Record<string, string> = {}
    for (const part of themeParts) {
        choices[part] = policy === 'choose' || (policy === 'keep' && current.pins.includes(part)) ? 'current' : incoming
    }
    return choices as Record<ThemePart, string>
}

/** Persist only locally chosen parts. Inheritance is a live reference, not a copy of User settings. */
export function appearancePatch(design: Design, pins: ThemePart[], inherit: ThemePart[]): AppearancePatch {
    const preset = {...design.preset}
    const patch: AppearancePatch = {'advancedThemeConfig.pins': pins, 'advancedThemeConfig.inherit': inherit.length ? inherit : null}
    for (const part of themeParts) {
        const shared = inherit.includes(part)
        if (shared) preset[part] = undefined
        for (const key of personalKeys[part]) patch[`themeConfig.${key}`] = shared ? null : design.theme[key]
    }
    if (preset.fields) preset.fields = preset.fields.filter(f => !inherit.some(part => f.target.startsWith(`${part}.`)))
    patch['advancedThemeConfig.preset'] = JSON.stringify(preset)
    return patch
}

// One bounded history slot. Do not copy User data into a workspace or include backups in exported designs.
export function snapshotAppearance(raw: DeepPartial<AppearanceSettings>): AppearancePatch {
    const result: AppearancePatch = {}
    for (const part of themeParts) {
        for (const key of personalKeys[part]) result[`themeConfig.${key}`] = raw.themeConfig?.[key] ?? null
    }
    for (const key of ['preset', 'pins', 'inherit', 'stylesOff', 'snippets', 'customCss', 'policy', 'portableStyles'] as const) {
        result[`advancedThemeConfig.${key}`] = raw.advancedThemeConfig?.[key] ?? null
    }
    return result
}

export function previousAppearance(source?: string) {
    if (!source) return
    try {
        const saved = JSON.parse(source)
        const patch = snapshotAppearance({})
        if (!saved || !Object.keys(patch).every(key => key === 'advancedThemeConfig.portableStyles' || Object.hasOwn(saved, key))) return
        for (const key of Object.keys(patch) as AppSettingPath[]) patch[key] = saved[key] ?? null
        return patch
    } catch {
        return undefined
    }
}
