import {describe, expect, it} from 'vitest'
import {officialThemes} from '#shared/utils/officialThemes'
import {parseThemePackage} from '#shared/utils/themePackage'
import {changedParts, installedThemes, libraryAfter, reviewTheme, sourceChanged, type ThemeReview} from './themeLibrary'

const source = 'https://example.org/vertex/coast'
const theme = parseThemePackage(JSON.stringify({format: 'vertex-theme', packageVersion: 1, id: 'coast', author: 'Pier', version: '1.0.0', themeApi: 1,
    design: {...officialThemes.manuscript, name: 'Coast'}}))
const first = {source, theme}
const next = {source, theme: {...theme, version: '1.1.0', design: {...theme.design, motion: {exit: 0}}}}
const saved = libraryAfter([], {action: 'install', release: first}, false)
const library = installedThemes(saved)

describe('theme release history', () => {
    it('declining does not mutate the installed original, updating keeps only the last original', () => {
        const review = reviewTheme(library, next, 'coast') as ThemeReview
        expect(review.action).toBe('update')
        expect(changedParts(first.theme, next.theme)).toEqual(['motion'])
        expect(installedThemes(saved)[0]?.theme.version).toBe('1.0.0')
        const updated = libraryAfter(saved, review, false)
        const current = installedThemes(updated)[0]!
        expect(current.previous).toEqual(first)
        const restored = libraryAfter(updated, {action: 'rollback', release: current.previous!, current}, false)
        expect(installedThemes(restored)).toEqual(library)
        expect(libraryAfter(updated, {action: 'remove', release: current, current}, false)).toEqual([])
    })
    it('rejects a different identity, rewrites of the same version and silent downgrades', () => {
        expect(reviewTheme(library, next, 'reef')).toBe('mismatch')
        expect(reviewTheme(library, first)).toBe('current')
        expect(reviewTheme(library, {...next, theme: {...next.theme, version: '1.0.0'}})).toBe('reused')
        expect(reviewTheme(library, {...next, theme: {...next.theme, version: '0.9.9'}})).toBe('older')
    })
    it('requires separate consent for source and author changes including local files and rollback', () => {
        for (const release of [{...next, source: null}, {...next, source: `${source}-fork`}, {...next, theme: {...next.theme, author: 'Dock'}}]) {
            const review = reviewTheme(library, release) as ThemeReview
            expect(sourceChanged(review)).toBe(true)
            expect(() => libraryAfter(saved, review, false)).toThrow(/source/)
            const current = installedThemes(libraryAfter(saved, review, true))[0]!
            expect(current.previous).toEqual(first)
            expect(sourceChanged({action: 'rollback', release: current.previous!, current})).toBe(true)
        }
    })
    it('does not activate damaged records, copy their paths or drop unrelated entries', () => {
        const records = ['{', JSON.stringify({...first, source: 'file:///private'}), JSON.stringify({...first, previous: {}})]
        const remaining = installedThemes(records)
        expect(remaining).toEqual([{...first, index: 2}])
        expect(libraryAfter(records, {action: 'remove', release: remaining[0]!, current: remaining[0]}, false)).toEqual(records.slice(0, 2))
    })
})
