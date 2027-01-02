<script setup lang="ts">
/** One of a theme's choices, or none: Vertex's own. */
defineProps<{target: string, choices: readonly string[], value?: string}>()
const emit = defineEmits<{pick: [value?: string]}>()
const {t} = useI18n()
const name = (key: string) => t(['light', 'dark', 'system'].includes(key) ? `app.settings.theme.${key}` : `app.settings.design.${key}`)
</script>

<template>
    <div class="flex flex-wrap gap-1" :data-design-target="target">
        <UButton
            v-for="choice in [undefined, ...choices]" :key="choice ?? ''" size="sm" color="neutral" :label="name(choice ?? 'inherit')"
            :data-design-choice="choice ?? 'inherit'" :aria-pressed="value === choice" :variant="value === choice ? 'soft' : 'ghost'" :class="value === choice && 'bg-accented/60'" @click="emit('pick', choice)"/>
    </div>
</template>
