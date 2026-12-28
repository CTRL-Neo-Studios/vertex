import {EditorState} from '@codemirror/state'
import {wysiwyg} from '@type32/codemirror-rich-obsidian-editor'
import {describe, expect, it} from 'vitest'
import {fenceBody} from './sourceBlock'

const editor = (doc: string) => EditorState.create({doc, extensions: wysiwyg()})

describe('fenced source', () => {
    it('targets the mapped second of two identical blocks, preserving its longer closing fence', () => {
        const block = '~~~~base\nname: creature\n~~~\n~~~~~'
        const state = editor(`${block}\n\n${block}`)
        const tr = state.update({changes: {from: 0, insert: 'Heading\n\n'}})
        const pos = tr.changes.mapPos(block.length + 2)
        const body = fenceBody(tr.state, pos, 'base', 'name: creature\n~~~')!
        expect(tr.state.update({changes: {...body, insert: 'next\n'}}).state.doc.toString())
            .toBe(`Heading\n\n${block}\n\n~~~~base\nnext\n~~~~~`)
    })

    it('rejects stale text, changed languages, missing closing fences and positions inside the body', () => {
        const state = editor('```base\nnew\n```')
        expect(fenceBody(state, 0, 'base', 'old')).toBeUndefined()
        expect(fenceBody(state, 0, 'other', 'new')).toBeUndefined()
        expect(fenceBody(state, 8, 'base', 'new')).toBeUndefined()
        expect(fenceBody(editor('```base\nnew'), 0, 'base', 'new')).toBeUndefined()
    })

    it('allows insertion in an empty fence and keeps an intentional blank line in the body', () => {
        expect(fenceBody(editor('```base\n```'), 0, 'base', '')).toEqual({from: 8, to: 8})
        expect(fenceBody(editor('```base\nx\n\n```'), 0, 'base', 'x\n')).toEqual({from: 8, to: 11})
    })
})
