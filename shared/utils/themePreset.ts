import {z} from 'zod'
import {layoutSchema, railLayout, stockLayout} from './themeLayout'

const color = z.string().regex(/^#[\da-f]{6}$/i, 'Expected #RRGGBB')
const family = z.string().trim().min(1).max(128).regex(/^[\p{L}\p{M}\p{N} ._+()-]+$/u, 'Expected one font family name')
const fonts = {font: family.optional(), mono: family.optional()}
const ms = z.int().min(0).max(400)

function luminance(hex: string) {
    const channel = (start: number) => {
        const v = parseInt(hex.slice(start, start + 2), 16) / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

const colors = z.strictObject({
    surface: color.optional(), ink: color.optional(), accent: color.optional(), secondary: color.optional(),
    success: color.optional(), info: color.optional(), warning: color.optional(), error: color.optional(),
}).superRefine(({surface, ink}, ctx) => {
    if (!surface && !ink) return
    if (!surface || !ink) return ctx.addIssue({code: 'custom', message: 'Set surface and ink together'})
    const a = luminance(surface), b = luminance(ink)
    if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5) {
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
    palette: z.strictObject({mode: z.enum(['system', 'light', 'dark']).optional(), light: colors.optional(), dark: colors.optional()}).optional(),
    type: z.strictObject({...fonts, size: z.number().min(.875).max(1.25).optional()}).optional(),
    surfaces: z.strictObject({
        density: z.enum(['compact', 'regular', 'roomy']), radius: z.number().min(0).max(2),
        inset: z.int().min(0).max(20), sheetRadius: z.int().min(0).max(28), elevation: z.enum(['none', 'soft']),
    }).partial().optional(),
    layout: layoutSchema.optional(),
    editor: z.strictObject({
        ...fonts, size: z.number().min(.875).max(1.75).optional(), measure: z.number().min(28).max(80).optional(),
        lineHeight: z.number().min(1.3).max(2.2).optional(),
        code: z.strictObject({light: code.optional(), dark: code.optional()}).optional(),
    }).optional(),
    motion: z.strictObject({feedback: ms, enter: ms, exit: ms, ease: z.enum(['standard', 'linear', 'ease-out', 'ease-in-out'])}).partial().optional(),
})
export type ThemePreset = z.infer<typeof themeSchema>

// Omitted choices in B inherit the existing per-scope colors, radius and font settings.
export const stockPreset = {
    version: 1,
    layout: stockLayout,
    surfaces: {density: 'regular', inset: 9, sheetRadius: 12, elevation: 'soft'},
    editor: {measure: 41, lineHeight: 1.7},
    motion: {feedback: 120, enter: 210, exit: 165, ease: 'standard'},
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
