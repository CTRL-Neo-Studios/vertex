import {expect, it} from 'vitest'
import {draggedRows, FILES_DRAG, trackRowDrag} from './outsideItems'

it('only moves rows from a live drag in this workspace, including while the payload is protected', () => {
    const html = {types: [FILES_DRAG], getData: () => '["Other.md"]'}
    const native = {types: ['Files']}
    expect(draggedRows(html)).toBeUndefined()
    const ended: string[] = []
    const finishOld = trackRowDrag('/notes', ['A.md'], 'Files', () => ended.push('native'))
    try {
        expect(draggedRows(native, '/notes')).toEqual(['A.md'])
        expect(draggedRows(native, '/other')).toBeUndefined()
        expect(draggedRows(html)).toBeUndefined()
        const finishNew = trackRowDrag('/notes', ['B.md', 'Sub/'], FILES_DRAG, () => ended.push('html'))
        try {
            finishOld() // A native drop callback can arrive after the next drag starts.
            expect(draggedRows(html)).toEqual(['B.md', 'Sub/'])
            expect(draggedRows(native)).toBeUndefined()
        } finally {
            finishNew()
        }
        expect(draggedRows(html)).toBeUndefined()
        expect(ended).toEqual(['html'])
    } finally {
        finishOld()
    }
})
