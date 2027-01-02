<script setup lang="ts">
import type {PanelViewProps} from "#shared/plugin/api";
import Headings from './Headings.vue'

const props = defineProps<PanelViewProps>()

// The shown tab's note editor; none for another kind of tab or a file that isn't a note.
const view = computed(() => {
    const tabId = props.session.tabs.active()
    return tabId ? props.session.editor.viewOf(tabId) : undefined
})
</script>

<template>
    <div class="w-full h-full">
        <Headings v-if="view" :view/>
    </div>
</template>
