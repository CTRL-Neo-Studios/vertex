import {describe, expect, it} from 'vitest'
import {lineNow, passageOf, passagesIn} from './passages'

const note = ['# The night ferry', '', 'There was a small **brass bell** on the pier, near [[North Harbour|the harbour]].', '## Soundings ##', '- [ ] Ring the `bell`', '> The bell again']

describe('passages', () => {
    it('reads headings, and lines without their Markdown', () => {
        expect(passageOf(4, note[3]!)).toEqual({line: 4, text: 'Soundings', level: 2})
        expect(passagesIn(note.join('\n'), 'BELL')).toEqual([
            {line: 3, text: 'There was a small brass bell on the pier, near the harbour.'},
            {line: 5, text: 'Ring the bell'},
            {line: 6, text: 'The bell again'},
        ])
        expect(passageOf(1, '#tag, not a heading').level).toBeUndefined()
    })

    it('cuts a long line around the match, as the search does', () => {
        const [cut] = passagesIn(`${'a '.repeat(60)}bell${' z'.repeat(200)}`, 'bell')
        expect(cut!.text).toMatch(/^…(a )+bell( z)+…$/)
        expect(cut!.text.indexOf('bell')).toBeLessThan(45)
    })

    it('finds a passage where its text went, or nowhere', () => {
        const passage = passageOf(3, note[2]!)
        expect(lineNow(note, passage)).toBe(3)
        expect(lineNow(['new', 'lines', ...note], passage)).toBe(5)
        expect(lineNow(note.slice(2), passage)).toBe(1)
        expect(lineNow(note.slice(0, 2), passage)).toBeUndefined()
        expect(lineNow(note, {line: 6, text: '…bell again'})).toBe(6)
    })
})
