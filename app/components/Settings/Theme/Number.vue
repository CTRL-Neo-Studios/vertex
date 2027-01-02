<script setup lang="ts">
/** A number a theme may leave out: blank shows the one used instead. `path` names it for the trials (`editor.size`). */
const {fallback, range, path} = defineProps<{path: string, label: string, value?: number, fallback: number | string, range: [min: number, max: number, step: number]}>()
const emit = defineEmits<{change: [value?: number]}>()
</script>

<template>
    <UInputNumber
        class="w-36 max-w-full" size="sm" :model-value="value ?? null" :min="range[0]" :max="range[1]" :step="range[2]"
        :data-design-number="path" :aria-label="label" :placeholder="String(fallback)" disable-wheel-change
        :starting-value="typeof fallback === 'number' ? fallback : 1" :step-snapping="range[2] === 1 && path !== 'editor.measure'"
        :format-options="{maximumFractionDigits: 4}" @update:model-value="emit('change', $event ?? undefined)"/>
</template>
