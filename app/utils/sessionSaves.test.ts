import {describe, expect, it, vi} from 'vitest'
import {createSessionSaves} from './sessionSaves'

describe('saving before plugin reload', () => {
    it('saves the tab still waiting for debounce and serializes edits behind a manual save', async () => {
        const marked = vi.fn()
        const saves = createSessionSaves(marked)
        const first = Promise.withResolvers<undefined>()
        const disk = new Map<string, string>()
        const write = async (text: string) => {
            if (text === 'first') await first.promise
            disk.set('a', text)
        }
        saves.edit('a', 'first', write)
        const manual = saves.save('a')
        saves.edit('a', 'latest', write)
        saves.edit('b', 'before debounce', async text => { disk.set('b', text) })
        const reload = saves.flush(async () => disk.get('a') === 'latest' && disk.get('b') === 'before debounce')
        expect(marked).toHaveBeenCalledWith('a', false)
        expect(disk.has('a')).toBe(false)
        first.resolve(undefined)
        await manual
        expect(await reload).toBe(true)
        expect(marked).toHaveBeenCalledWith('a', true)
    })

    it('keeps a failed write dirty and retries the same text before persisting the session', async () => {
        const saves = createSessionSaves(vi.fn())
        const write = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined).mockRejectedValueOnce(new Error('disk full'))
        const persist = vi.fn(async () => true)
        saves.edit('note', 'unsaved', write)
        await expect(saves.flush(persist)).rejects.toThrow('disk full')
        expect(saves.dirty('note')).toBe(true)
        expect(persist).not.toHaveBeenCalled()
        expect(await saves.flush(persist)).toBe(true)
        expect(write.mock.calls).toEqual([['unsaved'], ['unsaved']])
        expect(saves.dirty('note')).toBe(false)
    })

    it('defers when a viewer may hold private edits, including one opened during persistence', async () => {
        const saves = createSessionSaves(vi.fn())
        const blocked = () => true
        saves.blockers.add(blocked)
        const persist = vi.fn(async () => true)
        expect(await saves.flush(persist)).toBe(false)
        expect(persist).not.toHaveBeenCalled()
        saves.blockers.delete(blocked)
        expect(await saves.flush(async () => {
            saves.blockers.add(blocked)
            return true
        })).toBe(false)
    })

    it('does not reload on failed or stale session state or a late edit to another tab', async () => {
        const saves = createSessionSaves(vi.fn())
        await expect(saves.flush(async () => { throw new Error('session write failed') })).rejects.toThrow('session write failed')
        expect(await saves.flush(async () => false)).toBe(false)
        const disk = new Map<string, string>()
        expect(await saves.flush(async () => {
            saves.edit('late', 'another edit', async text => { disk.set('late', text) })
            return true
        })).toBe(false)
        expect(await saves.flush(async () => true)).toBe(true)
        expect(disk.get('late')).toBe('another edit')
    })
})
