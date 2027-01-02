import {isolateHistory} from '@codemirror/commands'
import {Transaction} from '@codemirror/state'
import type {EditorView} from '@codemirror/view'
import {readTextFile, writeTextFile} from '@tauri-apps/plugin-fs'
import type {DocumentBuffer, DocumentEdit, DocumentEditError, DocumentSnapshot} from '#shared/plugin/api'
import type {SessionSaves} from './sessionSaves'

export interface WrittenNote {uuid: string, before: string, after: string}

interface Workspace {
    saves: SessionSaves
    getFileByUuid(uuid: string): {fullPath: string, relativePath: string} | null | undefined
    capabilities(uuid: string): {text: boolean}
    revision(uuid: string): number
    markSelfWrite(path: string): void
    updateIndex(path: string, text: string): Promise<void>
    notifyModified(path: string): void
}

/** Keep selections outside the changed span in place. */
function textChange(from: string, to: string) {
    let start = 0
    while (start < from.length && start < to.length && from[start] === to[start]) start++
    let end = 0
    while (end < from.length - start && end < to.length - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++
    return {from: start, to: from.length - end, insert: to.slice(start, to.length - end)}
}

function failure(uuid: string, cause?: unknown): DocumentEditError {
    const code: DocumentEditError['code'] = cause === undefined ? 'conflict' : 'write'
    return Object.assign(new Error(code === 'conflict' ? `Document changed or unavailable: ${uuid}` : `Cannot edit ${uuid}: ${cause}`, {cause}), {
        code, uuid, applied: [] as string[],
    })
}

/** One writer across all callers in the session. The disk copy and a live buffer are distinct preconditions. */
export function createDocuments(index: Workspace, viewOf: (uuid: string) => EditorView | undefined) {
    const {saves} = index
    const content = (uuid: string) => viewOf(uuid)?.state.doc.toString() ?? saves.current(uuid)

    function registerBuffer(uuid: string, buffer: DocumentBuffer) {
        if (!saves.tabs.has(uuid) || saves.buffers.has(uuid)) throw failure(uuid)
        saves.buffers.set(uuid, buffer)
        return () => { if (saves.buffers.get(uuid) === buffer) saves.buffers.delete(uuid) }
    }

    function target(uuid: string) {
        const file = index.getFileByUuid(uuid)
        if (!file || !index.capabilities(uuid).text) throw failure(uuid)
        return file
    }

    async function disk(uuid: string, path: string) {
        try {
            return await readTextFile(path)
        } catch (error) {
            throw failure(uuid, error)
        }
    }

    function revision(uuid: string) {
        return `${index.revision(uuid)}:${saves.version(uuid)}`
    }

    async function read(uuid: string): Promise<DocumentSnapshot> {
        const {fullPath, relativePath} = target(uuid)
        const before = index.revision(uuid)
        let text = content(uuid)
        if (text === undefined) {
            const stored = await disk(uuid, fullPath)
            if (index.revision(uuid) !== before || target(uuid).fullPath !== fullPath) throw failure(uuid)
            text = content(uuid)
            if (text === undefined) return Object.freeze({uuid, path: relativePath, revision: revision(uuid), text: stored, source: 'disk'})
        }
        return Object.freeze({uuid, path: relativePath, revision: revision(uuid), text, source: viewOf(uuid) ? 'editor' : 'viewer'})
    }

    function check(snapshot: DocumentSnapshot, stored: string, checkRevision: boolean) {
        const {uuid, path, text} = snapshot
        const file = target(uuid), view = viewOf(uuid)
        if (file.relativePath !== path || saves.tabs.get(uuid)?.blocked() || view?.composing || view?.state.readOnly
            || (checkRevision && revision(uuid) !== snapshot.revision) || (content(uuid) ?? stored) !== text
            || (saves.base(uuid) ?? text) !== stored) throw failure(uuid)
        return file.fullPath
    }

    function replace(uuid: string, before: string, text: string, editorUndo: boolean) {
        const view = viewOf(uuid)
        if (view) {
            view.dispatch({changes: textChange(before, text), userEvent: 'input.plugin',
                annotations: editorUndo ? isolateHistory.of('full') : Transaction.addToHistory.of(false)})
        } else (saves.buffers.get(uuid) ?? saves.tabs.get(uuid))?.replace(text)
    }

    /** `notes` is also the caller's undo ledger. Record each write before touching a viewer or the index. */
    function commit(edits: readonly DocumentEdit[], notes: WrittenNote[], editorUndo = false) {
        return saves.serialize(async () => {
            const stored = new Map<string, string>()
            let uuid = ''
            const first = notes.length
            try {
                for (const {snapshot} of edits) {
                    uuid = snapshot.uuid
                    if (stored.has(uuid)) throw failure(uuid)
                    stored.set(uuid, await disk(uuid, target(uuid).fullPath))
                }
                // Recheck even the first buffer after the last asynchronous read, before changing anything.
                for (const {snapshot} of edits) {
                    uuid = snapshot.uuid
                    check(snapshot, stored.get(uuid)!, true)
                }
                for (const {snapshot, text} of edits) {
                    uuid = snapshot.uuid
                    if (text === snapshot.text) continue
                    if (editorUndo && edits.length === 1 && viewOf(uuid)) {
                        replace(uuid, snapshot.text, text, true)
                        return
                    }
                    // An earlier write can change this entry's backlinks. Compare its actual path and contents instead.
                    const previous = notes.length === first ? stored.get(uuid)! : await disk(uuid, target(uuid).fullPath)
                    const path = check(snapshot, previous, false)
                    index.markSelfWrite(path)
                    await writeTextFile(path, text)
                    notes.push({uuid, before: snapshot.text, after: text})
                    try {
                        check(snapshot, previous, false)
                        replace(uuid, snapshot.text, text, false)
                        saves.adopted(uuid, text)
                    } finally {
                        await index.updateIndex(path, text)
                        index.notifyModified(path)
                    }
                }
            } catch (error) {
                const result = error instanceof Error && 'applied' in error ? error as DocumentEditError : failure(uuid, error)
                result.applied = notes.slice(first).map(note => note.uuid)
                if (result.applied.length) result.message += `. Applied: ${result.applied.join(', ')}.`
                throw result
            }
        })
    }

    /** Legacy whole-file replacements have no caller revision. Never let one discard unsaved work. */
    async function replacement(uuid: string, text: string): Promise<DocumentEdit> {
        const snapshot = await read(uuid)
        if (saves.dirty(uuid)) throw failure(uuid)
        return {snapshot, text}
    }

    return {read, registerBuffer, content, commit, replacement}
}
