<script setup lang="ts">
import type {PanelSide} from '#shared/types/app/settings'
import {SESSION_PANELS} from '~/composables/active/usePanels'
import {draggedTab, TAB_DRAG} from '~/utils/tabDrag'
import {panelViews} from '~/utils/panelViews'

/**
 * While a tab that a side panel can show is dragged (a chat, a view opened in a tab): a place to drop it over each
 * side, as wide as its panel, or a strip at the window's edge while that's closed.
 */
const {dockOf, dock} = inject(SESSION_PANELS)!
const {t} = useI18n()
const over = ref<PanelSide>()
const view = computed(() => {
    const id = draggedTab.value && dockOf(draggedTab.value)
    return id ? panelViews.get(id) : undefined
})
const widths = ref({left: '', right: ''})
const STRIP = 120
watch(view, () => {
    over.value = undefined
    const width = (side: PanelSide) => `${Math.max(STRIP, (document.querySelector<HTMLElement>(`[data-part=${side}]`)?.offsetWidth ?? 0) - 12)}px`
    widths.value = {left: width('left'), right: width('right')}
})

function onOver(event: DragEvent, side: PanelSide) {
    if (!event.dataTransfer?.types.includes(TAB_DRAG)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    over.value = side
}
function onDrop(event: DragEvent, side: PanelSide) {
    const tab = draggedTab.value
    event.preventDefault()
    draggedTab.value = undefined
    if (tab) void dock(tab, side)
}
</script>

<template>
    <template v-if="view">
        <div
            v-for="side in (['left', 'right'] as const)" :key="side"
            :data-tab-dock="side" :data-over="over === side" :style="{width: widths[side]}"
            @dragover="onOver($event, side)" @dragleave="over = undefined" @drop="onDrop($event, side)"
        >
            <span><UIcon :name="view.icon" class="size-4 shrink-0"/>{{ t('app.panels.dockHere', {view: t(view.label)}) }}</span>
        </div>
    </template>
</template>
