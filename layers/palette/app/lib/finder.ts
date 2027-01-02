import type {DropdownMenuItem} from '@nuxt/ui'
import type {PaletteAnswer, PluginMenuItem, RegisteredPaletteWidget} from '#shared/plugin/api'
import type {Mark} from '#shared/plugin/text'
import {computed, ref, shallowRef, watch, type ComputedRef, type Ref} from 'vue'

/** Something the palette can run: a result, or a widget's card (with its `answer`). */
export interface Row {
    /** Unique, and the same for the same thing in the next search. */
    key: string
    icon?: string
    label: string
    marks?: Mark[]
    meta?: string
    kbds?: string[]
    disabled?: boolean
    /** What Enter does, for the bar. */
    verb: string
    run(): unknown
    /** Asked just before it runs: whether it's still there and allowed. */
    ready?(): boolean | Promise<boolean>
    actions?(): PluginMenuItem[][]
    /** What the right arrow looks inside: a note's uuid, or a workspace's. */
    inside?: string
    card?: {widget: RegisteredPaletteWidget, answer: PaletteAnswer}
}

export interface Section {
    id: string
    label: string
    rows: Row[]
    /** How many there are, when that's more than the rows. */
    total?: number
    /** What to say when it couldn't be searched. */
    failed?: string
    /** Its rows only have the query's letters, in order. */
    loose?: boolean
}

/** Where the palette is: what Back returns to. */
export interface Place {
    query: string
    tab: string
    /** What's being looked inside. */
    scope?: string
    /** The row to select once it's there. */
    row?: string
}

/** What the palette's box draws and drives: one workspace's (`usePalette`), or every open one's (`useDesktop`). */
export interface Finder {
    open: Ref<boolean>
    place: Ref<Place>
    query: ComputedRef<string>
    tabs: ComputedRef<{id: string, label: string}[]>
    sections: ComputedRef<Section[]>
    cards: ComputedRef<Row[]>
    results: ComputedRef<Row[]>
    selected: ComputedRef<Row | undefined>
    /** What's on screen as selected: Enter is for that one, even if the list has just moved on without it. */
    drawn: Ref<Row | undefined>
    searching: ComputedRef<boolean>
    /** What's being looked inside. */
    scope: ComputedRef<{name: string} | undefined>
    scopes: ComputedRef<DropdownMenuItem[]>
    /** `idle` is said when nothing is typed and there's nothing to show. */
    words: ComputedRef<{placeholder: string, everywhere: string, idle: string}>
    type(value: string): void
    show(tab: string): void
    nextTab(step: number): void
    move(step: number): void
    select(row: Row): void
    run(row: Row, action?: () => unknown): Promise<void>
    lookInside(inside: string, keep?: Partial<Place>): void
    back(): void
}

/** Letters before the text of notes is searched. */
export const LETTERS = 2
/** Rows in a tab of its own. */
export const ROWS = 50

/** Letters that are merely in order are noise beside a real match. */
export const withoutLoose = (sections: Section[]) =>
    sections.some(({rows, loose}) => rows.length && !loose) ? sections.filter(({loose}) => !loose) : sections

/** Moving between places. */
export function usePlaces() {
    const place = ref<Place>({query: '', tab: 'all'})
    const trail = ref<Place[]>([])
    /** The row shown selected so far, in this place. */
    const pinned = shallowRef<string>()
    function go(next: Place) {
        pinned.value = undefined
        place.value = next
    }
    return {
        place, pinned, go,
        query: computed(() => place.value.query.trim()),
        /** A new start. */
        reset(next: Place) {
            trail.value = []
            go(next)
        },
        type: (value: string) => go({...place.value, query: value, row: undefined}),
        show: (tab: string) => go({...place.value, tab, row: undefined}),
        enter(row: string | undefined, next: Place) {
            trail.value.push({...place.value, row})
            go(next)
        },
        /** To where it was entered from, with that query, tab and row. */
        back() {
            const last = trail.value.pop()
            if (last) go(last)
        },
        /** To everything, with what's typed. */
        leave() {
            trail.value = []
            go({query: place.value.query, tab: 'all'})
        },
    }
}

/**
 * The selected row: the one chosen, else the one shown selected so far, which an answer coming in above it doesn't change
 * once the best of them are in (`settled`).
 */
export function useSelection({place, pinned, go, enter}: ReturnType<typeof usePlaces>, tabs: ComputedRef<{id: string}[]>, sections: ComputedRef<Section[]>, cards: ComputedRef<Row[]>, settled = () => true) {
    const results = computed(() => sections.value.flatMap(section => section.rows))
    const selected = computed(() => {
        const rows = [...cards.value, ...results.value]
        return rows.find(row => row.key === place.value.row) ?? rows.find(row => row.key === pinned.value) ?? results.value[0] ?? cards.value[0]
    })
    const drawn = shallowRef<Row>()
    watch([selected, settled], ([row, all]) => {
        drawn.value = row
        if (row && !row.card && all) pinned.value = row.key
    }, {flush: 'post'})
    return {
        results, selected, drawn,
        nextTab(step: number) {
            const at = tabs.value.findIndex(({id}) => id === place.value.tab), {length} = tabs.value
            go({...place.value, tab: tabs.value[(at + step + length) % length]!.id, row: undefined})
        },
        move(step: number) {
            const rows = [...cards.value, ...results.value]
            if (rows.length) place.value.row = rows[(rows.indexOf(selected.value!) + step + rows.length) % rows.length]!.key
        },
        select: (row: Row) => { place.value.row = row.key },
        lookInside: (inside: string, keep: Partial<Place> = {}) => enter(selected.value?.key, {query: '', tab: 'all', scope: inside, ...keep}),
    }
}
