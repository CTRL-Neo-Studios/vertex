import type {SessionContext} from '#shared/plugin/api'
import {isPlainTextFile} from '#shared/plugin/files'
import {nameMatcher, type Mark} from '#shared/plugin/text'
import type {Row} from './finder'
import {jumpTo} from './jump'
import {lineNow, passageOf, passagesIn, type Passage} from './passages'

/** A file as the palette lists it. */
export interface Note {
    uuid: string
    /** Without `.md`; other files keep their extension. */
    name: string
    file: string
    folder: string
    modified: number
    text: boolean
}

export interface TextReply {
    hits: (Passage & {uuid: string})[]
    more: number
}

/** Hits asked of the text search. */
const HITS = 200

/** Where `query`'s letters are in a name. */
export function markIn(text: string, query: string) {
    const marks: Mark[] = []
    nameMatcher(query)(text, marks)
    return marks
}

/** A workspace's notes as the palette finds them: by name, and by what they say. */
export function useNotes(session: SessionContext) {
    const {t} = useNuxtApp().$i18n

    // Plain rows, read again only after the index changed: going through 10,000 reactive entries for each key would be felt.
    const changes = shallowRef(0)
    session.index.onChange(() => { changes.value++ })
    const files = computed(() => {
        void changes.value
        const notes = new Map<string, Note>(), names = new Map<string, number>()
        for (const entry of session.index.files()) {
            const file = toRaw(entry)
            if (file.isFolder) continue
            const text = isPlainTextFile(file.fileExt), slash = file.relativePath.lastIndexOf('/')
            const name = file.fileExt === 'md' ? file.fileName.slice(0, -3) : file.fileName
            notes.set(file.uuid, {uuid: file.uuid, name, file: file.fileName, folder: slash < 0 ? '' : file.relativePath.slice(0, slash), modified: new Date(file.modifiedTime).getTime(), text})
            names.set(name, (names.get(name) ?? 0) + 1)
        }
        return {notes, names}
    })
    const latest = computed(() => [...files.value.notes.values()].sort((a, b) => b.modified - a.modified))
    // The tabs know what was shown last only while they're open.
    const used = ref([...session.tabs.recent()])
    watch(() => session.tabs.active(), id => {
        if (id) used.value = [id, ...used.value.filter(other => other !== id)]
    }, {immediate: true})

    /** One search at a time: Rust reads every note for each, and can't be stopped halfway. */
    let scan: Promise<unknown> | undefined

    return {
        files,
        /** Those shown last, then those changed last, without the one that's open. */
        recent(limit: number) {
            const shown = session.tabs.active(), {notes} = files.value
            const found = used.value.flatMap(id => id === shown ? [] : notes.get(id) ?? []).slice(0, limit)
            for (const note of latest.value) {
                if (found.length >= limit) break
                if (note.uuid !== shown && !found.includes(note) && session.index.capabilities(note.uuid).text) found.push(note)
            }
            return found
        },
        /** A note's name, with its folder when another has the same. */
        nameOf: ({name, folder}: Note) => folder && files.value.names.get(name)! > 1 ? `${folder}/${name}` : name,
        /** Once the search before it is through; `undefined` when it's no longer wanted by then. */
        async findText(text: string, signal: AbortSignal): Promise<TextReply | undefined> {
            while (scan) await scan
            if (signal.aborted) return
            const request = session.index.search(text, {text: true, limit: HITS})
            scan = request.then(() => { scan = undefined }, () => { scan = undefined })
            const {hits, more} = await request
            // An open note is searched as it stands, with what isn't saved yet.
            const live = new Map(session.tabs.list().flatMap(({id, kind}) => {
                const now = !kind && files.value.notes.get(id)?.text ? session.editor.content(id) : undefined
                return now === undefined ? [] : [[id, now]]
            }))
            return {
                hits: [
                    ...[...live].flatMap(([uuid, now]) => passagesIn(now, text).map(passage => ({...passage, uuid}))),
                    ...hits.flatMap(({path, line, snippet}) => {
                        const uuid = session.index.byPath(`${session.session.rootPath}/${path}`)?.uuid
                        return uuid && !live.has(uuid) ? [{...passageOf(line!, snippet!), uuid}] : []
                    }),
                ],
                more,
            }
        },
        /** Hits by what they are: headings, without a note's title, which says its name again, and lines. */
        sorted(hits: TextReply['hits']) {
            const {notes} = files.value, there = hits.filter(hit => notes.has(hit.uuid))
            return {
                titles: there.filter(hit => hit.level && !(hit.level === 1 && hit.text === notes.get(hit.uuid)!.name)),
                lines: there.filter(hit => !hit.level),
            }
        },
        noteRow(note: Note, query: string): Row {
            const {uuid} = note
            return {
                key: `note:${uuid}`,
                icon: session.files.iconFor(note.file) ?? (note.text ? 'i-lucide-file-text' : 'i-lucide-file'),
                label: note.name, marks: markIn(note.name, query), meta: note.folder,
                verb: t('plugins.palette.open'),
                run: () => session.tabs.open(uuid),
                ready: () => !!session.index.byUuid(uuid),
                inside: note.text ? uuid : undefined,
                actions: () => session.files.menuFor([uuid], {open: true}),
            }
        },
        passageRow(uuid: string, passage: Passage, meta: string, query: string): Row {
            const {line, text, level} = passage
            // The words themselves, not letters that happen to be in order.
            const at = text.toLowerCase().indexOf(query.toLowerCase())
            return {
                key: `line:${uuid}:${line}`,
                icon: level ? `i-lucide-heading-${level}` : 'i-lucide-text-search',
                label: text, meta,
                marks: query && at >= 0 ? [[at, at + query.length]] : level ? markIn(text, query) : [],
                verb: t('plugins.palette.goTo'),
                run: () => jumpTo(session, uuid, passage, query),
                ready: async () => lineNow((await session.documents.read(uuid)).text.split('\n'), passage) !== undefined,
            }
        },
    }
}
