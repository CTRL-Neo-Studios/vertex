<script setup lang="ts">
import type {PanelSide} from "#shared/types/app/settings";
import PanelButtons from "~/components/LayoutComponents/PanelButtons.vue";
import {SESSION_PANELS} from "~/composables/active/usePanels";
import {PANEL_DRAG, usePanelDrag} from "~/composables/utility/usePanelDrag";

/**
 * The `strip` style's icon strip at one window edge: its side's views (clicking the shown one collapses its panel),
 * dragged and right-clicked like the buttons. The left strip also holds the bottom area's views, at its foot, so a
 * collapsed bottom area takes no room under the editor. Both strips always show, even empty, so they keep the editor
 * centred: it centres in the space between them and the panels.
 */
const props = defineProps<{ side: PanelSide }>()
const panels = inject(SESSION_PANELS)!
const drag = inject(PANEL_DRAG, () => usePanelDrag(panels.move), true)
const state = computed(() => panels.areas.value[props.side])
const bottom = computed(() => (props.side === 'left' && panels.areas.value.bottom.slots.length ? panels.areas.value.bottom : undefined))
</script>

<template>
    <div
        class="w-11 shrink-0 flex flex-col items-center z-10"
        :data-strip-side="side"
        data-tauri-drag-region
    >
        <!-- The header's height: the title bar (and the traffic lights, on the left). -->
        <div class="h-(--ui-header-height) w-full shrink-0" data-tauri-drag-region/>
        <PanelButtons
            :class="['w-full flex-1 pb-2']"
            :list="side"
            variant="strip"
            :slots="state.slots"
            :end="panels.layout.value[side].length"
            :active="state.active"
            :open="state.open"
            :drag
            :menu="index => panels.slotMenu(side, index)"
            @select="id => panels.select(side, id)"
        />
        <PanelButtons
            v-if="bottom"
            class="w-full pb-3"
            list="bottom"
            variant="strip"
            :slots="bottom.slots"
            :end="panels.layout.value.bottom.length"
            :active="bottom.active"
            :open="bottom.open"
            :drag
            :menu="index => panels.slotMenu('bottom', index)"
            :kbds="panels.kbdsOf('bottom')"
            @select="id => panels.select('bottom', id)"
        />
    </div>
</template>
