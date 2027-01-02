import {describe, expect, it} from 'vitest'
import type {DocumentEdit, DocumentSnapshot} from '#shared/plugin/api'
import {baseWriter} from './baseWriter'
import {propertyEdits} from './useNoteProperties'

const note: DocumentSnapshot = {uuid: 'a', path: 'A.md', revision: '1', source: 'editor', text: '---\nkeep: draft\n---\nUnsaved draft'}

describe('propertyEdits', () => {
    it('combines edits per note, retaining the live text and revision of each', async () => {
        const second: DocumentSnapshot = {...note, uuid: 'b', path: 'B.md', revision: '2', text: 'B'}
        const notes = await propertyEdits([
            {path: 'A.md', key: 'done', value: true},
            {path: 'B.md', key: 'done', value: false},
            {path: 'A.md', key: 'count', value: 2},
        ], path => path === 'A.md' ? 'a' : 'b', async id => id === 'a' ? note : second, 'changed')
        expect(notes).toEqual([
            {snapshot: note, text: '---\nkeep: draft\ndone: true\ncount: 2\n---\nUnsaved draft'},
            {snapshot: second, text: '---\ndone: false\n---\n\nB'},
        ])
    })

    it('rejects the group when a later row moves during the first read', async () => {
        const targets = new Map([['A.md', 'a'], ['B.md', 'b']])
        const edits = [...targets.keys()].map(path => ({path, key: 'done', value: true}))
        await expect(propertyEdits(edits, path => targets.get(path), async id => {
            targets.set('B.md', 'replacement')
            return id === 'a' ? note : {...note, uuid: id, path: id === 'b' ? 'Moved.md' : 'B.md'}
        }, 'changed')).rejects.toThrow('B.md: changed')
    })
})

describe('baseWriter', () => {
    it('serializes rapid changes but never overwrites a different draft between saves', async () => {
        let current: DocumentSnapshot = {...note, path: 'Table.base', source: 'viewer', text: 'initial'}
        const write = baseWriter({
            read: async () => current,
            apply: async (edits: readonly DocumentEdit[]) => {
                const {snapshot, text} = edits[0]!
                await Promise.resolve()
                if (snapshot !== current) throw new Error('stale revision')
                current = {...snapshot, revision: snapshot.revision + '1', text}
            },
        }, current, 'Edit Table', 'changed')
        await Promise.all([write('first'), write('second')])
        expect(current.text).toBe('second')
        current = {...current, text: 'external draft', revision: '4'}
        await expect(write('third')).rejects.toThrow('changed')
        expect(current.text).toBe('external draft')
    })
})
