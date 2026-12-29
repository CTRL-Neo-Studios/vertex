<script setup lang="ts">
import type {CssSnippet} from '#shared/types/app/settings'

const props = defineProps<{items: CssSnippet[], disabled: boolean}>()
const emit = defineEmits<{save: [items: CssSnippet[]]}>()
const {t} = useI18n()
const draft = ref<CssSnippet[]>([])
const original = shallowRef<CssSnippet[]>()
function same(items: CssSnippet[], other?: CssSnippet[]) {
    return items.length === other?.length && items.every(({name, css, enabled}, i) =>
        name === other[i]!.name && css === other[i]!.css && enabled === other[i]!.enabled)
}
const dirty = computed(() => !same(draft.value, original.value))
const stale = computed(() => !same(props.items, original.value))
function discard() {
    draft.value = props.items.map(item => ({...item}))
    original.value = props.items
}
watch(() => props.items, () => {
    if (!original.value || !dirty.value || same(props.items, draft.value)) discard()
}, {immediate: true})
function move(index: number, to: number) {
    const [item] = draft.value.splice(index, 1)
    draft.value.splice(to, 0, item!)
}
function add() {
    draft.value.push({name: t('app.settings.appearance.snippet', {n: draft.value.length + 1}), enabled: false, css: ''})
}
</script>

<template>
    <div data-theme-snippets class="space-y-3">
        <p v-if="stale" role="alert" class="text-sm text-error">{{ t('app.settings.appearance.concurrent') }}</p>
        <fieldset :disabled="disabled" class="space-y-2 min-w-0">
            <div v-for="(entry, index) in draft" :key="index" class="rounded-lg ring ring-default p-2 space-y-2" :data-snippet="index">
                <div class="flex flex-wrap items-center gap-1">
                    <USwitch v-model="entry.enabled" :aria-label="t('app.settings.appearance.enable', {name: entry.name})" size="sm"/>
                    <UInput v-model="entry.name" class="flex-1 min-w-28" size="sm" :aria-label="t('app.settings.appearance.name')" :maxlength="80"/>
                    <UButton icon="i-lucide-arrow-up" size="xs" color="neutral" variant="ghost" :disabled="!index" :aria-label="t('app.panels.moveUp')" data-up @click="move(index, index - 1)"/>
                    <UButton icon="i-lucide-arrow-down" size="xs" color="neutral" variant="ghost" :disabled="index === draft.length - 1" :aria-label="t('app.panels.moveDown')" data-down @click="move(index, index + 1)"/>
                    <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" :aria-label="t('app.editor.ui.delete')" @click="draft.splice(index, 1)"/>
                </div>
                <UTextarea v-model="entry.css" class="w-full font-mono" spellcheck="false" :rows="4" :aria-label="`${entry.name} CSS`"/>
            </div>
            <div class="flex flex-wrap gap-2">
                <UButton data-add-snippet color="neutral" variant="outline" size="sm" icon="i-lucide-plus" :label="t('app.settings.appearance.addSnippet')" @click="add"/>
                <UButton v-if="dirty" size="sm" data-save-snippets :label="t('app.settings.appearance.saveSnippets')" :disabled="stale || draft.some(item => !item.name.trim())" @click="emit('save', draft)"/>
                <UButton v-if="dirty || stale" size="sm" color="neutral" variant="ghost" :label="t('app.settings.theme.discard')" @click="discard"/>
            </div>
        </fieldset>
    </div>
</template>
