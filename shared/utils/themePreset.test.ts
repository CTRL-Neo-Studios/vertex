import {describe, expect, it} from 'vitest'
import {defaultAppSettings} from './defaults/apps'
import {effectiveSettings, WORKSPACE_OVERRIDABLE} from './settings/scopes'
import {MAX_PRESET_LENGTH, parsePreset, railPreset, readableMix, stockPreset, themeContrast} from './themePreset'

const parse = (data: unknown) => parsePreset(JSON.stringify(data))

describe('public theme v1', () => {
    it('accepts the two layouts and independent partial sections, including explicit zero', () => {
        for (const preset of [stockPreset, railPreset, {version: 1, surfaces: {radius: 0, inset: 0}},
            {version: 1, motion: {exit: 0}}, {version: 1, editor: {code: {dark: {comment: '#ABCDEF'}}}},
            {version: 1, palette: {mode: 'system', light: {accent: '#4f46e5'}}}, {version: 1, type: {font: '苹方-简'}}]) {
            expect(parse(preset)).toEqual({preset})
        }
    })

    it('trims names and offers author choices without overriding other values', () => {
        const fields = [
            {target: 'surfaces.density', label: 'Spacing', choices: ['compact', 'roomy']},
            {target: 'surfaces.elevation', label: 'Shadow', choices: ['soft', 'none']},
            {target: 'palette.mode', label: '明暗', choices: ['light', 'dark']},
            {target: 'motion.ease', label: 'Movement', choices: ['standard', 'ease-out', 'ease-in-out']},
        ]
        const preset = {...stockPreset, name: 'Paper', fields}
        expect(parse({...preset, name: ' Paper ', fields: [{...fields[0], label: ' Spacing '}, ...fields.slice(1)]})).toEqual({preset})
    })

    it('rejects unsafe, ambiguous or unusable author shortcuts', () => {
        const field = {target: 'surfaces.density', label: 'Spacing', choices: ['compact', 'regular']}
        for (const invalid of [
            {name: ''}, {name: '   '}, {name: 'a'.repeat(81)}, {name: 4}, {fields: [field, field]},
            ...[{target: '__proto__'}, {target: 'advancedThemeConfig.customCss'}, {target: 'motion.ease'},
                {choices: ['compact']}, {choices: ['compact', 'compact']}, {choices: ['compact', 'url(https://invalid)']},
                {label: ' '}, {label: 'x'.repeat(81)}, {css: 'body{display:none}'}].map(extra => ({fields: [{...field, ...extra}]})),
        ]) expect(parse({version: 1, ...invalid}).error).toBeTruthy()
    })

    it('uses the unrounded contrast ratio for ink but keeps accent contrast advisory', () => {
        const surface = '#ffffff', accent = '#777777'
        expect(themeContrast(surface, '#000000')).toBe(21)
        expect(themeContrast(surface, accent)).toBeLessThan(4.5)
        expect(parse({version: 1, palette: {light: {surface, ink: accent}}}).error).toBeTruthy()
        expect(parse({version: 1, palette: {light: {surface, ink: '#767676', accent}}}).error).toBeUndefined()
    })

    it('mixes more ink into quieter text only where the ink is too pale', () => {
        expect(readableMix('#fffbf1', '#382f26', 68)).toBe(68)
        const latte = readableMix('#eff1f5', '#4c4f69', 68)
        expect(latte).toBeGreaterThan(68)
        expect(latte).toBeLessThan(86)
        // Ink that only just passes has nothing to give away.
        expect(readableMix('#ffffff', '#767676', 68)).toBeGreaterThan(98)
    })

    it('falls back as a whole and explains untrusted, incompatible and unusable data', () => {
        for (const source of ['{', ' '.repeat(MAX_PRESET_LENGTH + 1), ...[
            null, [], {version: 2}, {version: 1, css: 'body { display:none }'}, {version: 1, plugins: {enabled: {}}},
            {version: 1, type: {font: "X'; background: url(https://invalid)"}},
            {version: 1, surfaces: {inset: -2}}, {version: 1, editor: {measure: 2}}, {version: 1, motion: {enter: 301}}, {version: 1, motion: {ease: 'linear'}},
            {version: 1, palette: {dark: {surface: '#121212'}}},
            {version: 1, palette: {light: {surface: '#eeeeee', ink: '#ffffff'}}},
            {version: 1, editor: {code: {light: {keyword: 'url(file:///test)'}}}},
            {...railPreset, layout: {...railPreset.layout, navigation: {kind: 'row', items: ['tabs', 'tabs', 'tabs-menu']}}},
        ].map(data => JSON.stringify(data))]) {
            expect(parsePreset(source)).toEqual({preset: stockPreset, error: expect.any(String)})
        }
    })

    it('replaces a preset atomically only where trusted and keeps the unavailable views and personal CSS', () => {
        const global = defaultAppSettings({themeConfig: {roundedRadius: 0, editorFont: 'Absent'},
            advancedThemeConfig: {preset: JSON.stringify(railPreset), customCss: '.personal{}'},
            viewConfig: {panels: {left: ['files', 'split', 'missing:tool'], hidden: ['unknown']}},
            plugins: {enabled: {missing: false}},
        })
        const before = JSON.stringify(global)
        const local = {themeConfig: {primaryColor: 'amber'}, advancedThemeConfig: {preset: '{"version":1,"motion":{"enter":0}}'}}
        for (const trusted of [false, true]) {
            const applied = effectiveSettings(global, local, trusted, WORKSPACE_OVERRIDABLE)
            expect(applied.advancedThemeConfig).toEqual({preset: (trusted ? local : global).advancedThemeConfig.preset, customCss: '.personal{}'})
            expect(applied.themeConfig).toMatchObject({roundedRadius: 0, primaryColor: 'amber', editorFont: 'Absent'})
            expect(applied.viewConfig.panels).toEqual(global.viewConfig.panels)
            expect(applied.plugins).toEqual(global.plugins)
        }
        expect(JSON.stringify(global)).toBe(before)
    })
})
