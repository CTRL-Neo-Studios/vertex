import colors from 'tailwindcss/colors'
import {stockPreset, themeSchema} from '#shared/utils/themePreset'
import type {Design} from '#shared/utils/appearance'

/** Resolve only the design's own fallbacks. Never sample a workspace's arbitrary CSS, paths or content. */
export function portableTheme({preset, theme}: Design, name: string) {
    const pixel = document.createElement('canvas')
    pixel.width = pixel.height = 1
    const pen = pixel.getContext('2d')!
    const ramp = (family: string, shade: number, fallback: string) => {
        const values = colors as unknown as Record<string, Record<number, string>>
        pen.fillStyle = values[family]?.[shade] ?? values[fallback]![shade]!
        pen.fillRect(0, 0, 1, 1)
        return '#' + Array.from(pen.getImageData(0, 0, 1, 1).data.slice(0, 3), n => n.toString(16).padStart(2, '0')).join('')
    }
    const palette = (mode: 'light' | 'dark') => {
        const dark = mode === 'dark'
        const neutral = ramp(theme.neutralColor, 900, 'zinc')
        const accent = theme.blackAsPrimary ? (dark ? '#ffffff' : '#000000') : ramp(theme.primaryColor, dark ? 400 : 500, 'indigo')
        return {surface: dark ? neutral : '#ffffff', ink: dark ? '#ffffff' : neutral, accent, ...preset.palette?.[mode]}
    }
    return themeSchema.parse({
        version: 1, name, fields: preset.fields,
        palette: {mode: preset.palette?.mode ?? theme.colorMode, light: palette('light'), dark: palette('dark')},
        type: {font: theme.appFont, mono: theme.appMonoFont, size: 1, ...preset.type},
        surfaces: {...stockPreset.surfaces, radius: theme.roundedRadius, ...preset.surfaces},
        editor: {...stockPreset.editor, font: theme.editorFont, mono: theme.editorMonoFont, ...preset.editor},
        motion: {...stockPreset.motion, ...preset.motion},
        layout: preset.layout ?? stockPreset.layout,
    })
}
