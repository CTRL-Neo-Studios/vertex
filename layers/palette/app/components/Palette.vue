<script setup lang="ts">
import type {DropdownMenuItem} from "@nuxt/ui";
import type {OverlayProps, PluginMenuItem} from "#shared/plugin/api";
import {comeIn} from "#shared/plugin/motion";
import {PluginMount, useScrollFade} from "~/plugin/ui";
import {open} from "../lib/open";
import {usePalette, type Row} from "../lib/usePalette";

/**
 * The command palette: one field over notes, their text, commands, settings and plugins' groups, with plugins' cards
 * above. Focus never leaves the field; the arrows move the selected row, Tab the category, → looks inside a note.
 */
const props = defineProps<OverlayProps>()
const {t} = useI18n()
const {macOS, getKbdKey} = useKbd()
const {place, query, tabs, sections, cards, results, selected, drawn, searching, scope, openNote, type, show, nextTab, move, select, run, lookInside, back, leave} = usePalette(props.session)

const id = useId()
const input = useTemplateRef('input')
const list = useTemplateRef('list')
const kinds = useTemplateRef('kinds')
const fade = useScrollFade(list)
const kindsFade = useScrollFade(kinds, {axis: 'x'})
// `v-model` leaves an input method's half-typed text alone.
const typed = computed({get: () => place.value.query, set: type})
/** Only a search one waits for shows that it's searching. */
const waited = refDebounced(searching, 250)
const idOf = (row: Row) => `${id}-${row.key}`

// Opened again while it's still leaving: it never went away, so the dialog doesn't give the field the focus. Otherwise
// there's no field yet, and the dialog first has to see where the focus was.
watch(open, shown => { if (shown) input.value?.focus() })

// Not for every change of the list: rows that come late leave it where it was scrolled to.
watch([() => selected.value?.key, query, () => place.value.tab, scope], async () => {
    await nextTick()
    if (!list.value || !selected.value) return
    if (selected.value === (cards.value[0] ?? results.value[0])) list.value.scrollTop = 0
    else document.getElementById(idOf(selected.value))?.scrollIntoView({block: 'nearest'})
})
watch(() => place.value.tab, async tab => {
    await nextTick()
    document.getElementById(`${id}-tab-${tab}`)?.scrollIntoView({block: 'nearest', inline: 'nearest'})
})
// Another kind's results come in from its side; what's inside a note, from the right.
watch([() => place.value.tab, scope], ([tab, inside], [last, outside]) => {
    const at = (tab: string) => tabs.value.findIndex(({id}) => id === tab)
    if (open.value && list.value) comeIn(list.value, inside === outside ? Math.sign(at(tab) - at(last)) : inside ? 1 : -1)
}, {flush: 'post'})

/** A row's name in pieces, the ones that match marked. */
function pieces({label, marks = []}: Row) {
    let at = 0
    const parts = marks.flatMap(([from, to]) => {
        const before = label.slice(at, from)
        at = to
        return [{text: before, on: false}, {text: label.slice(from, to), on: true}]
    })
    return [...parts, {text: label.slice(at), on: false}].filter(part => part.text)
}

// The menu is the selected row's, whatever is focused behind the palette.
const menuOpen = ref(false)
const menu = shallowRef<DropdownMenuItem[][]>([])
/** What was chosen in it, run once it has closed: until then its focus would come back over what that opens. */
let chosen: (() => unknown) | undefined
function closing(row: Row, item: PluginMenuItem): PluginMenuItem {
    return {...item, onSelect: item.onSelect && (() => { chosen = () => run(row, item.onSelect) }), children: item.children?.map(child => closing(row, child))}
}
watch(menuOpen, shown => {
    const row = drawn.value
    if (!shown || !row) return
    menu.value = [
        [
            {label: row.verb, icon: 'i-lucide-corner-down-left', disabled: row.disabled, kbds: ['enter'], onSelect: () => { chosen = () => run(row) }},
            ...(row.inside ? [{label: t('plugins.palette.lookInside'), icon: 'i-lucide-list-tree', kbds: ['arrowright'], onSelect: () => lookInside(row.inside!)}] : []),
        ],
        ...(row.actions?.() ?? []).map(group => group.map(item => closing(row, item))),
    ]
}, {flush: 'sync'})

/** A right-click's menu: Actions, for the row under the pointer. */
async function offer(row: Row) {
    select(row)
    await nextTick()
    menuOpen.value = true
}

