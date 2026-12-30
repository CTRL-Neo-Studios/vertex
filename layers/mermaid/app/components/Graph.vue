<script setup lang="ts">
import {tickOff} from "#shared/plugin/motion";
import PreviewModal from "./PreviewModal.vue";
import Diagram from "./Diagram.vue";

// The editor's block props come with `host` (`CodeBlockDef`), which this doesn't need: not an attribute.
defineOptions({inheritAttrs: false})
const props = defineProps<{ codeContent?: string }>()
const {t} = useI18n()
const $clip = useClipboard()
const $ovl = useOverlay()
const previewGraphModal = $ovl.create(PreviewModal)

async function copyToClipboard(event: MouseEvent) {
    const button = event.currentTarget as HTMLElement
    if (!props.codeContent) return
    await $clip.copy(props.codeContent)
    tickOff(button, t('plugins.mermaid.copied'))
}

function openPreview() {
    if (props?.codeContent)
        previewGraphModal.open({
            codeContent: props.codeContent
        })
}
</script>

<template>
    <div class="p-3 rounded-lg bg-elevated/40 flex flex-col items-center justify-center relative group">
        <div class="flex items-center justify-center absolute top-2 right-2 gap-1.5 z-10 group-hover:opacity-100 opacity-0 transition">
            <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-eye" class="text-dimmed" :aria-label="t('plugins.mermaid.preview')" @click="openPreview"/>
            <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-clipboard" class="text-dimmed" :aria-label="t('plugins.mermaid.copy')" @click="copyToClipboard"/>
        </div>
        <Diagram :source="codeContent || ''" :options="{ zoom: false }"/>
    </div>
</template>
