import {describe, expect, it} from 'vitest'
import {newerThemeVersion, packageFonts, parseThemePackage, portableCss} from './themePackage'

const field = {target: 'palette.mode', label: 'Mode', choices: ['light', 'dark']}
const design = {version: 1, name: 'Papier', fields: [field]}
const css = '[data-part="editor"] { font-style: italic; font-weight: 600; }'
const snippet = {name: 'Emphasis', css}
const badge = {name: 'badge', rows: Array<string>(8).fill('...##...')}
const theme = {
    format: 'vertex-theme', packageVersion: 1, themeApi: 1, id: 'papier-2', version: '1.0.9', author: 'Ana O’Neil',
    design, snippets: [snippet], assets: [badge],
}
const parse = (changes: object) => parseThemePackage(JSON.stringify({...theme, ...changes}))

describe('portable theme v1', () => {
    it('preserves editable fields, raw portable CSS and local pixels; lists each font once', () => {
        expect(parse({})).toEqual(theme)
        const minimal = parse({assets: undefined, snippets: undefined, design: {
            version: 1, name: '墨', type: {font: '楷体', mono: 'Menlo'}, editor: {font: 'Inter', mono: 'Menlo'},
        }})
        expect(packageFonts(minimal.design)).toEqual(['楷体', 'Menlo', 'Inter'])
        expect(packageFonts(parse({}).design)).toEqual([])
    })

    it('rejects incompatible, private or executable data before preview', () => {
        for (const changes of [
            {format: 'plugin'}, {packageVersion: 2}, {themeApi: '1'}, {source: 'https://invalid.test'}, {main: 'script.js'},
            {design: {version: 1}}, {design: {...design, version: 2}}, {design: {...design, workspace: 'home'}},
            {design: {...design, type: {font: 'url(https://invalid.test)'}}}, {design: {...design, motion: {exit: 401}}},
            {design: {...design, palette: {light: {surface: '#ffffff', ink: '#eeeeee'}}}},
            {snippets: [{...snippet, enabled: true}]}, {snippets: [snippet, {...snippet, css: 'body{}'}]},
            ...['a--b', 'A', 'a-', '-a', 'a.b', 'a/b', 'a'.repeat(65), ''].map(id => ({id})),
            ...['1.0', '1.0.00', '-1.0.0', '1.0.1-beta', '1000000000.0.0'].map(version => ({version})),
        ]) expect(() => parse(changes)).toThrow()
        expect(() => parseThemePackage('{"secret":')).toThrow('Invalid theme JSON')
    })

    it('rejects paths and invisible or misleading labels in every display location', () => {
        for (const name of ['../Home', 'C:\\Notes', 'a\u202eb', 'a\u2066b', 'a\u200bb', '\na', 'x'.repeat(81), '   ']) {
            expect(() => parse({author: name})).toThrow()
            expect(() => parse({design: {...design, name}})).toThrow()
            expect(() => parse({snippets: [{name, css}]})).toThrow()
            expect(() => parse({design: {...design, fields: [{...field, label: name}]}})).toThrow()
        }
    })

    it('counts bytes for the envelope and serialized UTF-16 units for the design', () => {
        const json = JSON.stringify(theme)
        const full = json.padEnd(65536 - (new TextEncoder().encode(json).length - json.length))
        expect(parseThemePackage(full)).toEqual(theme)
        expect(() => parseThemePackage(full + ' ')).toThrow('64 KiB')
        const base = {...design, type: {font: 'A'}}
        const font = 'A'.padEnd(32769 - JSON.stringify(base).length)
        expect(parse({design: {...design, type: {font}}}).design.type?.font).toBe('A')
        expect(() => parse({design: {...design, type: {font: font + ' '}}})).toThrow('32768')
        expect(() => parse({snippets: Array(9).fill(snippet)})).toThrow()
        expect(() => parse({snippets: [{...snippet, css: css.padEnd(2049)}]})).toThrow()
    })

    it('permits only one fixed-size monochrome badge', () => {
        for (const assets of [[badge, badge], [{...badge, name: '../badge'}], [{...badge, path: 'badge.svg'}],
            [{...badge, rows: badge.rows.slice(1)}], ...['........#', '.......', '.....#x.', '<script>'].map(row =>
                [{...badge, rows: [row, ...badge.rows.slice(1)]}])]) expect(() => parse({assets})).toThrow()
    })

    it('orders decimal components numerically without folding them into one number', () => {
        expect(newerThemeVersion('1.0.10', '1.0.9')).toBe(true)
        expect(newerThemeVersion('1.999999999.1', '2.0.0')).toBe(false)
        expect(newerThemeVersion('999999999.999999999.2', '999999999.999999999.1')).toBe(true)
        expect(newerThemeVersion('0.0.0', '0.0.0')).toBe(false)
    })
})

describe('portable CSS grammar', () => {
    it('regenerates each rule inside the workspace, preserving cascade order', () => {
        expect(portableCss(`\n${css}\t[data-part="tab-title"]{letter-spacing:0;letter-spacing:0.02em}`)).toBe(
            '[data-part="workspace"] [data-part="editor"] .cm-content:not(.cm-content .cm-content) { font-style: italic; font-weight: 600; }\n'
            + '[data-part="workspace"] [data-part="tab-title"] { letter-spacing: 0; letter-spacing: 0.02em; }',
        )
    })

    it('rejects unconsumed tokens, selector tricks, comments, escapes and arbitrary values', () => {
        for (const input of ['', ' ', css.padEnd(2049), `body,${css}`, `${css}body{}`, `${css}/*private*/`,
            css.replace('editor', 'settings'), css.replace('editor', 'ed\\69tor'), css.replace(']', ']:has(*)'),
            css.slice(0, -1), css.replace(';', ''), css.replace(';', ';;'), css.replace('italic', 'italic!important'),
            css.replace('600', '601'), css.replace('600', '600px'), css.replace('600', 'var(--secret)'),
            css.replace('600', 'url(https://invalid.test)'), css.replace('font-weight', 'opacity'),
            css.replace('font-weight: 600', 'letter-spacing: 0.05em'), `[data-part="editor"]{}`, `@import 'x';${css}`,
        ]) expect(() => portableCss(input)).toThrow()
    })
})