/** Menus lie on the palette, so at night they're a tone above it. */
const menuUi = {content: 'dark:bg-elevated dark:ring-accented shadow-xl', item: 'dark:data-highlighted:before:bg-accented/60'}
const scopes = computed<DropdownMenuItem[]>(() => [
    {label: t('plugins.palette.workspace'), icon: 'i-lucide-folder', type: 'checkbox', checked: !scope.value, onSelect: leave},
    {
        label: t('plugins.palette.thisNote'), description: openNote.value?.name, icon: 'i-lucide-file-text', type: 'checkbox',
        checked: !!scope.value && scope.value === openNote.value, disabled: !openNote.value,
        onSelect: () => { if (openNote.value && openNote.value !== scope.value) lookInside(openNote.value.uuid, {query: place.value.query}) },
    },
])
const menuContent = {
    onCloseAutoFocus(event: Event) {
        event.preventDefault()
        input.value?.focus()
        chosen?.()
        chosen = undefined
    },
}

function onKeydown(event: KeyboardEvent) {
    const field = input.value
    if (event.isComposing || event.keyCode === 229 || event.target !== field || !field) return
    const {key, shiftKey, altKey, metaKey, ctrlKey} = event
    const command = macOS.value ? metaKey && !ctrlKey : ctrlKey && !metaKey
    const plain = !altKey && !metaKey && !ctrlKey
    const at = field.selectionStart === field.selectionEnd ? field.selectionStart : null
    if (key.toLowerCase() === 'k' && command && !shiftKey && !altKey) menuOpen.value = !!selected.value
    else if (!plain) return
    else if (key === 'ArrowDown' || key === 'ArrowUp') move(key === 'ArrowDown' ? 1 : -1)
    else if (key === 'Tab') nextTab(shiftKey ? -1 : 1)
    else if (key === 'Enter') { if (drawn.value) void run(drawn.value) }
    else if (key === 'ArrowRight' && !shiftKey && at === field.value.length && selected.value?.inside && !scope.value) lookInside(selected.value.inside)
    else if (scope.value && !shiftKey && ((key === 'ArrowLeft' && at === 0) || (key === 'Backspace' && !field.value))) back()
    else return
    event.preventDefault()
}

const status = computed(() => {
    if (cards.value.length || sections.value.length) return
    if (searching.value) return waited.value ? t('plugins.palette.searching') : ''
    const text = query.value, {tab} = place.value
    if (!text) return t(tab === 'text' && !scope.value ? 'plugins.palette.typeForText' : tab === 'text' ? 'plugins.palette.typeForNote' : 'plugins.palette.nothing')
    return tab === 'all' ? t('plugins.palette.noMatch', {query: text})
        : t('plugins.palette.noMatchIn', {query: text, tab: tabs.value.find(other => other.id === tab)?.label ?? ''})
})
</script>

