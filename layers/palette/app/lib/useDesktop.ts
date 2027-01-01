import {Channel, invoke} from '@tauri-apps/api/core'
import {listen} from '@tauri-apps/api/event'
import {until} from '@vueuse/core'
import {bestMatches, nameMatcher} from '#shared/plugin/text'
import {type Answer, desktop, type Found, type Part} from './desktop'
import {type Finder, LETTERS, ROWS, type Row, type Section, usePlaces, useSelection, withoutLoose} from './finder'
import {markIn} from './notes'

/** A workspace, or a single file, with a window or opened before. */
interface Workspace {
    uuid: string
    path: string
    file: boolean
    open: boolean
    name: string
    folder: string
}

type Message = {kind: 'shown', query: string} | {kind: 'hidden'} | {kind: 'answer', search: string, session: string, answer: Answer}

/** A workspace's row is `of` its window's answer. */
type DesktopRow = Row & {of?: string}

/** Vertex's own commands that need no workspace (`DESKTOP_ACTIONS`): the start window runs them. */
const ACTIONS = [
    {id: 'file.newFile', label: 'app.commands.newFile', icon: 'i-lucide-file-plus-2'},
    {id: 'file.newWorkspace', label: 'app.commands.newWorkspace', icon: 'i-lucide-folder-plus'},
    {id: 'file.openFile', label: 'app.commands.openFile', icon: 'i-lucide-file'},
    {id: 'file.openFolder', label: 'app.commands.openFolder', icon: 'i-lucide-folder-open'},
]
/** How long a workspace may take to answer before the palette says so. */
const PATIENCE = 3000

