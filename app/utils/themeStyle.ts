import colors from 'tailwindcss/colors'
import type {AppThemeConfig} from '#shared/types/app/settings'
import type {Design} from '#shared/utils/appearance'
import {readableMix, stockPreset, type ThemePreset} from '#shared/utils/themePreset'

/** Installed families can come from legacy workspace settings. Keep names inside a single CSS string. */
export function cssFontName(name: string) {
    return name.replace(/['"\\;{}<>\p{Cc}]/gu, '')
}

const roles = ['accent', 'secondary', 'success', 'info', 'warning', 'error'] as const
const heights = {compact: 28, regular: 32, roomy: 36}

/** The same values for a picture of a theme beside others: real colours, since the app's own variables hold one theme. */
export function stageStyle({preset, theme}: Design, dark: boolean) {
    const ramps = colors as unknown as Record<string, Record<number, string>>
    const grey = ramps[theme.neutralColor] ?? ramps.zinc!
    const palette = preset.palette?.[dark ? 'dark' : 'light']
    const surface = palette?.surface ?? (dark ? grey[900]! : '#fff'), ink = palette?.ink ?? (dark ? '#fff' : grey[900]!)
    const mixed = palette?.surface && palette.ink
    const mix = (amount: number) => `color-mix(in oklab, ${ink} ${amount}%, ${surface})`
    const text = (amount: number) => mix(readableMix(surface, ink, amount))
    const shape = {...stockPreset.surfaces, ...preset.surfaces}, editor = {...stockPreset.editor, ...preset.editor}
    const accent = palette?.accent ?? (theme.blackAsPrimary ? (dark ? '#fff' : '#000') : (ramps[theme.primaryColor] ?? ramps.indigo!)[dark ? 400 : 500])
    return {
        '--surface': surface, '--ink': ink, '--accent': accent,
        '--text': mixed ? text(86) : grey[dark ? 200 : 700], '--quiet': mixed ? text(68) : grey[dark ? 400 : 500],
        '--ground': `color-mix(in oklab, ${surface} 46%, ${mixed ? mix(8) : grey[dark ? 800 : 100]})`,
        '--ui-font': `'${cssFontName(preset.type?.font ?? theme.appFont)}', 'Geist', sans-serif`,
        '--ui-size': `${(preset.type?.size ?? 1) * 13}px`,
        '--note-font': `'${cssFontName(editor.font ?? theme.editorFont)}', 'Geist', sans-serif`,
        '--note-size': `${(editor.size ?? 1) * 16}px`, '--leading': editor.lineHeight, '--measure': `${editor.measure}rem`,
        '--code-font': `'${cssFontName(editor.mono ?? theme.editorMonoFont)}', monospace`,
        '--radius': `${preset.surfaces?.radius ?? theme.roundedRadius}rem`, '--sheet-radius': `${shape.sheetRadius}px`,
        '--inset': `${shape.inset}px`, '--control': `${heights[shape.density]}px`,
        '--shadow': shape.elevation === 'none' ? 'none' : `0 2px 12px rgb(0 0 0 / ${dark ? 16 : 5}%)`,
    }
}

// Regenerate the entire owned sheet: a partial preset never keeps overrides from the previous one.
export function themeStyle(theme: AppThemeConfig, preset: ThemePreset) {
    const {type, palette} = preset
    const shape = {...stockPreset.surfaces, ...preset.surfaces}
    const editor = {...stockPreset.editor, ...preset.editor}
    const motion = {...stockPreset.motion, ...preset.motion}
    const font = (name: string, fallback: string) => `'${cssFontName(name)}', ${fallback}`
    const base = [
        `--vertex-ui-font:${font(type?.font ?? theme.appFont, "'Geist', 'Inter', sans-serif")}`,
        `--vertex-ui-mono:${font(type?.mono ?? theme.appMonoFont, "'Geist Mono', monospace")}`,
        `--vertex-editor-font:${font(editor.font ?? theme.editorFont, "'Geist', 'Inter', sans-serif")}`,
        `--vertex-editor-mono:${font(editor.mono ?? theme.editorMonoFont, "'Geist Mono', monospace")}`,
        `--vertex-ui-size:${type?.size ?? 1}rem`,
        `--vertex-radius:${shape.radius ?? theme.roundedRadius}rem`,
        `--vertex-inset:${shape.inset}px`,
        `--vertex-sheet-radius:${shape.sheetRadius}px`,
        `--vertex-control-height:${heights[shape.density]}px`,
        `--vertex-measure:${editor.measure}rem`,
        `--vertex-leading:${editor.lineHeight}`,
        `--vertex-editor-size:${editor.size ? `${editor.size}rem` : 'clamp(.9375rem, 3.2cqw, 1rem)'}`,
        `--vertex-feedback:${motion.feedback}ms`,
        `--vertex-pane-enter:${motion.enter}ms`,
        `--vertex-pane-exit:${motion.exit}ms`,
        `--vertex-pane-ease:${motion.ease === 'standard' ? 'cubic-bezier(.2,.78,.24,1)' : motion.ease}`,
    ]
    if (shape.elevation === 'none') base.push('--vertex-elevation:none')
    const mode = (key: 'light' | 'dark') => {
        const colors = palette?.[key]
        const dark = key === 'dark'
        const values = [
            `--vertex-surface:${colors?.surface ?? (dark ? 'var(--ui-color-neutral-900)' : '#fff')}`,
            `--vertex-ink:${colors?.ink ?? (dark ? '#fff' : 'var(--ui-color-neutral-900)')}`,
        ]
        if (colors?.surface && colors.ink) {
            const {surface, ink} = colors
            const text = (amount: number) => readableMix(surface, ink, amount)
            values.push('--ui-text-inverted:var(--vertex-surface)', '--ui-bg-inverted:var(--vertex-ink)')
            const shades = {'ui-bg-muted': 4, 'ui-bg-elevated': 8, 'ui-bg-accented': 14, 'ui-border': 16, 'ui-border-muted': 12,
                'ui-border-accented': 24, 'ui-border-inverted': 90, 'ui-text-dimmed': 55, 'vertex-muted': text(68), 'vertex-text': text(86), 'ui-text-toned': text(78)}
            for (const [name, amount] of Object.entries(shades)) {
                values.push(`--${name}:color-mix(in oklab, var(--vertex-ink) ${amount}%, var(--vertex-surface))`)
            }
        } else {
            values.push(`--vertex-text:var(--ui-color-neutral-${dark ? 200 : 700})`, `--vertex-muted:var(--ui-color-neutral-${dark ? 400 : 500})`)
        }
        for (const role of roles) {
            const name = role === 'accent' ? 'primary' : role
            const color = colors?.[role]
            const fallback = role === 'accent' && theme.blackAsPrimary ? (dark ? 'white' : 'black') : `var(--ui-color-${name}-${dark ? 400 : 500})`
            values.push(`--vertex-${role}:${color ?? fallback}`)
            if (!color) continue
            for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) {
                const percent = Math.min(shade, 1000 - shade) / 5
                values.push(`--ui-color-${name}-${shade}:color-mix(in oklab, ${color} ${percent}%, ${shade < 500 ? 'white' : 'black'})`)
            }
        }
        for (const [token, color] of Object.entries(editor.code?.[key] ?? {})) values.push(`--code-${token}:${color}`)
        return `:root:where(${dark ? '.dark' : ':not(.dark)'}){${values.join(';')}}`
    }
    return `:root{${base.join(';')}}${mode('light')}${mode('dark')}`
}
