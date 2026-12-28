import type {InjectionKey} from 'vue'
import type {DocumentBuffer} from '#shared/plugin/api'

type Write = (text: string) => Promise<void>
interface Edit {
    text: string
    write: Write
    disk?: string
    version: number
    pending?: Promise<void>
}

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
    save(id: string): Promise<void> | undefined
    dirty(id: string): boolean
    blockers: Set<() => boolean>
    flush(persist: () => Promise<boolean>): Promise<boolean>
}

/** A tab unmounts when another is shown. Its unsaved edit must still participate in a window reload. */
export function createSessionSaves(markSaved: (id: string, saved: boolean) => void): SessionSaves {
    const edits = new Map<string, Edit>()
    const blockers = new Set<() => boolean>()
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

    function save(id: string) {
        const buffer = buffers.get(id)
        if (buffer) {
            const text = buffer.read()
            if (text !== tabs.get(id)?.read()) buffer.replace(text)
        }
        const current = edits.get(id)
        if (!current) return
        return current.pending ??= serialize(() => drain(id, current)).finally(() => { current.pending = undefined })
    }

    function blocked() {
        for (const check of blockers) if (check()) return true
        return false
    }

    async function flush(persist: () => Promise<boolean>) {
        if (blocked()) return false
        await Promise.all(Array.from(new Set([...edits.keys(), ...buffers.keys()]), save))
        const drained = tail
        await drained
        // A different tab may have opened or changed while the files or the session were being written.
        if (!await persist() || drained !== tail || edits.size || blocked()) return false
        for (const [id, buffer] of buffers) if (buffer.read() !== tabs.get(id)?.read()) return false
        return true
    }

    return {
        edit, save, flush, blockers, tabs, buffers, current, adopted, serialize,
        version,
        base: id => edits.get(id)?.disk ?? tabs.get(id)?.disk,
        dirty: id => edits.has(id) || (buffers.has(id) && buffers.get(id)!.read() !== tabs.get(id)?.read()),
    }
}

export const SESSION_SAVES: InjectionKey<SessionSaves> = Symbol('session-saves')