<template>
    <UModal
        v-model:open="open"
        :title="t('plugins.palette.search')"
        :ui="{
            overlay: 'bg-black/18',
            content: 'top-[min(92px,12dvh)] sm:max-h-none translate-y-0 max-w-[620px] rounded-none bg-transparent shadow-none ring-0 divide-y-0 overflow-visible',
        }"
    >
        <template #content>
            <div data-part="palette" class="palette" @keydown="onKeydown" @mousedown="$event.target === input || $event.preventDefault()">
                <div class="flex h-14 items-center gap-3 px-4.5">
                    <UIcon
                        :name="searching && waited ? 'i-lucide-loader-circle' : 'i-lucide-search'"
                        :class="['size-4 shrink-0 text-muted', searching && waited && 'animate-spin']"
                    />
                    <input
                        ref="input"
                        v-model="typed"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded="true"
                        :aria-controls="`${id}-list`"
                        :aria-activedescendant="selected && idOf(selected)"
                        :aria-label="t('plugins.palette.search')"
                        :placeholder="t(scope ? 'plugins.palette.placeholderNote' : 'plugins.palette.placeholder')"
                        autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                        class="min-w-0 flex-1 bg-transparent text-[1.0625rem] text-highlighted placeholder:text-muted outline-none"
                    >
                    <UButton
                        v-if="place.query"
                        icon="i-lucide-x" size="xs" color="neutral" variant="ghost" tabindex="-1"
                        class="shrink-0 text-muted hover:text-highlighted"
                        :aria-label="t('plugins.palette.clear')"
                        @click="type('')"
                    />
                    <UDropdownMenu :items="scopes" size="sm" :ui="menuUi" :content="{align: 'end', ...menuContent}">
                        <button type="button" tabindex="-1" data-palette-scope class="scope">
                            <span class="truncate">{{ scope ? scope.name : t('plugins.palette.workspace') }}</span>
                            <UIcon name="i-lucide-chevron-down" class="size-4 shrink-0"/>
                        </button>
                    </UDropdownMenu>
                </div>

                <div ref="kinds" role="tablist" :aria-label="t('plugins.palette.kinds')" :class="['no-scrollbar flex gap-0.75 overflow-x-auto px-3 pb-2', kindsFade]" data-marks>
                    <button
                        v-for="tab in tabs" :id="`${id}-tab-${tab.id}`" :key="tab.id"
                        type="button" role="tab" tabindex="-1" class="kind sliding-mark"
                        :aria-selected="tab.id === place.tab"
                        :aria-controls="`${id}-list`"
                        @click="show(tab.id)"
                    >{{ tab.label }}</button>
                </div>

                <div :id="`${id}-list`" ref="list" role="listbox" :aria-label="t('plugins.palette.results')" :class="['found', fade]" data-flow="off" data-marks>
                    <div v-for="row in cards" :key="row.key" role="group" :aria-labelledby="`${idOf(row)}-label`">
                        <div :id="`${idOf(row)}-label`" class="label">{{ row.label }}</div>
                        <div
                            :id="idOf(row)" role="option" class="card sliding-mark" data-palette-card
                            :aria-selected="row === selected"
                            :data-alone="cards.length === 1 && !results.length"
                            @click="run(row)"
                            @contextmenu.prevent="offer(row)"
                        >
                            <PluginMount v-if="row.card!.widget.component || row.card!.widget.mount" class="col-span-3" :ui="row.card!.widget" :props="{answer: row.card!.answer}"/>
                            <template v-else-if="'to' in row.card!.answer">
                                <template v-if="row.card!.answer.from">
                                    <div><strong>{{ row.card!.answer.from.title }}</strong><small>{{ row.card!.answer.from.note }}</small></div>
                                    <UIcon name="i-lucide-arrow-right" class="size-4.5 text-muted"/>
                                </template>
                                <div :class="!row.card!.answer.from && 'col-span-3'"><strong>{{ row.card!.answer.to.title }}</strong><small>{{ row.card!.answer.to.note }}</small></div>
                            </template>
                        </div>
                    </div>
                    <div v-for="section in sections" :key="section.id" role="group" :aria-labelledby="`${id}-${section.id}`" :data-section="section.id">
                        <div :id="`${id}-${section.id}`" class="label">
                            {{ section.label }}
                            <span v-if="place.tab === 'all' && (section.total ?? 0) > section.rows.length" class="text-dimmed tabular-nums">{{ t('plugins.palette.of', {count: section.rows.length, total: section.total!.toLocaleString()}) }}</span>
                        </div>
                        <div
                            v-for="row in section.rows" :id="idOf(row)" :key="row.key"
                            role="option" class="row sliding-mark"
                            :aria-selected="row === selected"
                            :aria-disabled="row.disabled || undefined"
                            @click="run(row)"
                            @contextmenu.prevent="offer(row)"
                        >
                            <UIcon :name="row.icon!" class="size-4 shrink-0 text-muted"/>
                            <span class="name"><span v-for="(piece, i) in pieces(row)" :key="i" :class="piece.on && 'mark'">{{ piece.text }}</span></span>
                            <span v-if="row.kbds" class="flex gap-1"><UKbd v-for="key in row.kbds" :key="key" :value="key" variant="soft" class="key"/></span>
                            <span v-else-if="row.meta" class="meta">{{ row.meta }}</span>
                        </div>
                        <p v-if="section.failed" class="says">{{ t('plugins.palette.failed') }}</p>
                        <p v-else-if="place.tab !== 'all' && (section.total ?? 0) > section.rows.length" class="says">{{ t('plugins.palette.more', {count: section.rows.length}) }}</p>
                    </div>
                    <p v-if="status !== undefined" class="says" data-palette-status>{{ status }}</p>
                </div>

                <div class="bar">
                    <button type="button" tabindex="-1" class="text-muted hover:text-highlighted" @click="nextTab(1)">{{ t('plugins.palette.switch') }}<UKbd variant="soft" class="key normal-case">tab</UKbd></button>
                    <button v-if="selected" type="button" tabindex="-1" data-palette-run :disabled="selected.disabled" @click="run(selected)">{{ selected.verb }}<UKbd value="enter" variant="soft" class="key"/></button>
                    <UDropdownMenu v-model:open="menuOpen" :items="menu" size="sm" :ui="menuUi" :disabled="!selected" :content="{side: 'top', align: 'end', sideOffset: 14, ...menuContent}">
                        <button type="button" tabindex="-1" data-palette-actions class="text-muted hover:text-highlighted" :disabled="!selected">{{ t('plugins.palette.actions') }}<UKbd variant="soft" class="key">{{ getKbdKey('meta') }} K</UKbd></button>
                    </UDropdownMenu>
                </div>
                <p role="status" class="sr-only">{{ status ?? t('plugins.palette.count', {count: results.length + cards.length}) }}</p>
            </div>
        </template>
    </UModal>
