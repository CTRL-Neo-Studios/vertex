import {z} from 'zod'
import {MAX_PRESET_LENGTH, themeSchema, type ThemePreset} from './themePreset'

const label = z.string().min(1).max(80).regex(/^[\p{L}\p{M}\p{N} ._'’()+&,-]+$/u)
    .regex(/[\p{L}\p{N}]/u).refine(s => !s.includes('..') && !/\p{Default_Ignorable_Code_Point}/u.test(s)).trim()
const version = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/)
const packageSchema = z.strictObject({
    format: z.literal('vertex-theme'), packageVersion: z.literal(1), themeApi: z.literal(1),
    id: z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), author: label.regex(/\p{L}/u), version,
    design: themeSchema.extend({name: label}),
    snippets: z.array(z.strictObject({name: label, css: z.string().max(2048)})).max(8).optional(),
    assets: z.array(z.strictObject({
        name: z.literal('badge'), rows: z.array(z.string().regex(/^[.#]{8}$/)).length(8),
    })).max(1).optional(),
})

export type ThemePackage = z.infer<typeof packageSchema>

export function parseThemePackage(text: string): ThemePackage {
    if (text.length > 65536 || new TextEncoder().encode(text).length > 65536) throw new Error('Theme exceeds 64 KiB')
    let data: unknown
    try {
        data = JSON.parse(text)
    } catch {
        throw new Error('Invalid theme JSON')
    }
    const result = packageSchema.safeParse(data)
    if (!result.success) {
        // Never echo arbitrary keys, values or JSON fragments into the review UI.
        const field = result.error.issues[0]!.path[0]
        throw new Error(field ? `Invalid or unsupported theme ${String(field)}` : 'Invalid theme package')
    }
    // Check original labels and size before the preset's local whitespace normalization.
    const {design} = data as ThemePackage
    if (design.fields?.some(field => !label.safeParse(field.label).success)) throw new Error('Invalid field label')
    if (JSON.stringify(design).length > MAX_PRESET_LENGTH) {
        throw new Error(`Theme design exceeds ${MAX_PRESET_LENGTH} characters`)
    }
    for (const snippet of result.data.snippets ?? []) portableCss(snippet.css)
    return result.data
}

const selectors = ['[data-part="editor"]', '[data-part="tab-title"]']
const declarations = Object.entries({
    'font-style': ['normal', 'italic'],
    'font-weight': ['400', '500', '600', '700'],
    'letter-spacing': ['0.01em', '0.02em', '0.03em', '0.04em', '0'],
})

/** Consume every token and emit only literals selected from the portable vocabulary. */
export function portableCss(css: string): string {
    if (typeof css !== 'string' || css.length > 2048) throw new Error('Invalid portable CSS size')
    const whitespace = /[ \t\r\n\f]*/y
    let cursor = 0
    function take(literal: string) {
        if (!css.startsWith(literal, cursor)) return false
        whitespace.lastIndex = cursor + literal.length
        whitespace.test(css)
        cursor = whitespace.lastIndex
        return true
    }
    function invalid(): never {
        throw new Error(`Invalid portable CSS at character ${cursor + 1}`)
    }
    take('')
    const rules: string[] = []
    do {
        const selector = selectors.find(take) ?? invalid()
        if (!take('{')) invalid()
        const body: string[] = []
        do {
            const [property, values] = declarations.find(([name]) => take(name)) ?? invalid()
            if (!take(':')) invalid()
            const value = values.find(take) ?? invalid()
            body.push(`${property}: ${value};`)
            if (take('}')) break
            if (!take(';')) invalid()
        } while (!take('}'))
        // The editor host includes controls. Only the outer prose surface should receive text rules.
        const target = selector === '[data-part="editor"]' ? `${selector} .cm-content:not(.cm-content .cm-content)` : selector
        rules.push(`[data-part="workspace"] ${target} { ${body.join(' ')} }`)
    } while (cursor < css.length)
    return rules.join('\n')
}

export function packageFonts(design: ThemePreset): string[] {
    const fonts = [design.type?.font, design.type?.mono, design.editor?.font, design.editor?.mono]
    return [...new Set(fonts.filter(font => font !== undefined))]
}

export function newerThemeVersion(a: string, b: string): boolean {
    const left = version.parse(a).split('.')
    const right = version.parse(b).split('.')
    for (let i = 0; i < 3; i++) {
        if (left[i] !== right[i]) return Number(left[i]) > Number(right[i])
    }
    return false
}
