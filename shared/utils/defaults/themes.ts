import type {AppAdvancedThemeConfig, AppThemeConfig, OwnSetting} from "#shared/types/app/settings";
import type {DeepPartial} from '#shared/types/types'

// Theme values end up in CSS text (app.vue, Nuxt UI's color variables), and a workspace's settings come from
// its folder, so anything that isn't plainly a value is dropped here rather than escaped at every use.
const name = (value: unknown, fallback: string) => typeof value === 'string' && /^[a-z]+(-[a-z]+)*$/.test(value) ? value : fallback
// Font names can be any installed family; cssFontName keeps them inside their quotes.
const font = (value: unknown, fallback: string) => typeof value === 'string' && value ? value : fallback

export function defaultAppThemeConfig(data?: Partial<AppThemeConfig>): AppThemeConfig {
    const radius = data?.roundedRadius
    return {
        primaryColor: name(data?.primaryColor, 'indigo'),
        neutralColor: name(data?.neutralColor, 'zinc'),
        appFont: font(data?.appFont, 'Geist'),
        editorFont: font(data?.editorFont, 'Geist'),
        appMonoFont: font(data?.appMonoFont, 'Geist Mono'),
        editorMonoFont: font(data?.editorMonoFont, 'Geist Mono'),
        blackAsPrimary: data?.blackAsPrimary === true,
        // 0 (square corners) is a valid radius.
        roundedRadius: typeof radius === 'number' && radius >= 0 && radius <= 2 ? radius : 0.25,
        colorMode: data?.colorMode === 'light' || data?.colorMode === 'dark' ? data.colorMode : 'system'
    } satisfies AppThemeConfig
}

export const themeParts = ['palette', 'type', 'surfaces', 'layout', 'editor', 'motion'] as const
export const themeKeys = Object.keys(defaultAppThemeConfig()) as (keyof AppThemeConfig)[]
const ownSettings: OwnSetting[] = [...themeKeys, 'layout']
/** A shared theme's text rules, bounded: they can come from a workspace's folder. */
const styles = (value: DeepPartial<AppAdvancedThemeConfig['portableStyles']>) => Array.isArray(value) && value.length <= 8 && {
    portableStyles: value.flatMap(item => typeof item?.name === 'string' && item.name.length <= 80 && typeof item.css === 'string' && item.css.length <= 2048
        ? [{name: item.name, css: item.css}] : []),
}
export function defaultAppAdvancedThemeConfig(data?: DeepPartial<AppAdvancedThemeConfig>): AppAdvancedThemeConfig {
    return {
        customCss: typeof data?.customCss === 'string' ? data.customCss : '',
        preset: typeof data?.preset === 'string' ? data.preset : '',
        ...(typeof data?.night?.preset === 'string' && {night: {preset: data.night.preset, ...styles(data.night.portableStyles)}}),
        ...(Array.isArray(data?.own) && {own: ownSettings.filter(key => data.own!.includes(key))}),
        ...(Array.isArray(data?.inherit) && {inherit: themeParts.filter(part => data.inherit!.includes(part))}),
        ...(data?.policy === 'author' || data?.policy === 'keep' ? {policy: data.policy} : {}),
        ...(typeof data?.previous === 'string' && {previous: data.previous}),
        ...(typeof data?.stylesOff === 'boolean' && {stylesOff: data.stylesOff}),
        ...(Array.isArray(data?.designs) && {designs: data.designs.filter((item): item is string => typeof item === 'string')}),
        ...(Array.isArray(data?.themePackages) && {themePackages: data.themePackages.filter((item): item is string => typeof item === 'string')}),
        ...styles(data?.portableStyles),
        ...(Array.isArray(data?.snippets) && {snippets: data.snippets.flatMap(item =>
            typeof item?.name === 'string' && typeof item.css === 'string'
                ? [{name: item.name, css: item.css, enabled: item.enabled === true}] : [])}),
    } satisfies AppAdvancedThemeConfig
}
