import {beforeEach, describe, expect, it, vi} from 'vitest'
import {history, undo, undoDepth} from '@codemirror/commands'
import {EditorState, type Transaction, type TransactionSpec} from '@codemirror/state'
import type {EditorView} from '@codemirror/view'
import {readTextFile, writeTextFile} from '@tauri-apps/plugin-fs'
import {createDocuments, type WrittenNote} from './documents'
import {createSessionSaves} from './sessionSaves'

vi.mock('@tauri-apps/plugin-fs', () => ({readTextFile: vi.fn(), writeTextFile: vi.fn()}))
const disk = new Map<string, string>()
beforeEach(() => {
    disk.set('a', 'old')
    disk.set('b', 'two')
    vi.mocked(readTextFile).mockReset().mockImplementation(async path => disk.get(String(path))!)
    vi.mocked(writeTextFile).mockReset().mockImplementation(async (path, text) => { disk.set(String(path), text) })
})

function workspace() {
    const saves = createSessionSaves(vi.fn())
    const ledger: WrittenNote[] = []
    const paths = new Map([['a', 'a'], ['b', 'b']])
    let revision = 1, view: EditorView | undefined
    const docs = createDocuments({
        saves,
        getFileByUuid: uuid => paths.has(uuid) ? {fullPath: paths.get(uuid)!, relativePath: paths.get(uuid)!} : undefined,
        capabilities: () => ({text: true}), revision: () => revision,
        markSelfWrite: vi.fn(), notifyModified: vi.fn(), updateIndex: async () => { revision++ },
    }, uuid => uuid === 'a' ? view : undefined)
    function tab() {
        let model = disk.get('a')!
        const replace = (text: string) => {
            model = text
            saves.edit('a', text, value => writeTextFile('a', value))
        }
        saves.tabs.set('a', {disk: model, read: () => model, replace, blocked: () => false})
        return replace
    }
    function editor() {
        const replace = tab()
        let state = EditorState.create({doc: disk.get('a'), extensions: history()})
        const dispatch = (spec: TransactionSpec | Transaction) => {
            state = ('state' in spec ? spec : state.update(spec)).state
            replace(state.doc.toString())
        }
        view = {get state() { return state }, dispatch} as EditorView
        return view
    }
    return {docs, saves, paths, ledger, tab, editor}
}

