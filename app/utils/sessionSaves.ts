import type {InjectionKey} from 'vue'

type Write = (text: string) => Promise<void>
interface Edit {
    text: string
    write: Write
    pending?: Promise<void>
}

export interface SessionSaves {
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

    function edit(id: string, text: string, write: Write) {
        const current = edits.get(id)
        if (current) {
            current.text = text
            current.write = write
        } else {
            edits.set(id, {text, write})
            markSaved(id, false)
        }
    }

    async function drain(id: string, current: Edit) {
        // One writer per file, including manual save. An older completion never marks a newer edit saved.
        for (;;) {
            const text = current.text
            await current.write(text)
            if (text === current.text) break
        }
        edits.delete(id)
        markSaved(id, true)
    }

    function save(id: string) {
        const current = edits.get(id)
        if (!current) return
        return current.pending ??= drain(id, current).finally(() => { current.pending = undefined })
    }

    function blocked() {
        for (const check of blockers) if (check()) return true
        return false
    }

    async function flush(persist: () => Promise<boolean>) {
        if (blocked()) return false
        await Promise.all(Array.from(edits.keys(), save))
        // A different tab may have opened or changed while the files or the session were being written.
        return await persist() && !edits.size && !blocked()
    }

    return {edit, save, flush, blockers, dirty: (id: string) => edits.has(id)}
}

export const SESSION_SAVES: InjectionKey<SessionSaves> = Symbol('session-saves')
