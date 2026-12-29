import {describe, expect, it, vi} from 'vitest'
import {createSessionSaves, SaveConflict} from './sessionSaves'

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
        expect(saves.failures.get('note')).toMatchObject({kind: 'failed', detail: 'disk full', retrying: false})
        expect(persist).not.toHaveBeenCalled()
        expect(await saves.flush(persist)).toBe(true)
        expect(write.mock.calls).toEqual([['unsaved'], ['unsaved']])
        expect(saves.dirty('note')).toBe(false)
    })

    it('keeps the draft and disk base across a conflict, failed retry and unmount, then saves only the latest text', async () => {
        const saves = createSessionSaves(vi.fn())
        const retry = Promise.withResolvers<undefined>()
        const write = vi.fn<(text: string) => Promise<void>>()
            .mockRejectedValueOnce(new SaveConflict())
            .mockRejectedValueOnce(new Error('read only'))
            .mockReturnValueOnce(retry.promise)
        saves.tabs.set('a', {disk: 'before', read: () => 'draft', replace: vi.fn(), blocked: () => false})
        saves.edit('a', 'draft', write)
        expect(await saves.trySave('a')).toBe(false)
        expect(saves.failures.get('a')?.kind).toBe('conflict')
        saves.tabs.delete('a')
        expect([saves.current('a'), saves.base('a')]).toEqual(['draft', 'before'])
        saves.edit('a', 'new draft', write)
        expect(await saves.trySave('a')).toBe(false)
        expect(saves.failures.get('a')).toMatchObject({kind: 'failed', detail: 'read only'})
        const saving = saves.trySave('a')
        expect(saves.failures.get('a')?.retrying).toBe(true)
        expect(saves.dirty('a')).toBe(true)
        retry.resolve(undefined)
        expect(await saving).toBe(true)
        expect(write.mock.calls).toEqual([['draft'], ['new draft'], ['new draft']])
        expect(saves.failures.has('a') || saves.dirty('a')).toBe(false)
    })

    it('vetoes close during composition and on a failed private viewer write, without blocking other clean viewers', async () => {
        const saves = createSessionSaves(vi.fn())
        let composing = true
        saves.blockers.add(reason => composing || reason === 'reload')
        const persist = vi.fn(async () => true)
        expect(await saves.flush(persist, 'close')).toBe(false)
        composing = false
        expect(await saves.flush(persist, 'close')).toBe(true)
        expect(await saves.flush(persist)).toBe(false)
        let model = 'old'
        const write = vi.fn<(text: string) => Promise<void>>().mockRejectedValueOnce(new Error('full')).mockResolvedValue(undefined)
        saves.tabs.set('a', {disk: model, read: () => model, replace: vi.fn(), blocked: () => false})
        saves.buffers.set('a', {read: () => 'pending', replace: text => { model = text; saves.edit('a', text, write) }})
        await expect(saves.flush(persist, 'close')).rejects.toThrow('full')
        expect(persist).toHaveBeenCalledTimes(1)
        expect(saves.failures.has('a') && saves.dirty('a')).toBe(true)
        expect(await saves.flush(persist, 'close')).toBe(true)
        expect(write.mock.calls).toEqual([['pending'], ['pending']])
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
