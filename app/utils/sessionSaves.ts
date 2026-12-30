import {shallowReactive, type InjectionKey} from 'vue'
import type {DocumentBuffer} from '#shared/plugin/api'

type Write = (text: string) => Promise<void>
interface Edit {
    text: string
    write: Write
    disk?: string
    version: number
    pending?: Promise<void>
}

export class SaveConflict extends Error {}
interface SaveFailure {
    kind: 'conflict' | 'failed'
    detail: string
    retrying: boolean
}
type Blocker = (reason: 'reload' | 'close') => boolean

export interface SessionSaves {
    /** Mounted file tabs plus viewers that delay publishing their model to the tab. */
    tabs: Map<string, DocumentBuffer & {disk: string, blocked(): boolean}>
    buffers: Map<string, DocumentBuffer>
    current(id: string): string | undefined
    base(id: string): string | undefined
    version(id: string): number
    adopted(id: string, text: string): void
    serialize<T>(work: () => Promise<T>): Promise<T>
    edit(id: string, text: string, write: Write): void
    save(id: string): Promise<void>
    trySave(id: string): Promise<boolean>
    failures: ReadonlyMap<string, SaveFailure>
    /** Saved by you just now (Save, Try again): their tabs say so for a moment. Saving by itself doesn't. */
    saved: ReadonlySet<string>
    confirm(id: string): Promise<boolean>
    dirty(id: string): boolean
    blockers: Set<Blocker>
    flush(persist: () => Promise<boolean>, reason?: 'reload' | 'close'): Promise<boolean>
}

/** A tab unmounts when another is shown. Its unsaved edit must still participate in a window reload. */
export function createSessionSaves(markSaved: (id: string, saved: boolean) => void): SessionSaves {
    const edits = new Map<string, Edit>()
    const failures = shallowReactive(new Map<string, SaveFailure>())
    const saved = shallowReactive(new Set<string>())
    const blockers = new Set<Blocker>()
    const tabs: SessionSaves['tabs'] = new Map()
    const buffers: SessionSaves['buffers'] = new Map()
    let sequence = 0
    const observed = new WeakMap<DocumentBuffer, {text: string, version: number}>()
    function version(id: string) {
        const buffer = buffers.get(id)
        if (!buffer) return edits.get(id)?.version ?? 0
        const text = buffer.read(), last = observed.get(buffer)
        if (last?.text === text) return last.version
        observed.set(buffer, {text, version: ++sequence})
        return sequence
    }
    // File groups, undo and tab writes share a session writer. A failed write doesn't poison the queue.
    let tail = Promise.resolve()
    function serialize<T>(work: () => Promise<T>) {
        const result = tail.then(work)
        tail = result.then(() => {}, () => {})
        return result
    }

    function current(id: string) {
        return buffers.get(id)?.read() ?? tabs.get(id)?.read() ?? edits.get(id)?.text
    }

    function adopted(id: string, text: string) {
        const tab = tabs.get(id)
        if (tab) tab.disk = text
        edits.delete(id)
        failures.delete(id)
        markSaved(id, true)
    }

    function edit(id: string, text: string, write: Write) {
        const current = edits.get(id)
        if (current) {
            current.text = text
            current.write = write
            current.version = ++sequence
        } else {
            edits.set(id, {text, write, disk: tabs.get(id)?.disk, version: ++sequence})
            markSaved(id, false)
        }
    }

    async function drain(id: string, current: Edit) {
        while (edits.get(id) === current) {
            const text = current.text
            await current.write(text)
            current.disk = text
            const tab = tabs.get(id)
            if (tab) tab.disk = text
            if (text === current.text) adopted(id, text)
        }
    }

    async function save(id: string) {
        const failure = failures.get(id)
        if (failure && !failure.retrying) failures.set(id, {...failure, retrying: true})
        try {
            const buffer = buffers.get(id)
            if (buffer) {
                const text = buffer.read()
                if (text !== tabs.get(id)?.read()) buffer.replace(text)
            }
            const current = edits.get(id)
            if (current) {
                current.pending ??= serialize(() => drain(id, current)).finally(() => { current.pending = undefined })
                await current.pending
            } else if (failure && buffer) {
                failures.delete(id)
                markSaved(id, true)
            }
        } catch (error) {
            failures.set(id, {
                kind: error instanceof SaveConflict ? 'conflict' : 'failed',
                detail: error instanceof Error ? error.message : String(error),
                retrying: false,
            })
            markSaved(id, false)
            throw error
        }
    }

    // UI callers show the retained failure next to the document. Flush still propagates the cause.
    const trySave = (id: string) => save(id).then(() => true, () => false)

    async function confirm(id: string) {
        if (!await trySave(id)) return false
        saved.delete(id)
        // The next frame, so a second Save draws its tick again.
        setTimeout(() => saved.add(id))
        setTimeout(() => saved.delete(id), 1200)
        return true
    }

    async function flush(persist: () => Promise<boolean>, reason: 'reload' | 'close' = 'reload') {
        function blocked() {
            for (const check of blockers) if (check(reason)) return true
            return false
        }
        if (blocked()) return false
        await Promise.all(Array.from(new Set([...edits.keys(), ...buffers.keys()]), save))
        const drained = tail
        await drained
        // A different tab may have opened or changed while the files or the session were being written.
        if (!await persist() || drained !== tail || edits.size || failures.size || blocked()) return false
        for (const [id, buffer] of buffers) if (buffer.read() !== tabs.get(id)?.read()) return false
        return true
    }

    return {
        edit, save, trySave, confirm, saved, failures, flush, blockers, tabs, buffers, current, adopted, serialize,
        version,
        base: id => edits.get(id)?.disk ?? tabs.get(id)?.disk,
        dirty: id => edits.has(id) || failures.has(id) || (buffers.has(id) && buffers.get(id)!.read() !== tabs.get(id)?.read()),
    }
}

export const SESSION_SAVES: InjectionKey<SessionSaves> = Symbol('session-saves')
