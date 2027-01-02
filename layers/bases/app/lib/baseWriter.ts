import type {DocumentSnapshot, SessionContext} from "#shared/plugin/api";

/** Serialize edits from one embed or popover. A later draft builds on our last save, never an intervening edit. */
export function baseWriter(documents: Pick<SessionContext['documents'], 'read' | 'apply'>, initial: DocumentSnapshot, label: string, conflict: string) {
    let snapshot: DocumentSnapshot | undefined = initial
    let expected = initial.text
    let saving = Promise.resolve()
    return (text: string) => {
        async function write() {
            const current = snapshot ?? await documents.read(initial.uuid)
            if (current.path !== initial.path || current.text !== expected) throw new Error(conflict)
            snapshot = undefined
            await documents.apply([{snapshot: current, text}], label)
            expected = text
        }
        return saving = saving.then(write, write)
    }
}