/** The palette over other apps: every open workspace, each by its own window's answers, and switching between them. */
export function useDesktop() {
    const {t} = useI18n()
    const open = ref(false)
    const places = usePlaces(), {place, query} = places
    const again = shallowRef(0)

    const workspaces = shallowRef<Workspace[]>([])
    async function look() {
        const found = await desktop<Omit<Workspace, 'name' | 'folder'>[]>('places')
        workspaces.value = found.map(workspace => {
            const parts = workspace.path.split(/[\\/]/).filter(Boolean)
            return {...workspace, name: parts.at(-1) ?? workspace.path, folder: parts.at(-2) ?? ''}
        })
    }
    const here = computed(() => workspaces.value.filter(workspace => workspace.open && !workspace.file))
    const scope = computed(() => here.value.find(({uuid}) => uuid === place.value.scope))
    /** With its folder when another open one has the same name. */
    const nameOf = ({name, folder}: Workspace) => here.value.filter(other => other.name === name).length > 1 ? `${folder}/${name}` : name
    watch([scope, () => place.value.scope], ([there, wanted]) => { if (wanted && !there) places.leave() })

    // What the workspaces found. Rows of the last search stay until this one's are in, as far as they still fit.
    const answers = shallowReactive(new Map<string, Answer>())
    /** The workspaces this search was asked of, and the parts (`uuid:part`) they've answered. */
    const asked = shallowRef<string[]>()
    const fresh = shallowReactive(new Set<string>())
    const late = ref(false)
    let search = ''
    const parts = computed<Part[]>(() => query.value.length >= LETTERS ? ['notes', 'text'] : ['notes'])
    const searching = computed(() => wanted.value && !late.value && (!asked.value || asked.value.some(uuid => parts.value.some(part => !fresh.has(`${uuid}:${part}`)))))
    const wanted = computed(() => open.value && (!!query.value || !!scope.value || place.value.tab === 'notes'))
    /** Every workspace has named its notes, which is soon; their text comes later, and below. */
    const named = computed(() => !wanted.value || late.value || !!asked.value?.every(uuid => fresh.has(`${uuid}:notes`)))
    watch([wanted, query, () => scope.value?.uuid, () => here.value.map(({uuid}) => uuid).join(), again], async ([looking, text, only], _, onCleanup) => {
        search = crypto.randomUUID()
        const mine = search
        fresh.clear()
        late.value = false
        asked.value = undefined
        if (!looking) return answers.clear()
        const patience = setTimeout(() => { late.value = true }, PATIENCE)
        onCleanup(() => clearTimeout(patience))
        const found = await desktop<string[]>('search', {search: mine, query: text, only}).catch((): string[] => [])
        if (mine !== search) return
        asked.value = found
        for (const of of answers.keys()) if (!found.includes(of.split(':')[0]!)) answers.delete(of)
    })

    const rowOf = (uuid: string, of: string, found: Found): DesktopRow => ({
        ...found, of, key: `${uuid}:${found.key}`,
        run: () => desktop('run', {search, session: uuid, row: found.key}),
    })
    /** What the workspace answered, or the rows of its last answer that still fit. */
    function rowsOf(uuid: string, part: Part): {rows: Row[], total: number, loose?: boolean, failed?: boolean} {
        const of = `${uuid}:${part}`, answer = parts.value.includes(part) ? answers.get(of) : undefined
        if (!answer || (late.value && !fresh.has(of))) return {rows: [], total: 0}
        if (fresh.has(of)) return {...answer, rows: answer.rows.map(row => rowOf(uuid, of, row))}
        const text = query.value.toLowerCase(), fits = nameMatcher(text)
        return {...answer, rows: answer.rows.flatMap(row => {
            const at = row.label.toLowerCase().indexOf(text)
            if (part === 'text' ? at < 0 : !fits(row.label)) return []
            return rowOf(uuid, of, {...row, marks: part === 'text' ? [[at, at + text.length]] : markIn(row.label, text)})
        })}
    }
    const silent = (uuid: string) => late.value && !!asked.value?.includes(uuid) && !fresh.has(`${uuid}:notes`)

    const workspaceRow = (workspace: Workspace): Row => ({
        key: `workspace:${workspace.uuid}`, icon: workspace.file ? 'i-lucide-file-text' : 'i-lucide-folder',
        label: workspace.name, marks: markIn(workspace.name, query.value), meta: workspace.folder,
        verb: t(workspace.open ? 'plugins.palette.switchTo' : 'plugins.palette.open'),
        run: () => openWindow({kind: 'session', uuid: workspace.uuid, title: workspace.name}),
        inside: workspace.open && !workspace.file ? workspace.uuid : undefined,
    })
    const openWindow = (request: Record<string, string>) => invoke('plugin:vertex|window_open', {request})
    const actions = computed((): Row[] => [
        ...ACTIONS.map(({id, label, icon}) => ({key: `command:${id}`, icon, label: t(label), verb: t('plugins.palette.run'), run: () => desktop('command', {id})})),
        {key: 'command:app.settings', icon: 'i-lucide-settings', label: t('app.commands.settings'), verb: t('plugins.palette.open'), run: () => openWindow({kind: 'settings'})},
    ])

    const all = computed(() => place.value.tab === 'all')
    const inside = (uuid: string): Section[] => {
        const notes = rowsOf(uuid, 'notes'), text = rowsOf(uuid, 'text')
        return [
            {
                id: 'notes', label: t(query.value ? 'plugins.palette.notes' : 'plugins.palette.recent'), rows: notes.rows.slice(0, all.value && query.value ? 5 : ROWS),
                total: notes.total, loose: notes.loose, failed: silent(uuid) ? t('plugins.palette.silent') : undefined,
            },
            {id: 'text', label: t('plugins.palette.inNotes'), rows: text.rows.slice(0, all.value ? 8 : ROWS), total: text.total, failed: text.failed ? t('plugins.palette.failed') : undefined},
        ]
    }
    const everywhere = computed((): Section[] => {
        const {tab} = place.value, text = query.value
        /** All of them before anything is typed, `few` of those that were opened before. */
        function best<T>(items: T[], name: (item: T) => string, few: number, first = ROWS) {
            return text ? bestMatches(items, text, name, all.value ? few : ROWS) : {found: items.slice(0, all.value ? first : ROWS), total: 0, loose: false}
        }
        const commands = best(actions.value, ({label}) => label, 3)
        const places = [true, false].map((open): Section => {
            const {found, total, loose} = best(workspaces.value.filter(workspace => workspace.open === open), ({name}) => name, 3, open ? ROWS : 5)
            return {id: open ? 'workspaces' : 'workspaces-before', label: t(open ? 'plugins.palette.openNow' : 'plugins.palette.openedBefore'), rows: found.map(workspaceRow), total, loose}
        })
        // Each workspace by its name: that says whose a note is, and a slow one doesn't move the others' rows.
        const found = here.value.map((workspace): Section => {
            const {uuid} = workspace, notes = rowsOf(uuid, 'notes'), lines = rowsOf(uuid, 'text')
            const shown = {notes: tab !== 'text' && !(all.value && !text), lines: tab !== 'notes'}
            return {
                id: `in:${uuid}`, label: nameOf(workspace),
                rows: [...shown.notes ? notes.rows.slice(0, all.value ? 4 : ROWS) : [], ...shown.lines ? lines.rows.slice(0, all.value ? 4 : ROWS) : []],
                total: (shown.notes ? notes.total : 0) + (shown.lines ? lines.total : 0),
                loose: notes.loose && !(shown.lines && lines.rows.length),
                failed: silent(uuid) ? t('plugins.palette.silent') : shown.lines && lines.failed ? t('plugins.palette.failed') : undefined,
            }
        })
        const switching = all.value || tab === 'workspaces'
        /** Its name is being typed: to open that one comes before what merely has the word. */
        const meant = !!text && !!places[1]!.rows[0]?.label.toLowerCase().startsWith(text.toLowerCase())
        return [
            ...switching ? places.slice(0, meant ? 2 : 1) : [],
            ...all.value || tab === 'notes' || tab === 'text' ? found : [],
            ...switching && !meant ? places.slice(1) : [],
            ...all.value || tab === 'commands' ? [{
                id: 'commands', label: 'Vertex', total: commands.total, loose: commands.loose,
                rows: commands.found.map(row => ({...row, marks: markIn(row.label, text)})),
            }] : [],
        ]
    })

    const tabs = computed(() => [
        {id: 'all', label: t('plugins.palette.all')},
        ...scope.value ? [] : [{id: 'workspaces', label: t('plugins.palette.workspaces')}],
        {id: 'notes', label: t('plugins.palette.notes')},
        {id: 'text', label: t('plugins.palette.text')},
        ...scope.value ? [] : [{id: 'commands', label: t('plugins.palette.commands')}],
    ])
    const sections = computed(() => {
        if (!open.value) return []
        const {tab} = place.value
        const shown = (scope.value ? inside(scope.value.uuid).filter(({id}) => all.value || id === tab) : everywhere.value).filter(({rows, failed}) => rows.length || failed)
        return all.value && query.value ? withoutLoose(shown) : shown
    })
    const cards = computed<Row[]>(() => [])
    const selection = useSelection(places, tabs, sections, cards, () => named.value)

    /** Does it, by what the workspaces say now: until they've answered, what's on screen is for the letters before. */
    async function run(row: DesktopRow, action?: () => unknown) {
        /** Nobody picked it: it's whatever comes first. */
        const first = row.key === selection.selected.value?.key && row.key !== place.value.row
        const {of} = row, mine = search
        await until(() => mine !== search || ((!first || named.value) && (!of || fresh.has(of)))).toBe(true, {timeout: PATIENCE})
        if (!open.value || mine !== search) return
        const now = first ? selection.selected.value : selection.results.value.find(({key}) => key === row.key)
        try {
            await (action ?? now?.run)?.()
        } catch (error) {
            console.error('[palette]', error)
            await look()
            again.value++
        }
    }

    const finder: Finder = {
        ...places, ...selection, open, tabs, sections, cards, searching, run,
        scope: computed(() => scope.value && {name: nameOf(scope.value)}),
        scopes: computed(() => [
            {label: t('plugins.palette.everyWorkspace'), icon: 'i-lucide-layers', type: 'checkbox', checked: !scope.value, onSelect: places.leave},
            ...here.value.map(workspace => ({
                label: nameOf(workspace), icon: 'i-lucide-folder', type: 'checkbox' as const, checked: workspace === scope.value,
                onSelect: () => {
                    if (workspace === scope.value) return
                    places.leave()
                    selection.lookInside(workspace.uuid, {query: place.value.query})
                },
            })),
        ]),
        words: computed(() => ({
            placeholder: scope.value ? t('plugins.palette.placeholderIn', {name: nameOf(scope.value)}) : t('plugins.palette.placeholderEvery'),
            everywhere: t('plugins.palette.everyWorkspace'),
            idle: t(place.value.tab === 'text' ? 'plugins.palette.typeForText' : here.value.length ? 'plugins.palette.nothing' : 'plugins.palette.noneOpen'),
        })),
    }

    /** From now on the kernel shows and hides this window, and passes the answers on. `turned` runs at each, once the page has followed. */
    async function start(turned: (shown: boolean) => void) {
        // Whatever opens and closes meanwhile, in any window.
        await listen('vertex://sessions-changed', () => { if (open.value) void look() })
        await look()
        const messages = new Channel<Message>()
        messages.onmessage = async message => {
            if (message.kind === 'answer') {
                if (message.search !== search) return
                const of = `${message.session}:${message.answer.part}`
                answers.set(of, message.answer)
                return void fresh.add(of)
            }
            places.reset({query: message.kind === 'shown' ? message.query : '', tab: 'all'})
            open.value = message.kind === 'shown'
            if (open.value) void look()
            await nextTick()
            turned(open.value)
        }
        await desktop('page', {messages})
    }
    return {finder, start}
}
