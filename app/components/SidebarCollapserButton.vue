<script setup lang="ts">
import type {PanelArea} from "#shared/types/app/settings";
import {SESSION_PANELS} from "~/composables/active/usePanels";

/** Collapses or expands a panel area (`i-lucide-panel-left`, `-right`, `-bottom`). */
const props = defineProps<{ side: PanelArea }>()

const {toggle, areas} = inject(SESSION_PANELS)!
const {t} = useI18n()
const label = computed(() => t({left: 'app.panels.toggleLeft', right: 'app.panels.toggleRight', bottom: 'app.panels.toggleBottom'}[props.side]))
const icons = {left: 'i-lucide-panel-left', right: 'i-lucide-panel-right', bottom: 'i-lucide-panel-bottom'}
</script>

<template>
    <UButton
        :icon="icons[side]"
        :data-panel-toggle="side"
        :aria-label="label"
        :aria-expanded="areas[side].open"
        :title="label"
        variant="ghost"
        color="neutral"
        class="shrink-0 justify-center"
        size="sm"
        @mousedown.prevent
        @click="toggle(side)"
    />
</template>

<style scoped>

</style>
