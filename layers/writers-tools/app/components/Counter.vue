<script setup lang="ts">
/** A status item: the shown file's counts. Its other props (`filePath`, `fileId`, `session`) aren't attributes. */
defineOptions({inheritAttrs: false})
const props = withDefaults(defineProps<{
    text: string,
    words?: boolean,
    lines?: boolean,
    paragraphs?: boolean
}>(), {
    words: true,
    lines: true,
    paragraphs: true,
})

const $du = useDocumentUtils()
// Three passes over the whole text: once typing pauses, not per keystroke.
const text = refDebounced(toRef(props, 'text'), 250)
const wordCount = computed(() => $du.getWordCount(text.value || ''))
const lineCount = computed(() => $du.getLineCount(text.value || ''))
const paragraphCount = computed(() => $du.getParagraphs(text.value || ''))
</script>

<template>
    <div class="text-center flex justify-center items-center gap-5 text-toned text-xs whitespace-nowrap select-none @max-[335px]:gap-2.5 @max-[335px]:text-[11px]">
        <div v-if="words" class="font-mono!">{{ wordCount }} {{ $t('plugins.writers-tools.words') }}</div>
        <div v-if="lines" class="font-mono!">{{ lineCount }} {{ $t('plugins.writers-tools.lines') }}</div>
        <div v-if="paragraphs" class="font-mono!">{{ paragraphCount }} {{ $t('plugins.writers-tools.paragraphs') }}</div>
    </div>
</template>
