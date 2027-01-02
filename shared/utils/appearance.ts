import type {AppAdvancedThemeConfig, AppSettings, AppThemeConfig, OwnSetting, ThemePart} from '../types/app/settings'
import type {DeepPartial} from '../types/types'
import type {AppSettingPath} from './settings/scopes'
import {defaultAppAdvancedThemeConfig, defaultAppThemeConfig, themeKeys, themeParts} from './defaults/themes'
import {parsePreset, stockPreset, type ThemePreset} from './themePreset'

export type AppearanceSettings = Pick<AppSettings, 'themeConfig' | 'advancedThemeConfig'>
export type AppearancePatch = Partial<Record<AppSettingPath, unknown>>
export type Design = {preset: ThemePreset, theme: AppThemeConfig}
export type Appearance = Design & {
    own: OwnSetting[]
    /** Day and night have a theme each, and this is one of them. */
    paired: boolean
    /** Its `preset` and `portableStyles` are this side's. */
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

/** What a theme itself says about a setting; `undefined` leaves it to the setting. */
export function authored({palette, type, editor, surfaces, layout}: ThemePreset, key: OwnSetting): unknown {
    switch (key) {
        case 'primaryColor':
        case 'blackAsPrimary': return palette?.light?.accent ?? palette?.dark?.accent
        case 'neutralColor': return palette?.light?.surface ?? palette?.dark?.surface
        case 'colorMode': return palette?.mode
        case 'appFont': return type?.font
        case 'appMonoFont': return type?.mono
        case 'editorFont': return editor?.font
        case 'editorMonoFont': return editor?.mono
        case 'roundedRadius': return surfaces?.radius
        case 'layout': return layout
    }
}

/** A setting under a theme's own value isn't in use, so it isn't on top. Greys wait for a theme without paper of its own. */
function inUse(own: readonly OwnSetting[], preset: ThemePreset) {
    return own.filter(key => key === 'layout' || key === 'neutralColor' || authored(preset, key) === undefined)
}

/** A theme with the changes made by hand on top. Greys never replace a theme's own paper and ink. */
export function wear(theme: ThemePreset, own: readonly OwnSetting[], current: Design): Design {
    const keys = own.filter(key => key !== 'layout')
    const preset = clearPresetFields(theme, keys.filter(key => key !== 'neutralColor'))
    if (own.includes('layout')) preset.layout = current.preset.layout
    return {preset, theme: {...stockDesign.theme, ...Object.fromEntries(keys.map(key => [key, current.theme[key]]))}}
}

function cssOf(options: AppAdvancedThemeConfig) {
    return [options.customCss, ...(options.snippets ?? []).filter(s => s.enabled).map(s => s.css)].filter(Boolean).join('\n')
}

/** The look by day, or by night when `dark`. They only differ when each has a theme of its own. */
export function resolveAppearance(user: AppearanceSettings, local?: DeepPartial<AppearanceSettings>, trusted = false, dark = false): Appearance {
    const saved = local ? defaultAppAdvancedThemeConfig(trusted ? local.advancedThemeConfig : undefined) : user.advancedThemeConfig
    const paired = !!saved.preset && !!saved.night
    const options = paired && dark ? {...saved, portableStyles: undefined, ...saved.night} : saved
    const parsed = parsePreset(options.preset)
    // Which side it is can't be up to the theme that's on because of it.
    if (paired) parsed.preset = clearPresetFields(parsed.preset, ['colorMode'])
    if (!local) {
        const own = inUse(options.own ?? themeKeys.filter(key => user.themeConfig[key] !== stockDesign.theme[key]), parsed.preset)
        const personalCss = cssOf(options)
        return {...parsed, theme: user.themeConfig, own, paired, options, portableStyles: options.portableStyles, personalCss, css: options.stylesOff ? '' : personalCss}
    }
    const parent = resolveAppearance(user, undefined, false, dark)
    const ownKeys = Object.keys(local.themeConfig ?? {}) as (keyof AppThemeConfig)[]
    const inherits = options.preset ? options.inherit ?? [] : themeParts
    const theme = ownKeys.length ? defaultAppThemeConfig({...parent.theme, ...local.themeConfig}) : parent.theme
    let preset = options.preset ? parsed.preset : parent.preset
    if (options.preset) {
        for (const part of inherits) preset = replacePart({preset, theme}, parent, part).preset
    }
    if (ownKeys.length) {
        const changed = inherits.flatMap(part => personalKeys[part].filter(key => ownKeys.includes(key)))
        if (changed.length) preset = clearPresetFields(preset, changed)
    }
    const own = inUse(options.own ?? [...new Set([...parent.own, ...ownKeys])], preset)
    // A legacy workspace stylesheet replaced the global stylesheet. New snippets layer in user → workspace order.
    const base = parent.css && trusted && typeof local.advancedThemeConfig?.customCss === 'string'
        ? cssOf({...parent.options, customCss: ''}) : parent.css
    const personalCss = [base, cssOf(options)].filter(Boolean).join('\n')
    return {theme, preset, error: parsed.error ?? (!options.preset ? parent.error : undefined), options, own, paired: options.preset ? paired : parent.paired,
        portableStyles: options.preset ? options.portableStyles : parent.portableStyles,
        personalCss, css: options.stylesOff ? '' : personalCss}
}

/** What putting a design on writes, by day only when there's one for the `night`. In a workspace, a setting it doesn't change itself keeps following User's. */
export function designPatch({preset, theme}: Design, own: readonly OwnSetting[], workspace?: {local: Partial<AppThemeConfig>, user: AppThemeConfig}, night?: AppAdvancedThemeConfig['night']): AppearancePatch {
    const patch: AppearancePatch = {'advancedThemeConfig.preset': JSON.stringify(preset), 'advancedThemeConfig.night': night ?? null, 'advancedThemeConfig.own': own, 'advancedThemeConfig.inherit': null}
    for (const key of themeKeys) {
        const follows = workspace && workspace.local[key] === undefined && workspace.user[key] === theme[key]
        patch[`themeConfig.${key}`] = follows ? null : theme[key]
    }
    return patch
}

// One bounded history slot. Do not copy User data into a workspace or include backups in exported designs.
export function snapshotAppearance(raw: DeepPartial<AppearanceSettings>): AppearancePatch {
    const result: AppearancePatch = {}
    for (const key of themeKeys) result[`themeConfig.${key}`] = raw.themeConfig?.[key] ?? null
    for (const key of ['preset', 'night', 'own', 'inherit', 'stylesOff', 'snippets', 'customCss', 'policy', 'portableStyles'] as const) {
        result[`advancedThemeConfig.${key}`] = raw.advancedThemeConfig?.[key] ?? null
    }
    return result
}

export function previousAppearance(source?: string) {
    if (!source) return
    try {
        const saved = JSON.parse(source)
        const patch = snapshotAppearance({})
        // Older versions saved none of these.
        const later = ['advancedThemeConfig.portableStyles', 'advancedThemeConfig.own', 'advancedThemeConfig.night']
        if (!saved || !Object.keys(patch).every(key => later.includes(key) || Object.hasOwn(saved, key))) return
        for (const key of Object.keys(patch) as AppSettingPath[]) patch[key] = saved[key] ?? null
        return patch
    } catch {
        return undefined
    }
}
