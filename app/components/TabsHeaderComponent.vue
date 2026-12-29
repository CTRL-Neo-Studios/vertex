<script setup lang="ts">
import {platform} from '@tauri-apps/plugin-os'
import {useActiveTabs} from '~/composables/active/useActiveTabs'
import {useAppNavigator} from '~/composables/app/useAppNavigator'
import {useTabLabel} from '~/composables/active/useTabLabel'
import {SESSION_PANELS} from '~/composables/active/usePanels'
import {SESSION_SAVES} from '~/utils/sessionSaves'

const panels = inject(SESSION_PANELS)!
const session = panels.context.value.session
const {tabs, activeTabUuid, openTab, requestClose} = useActiveTabs(session)
const saves = inject(SESSION_SAVES)!
const labelOf = useTabLabel(session)
const navigator = useAppNavigator()
const {t} = useI18n()
const mac = platform() === 'macos'
const scrollArea = useTemplateRef('scrollArea')
const list = computed<HTMLElement | undefined>(() => scrollArea.value?.$el)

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
            id, label: name, icon, dirty: !tab.changesSaved, status,
            title: status ? `${name}: ${status}` : tab.changesSaved ? name : t('app.editor.ui.unsavedTab', {name}),
            caption: prefix + (tab.kind ? label : label.replace(/\.md$/, '')),
            tabIcon: tab.kind ? icon : undefined,
            onSelect: () => navigator.toWorkspaceTab(session?.uuid, openTab(id)),
        }
    })
})
const dropdown = computed(() => [items.value, [{
    label: t('app.editor.ui.clearAllTabs'), icon: 'i-lucide-x', color: 'error' as const,
    disabled: !tabs.value.length, onSelect: () => requestClose(saves),
}]])
const activeIndex = computed(() => items.value.findIndex(item => item.id === activeTabUuid.value))
function reveal(index: number) {
    if (index >= 0) scrollArea.value?.virtualizer?.scrollToIndex(index, {align: 'auto'})
}
watch([activeIndex, () => items.value.length, list], () => reveal(activeIndex.value), {flush: 'post'})
useResizeObserver(list, () => reveal(activeIndex.value))

async function focusTab(index: number) {
    if (index < 0 || index >= items.value.length) return
    reveal(index)
    await nextTick()
    const target = () => list.value?.querySelector<HTMLButtonElement>(`[data-index="${index}"] [data-part=tab] > button`)
    const button = target()
    if (button) button.focus({preventScroll: true})
    else requestAnimationFrame(() => target()?.focus({preventScroll: true}))
}
async function close(id: string) {
    await requestClose(saves, id)
    if (!items.value.some(item => item.id === id)) await focusTab(activeIndex.value)
}

// Never mutate the strip on hover. The target can move or disappear while a native drag is in flight.
let source: string | undefined
const drop = shallowRef<{id: string, side: 'before' | 'after'}>()
function start(event: DragEvent, id: string) {
    if (!event.dataTransfer) return
    source = id
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-vertex-tab', id)
}
function cancel() {
    source = undefined
    drop.value = undefined
}
function over(event: DragEvent, id: string) {
    if (!source || !event.dataTransfer?.types.includes('application/x-vertex-tab')) return
    event.preventDefault()
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const side = event.clientX < box.left + box.width / 2 ? 'before' : 'after'
    if (drop.value?.id !== id || drop.value.side !== side) drop.value = {id, side}
}
function leave(event: DragEvent) {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) drop.value = undefined
}
function finish(event: DragEvent) {
    const destination = drop.value
    if (!source || !destination || !event.dataTransfer?.types.includes('application/x-vertex-tab')) return
    event.preventDefault()
    const from = tabs.value.findIndex(tab => tab.fileUuid === source)
    const to = tabs.value.findIndex(tab => tab.fileUuid === destination.id)
    cancel()
    if (from < 0 || to < 0) return
    move(from, to + Number(destination.side === 'after') - Number(from < to))
}
function move(from: number, to: number) {
    if (from === to || to < 0 || to >= tabs.value.length) return
    const [tab] = tabs.value.splice(from, 1)
    tabs.value.splice(to, 0, tab!)
    void focusTab(items.value.findIndex(item => item.id === tab!.fileUuid))
}
function navigate(event: KeyboardEvent, index: number) {
    const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!dx && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    if (dx && event.altKey) {
        const from = tabs.value.findIndex(tab => tab.fileUuid === items.value[index]?.id)
        if (from !== -1) move(from, from + dx)
    } else void focusTab(dx ? index + dx : event.key === 'Home' ? 0 : items.value.length - 1)
}
</script>

