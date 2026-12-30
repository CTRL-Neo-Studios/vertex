import {expect, it} from 'vitest'
import {previewText} from './previewText'

it('shows a note\'s words, not its Markdown', () => {
    const note = `---\ntags: [ferry]\n---\n# The night ferry\n\nThere was a **small brass bell** on [[Places/The pier|the pier]].\n\n- [ ] Ring *it*\n> [!note] A \`warning\`\n\n![[map.png]]\n---\nSee [the chart](chart.pdf).`
    expect(previewText(note, 'The night ferry')).toBe('There was a small brass bell on the pier. Ring it A warning See the chart.')
    expect(previewText('Snake_case stays, 2 * 3 * 4 too.')).toBe('Snake_case stays, 2 * 3 * 4 too.')
    expect(previewText('---\ntitle: Only properties\n---')).toBe('')
    expect(previewText('word '.repeat(200))).toHaveLength(280)
})
