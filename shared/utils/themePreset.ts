import {z} from 'zod'
import {layoutSchema, railLayout, stockLayout} from './themeLayout'

const color = z.string().regex(/^#[\da-f]{6}$/i, 'Expected #RRGGBB')
const family = z.string().trim().min(1).max(128).regex(/^[\p{L}\p{M}\p{N} ._+()-]+$/u, 'Expected one font family name')
const fonts = {font: family.optional(), mono: family.optional()}
/** Longer than this is a wait, and constant speed (`linear`) looks like a machine: a theme can ask for neither. */
export const MAX_MOTION = 300
const ms = z.int().min(0).max(MAX_MOTION)
const label = z.string().trim().min(1).max(80)
const mode = z.enum(['system', 'light', 'dark'])
const density = z.enum(['compact', 'regular', 'roomy'])
const elevation = z.enum(['none', 'soft'])
const ease = z.enum(['standard', 'ease-out', 'ease-in-out'])
export const themeChoices = {
    'palette.mode': mode.options, 'surfaces.density': density.options,
    'surfaces.elevation': elevation.options, 'motion.ease': ease.options,
}

// Author shortcuts can only offer a subset of an existing control's own choices.
function field<T extends string, V extends string>(target: T, values: z.ZodType<V>) {
    return z.strictObject({
        label, target: z.literal(target),
        choices: z.array(values).min(2).max(4).refine(items => new Set(items).size === items.length, 'Duplicate choice'),
    })
}
const fields = z.array(z.discriminatedUnion('target', [
    field('palette.mode', mode), field('surfaces.density', density),
    field('surfaces.elevation', elevation), field('motion.ease', ease),
])).max(4).refine(items => new Set(items.map(item => item.target)).size === items.length, 'Duplicate field target')

function luminance(hex: string) {
    const channel = (start: number) => {
        const v = parseInt(hex.slice(start, start + 2), 16) / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

export function themeContrast(surface: string, foreground: string) {
    const a = luminance(surface), b = luminance(foreground)
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
}

/** How much ink a quieter text mixes into the surface: `amount`, or more where the ink is too pale for that to stay readable. */
export function readableMix(surface: string, ink: string, amount: number) {
    const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
    const mixed = () => '#' + [1, 3, 5].map(at => Math.round((part(ink, at) * amount + part(surface, at) * (100 - amount)) / 100).toString(16).padStart(2, '0')).join('')
    while (amount < 100 && themeContrast(surface, mixed()) < 4.5) amount++
    return amount
}

const colors = z.strictObject({
    surface: color.optional(), ink: color.optional(), accent: color.optional(), secondary: color.optional(),
    success: color.optional(), info: color.optional(), warning: color.optional(), error: color.optional(),
}).superRefine(({surface, ink}, ctx) => {
    if (!surface && !ink) return
    if (!surface || !ink) return ctx.addIssue({code: 'custom', message: 'Set surface and ink together'})
    if (themeContrast(surface, ink) < 4.5) {
        ctx.addIssue({code: 'custom', message: 'Ink and surface need at least 4.5:1 contrast'})
    }
})
const code = z.strictObject({
    background: color, normal: color, comment: color, keyword: color, string: color, function: color,
    important: color, operator: color, property: color, punctuation: color, tag: color, value: color,
}).partial()

/** A preset is data, never CSS, template source, plugin state or an instruction to fetch assets. */
export const themeSchema = z.strictObject({
    version: z.literal(1),
    name: label.optional(),
    fields: fields.optional(),
    palette: z.strictObject({mode: mode.optional(), light: colors.optional(), dark: colors.optional()}).optional(),
    type: z.strictObject({...fonts, size: z.number().min(.875).max(1.25).optional()}).optional(),
    surfaces: z.strictObject({
        density, radius: z.number().min(0).max(2),
        inset: z.int().min(0).max(20), sheetRadius: z.int().min(0).max(28), elevation,
    }).partial().optional(),
    layout: layoutSchema.optional(),
    editor: z.strictObject({
        ...fonts, size: z.number().min(.875).max(1.75).optional(), measure: z.number().min(28).max(80).optional(),
        lineHeight: z.number().min(1.3).max(2.2).optional(),
        code: z.strictObject({light: code.optional(), dark: code.optional()}).optional(),
    }).optional(),
    motion: z.strictObject({feedback: ms, enter: ms, exit: ms, ease}).partial().optional(),
})
export type ThemePreset = z.infer<typeof themeSchema>

// Omitted choices in B inherit the existing per-scope colors, radius and font settings.
export const stockPreset = {
    version: 1,
    layout: stockLayout,
    surfaces: {density: 'regular', inset: 9, sheetRadius: 12, elevation: 'soft'},
    editor: {measure: 41, lineHeight: 1.7},
    motion: {feedback: 120, enter: 220, exit: 180, ease: 'standard'},
} satisfies ThemePreset
export const railPreset = {version: 1, layout: railLayout} satisfies ThemePreset

export const MAX_PRESET_LENGTH = 32768
export function parsePreset(source: string): {preset: ThemePreset, error?: string} {
    if (!source) return {preset: stockPreset}
    if (source.length > MAX_PRESET_LENGTH) return {preset: stockPreset, error: `JSON > ${MAX_PRESET_LENGTH}`}
    let data: unknown
    try {
        data = JSON.parse(source)
    } catch (error) {
        return {preset: stockPreset, error: String(error)}
    }
    const parsed = themeSchema.safeParse(data)
    if (parsed.success) return {preset: parsed.data}
    const issue = parsed.error.issues[0]!
    return {preset: stockPreset, error: `${issue.path.join('.') || 'preset'}: ${issue.message}`}
}