<template>
    <div data-part="tabs" class="w-full h-full grid grid-cols-[auto_minmax(0,1fr)_auto] items-center" data-tauri-drag-region>
        <div v-if="!panels.areas.value.left.open" class="col-start-1 h-full inline-flex items-center pe-2 min-w-0" data-tauri-drag-region>
            <WorkspaceSwitcher/>
        </div>
        <UScrollArea
            v-if="session?.workspaceSession"
            ref="scrollArea"
            v-slot="{item, index}"
            :items="items"
            orientation="horizontal"
            :virtualize="{gap: 8}"
            :ui="{item: 'flex items-center justify-center rounded'}"
            class="col-start-2 no-scrollbar min-w-0 h-full relative flex items-center"
            data-tauri-drag-region="deep"
            @dragleave="leave"
            @drop="finish"
            @keydown.esc="cancel"
        >
            <div
                :key="item.id"
                data-tauri-drag-region="false"
                data-part="tab"
                :data-active="item.id === activeTabUuid"
                :data-dirty="item.dirty"
                :data-failed="!!item.status"
                :data-drop="drop && drop.id === item.id ? drop.side : undefined"
                class="relative inline-flex items-center group"
                @dragover="over($event, item.id)"
                @keydown="navigate($event, index)"
            >
                <UButton
                    size="sm" color="neutral" variant="ghost" draggable="true"
                    :title="item.title" :aria-label="item.title"
                    :aria-current="item.id === activeTabUuid ? 'page' : undefined"
                    class="rounded-lg pe-7 ps-3 cursor-grab active:cursor-grabbing"
                    :label="item.caption" :icon="item.tabIcon"
                    @click="item.onSelect()"
                    @dragstart="start($event, item.id)"
                    @dragend="cancel"
                />
                <UTooltip :text="t('app.editor.ui.closeTab')" :kbds="['meta', 'w']">
                    <UButton
                        icon="i-lucide-x" size="xs" color="neutral" variant="ghost"
                        :aria-label="`${t('app.editor.ui.closeTab')}: ${item.label}`"
                        class="group-hover:opacity-100 group-focus-within:opacity-100 opacity-0 absolute right-1 z-10"
                        @click="close(item.id)"
                    />
                </UTooltip>
            </div>
        </UScrollArea>
        <UDashboardSearchButton
            v-else class="col-start-2 min-w-0 truncate" :kbs="['meta', 'p']" variant="subtle"
            :label="items[0]?.label" :icon="items[0]?.icon" size="sm"
        />
        <div class="col-start-3 justify-self-end h-full w-fit z-20 px-2 inline-flex justify-end items-center gap-1" data-tauri-drag-region>
            <div v-if="mac" class="h-full w-14 shrink-0 cursor-grab" data-window-grip data-tauri-drag-region/>
            <UDropdownMenu v-if="session?.workspaceSession" :items="dropdown" size="sm">
                <UButton icon="i-lucide-chevron-down" variant="ghost" color="neutral" class="text-muted" size="sm" :aria-label="t('app.editor.ui.tabSwitcher')"/>
            </UDropdownMenu>
        </div>
    </div>
</template>
