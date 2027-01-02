import {describe, expect, it} from 'vitest'
import {defaultAppSettings} from '#shared/utils/defaults/apps'
import {LEGACY_PATHS, movedPathsIn, withMovedPaths} from './legacy'
import {getAt, withAt, withoutAt} from './paths'

// A move like the X phases add: Canvas's settings leave `viewConfig` for its plugin's config.
const table = [['viewConfig.canvas.snapToGrid', 'plugins.config.canvas.snapToGrid']] as const

describe('settings that moved', () => {
    it('reads the global file\'s old path at the new one, keeping what is already there', () => {
        const old = {viewConfig: {canvas: {snapToGrid: false}}}
        expect(withMovedPaths(old, table)).toEqual({plugins: {config: {canvas: {snapToGrid: false}}}})
        const both = {...old, plugins: {config: {canvas: {snapToGrid: true}}}}
        expect(withMovedPaths(both, table)).toEqual({plugins: {config: {canvas: {snapToGrid: true}}}})
        // A file written before X2, read with the real table: the new path, so the next save writes it there.
        expect(defaultAppSettings(JSON.parse('{"viewConfig": {"canvas": {"snapToGrid": false}}}')).plugins.config).toEqual({canvas: {snapToGrid: false}})
    })

    it('tells a workspace\'s write which old paths to move', () => {
        const raw = {themeConfig: {primaryColor: 'rose'}, viewConfig: {canvas: {snapToGrid: false}}}
        expect(movedPathsIn(raw, table)).toEqual([['viewConfig.canvas.snapToGrid', 'plugins.config.canvas.snapToGrid']])
        expect(movedPathsIn(withMovedPaths(raw, table), table)).toEqual([])
    })

    it('follows a chain, so a workspace\'s write keeps what moved twice (`aiConfig` → AI → chat and git)', () => {
        const raw = {aiConfig: {enabled: false, chatMode: 'write', commitMessages: {whenEmpty: false}}}
        const moved = withMovedPaths(raw)
        expect(moved).toEqual({plugins: {config: {ai: {enabled: false}, chat: {mode: 'write'}, git: {commitMessages: {whenEmpty: false}}}}})
        // As `useSettingsScope.set` writes: each move's new path from the moved settings, then the old paths go.
        const moves = movedPathsIn(raw)
        const written = [...moves.map(([, to]) => [to, getAt(moved, to)] as const), ...moves.map(([from]) => [from, undefined] as const)]
            .reduce<unknown>((file, [path, value]) => (value === undefined ? withoutAt(file, path) : withAt(file, path, value)), raw)
        expect(written).toEqual(moved)
    })

    it('merges the two link plugins\' switches into `links`, leaving no old key', () => {
        const enabled = (switches: Record<string, boolean>) => defaultAppSettings({plugins: {enabled: switches}}).plugins.enabled
        expect(enabled({git: false, backlinks: false, 'outgoing-links': false})).toEqual({git: false, links: false})
        expect(enabled({backlinks: false})).toEqual({})
        expect(enabled({'outgoing-links': false})).toEqual({})
        expect(enabled({backlinks: false, 'outgoing-links': true})).toEqual({links: true})
        expect(enabled({git: false})).toEqual({git: false})
        expect(enabled({links: true, backlinks: false, 'outgoing-links': false})).toEqual({links: true})
    })

    it('merges them in a workspace\'s file and its composition with the next write', () => {
        const raw = {plugins: {
            enabled: {backlinks: false, git: false},
            composition: {enabled: {backlinks: false, 'outgoing-links': false}, hidden: ['files']},
        }}
        const moved = withMovedPaths(raw)
        expect(moved).toEqual({plugins: {enabled: {git: false}, composition: {enabled: {links: false}, hidden: ['files']}}})
        expect(movedPathsIn(raw)).toEqual([
            ['plugins.enabled.backlinks', 'plugins.enabled.links'],
            ['plugins.composition.enabled.backlinks', 'plugins.composition.enabled.links'],
            ['plugins.composition.enabled.outgoing-links', 'plugins.composition.enabled.links'],
        ])
        expect(movedPathsIn(moved)).toEqual([])
    })

    it('moves each old path once', () => {
        const from = LEGACY_PATHS.map(([f]) => f)
        expect(new Set(from).size).toBe(from.length)
    })
})

describe('withoutAt', () => {
    it('removes a path and the objects it leaves empty', () => {
        expect(withoutAt({a: {b: {c: 1}}, d: 2}, 'a.b.c')).toEqual({d: 2})
        expect(withoutAt({a: {b: 1, c: 2}}, 'a.b')).toEqual({a: {c: 2}})
        expect(withoutAt({a: 1}, 'x.y')).toEqual({a: 1})
    })
})