</template>

<style scoped>
.palette {
    --float: var(--ui-bg);
    position: relative;
    border-radius: 16px;
    overflow: hidden;
    font-size: .8125rem;
    background: var(--float);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--ui-text-highlighted) 9%, transparent), 0 24px 70px rgb(0 0 0 / 22%);
}
.dark .palette {
    --float: color-mix(in oklab, var(--ui-bg) 28%, var(--ui-bg-elevated));
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--ui-text-highlighted) 9%, transparent), 0 24px 80px rgb(0 0 0 / 60%);
}

.scope {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    max-width: 12rem;
    height: 30px;
    padding-inline: 11px 9px;
    border-radius: 8px;
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-text-highlighted) 9%, transparent);
    transition: background-color var(--vertex-feedback);
}
.scope:hover, .scope[data-state=open] { background: color-mix(in oklab, var(--ui-text-highlighted) 14%, transparent); }

.kind {
    flex: none;
    height: 28px;
    padding-inline: 11px;
    border-radius: 8px;
    color: var(--ui-text-muted);
    transition: background-color var(--vertex-feedback), color var(--vertex-feedback);
}
.kind:hover { color: var(--ui-text-highlighted); background: color-mix(in oklab, var(--ui-text-highlighted) 5%, transparent); }
.kind[aria-selected=true] { color: var(--ui-text-highlighted); background: none; }
.kind[aria-selected=true]::before { background: color-mix(in oklab, var(--ui-text-highlighted) 9%, transparent); }

/* The last row clears the bar that lies over the list's end. */
.found {
    --fade-size: 2.5rem;
    height: min(352px, calc(100dvh - min(92px, 12dvh) - 92px - 1.5rem));
    padding: 0 8px 62px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-padding-block: 36px 62px !important;
}
.label { padding: 14px 10px 5px; font-size: .75rem; color: var(--ui-text-muted); }
.says { padding: 14px 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
.row {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 38px;
    padding-inline: 10px;
    border-radius: 8px;
    color: var(--ui-text);
    cursor: default;
}
.row:hover { background: color-mix(in oklab, var(--ui-text-highlighted) 5%, transparent); }
.row[aria-selected=true] { color: var(--ui-text-highlighted); background: none; }
.row[aria-selected=true]::before { background: color-mix(in oklab, var(--ui-primary) 16%, transparent); }
.row[aria-disabled=true] > * { opacity: .5; }
.name { flex: 1; min-width: 0; overflow: hidden; white-space: pre; mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); }
.mark { font-weight: 650; color: var(--ui-text-highlighted); }
.meta { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .6875rem; color: var(--ui-text-muted); }

.card {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 8px;
    margin-block: 6px;
    padding: 20px 14px;
    border-radius: 12px;
    text-align: center;
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-text-highlighted) 5%, transparent);
    cursor: default;
}
/* The only thing there is needs no mark. */
.card[aria-selected=true][data-alone=false]::before { background: color-mix(in oklab, var(--ui-primary) 16%, transparent); }
.card > div { min-width: 0; }
.card strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 1.4375rem; font-weight: 600; letter-spacing: -.02em; }
.card small { font-size: .6875rem; color: var(--ui-text-muted); }

.bar {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 38px;
    padding-inline: 14px 8px;
    border-radius: 99px;
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-text-highlighted) 9%, var(--float));
}
.bar button { display: flex; align-items: center; gap: 10px; height: 100%; transition: color var(--vertex-feedback); }
.bar button:disabled { opacity: .5; }
.key {
    height: auto;
    min-width: 0;
    padding: 2px 7px;
    border-radius: 6px;
    font-size: .6875rem;
    line-height: 1rem;
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-text-highlighted) 10%, transparent);
}
</style>
