import type {PaletteAnswer, PaletteGroupDef, PaletteItem, RegisteredPaletteWidget, SessionContext, SettingsHit} from '#shared/plugin/api'
import {bestMatches, nameMatcher, type BestMatches} from '#shared/plugin/text'
import {writeText} from '@tauri-apps/plugin-clipboard-manager'
import {paletteContext} from '../plugin'
import {desktop} from './desktop'
import {type Finder, LETTERS, ROWS, type Row, type Section, usePlaces, useSelection, withoutLoose} from './finder'
import {markIn, useNotes, type TextReply} from './notes'
import {firstTab, open} from './open'
import {passageOf, passagesIn, type Passage} from './passages'

interface Inside {
    uuid: string
    text: string
    headings: (Passage & {level: number, parent?: string})[]
}

/** The last answer of something that takes time; `value` stays while the next one is looked for. */
interface Reply {
    state: 'searching' | 'done' | 'failed'
    value?: unknown
}

/** How long typing has to pause before what takes time is asked. */
const PAUSE = 120
/** Lines of one note in its Text tab. */
const LINES = 200
/** How long a widget may take. */
const PATIENCE = 1000

/** Vertex's commands All offers before anything is typed; New folder and plugins' that have keys follow. */
const FIRST = ['view.toggleLeftPanel', 'view.toggleRightPanel', 'app.settings', 'view.closeTab', 'file.save']

const NOTHING: BestMatches<never> = {found: [], total: 0, loose: false}

