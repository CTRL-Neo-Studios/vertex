<script setup lang="ts">
import type {ThemeLayout} from '#shared/utils/themeLayout'
import {useActiveTabs} from '~/composables/active/useActiveTabs'
import {useAppNavigator} from '~/composables/app/useAppNavigator'
import {useTabLabel} from '~/composables/active/useTabLabel'
import {SESSION_PANELS} from '~/composables/active/usePanels'
import {stillOver} from '~/composables/utility/usePanelDrag'
import {useScrollFade} from '~/composables/utility/useScrollFade'
import {useTabMenu} from '~/composables/active/useTabMenu'
import {useTabMotion} from '~/composables/active/useTabMotion'
import {keysOf} from '~/utils/commands'
import {SESSION_SAVES} from '~/utils/sessionSaves'
import {draggedTab, TAB_DRAG} from '~/utils/tabDrag'

const props = defineProps<{layout: ThemeLayout, dockWorkspace: boolean}>()
const navigation = computed(() => props.layout.navigation)
const vertical = computed(() => navigation.value.kind === 'rail')
const orientation = computed(() => vertical.value ? 'vertical' : 'horizontal')
const controls = computed(() => {
    const nav = navigation.value
    if (nav.kind === 'row') return nav.items
    return nav.content.items.flatMap(item => typeof item === 'string' ? [item] : item.items)
})
/** In a row, a close button at the end lies over the name, so tabs you aren't on leave no gap for it. */
const closeOver = computed(() => !vertical.value && props.layout.tab.items.at(-1) === 'close')
/** Then the space around the name is columns too, one before the parts: a subgrid's own padding doesn't widen a tab. */
const pad = computed(() => Number(closeOver.value))
const arrangement = computed(() => {
    const nav = navigation.value
    const parts = props.layout.tab.items
    const group = nav.kind === 'rail' && nav.content.items.find(item => typeof item !== 'string')
    return {
        gridTemplateRows: nav.kind === 'rail' ? nav.content.items.map(item => item === 'tabs' ? 'minmax(0, 1fr)' : 'auto').join(' ') : undefined,
        gridTemplateColumns: group && group.items[0] === 'tabs-menu' ? 'auto minmax(0, 1fr)' : group ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)',
        '--tab-columns': [
            ...pad.value ? ['14px'] : [],
            ...parts.map(part => {
                if (part === 'status') return '14px' // A pending save or failure must not push neighboring tabs.
                if (part === 'close' && closeOver.value) return '0px'
                return part === 'title' || typeof part === 'object' ? 'minmax(0, 1fr)' : 'auto'
            }),
            // The status keeps this much free after the name already. The open tab adds room for its close button.
            ...pad.value ? [`calc(${parts.indexOf('status') > 0 ? '0px' : '14px'} + var(--tab-room, 0px))`] : [],
        ].join(' '),
        '--tab-close': pad.value + parts.indexOf('close') + 1,
    }
})

