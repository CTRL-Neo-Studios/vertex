<script setup lang="ts">
import type {PanelArea} from "#shared/types/app/settings";
import {SESSION_PANELS} from "~/composables/active/usePanels";
import {keysOf} from "~/utils/commands";

/** Collapses or expands a panel area (`i-lucide-panel-left`, `-right`, `-bottom`). `label` replaces its own. */
const props = defineProps<{ side: PanelArea, label?: string }>()
defineOptions({inheritAttrs: false})

const {toggle, areas} = inject(SESSION_PANELS)!
const {t} = useI18n()
const text = computed(() => props.label ?? t({left: 'app.panels.toggleLeft', right: 'app.panels.toggleRight', bottom: 'app.panels.toggleBottom'}[props.side]))
const icons = {left: 'i-lucide-panel-left', right: 'i-lucide-panel-right', bottom: 'i-lucide-panel-bottom'}
const command = {left: 'view.toggleLeftPanel', right: 'view.toggleRightPanel', bottom: 'view.toggleBottomPanel'}
</script>

<template>
    <UTooltip :text :kbds="keysOf(command[side])" :content="{side: side === 'bottom' ? 'left' : 'bottom'}">
        <UButton
            v-bind="$attrs"
            :icon="icons[side]"
            :data-panel-toggle="side"
            :aria-label="text"
            :aria-expanded="areas[side].open"
            variant="ghost"
            color="neutral"
            class="shrink-0 justify-center"
            size="sm"
            @mousedown.prevent
            @click="toggle(side)"
        />
    </UTooltip>
</template>
