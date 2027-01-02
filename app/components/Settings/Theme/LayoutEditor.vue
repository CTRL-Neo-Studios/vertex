<script setup lang="ts">
import type {ThemeLayout} from '#shared/utils/themeLayout'
import {designLayout, layoutControls, type DesignLayout} from '~/utils/themeDesign'

const model = defineModel<ThemeLayout>({required: true})
const {t} = useI18n()
const text = (key: string) => t(`app.settings.design.${key}`)
const state = computed(() => layoutControls(model.value))
const positions = ['row', 'left', 'right'] as const
const tools = ['separate', 'above', 'below'] as const
const groups = computed(() => {
    const {controls, parts, tools} = state.value
    return {controls: tools === 'separate' ? controls : controls.filter(item => item !== 'tabs'), parts}
})

function update(changes: Partial<DesignLayout>) {
    model.value = designLayout({...state.value, ...changes})
}

async function move(event: MouseEvent, group: keyof typeof groups.value, from: string, to?: string) {
    if (!to) return
    const button = event.currentTarget as HTMLButtonElement
    const items = state.value[group].map(item => item === from ? to : item === to ? from : item)
    update({[group]: items})
    await nextTick()
    button.focus()
}
</script>

<template>
    <div class="space-y-4">
        <fieldset class="space-y-1.5">
            <legend class="text-sm">{{ t('app.settings.theme.layout') }}</legend>
            <div class="flex flex-wrap gap-1">
                <UButton
                    v-for="position in positions" :key="position" size="sm" color="neutral"
                    :variant="state.position === position ? 'soft' : 'ghost'" :class="state.position === position && 'bg-accented/60'" :aria-pressed="state.position === position"
                    :data-design-position="position" :label="text(position)" @click="update({position})"/>
            </div>
            <p class="text-xs text-muted">{{ text('railHint') }}</p>
        </fieldset>
        <template v-if="state.position !== 'row'">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-sm">{{ text('width') }}</span>
                <UInputNumber
                    class="w-32 max-w-full" size="sm" :min="160" :max="280" required disable-wheel-change
                    :model-value="state.width" :placeholder="String(state.width)" :aria-label="text('width')" data-design-number="width"
                    @update:model-value="value => value != null && update({width: value})"/>
            </div>
            <fieldset class="space-y-1.5">
                <legend class="text-sm">{{ text('tools') }}</legend>
                <div class="flex flex-wrap gap-1">
                    <UButton
                        v-for="value in tools" :key="value" size="sm" color="neutral"
                        :variant="state.tools === value ? 'soft' : 'ghost'" :class="state.tools === value && 'bg-accented/60'" :aria-pressed="state.tools === value"
                        :data-design-tools="value" :label="text(value)" @click="update({tools: value})"/>
                </div>
            </fieldset>
            <div data-design-parent>
                <USwitch :model-value="state.parent" :label="text('parent')" @update:model-value="update({parent: $event})"/>
            </div>
        </template>
        <fieldset v-for="(items, group) in groups" :key="group" class="min-w-0 space-y-1">
            <legend class="text-sm">{{ text(group) }}</legend>
            <ol :data-design-order="group" class="space-y-1" aria-live="polite">
                <li v-for="(item, index) in items" :key="item" :data-design-item="item" class="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm">
                    <span class="text-muted tabular-nums">{{ index + 1 }}.</span>
                    <span class="min-w-0 flex-1 wrap-anywhere">{{ text(item) }}</span>
                    <UButton
                        v-for="step in [-1, 1]" :key="step" size="sm" variant="ghost" color="neutral"
                        :icon="step === -1 ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down'" :data-design-step="step"
                        :aria-label="t(step === -1 ? 'app.settings.design.earlier' : 'app.settings.design.later', {item: text(item)})"
                        :aria-disabled="!items[index + step]" class="aria-disabled:opacity-40"
                        @click="move($event, group, item, items[index + step])"/>
                </li>
            </ol>
        </fieldset>
    </div>
</template>
