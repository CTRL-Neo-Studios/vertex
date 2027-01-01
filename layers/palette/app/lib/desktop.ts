import {Channel, invoke} from '@tauri-apps/api/core'
import type {SessionContext} from '#shared/plugin/api'
import {bestMatches} from '#shared/plugin/text'
import {LETTERS, ROWS, type Row} from './finder'
import {useNotes} from './notes'
import {open} from './open'

/**
 * The palette over other apps (the kernel's `desktop.rs`): what's typed in its window is asked of every open workspace's
 * window, which finds in its own and sends names back, never what a row does. Chosen, a row runs where it was found.
 */
export const desktop = <T>(command: string, args?: Record<string, unknown>) => invoke<T>(`plugin:vertex|desktop_${command}`, args)

/** A row without what it does. */
export type Found = Pick<Row, 'key' | 'icon' | 'label' | 'marks' | 'meta' | 'verb'>
export type Part = 'notes' | 'text'
export interface Answer {
    part: Part
    rows: Found[]
    total: number
    loose?: boolean
    failed?: boolean
}

/** To a workspace's window. `text`: typing has paused. `end`: nothing found so far runs any more. */
type Request = {kind: 'search', search: string, query: string} | {kind: 'text', search: string} | {kind: 'run', search: string, row: string} | {kind: 'end'}

/** Headings before the lines of text, in the rows sent. */
const TITLES = 15
/** As much of a line as any window shows. */
const LENGTH = 300

/** Answers for this window's workspace, for as long as the window is there. */
export function serveDesktop(session: SessionContext) {
    const {t} = useNuxtApp().$i18n
    const toast = useToast()
    const {files, recent, nameOf, findText, sorted, noteRow, passageRow} = useNotes(session)
    let current: {search: string, query: string, rows: Map<string, Row>, stop: AbortController} | undefined

    async function answer(found: NonNullable<typeof current>, part: Part, find: () => Promise<Omit<Answer, 'rows' | 'part'> & {rows: Row[]}>) {
        let answer: Answer
        try {
            const {rows, ...rest} = await find()
            for (const row of rows) found.rows.set(row.key, row)
            answer = {...rest, part, rows: rows.map(({key, icon, label, marks, meta, verb}) => ({key, icon, label: label.slice(0, LENGTH), marks: marks?.filter(([from]) => from < LENGTH), meta, verb}))}
        } catch (error) {
            console.error('[palette] for the desktop:', error)
            answer = {part, rows: [], total: 0, failed: true}
        }
        // The palette may have moved on or hidden meanwhile: then nobody's waiting.
        if (!found.stop.signal.aborted) await desktop('answer', {search: found.search, answer}).catch(() => {})
    }
    const names = (query: string) => async () => {
        const {found, total, loose} = query ? bestMatches(files.value.notes.values(), query, note => note.name, ROWS)
            : {found: recent(ROWS), total: 0, loose: false}
        return {rows: found.map(note => noteRow(note, query)), total, loose}
    }
    const text = (query: string, signal: AbortSignal) => async () => {
        const reply = await findText(query, signal)
        const {titles, lines} = sorted(reply?.hits ?? []), {notes} = files.value
        return {
            rows: [...titles.slice(0, TITLES), ...lines].slice(0, ROWS).map(hit => passageRow(hit.uuid, hit, nameOf(notes.get(hit.uuid)!), query)),
            total: titles.length + lines.length + (reply?.more ?? 0),
        }
    }

    async function run(row: Row | undefined) {
        const ready = row && await (async () => row.ready?.() ?? true)().catch(() => false)
        open.value = false
        if (ready) await row.run()
        else toast.add({title: t('plugins.palette.gone'), description: row?.label, color: 'warning', icon: 'i-lucide-file-x'})
    }

    const requests = new Channel<Request>()
    requests.onmessage = request => {
        const found = current && 'search' in request && request.search === current.search ? current : undefined
        if (request.kind === 'run') return void run(found?.rows.get(request.row))
        if (request.kind === 'text') {
            if (found && found.query.length >= LETTERS) void answer(found, 'text', text(found.query, found.stop.signal))
            return
        }
        current?.stop.abort()
        current = request.kind === 'search' ? {search: request.search, query: request.query, rows: new Map(), stop: new AbortController()} : undefined
        if (current) void answer(current, 'notes', names(current.query))
    }
    return desktop('serve', {requests})
}