const panels = inject(SESSION_PANELS)!
const session = panels.context.value.session
const {tabs, activeTabUuid, openTab, requestClose} = useActiveTabs(session)
const saves = inject(SESSION_SAVES)!
const labelOf = useTabLabel(session)
const navigator = useAppNavigator()
const {t} = useI18n()
const menuFor = useTabMenu(session, saves)
const menuTab = shallowRef<string>()
const menuItems = computed(() => menuFor(menuTab.value))
/** One menu for the list; empty space beside the tabs has none. */
function targetMenu(event: MouseEvent) {
    menuTab.value = (event.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab
    if (menuTab.value) return
    event.preventDefault()
    event.stopPropagation()
}
// Exactly one list in the ordered controls. A new axis needs a fresh virtualizer, not the old offsets.
const scrollAreas = useTemplateRef('scrollAreas')
const list = shallowRef<HTMLElement>()
watch([scrollAreas, orientation], () => { list.value = scrollAreas.value?.[0]?.$el }, {flush: 'post'})
const fade = useScrollFade(list, {axis: () => vertical.value ? 'y' : 'x'})
const {width: room} = useElementSize(list)
/** The fade never covers the open tab, which in a narrow strip takes nearly all the room (its width is in workspace.css). */
const fadeSize = computed(() => vertical.value ? undefined : `${Math.min(32, Math.max(0, (room.value - Math.max(136, room.value * .6)) / 2))}px`)

const items = computed(() => {
    const rows = tabs.value.flatMap(tab => {
        const description = labelOf(tab)
        return description ? [{...description, tab}] : []
    })
    const names = new Set<string>(), duplicates = new Set<string>()
    for (const {label} of rows) {
        if (names.has(label)) duplicates.add(label)
        names.add(label)
    }
    return rows.map(({tab, label, folder, icon}) => {
        const id = tab.fileUuid
        const prefix = duplicates.has(label) && folder ? `${folder}/` : ''
        const name = prefix + label
        const failure = saves.failures.get(id)
        const status = failure && t(failure.kind === 'conflict' ? 'app.editor.ui.saveConflict' : 'app.editor.ui.saveFailed')
        return {
            id, tab, label: name, icon, dirty: !tab.changesSaved, status,
            title: status ? `${name}: ${status}` : tab.changesSaved ? name : t('app.editor.ui.unsavedTab', {name}),
            folder, prefix, caption: tab.kind ? label : label.replace(/\.md$/, ''),
            plugin: !!tab.kind,
            onSelect: () => navigator.toWorkspaceTab(session?.uuid, openTab(id)),
        }
    })
})
const dropdown = computed(() => [items.value, [{
    label: t('app.editor.ui.clearAllTabs'), icon: 'i-lucide-x', color: 'error' as const,
    disabled: !tabs.value.length, onSelect: () => requestClose(saves),
}]])
const activeIndex = computed(() => items.value.findIndex(item => item.id === activeTabUuid.value))
const motion = useTabMotion(list, () => items.value.map(item => item.id), () => activeTabUuid.value ?? undefined, () => vertical.value)
/** The open tab is wider than it was, so its place is only known once it's drawn and measured: a few frames later. */
let target = -1, frames = 0
const settle = useRafFn(() => {
    motion.glide(() => list.value?.querySelector(`[data-index="${target}"]`)?.scrollIntoView({block: 'nearest', inline: 'nearest'}))
    if (!--frames) settle.pause()
}, {immediate: false})
/** Until someone scrolls the strip, the open tab stays in view. */
let following = true
useEventListener(list, ['wheel', 'touchmove'], () => { following = false }, {passive: true})
function reveal(index: number) {
    if (index < 0) return
    following = true
    motion.glide(() => scrollAreas.value?.[0]?.virtualizer?.scrollToIndex(index, {align: 'auto'}))
    target = index
    frames = 3
    settle.resume()
}
watch([activeIndex, () => items.value.length, list], () => reveal(activeIndex.value), {flush: 'post'})
function focusedIndex() {
    const active = document.activeElement
    return active && list.value?.contains(active) ? Number(active.closest<HTMLElement>('[data-index]')?.dataset.index) : -1
}
// In the next frame: scrolling the list while its size is being reported changes sizes again.
useResizeObserver(list, () => requestAnimationFrame(() => {
    const index = focusedIndex()
    reveal(index >= 0 ? index : activeIndex.value)
}))
// Names get wider after the first picture: the theme's font arrives, or a chat's title.
useResizeObserver(() => list.value?.firstElementChild as HTMLElement | undefined, () => {
    if (following) requestAnimationFrame(() => reveal(activeIndex.value))
})
watch(() => props.layout, async () => {
    const index = focusedIndex()
    const closing = document.activeElement?.matches('[data-part=tab-close]')
    cancel()
    await nextTick()
    if (index >= 0 && document.activeElement === document.body) await focusTab(index, closing)
})

async function focusTab(index: number, closing = false) {
    if (index < 0 || index >= items.value.length) return
    reveal(index)
    await nextTick()
    const target = () => list.value?.querySelector<HTMLButtonElement>(`[data-index="${index}"] [data-part=tab] > ${closing ? '[data-part=tab-close]' : 'button'}`)
    const button = target()
    if (button) button.focus({preventScroll: true})
    else requestAnimationFrame(() => target()?.focus({preventScroll: true}))
}
async function close(id: string) {
    await requestClose(saves, id)
    if (!items.value.some(item => item.id === id)) await focusTab(activeIndex.value)
}

// Never reorder the strip on hover: that would draw the dragged tab again and end its drag. The others only move aside.
let source: string | undefined, to = -1
/** Where in the tab it's held, so it's let go of where its picture is. */
let grab = {x: 0, y: 0}
const lifted = ref<string>()
function start(event: DragEvent, id: string) {
    if (!event.dataTransfer) return
    source = id
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    grab = {x: event.clientX - box.left, y: event.clientY - box.top}
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(TAB_DRAG, id)
    // Drawing the places to drop it in the same task would end the drag it just started.
    setTimeout(() => {
        if (source !== id) return
        lifted.value = id
        draggedTab.value = tabs.value.find(tab => tab.fileUuid === id)
    })
}
function cancel() {
    source = undefined
    to = -1
    lifted.value = undefined
    draggedTab.value = undefined
    motion.close()
}
function over(event: DragEvent) {
    if (!source || !event.dataTransfer?.types.includes(TAB_DRAG)) return
    event.preventDefault()
    to = motion.part(source, event.clientX, event.clientY)
}
function leave(event: DragEvent) {
    if (!source || stillOver(event, event.currentTarget as HTMLElement)) return
    to = -1
    motion.close()
}
function finish(event: DragEvent) {
    if (!source || to < 0 || !event.dataTransfer?.types.includes(TAB_DRAG)) return
    event.preventDefault()
    const from = items.value.findIndex(item => item.id === source), destination = to
    if (from >= 0 && from !== destination) {
        motion.drop(source, event.clientX - grab.x, event.clientY - grab.y)
        moveShown(from, destination)
    }
    cancel()
}
/** By place among the tabs shown: one whose plugin is off is in the list but not in the strip. */
function moveShown(from: number, to: number) {
    const at = (index: number) => tabs.value.findIndex(tab => tab.fileUuid === items.value[index]?.id)
    move(at(from), at(to))
}
function move(from: number, to: number) {
    if (from === to || to < 0 || to >= tabs.value.length) return
    const [tab] = tabs.value.splice(from, 1)
    tabs.value.splice(to, 0, tab!)
    void focusTab(items.value.findIndex(item => item.id === tab!.fileUuid))
}
function navigate(event: KeyboardEvent, index: number) {
    const next = event.key === 'ArrowRight' || (vertical.value && event.key === 'ArrowDown')
    const previous = event.key === 'ArrowLeft' || (vertical.value && event.key === 'ArrowUp')
    const dx = next ? 1 : previous ? -1 : 0
    if (!dx && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    if (dx && event.altKey) {
        const from = tabs.value.findIndex(tab => tab.fileUuid === items.value[index]?.id)
        if (from !== -1) move(from, from + dx)
    } else void focusTab(dx ? index + dx : event.key === 'Home' ? 0 : items.value.length - 1)
}
</script>

<template>
    <div
        data-part="tabs" :data-orientation="orientation" :style="arrangement"
        :data-tauri-drag-region="vertical ? undefined : ''"
    >
        <template v-for="control in controls" :key="control">
            <WorkspaceSwitcher v-if="control === 'workspace' && !dockWorkspace"/>
            <UDropdownMenu v-else-if="control === 'tabs-menu' && session?.workspaceSession" :items="dropdown" size="sm">
                <UTooltip :text="t('app.editor.ui.tabSwitcher')">
                    <UButton
                        data-part="tabs-menu" icon="i-lucide-chevron-down" variant="ghost" color="neutral"
                        class="shrink-0 text-muted" size="sm" :aria-label="t('app.editor.ui.tabSwitcher')"
                    />
                </UTooltip>
            </UDropdownMenu>
            <template v-else-if="control === 'tabs'">
                <UContextMenu v-if="session?.workspaceSession" :items="menuItems" size="sm">
                <UScrollArea
                    :key="orientation"
                    ref="scrollAreas"
                    v-slot="{item, index}"
                    :items="items" :orientation
                    :virtualize="{gap: vertical ? 4 : 2}"
                    :ui="{item: 'flex items-center justify-center'}"
                    :class="['no-scrollbar min-w-0 min-h-0', fade]"
                    :style="{'--fade-size': fadeSize}"
                    data-part="tab-list"
                    :data-close-over="closeOver"
                    :data-tauri-drag-region="vertical ? undefined : 'deep'"
                    @contextmenu.capture="targetMenu"
                    @dragover="over"
                    @dragleave="leave"
                    @drop="finish"
                    @keydown.esc="cancel"
                >
                    <div
                        :key="item.id"
                        data-tauri-drag-region="false"
                        data-part="tab"
                        :data-tab="item.id"
                        :data-active="item.id === activeTabUuid"
                        :data-dirty="item.dirty"
                        :data-failed="!!item.status"
                        :data-saved="saves.saved.has(item.id)"
                        :data-lifted="lifted === item.id"
                        class="sliding-mark grid items-center group"
                        @keydown="navigate($event, index)"
                    >
                        <UTooltip :content="{side: vertical ? 'right' : 'bottom', align: 'start'}" :ui="{content: 'h-auto max-w-none rounded-lg p-3'}">
                        <template #content><TabPreview :tab="item.tab" :title="item.title" :folder="item.folder"/></template>
                        <UButton
                            size="sm" color="neutral" variant="ghost" draggable="true"
                            :aria-label="item.title"
                            :aria-current="item.id === activeTabUuid ? 'page' : undefined"
                            class="grid grid-cols-subgrid col-span-full row-start-1 gap-0 p-0 rounded-lg cursor-grab active:cursor-grabbing"
                            @click="item.onSelect()"
                            @dragstart="start($event, item.id)"
                            @dragend="cancel"
                        >
                            <template v-for="(part, column) in layout.tab.items" :key="column">
                                <span
                                    v-if="part === 'status'" data-part="tab-status" aria-hidden="true"
                                    :style="{gridColumn: pad + column + 1}"
                                >{{ item.status ? '!' : '' }}</span>
                                <UIcon
                                    v-else-if="part === 'icon' && (vertical || item.plugin)"
                                    data-part="tab-icon" :name="item.icon" class="size-4 mx-1"
                                    :style="{gridColumn: pad + column + 1}"
                                />
                                <span v-else-if="part === 'title' || typeof part === 'object'" class="min-w-0 text-start px-1" :style="{gridColumn: pad + column + 1}">
                                    <span data-part="tab-title" class="block truncate">{{ part === 'title' ? item.prefix + item.caption : item.caption }}</span>
                                    <span v-if="typeof part === 'object' && item.folder" data-part="tab-parent" class="block truncate text-xs font-normal text-muted">{{ item.folder }}</span>
                                </span>
                            </template>
                        </UButton>
                        </UTooltip>
                        <UTooltip :text="t('app.editor.ui.closeTab')" :kbds="keysOf('view.closeTab')">
                            <UButton
                                data-part="tab-close" icon="i-lucide-x" size="xs" color="neutral" variant="ghost"
                                :aria-label="`${t('app.editor.ui.closeTab')}: ${item.label}`"
                                class="size-6 p-0 justify-center group-hover:opacity-100 group-focus-within:opacity-100 opacity-0 z-10"
                                @click="close(item.id)"
                            />
                        </UTooltip>
                    </div>
                </UScrollArea>
                </UContextMenu>
                <!-- Never the whole row: on macOS a window is dragged by what's free beside it. -->
                <UDashboardSearchButton
                    v-else class="flex-1 min-w-0 max-w-80 mx-auto truncate" :kbds="keysOf('palette:open')" variant="subtle"
                    :label="items[0]?.label" :icon="items[0]?.icon" size="sm"
                />
            </template>
        </template>
    </div>
</template>