describe('document ownership', () => {
    it('reads private edits, rejects a stale rename and commits both changes without a delayed overwrite', async () => {
        const {docs, ledger, tab, saves} = workspace()
        const publish = tab()
        let pending = 'renamed'
        docs.registerBuffer('a', {read: () => pending, replace: text => { pending = text; publish(text) }})
        const stale = await docs.read('a')
        expect(stale.text).toBe('renamed')
        pending = 'new title'
        const current = await docs.read('a')
        expect(current.revision).not.toBe(stale.revision)
        await expect(docs.commit([{snapshot: stale, text: 'done'}], ledger)).rejects.toMatchObject({code: 'conflict', applied: []})
        await docs.commit([{snapshot: current, text: current.text + ' done'}], ledger)
        await saves.save('a')
        expect([pending, disk.get('a')]).toEqual(['new title done', 'new title done'])
        expect(ledger).toEqual([{uuid: 'a', before: 'new title', after: 'new title done'}])
        expect(writeTextFile).toHaveBeenCalledTimes(1)
    })

    it('publishes a private buffer before reload, but not if another edit arrives during persistence', async () => {
        const {docs, saves, tab} = workspace()
        const publish = tab()
        let pending = 'unsaved'
        docs.registerBuffer('a', {read: () => pending, replace: publish})
        expect(await saves.flush(async () => { pending = 'newer'; return true })).toBe(false)
        expect(disk.get('a')).toBe('unsaved')
        expect(await saves.flush(async () => true)).toBe(true)
        expect(disk.get('a')).toBe('newer')
    })

    it('keeps an unsaved paragraph when editor undo removes a plugin tag', async () => {
        const {docs, ledger, editor} = workspace()
        const view = editor()
        view.dispatch({changes: {from: 3, insert: ' draft'}, userEvent: 'input.type'})
        const snapshot = await docs.read('a')
        await docs.commit([{snapshot, text: '#tag\n' + snapshot.text}], ledger, true)
        expect(view.state.doc.toString()).toBe('#tag\nold draft')
        expect(undo(view)).toBe(true)
        expect(view.state.doc.toString()).toBe('old draft')
        expect(ledger).toEqual([])
        expect(writeTextFile).not.toHaveBeenCalled()
    })

    it('preflights all targets, including an external change before watcher settlement', async () => {
        const {docs, paths, ledger} = workspace()
        const first = {snapshot: await docs.read('a'), text: 'first'}
        const last = {snapshot: await docs.read('b'), text: 'last'}
        await expect(docs.commit([first, first], ledger)).rejects.toMatchObject({code: 'conflict', uuid: 'a'})
        disk.set('b', 'external')
        await expect(docs.commit([first, last], ledger)).rejects.toMatchObject({code: 'conflict', uuid: 'b'})
        paths.set('b', 'renamed')
        await expect(docs.commit([first, last], ledger)).rejects.toMatchObject({code: 'conflict', uuid: 'b'})
        expect(writeTextFile).not.toHaveBeenCalled()
    })

    it('keeps a failed group’s first live text recoverable without duplicating editor undo', async () => {
        const {docs, ledger, editor, saves} = workspace()
        const view = editor()
        view.dispatch({changes: {from: 3, insert: ' draft'}})
        const depth = undoDepth(view.state)
        const edits = [{snapshot: await docs.read('a'), text: 'first'}, {snapshot: await docs.read('b'), text: 'last'}]
        vi.mocked(writeTextFile).mockImplementationOnce(async (_, text) => { disk.set('a', text) }).mockRejectedValueOnce(new Error('full'))
        await expect(docs.commit(edits, ledger, true)).rejects.toMatchObject({code: 'write', uuid: 'b', applied: ['a']})
        expect(ledger).toEqual([{uuid: 'a', before: 'old draft', after: 'first'}])
        expect(undoDepth(view.state)).toBe(depth)
        expect(saves.dirty('a')).toBe(false)
        await docs.commit([{snapshot: await docs.read('a'), text: ledger[0]!.before}], [])
        expect([view.state.doc.toString(), disk.get('a'), disk.get('b')]).toEqual(['old draft', 'old draft', 'two'])
    })

    it('identifies a conflict after the first write and undoes only the changed note, not the competing edit', async () => {
        const {docs, ledger} = workspace()
        const edits = [{snapshot: await docs.read('a'), text: 'first'}, {snapshot: await docs.read('b'), text: 'second'}]
        vi.mocked(writeTextFile).mockImplementationOnce(async (_, text) => {
            disk.set('a', text)
            disk.set('b', 'changed elsewhere')
        })
        await expect(docs.commit(edits, ledger)).rejects.toMatchObject({code: 'conflict', uuid: 'b', applied: ['a']})
        expect([disk.get('a'), disk.get('b')]).toEqual(['first', 'changed elsewhere'])
        for (const note of ledger) await docs.commit([{snapshot: await docs.read(note.uuid), text: note.before}], [])
        expect([disk.get('a'), disk.get('b')]).toEqual(['old', 'changed elsewhere'])
    })

    it('serializes concurrent callers and refuses a changed buffer during preflight', async () => {
        const {docs, ledger, tab} = workspace()
        const type = tab()
        const snapshot = await docs.read('a')
        vi.mocked(readTextFile).mockImplementationOnce(async () => { type('typing'); return 'old' })
        await expect(docs.commit([{snapshot, text: 'stale'}], ledger)).rejects.toMatchObject({code: 'conflict'})
        const edit = {snapshot: await docs.read('a'), text: 'winner'}
        const first = docs.commit([edit], ledger)
        const second = docs.commit([{...edit, text: 'loser'}], ledger)
        await first
        await expect(second).rejects.toMatchObject({code: 'conflict', applied: []})
        expect(disk.get('a')).toBe('winner')
    })
})
