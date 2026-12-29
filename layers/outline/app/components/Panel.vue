<script setup lang="ts">
import type {PanelViewProps} from "#shared/plugin/api";
import {jumpTo, outlineOf} from "../lib/outline";

const props = defineProps<PanelViewProps>()

const {t} = useI18n()
// The shown tab's note editor; none for another kind of tab or a file that isn't a note.
const view = computed(() => {
    const tabId = props.session.tabs.active()
    return tabId ? props.session.editor.viewOf(tabId) : undefined
})
const outline = computed(() => view.value && outlineOf(view.value).value)
</script>

<template>
    <div class="w-full h-full">
        <div v-if="view && outline" class="w-full grid grid-cols-1 gap-1.5">
            <!-- By position: typing above a heading shifts every `from` below it, and a `from` key remounted those rows. -->
            <UTooltip :text="t('plugins.outline.jumpToHeading', {level: item.level})" v-for="(item, i) in outline.headings" :key="i">
                <UButton
                    :data-heading="item.level"
                    :aria-current="item.from === outline.active"
                    :style="{paddingInlineStart: `${item.level * 10}px`}"
                    variant="ghost" color="neutral" size="sm"
                    :label="item.text"
                    :ui="{label: 'truncate'}"
                    @click="jumpTo(view!, item.from)"
                />
            </UTooltip>
        </div>
    </div>
</template>

<style scoped>
[data-heading] { color: var(--vertex-hint); font-size: 13px; font-weight: 450; }
[data-heading="1"] { color: var(--ui-text-highlighted); font-weight: 600; }
[data-heading]:hover { background: var(--vertex-edge); }
[data-heading][aria-current=true] {
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-primary) 10%, transparent);
}
[data-heading][aria-current=true]::before {
    content: '';
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--ui-primary);
}
</style>