/** The palette's state for one session window: what's typed, where it looks, what it found and which row is selected. */
export function usePalette(session: SessionContext): Finder {
    const {t} = useI18n()
    const toast = useToast()
    const documents = useDocumentUtils()
    const ctx = paletteContext()
    const {files, recent, nameOf, findText, sorted, noteRow, passageRow} = useNotes(session)
    const places = usePlaces(), {place, query} = places
    const scope = computed(() => place.value.scope)

    // Commands: New for each kind of file, the menu's commands and plugins'.
    const allCommands = computed(() => open.value ? session.commands.list().filter(command => command.palette) : [])
    const commandRows = computed<Row[]>(() => [
        ...(open.value ? session.files.newItems() : []).map((item): Row => ({
            key: `new:${item.label}`, icon: item.icon, label: item.label, kbds: item.kbds, verb: t('plugins.palette.run'), run: () => item.onSelect?.(),
        })),
        // New note and New folder are among the above.
        ...allCommands.value.filter(({id}) => id !== 'file.newFolder' && id !== 'file.newNote').map(({id, label, icon, accelerator, enabled}): Row => {
            const now = () => session.commands.list().find(command => command.id === id)
            return {
                key: `command:${id}`, icon: icon ?? 'i-lucide-square-chevron-right', label: t(label),
                kbds: accelerator?.split('+').map(key => key === 'CmdOrCtrl' ? 'meta' : key.toLowerCase()),
                disabled: enabled && !enabled(), verb: t('plugins.palette.run'),
                run: () => now()?.run(),
                ready: () => {
                    const command = now()
                    return !!command && (command.enabled?.() ?? true)
                },
            }
        }),
    ])
    const firstCommands = computed(() => {
        const [note, ...others] = commandRows.value
        const byKey = new Map(others.filter(row => row.kbds && !row.disabled).map(row => [row.key, row]))
        const rest = [...byKey.values()].filter(({key}) => key.startsWith('new:') || key.split(':').length > 2)
        return [note, ...FIRST.map(id => byKey.get(`command:${id}`)), ...rest].filter(row => !!row).slice(0, 8)
    })

    // Plugins' groups. What throws is left out, and named once.
    const complained = new Set<string>()
    function complain(id: string, error: unknown) {
        if (complained.has(id)) return
        complained.add(id)
        console.error(`[palette] ${id} was left out:`, error)
    }
    /** `draw(def)` for each contribution, without those that throw. */
    const sound = <T extends {id: string}, R>(defs: readonly T[], draw: (def: T) => R) => defs.flatMap(def => {
        try {
            return [draw(def)]
        } catch (error) {
            complain(def.id, error)
            return []
        }
    })
    const groups = computed(() => sound(open.value ? [...session.commands.paletteGroups()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50)) : [],
        group => ({id: `group:${group.id}`, label: group.label(), group})))
    function itemRow(group: PaletteGroupDef, item: PaletteItem, searched: boolean): Row {
        return {
            key: `${group.id}:${item.id}`, icon: item.icon ?? 'i-lucide-puzzle', label: item.label, marks: markIn(item.label, query.value),
            meta: item.meta ?? item.description, kbds: item.kbds, disabled: item.disabled,
            verb: item.verb ?? t('plugins.palette.run'),
            run: () => item.onSelect(),
            ready: () => session.commands.paletteGroups().includes(group) && (searched || group.items().some(now => now.id === item.id && !now.disabled)),
            actions: item.actions && (() => sound([item], () => item.actions!()).flat()),
        }
    }

    // What takes time. An answer that comes after the query it was for has changed is dropped (`signal`).
    const replies = shallowReactive(new Map<string, Reply>())
    const again = shallowRef(0)
    async function ask(id: string, signal: AbortSignal, pause: number, find: () => unknown, failed: (error: unknown) => void) {
        replies.set(id, {state: 'searching', value: replies.get(id)?.value})
        let reply: Reply
        try {
            if (pause) await new Promise(resolve => setTimeout(resolve, pause))
            if (signal.aborted) return
            reply = {state: 'done', value: await find()}
        } catch (error) {
            reply = {state: 'failed'}
            if (!signal.aborted) failed(error)
        }
        if (!signal.aborted) replies.set(id, reply)
    }

    async function lookThrough(uuid: string): Promise<Inside> {
        const {text} = await session.documents.read(uuid)
        const name = files.value.notes.get(uuid)?.name, path: string[] = []
        let line = 1, from = 0
        const headings = documents.getTableOfContents(text).map(({level, text: label, from: at}) => {
            for (let next = text.indexOf('\n', from); next >= 0 && next < at; next = text.indexOf('\n', from)) {
                line++
                from = next + 1
            }
            path.length = level - 1
            const parent = path.findLast(title => title)
            // Nothing is said by being under the note's own title.
            path[level - 1] = level === 1 && label === name ? '' : label
            return {...passageOf(line, `${'#'.repeat(level)} ${label}`), level, parent}
        })
        return {uuid, text, headings}
    }

    const off = computed(() => ctx.config.value.off ?? {})
    const widgets = computed(() => sound(open.value ? ctx.commands.paletteWidgets().filter(({id}) => !(id in off.value)) : [],
        widget => ({id: widget.id, label: widget.label(), widget})))
    const answers = shallowReactive(new Map<string, PaletteAnswer>())
    async function answer(widget: RegisteredPaletteWidget, text: string, signal: AbortSignal) {
        const {id} = widget
        const wait = new AbortController()
        try {
            const given = widget.answer(text, AbortSignal.any([signal, wait.signal]))
            // An answer that's there at once is drawn with the letter that asked for it.
            if (!(given instanceof Promise)) {
                if (given) answers.set(id, given)
                else answers.delete(id)
                return
            }
            answers.delete(id)
            const late = setTimeout(() => wait.abort(), PATIENCE)
            const found = await given.finally(() => clearTimeout(late))
            if (found && !signal.aborted && !wait.signal.aborted) answers.set(id, found)
        } catch (error) {
            if (signal.aborted || wait.signal.aborted) return
            answers.delete(id)
            complain(id, error)
        }
    }

    watch([open, query, scope, groups, widgets, again], ([shown, text, note], _, onCleanup) => {
        if (!shown) {
            replies.clear()
            answers.clear()
        }
        if (!shown || note) return
        const stop = new AbortController(), {signal} = stop
        onCleanup(() => stop.abort())
        if (text.length >= LETTERS) void ask('text', signal, PAUSE, () => findText(text, signal), error => console.error('[palette] note text:', error))
        else replies.delete('text')
        // The first one loads what it looks through: not in the frame the palette opens.
        void ask('settings', signal, text ? 0 : PAUSE, () => ctx.settings.search(text, ROWS), error => console.error('[palette] settings:', error))
        for (const {id, group} of groups.value) {
            if (text && group.search) void ask(id, signal, PAUSE, () => group.search!(text, {signal, limit: ROWS}), error => complain(id, error))
            else replies.delete(id)
        }
        for (const id of answers.keys()) if (!text || !widgets.value.some(widget => widget.id === id)) answers.delete(id)
        if (text) for (const {widget} of widgets.value) void answer(widget, text, signal)
    })
    watch([open, scope, again], ([shown, note], _, onCleanup) => {
        if (!shown || !note) return
        const stop = new AbortController()
        onCleanup(() => stop.abort())
        void ask('inside', stop.signal, 0, () => lookThrough(note), error => console.error('[palette] could not read the note:', error))
    })

    // Sections, each with the best of its kind; All takes a few of each.
    const all = computed(() => place.value.tab === 'all')
    const best = <T>(items: Iterable<T>, name: (item: T) => string, few: number) =>
        query.value ? bestMatches(items, query.value, name, all.value ? few : ROWS) : NOTHING

    const scopeNote = computed(() => files.value.notes.get(scope.value ?? ''))
    const inside = computed((): Section[] => {
        const reply = replies.get('inside'), found = reply?.value as Inside | undefined
        const {uuid, text, headings} = found?.uuid === scope.value && found ? found : {uuid: '', text: '', headings: []}
        const titles = query.value ? best(headings, heading => heading.text, 8) : {found: headings, total: headings.length, loose: false}
        const lines = query.value ? passagesIn(text, query.value).filter(passage => !headings.some(heading => heading.line === passage.line)) : []
        return [
            {id: 'headings', label: t('plugins.palette.headings'), total: titles.total, loose: titles.loose, rows: titles.found.map(heading => passageRow(uuid, heading, heading.parent ?? '', query.value))},
            {
                id: 'text', label: t('plugins.palette.inNote'), total: lines.length, failed: reply?.state === 'failed' ? t('plugins.palette.failed') : undefined,
                rows: lines.slice(0, all.value ? 20 : LINES).map(passage => {
                    const above = headings.findLast(heading => heading.line < passage.line)
                    return passageRow(uuid, passage, above?.text === scopeNote.value?.name ? '' : above?.text ?? '', query.value)
                }),
            },
        ]
    })

    const everywhere = computed((): Section[] => {
        const {notes} = files.value
        const named = best(notes.values(), note => note.name, 5)
        const noteRows: Section = query.value
            ? {id: 'notes', label: t('plugins.palette.notes'), rows: named.found.map(note => noteRow(note, query.value)), total: named.total, loose: named.loose}
            : {id: 'notes', label: t('plugins.palette.recent'), rows: recent(all.value ? 5 : ROWS).map(note => noteRow(note, ''))}

        const reply = replies.get('text'), text = reply?.value as TextReply | undefined
        const wanted = query.value.toLowerCase()
        // Until the next answer is in, what the last one found that still fits.
        const {titles, lines} = sorted((text?.hits ?? []).filter(hit => reply!.state === 'done' || hit.text.toLowerCase().includes(wanted)))
        const hitRows = (found: TextReply['hits'], few: number) =>
            found.slice(0, all.value ? few : ROWS).map(hit => passageRow(hit.uuid, hit, nameOf(notes.get(hit.uuid)!), query.value))
        const inText: Section[] = [
            {id: 'headings', label: t('plugins.palette.headings'), rows: hitRows(titles, 3), total: titles.length},
            {
                id: 'text', label: t('plugins.palette.inNotes'), rows: hitRows(lines, 4),
                total: lines.length + (reply?.state === 'done' ? text!.more : 0), failed: reply?.state === 'failed' ? t('plugins.palette.failed') : undefined,
            },
        ]

        const commands = best(commandRows.value, row => row.label, 4)
        const plugins = sound(groups.value, ({id, label, group}): Section => {
            const section = {id, label}
            if (query.value && group.search) {
                const late = replies.get(section.id), fits = nameMatcher(query.value)
                const items = ((late?.value ?? []) as PaletteItem[]).filter(item => late!.state === 'done' || fits(item.label))
                return {...section, rows: items.slice(0, all.value ? 3 : ROWS).map(item => itemRow(group, item, true))}
            }
            const items = group.items()
            const {found, total, loose} = query.value ? best(items, item => item.label, 3) : {found: items.slice(0, all.value ? 3 : ROWS), total: items.length, loose: false}
            return {...section, rows: found.map(item => itemRow(group, item, false)), total, loose}
        })
        const own = new Set(groups.value.filter(({group}) => group.tab).map(({id}) => id))
        const settings = query.value || !all.value ? (replies.get('settings')?.value ?? []) as SettingsHit[] : []
        const names: Section[] = [
            {
                id: 'commands', label: t('plugins.palette.commands'), total: commands.total, loose: commands.loose,
                rows: query.value ? commands.found.map(row => ({...row, marks: markIn(row.label, query.value)})) : all.value ? firstCommands.value : commandRows.value,
            },
            ...plugins.filter(section => !own.has(section.id)),
            {
                id: 'settings', label: t('plugins.palette.settings.name'),
                rows: settings.slice(0, all.value ? 3 : ROWS).map(hit => ({
                    key: `setting:${hit.id}`, icon: hit.icon ?? 'i-lucide-settings', label: hit.label, marks: markIn(hit.label, query.value),
                    meta: hit.page !== hit.label ? hit.page : all.value ? t('plugins.palette.settings.name') : undefined, verb: t('plugins.palette.open'), run: () => hit.open(),
                })),
            },
        ]
        // Text comes under the notes. When only something else has the name, that comes first, and stays put when the text arrives.
        return [noteRows, ...(noteRows.rows.length ? [...inText, ...names] : [...names, ...inText]), ...plugins.filter(section => own.has(section.id))]
    })

    const tabs = computed(() => [
        {id: 'all', label: t('plugins.palette.all')},
        ...(scope.value ? [
            {id: 'headings', label: t('plugins.palette.headings')},
            {id: 'text', label: t('plugins.palette.text')},
        ] : [
            {id: 'notes', label: t('plugins.palette.notes')},
            {id: 'text', label: t('plugins.palette.text')},
            {id: 'commands', label: t('plugins.palette.commands')},
            {id: 'settings', label: t('plugins.palette.settings.name')},
            ...groups.value.filter(({group}) => group.tab),
        ]),
    ])

    const sections = computed(() => {
        if (!open.value) return []
        const {tab} = place.value
        const own = new Set(tabs.value.map(({id}) => id))
        const shown = (scope.value ? inside.value : everywhere.value).filter(({id, rows, failed}) => (rows.length || failed) && (
            tab === 'all' ? query.value || !id.startsWith('group:') || !own.has(id)
                : id === tab || (tab === 'text' && !scope.value && id === 'headings')
                    // A group without a tab is commands of its plugin's.
                    || (tab === 'commands' && id.startsWith('group:') && !own.has(id))))
        return all.value ? withoutLoose(shown) : shown
    })

    const cards = computed<Row[]>(() => all.value && !scope.value ? widgets.value.flatMap(({id, label, widget}): Row[] => {
        const given = answers.get(id)
        if (!given) return []
        const {run, copy, verb} = given
        return [{
            key: `card:${id}`, label, card: {widget, answer: given}, disabled: !run && copy === undefined,
            verb: run ? verb ?? t('plugins.palette.run') : t('plugins.palette.copy'),
            run: () => run ? given.run!() : copyText(copy!),
            ready: () => widgets.value.some(now => now.widget === widget),
            actions: () => [
                ...(run && copy !== undefined ? [[{label: t('plugins.palette.copy'), icon: 'i-lucide-copy', onSelect: () => copyText(copy)}]] : []),
                [{label: t('plugins.palette.turnOff', {name: label}), icon: 'i-lucide-eye-off', onSelect: () => ctx.config.set({off: {...off.value, [id]: label}})}],
            ],
        }]
    }) : [])
    async function copyText(text: string) {
        await writeText(text)
        toast.add({title: t('plugins.palette.copied', {text}), color: 'success', icon: 'i-lucide-circle-check'})
    }

    const selection = useSelection(places, tabs, sections, cards)

    /** What had the focus before the palette. */
    let before: HTMLElement | undefined
    watch(open, shown => {
        if (!shown) return
        const {activeElement} = document
        // Opened again while it's still leaving, it's the palette's own field.
        if (!activeElement?.closest('[data-part=palette]')) before = activeElement instanceof HTMLElement ? activeElement : undefined
        places.reset({query: '', tab: firstTab()})
    }, {flush: 'sync'})
    // The focus goes back as it closes, not once it has left the screen: what you type next is the note's, and a dialog
    // opened from here returns it there.
    watch(open, shown => {
        const {activeElement} = document
        if (!shown && before?.isConnected && (activeElement === document.body || activeElement?.closest('[data-part=palette]'))) before.focus({preventScroll: true})
    }, {flush: 'post'})

    /** Closes the palette and does it, if the row is still there; else looks again. */
    async function run(row: Row, action: () => unknown = () => row.run()) {
        if (row.disabled) return
        const ready = await (async () => row.ready?.() ?? true)().catch(() => false)
        if (!open.value) return
        if (!ready) {
            again.value++
            return
        }
        open.value = false
        await nextTick()
        await action()
    }

    const searching = computed(() => [...replies].some(([id, {state}]) => state === 'searching' && (id === 'inside') === !!scope.value))

    /** The open one, which could be looked inside. */
    const openNote = computed(() => {
        const note = files.value.notes.get(session.tabs.active() ?? '')
        return note?.text ? note : undefined
    })

    return {
        ...places, ...selection, open, tabs, sections, cards, searching, run,
        scope: scopeNote,
        scopes: computed(() => [
            {label: t('plugins.palette.workspace'), icon: 'i-lucide-folder', type: 'checkbox', checked: !scope.value, onSelect: places.leave},
            {
                label: t('plugins.palette.thisNote'), description: openNote.value?.name, icon: 'i-lucide-file-text', type: 'checkbox',
                checked: !!scopeNote.value && scopeNote.value === openNote.value, disabled: !openNote.value,
                onSelect: () => { if (openNote.value && openNote.value !== scopeNote.value) selection.lookInside(openNote.value.uuid, {query: place.value.query}) },
            },
            // Another window's: this one never learns what the other workspaces found.
            {
                label: t('plugins.palette.everyWorkspace'), icon: 'i-lucide-layers', type: 'checkbox', checked: false, kbds: ctx.commands.keys('desktop'),
                onSelect: () => {
                    open.value = false
                    void desktop('toggle', {query: place.value.query})
                },
            },
        ]),
        words: computed(() => ({
            placeholder: t(scope.value ? 'plugins.palette.placeholderNote' : 'plugins.palette.placeholder'),
            everywhere: t('plugins.palette.workspace'),
            idle: t(place.value.tab !== 'text' ? 'plugins.palette.nothing' : scope.value ? 'plugins.palette.typeForNote' : 'plugins.palette.typeForText'),
        })),
    }
}
