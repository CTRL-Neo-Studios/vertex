import {frontmatterRange} from "@type32/codemirror-rich-obsidian-editor";
import type {DocumentEdit, SessionContext} from "#shared/plugin/api";
import {obsidianYaml, setFrontmatterProperty} from "#shared/plugin/vault";

/** One property change: the note (workspace-relative path), the frontmatter key, the new value (null empties it). */
export interface PropertyEdit {
    path: string
    key: string
    value: unknown
}

const yaml = obsidianYaml(frontmatterRange)

export async function propertyEdits(edits: PropertyEdit[], uuidOf: (path: string) => string | undefined, read: SessionContext['documents']['read'], conflict: string) {
    // Resolve the entire selection before the first read: a later row could move while we wait.
    const targets = Array.from(Map.groupBy(edits, e => e.path), ([path, changes]) => {
        const uuid = uuidOf(path)
        if (!uuid) throw new Error(`${path}: ${conflict}`)
        return {path, uuid, changes}
    })
    const notes: DocumentEdit[] = []
    for (const {path, uuid, changes} of targets) {
        const snapshot = await read(uuid)
        if (snapshot.path !== path) throw new Error(`${path}: ${conflict}`)
        let text = snapshot.text
        for (const {key, value} of changes) text = setFrontmatterProperty(text, key, value, yaml)
        notes.push({snapshot, text})
    }
    return notes
}

/**
 * Writes note properties from a base (cell edits, paste, clear), as one undo step per call in the workspace's history
 * (⌘Z in the table, or Files' Undo). Notes keep everything but the changed keys, read and written as Obsidian does
 * (`obsidianYaml`).
 */
export function useNoteProperties({session, index, files, documents}: SessionContext) {
    const {t} = useI18n()
    const toast = useToast()

    async function setProperties(edits: PropertyEdit[]) {
        try {
            const notes = await propertyEdits(edits, path => index.byPath(`${session.rootPath}/${path}`)?.uuid, documents.read, t('plugins.bases.changed'))
            const keys = [...new Set(edits.map(e => e.key))]
            await documents.apply(notes, t('plugins.bases.editStep', {name: keys.join(', ')}, keys.length), 'files')
        } catch (error) {
            // Vertex already named the changed notes and offered Files Undo.
            if (error instanceof Error && 'applied' in error && Array.isArray(error.applied) && error.applied.length) return
            toast.add({title: t('plugins.bases.saveFailed'), description: String(error), color: 'error', icon: 'lucide:circle-alert'})
        }
    }

    return {setProperties, undo: files.undo, redo: files.redo}
}
