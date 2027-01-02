import {describe, expect, it} from 'vitest'
import {bestMatches, LOOSE_MATCH, nameMatcher, type Mark} from './nameMatch'

const best = (query: string, names: string[], limit = 10) => bestMatches(names, query, name => name, limit)
const marked = (query: string, text: string) => {
    const marks: Mark[] = []
    nameMatcher(query)(text, marks)
    return marks.map(([from, to]) => text.slice(from, to))
}

describe('nameMatcher', () => {
    it('ranks the name itself, its start, a word, starts of words, a part', () => {
        const names = ['Isthmus', 'The mud flats', 'Thmu', 'Mud', 'Unmuddied', 'Mudlark']
        expect(best('mud', names).found).toEqual(['Mud', 'Mudlark', 'The mud flats', 'Unmuddied'])
        expect(best('nor har', ['Northern charts', 'North Harbour', 'Harbour north']).found).toEqual(['North Harbour', 'Harbour north', 'Northern charts'])
    })

    it('finds words in any order, and first letters of words', () => {
        expect(best('ferry night', ['The night ferry', 'Ferry log']).found).toEqual(['The night ferry'])
        expect(best('nh', ['Enhance', 'North Harbour']).found).toEqual(['North Harbour', 'Enhance'])
        expect(marked('lkoc', 'The lighthouse keeper of the outer channel')).toEqual(['l', 'k', 'o', 'c'])
    })

    it('takes letters in order only when nothing matches better, the closest first', () => {
        expect(best('frylg', ['A ferry and a long rope', 'Ferry log 1974', 'Tide tables'])).toMatchObject({found: ['Ferry log 1974', 'A ferry and a long rope'], total: 2, loose: true})
        expect(best('tide', ['The inland edge', 'Tide tables'])).toMatchObject({found: ['Tide tables'], total: 1, loose: false})
        expect(nameMatcher('frylg')('Ferry log 1974')).toBeLessThanOrEqual(LOOSE_MATCH)
    })

    it('marks what matched, neighbouring letters as one', () => {
        expect(marked('harb', 'North Harbour')).toEqual(['Harb'])
        expect(marked('ferry night', 'The night ferry')).toEqual(['night', 'ferry'])
        expect(marked('fery', 'Ferry')).toEqual(['Fe', 'ry'])
        expect(marked('潮汐', '北港潮汐表')).toEqual(['潮汐'])
    })

    it('ignores case and spare spaces, and matches nothing for nothing', () => {
        expect(nameMatcher('  NORTH   harbour ')('North Harbour')).toBe(1000)
        expect(best('  ', ['a']).total).toBe(0)
        expect(best('zq', ['Quiz']).total).toBe(0)
    })

    it('keeps the best few of many, in their order among equals, and counts the rest', () => {
        const names = Array.from({length: 10_000}, (_, i) => `Log ${i}`)
        const {found, total} = best('log', names, 3)
        expect(found).toEqual(['Log 0', 'Log 1', 'Log 2'])
        expect(total).toBe(10_000)
        expect(best('log 77', names, 2).found).toEqual(['Log 77', 'Log 770'])
    })
})
