<script setup lang="ts">
import {themeChoices, type ThemePreset} from '#shared/utils/themePreset'

type Field = NonNullable<ThemePreset['fields']>[number]
type Target = Field['target']
const {preset, section} = defineProps<{preset: ThemePreset, section: 'palette' | 'surfaces' | 'motion' | 'fields'}>()
const emit = defineEmits<{choice: [target: Target, value?: string], fields: [fields?: Field[]]}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.design.${key}`)
const option = (key: string) => ['light', 'dark', 'system'].includes(key) ? t(`app.settings.theme.${key}`) : text(key)
const targets = Object.keys(themeChoices) as Target[]
const title = (target: Target) => text(target.split('.')[1]!)
const current = computed(() => ({
    'palette.mode': preset.palette?.mode, 'surfaces.density': preset.surfaces?.density,
    'surfaces.elevation': preset.surfaces?.elevation, 'motion.ease': preset.motion?.ease,
}))
const rows = computed(() => section === 'fields'
    ? (preset.fields ?? []).map(field => ({...field, label: field.label === 'Reading space' ? text('readingSpace') : field.label}))
    : targets.filter(target => target.startsWith(`${section}.`)).map(target => ({target, label: title(target), choices: themeChoices[target]})))

// A successful parse trims the label; keep the user's spaces until they finish typing.
const labels = reactive<Partial<Record<Target, string>>>({})
const fieldFor = (target: Target) => preset.fields?.find(field => field.target === target)
function replace(target: Target, field?: Field) {
    const fields = preset.fields?.slice() ?? []
    const index = fields.findIndex(item => item.target === target)
    if (!field) fields.splice(index, 1)
    else if (index < 0) fields.push(field)
    else fields[index] = field
    emit('fields', fields.length ? fields : undefined)
}
function toggle(target: Target, enable: boolean) {
    replace(target, enable ? {target, label: title(target), choices: themeChoices[target]} as Field : undefined)
}
function rename(target: Target, label: string) {
    labels[target] = label
    replace(target, {...fieldFor(target)!, label})
}
function include(target: Target, value: string, checked: boolean) {
    const field = fieldFor(target)!
    const choices = checked ? [...field.choices, value] : field.choices.filter(item => item !== value)
    replace(target, {...field, choices} as Field)
}
</script>

<template>
    <p v-if="section === 'fields'" class="text-xs text-muted">{{ text('shortcuts') }}</p>
    <fieldset v-for="{label, target, choices} in rows" :key="target" class="min-w-0 space-y-1.5" :data-design-target="target">
        <legend class="max-w-full text-sm wrap-anywhere">{{ label }}</legend>
        <p v-if="section === 'fields'" class="text-xs text-muted">
            {{ title(target) }}: {{ current[target] ? option(current[target]) : text('inherit') }}
        </p>
        <div class="flex flex-wrap gap-1">
            <UButton
                v-for="value in choices" :key="value" size="sm" color="neutral" :label="option(value)"
                :data-design-choice="value" :aria-pressed="current[target] === value"
                :variant="current[target] === value ? 'solid' : 'subtle'" @click="emit('choice', target, value)"/>
            <UButton
                size="sm" color="neutral" :variant="current[target] ? 'ghost' : 'solid'" :label="text('inherit')"
                :aria-pressed="!current[target]" @click="emit('choice', target)"/>
        </div>
    </fieldset>
    <details v-if="section === 'fields'" class="space-y-4" data-design-author>
        <summary class="cursor-pointer text-sm text-primary">{{ text('define') }}</summary>
        <p class="text-xs text-muted">{{ text('defineHint') }}</p>
        <fieldset v-for="target in targets" :key="target" class="min-w-0 space-y-2" :data-design-field="target">
            <USwitch :model-value="!!fieldFor(target)" :label="title(target)" @update:model-value="toggle(target, $event)"/>
            <template v-if="fieldFor(target)">
                <UInput
                    class="w-full" size="sm" :model-value="labels[target] ?? fieldFor(target)?.label" :maxlength="80"
                    :aria-label="t('app.settings.design.label', {field: title(target)})" :aria-invalid="!fieldFor(target)?.label.trim()"
                    @update:model-value="rename(target, String($event))" @blur="delete labels[target]"/>
                <p v-if="!fieldFor(target)?.label.trim()" class="text-xs text-error">{{ text('required') }}</p>
                <div class="flex flex-wrap gap-3">
                    <UCheckbox
                        v-for="value in themeChoices[target]" :key="value" :label="option(value)"
                        :model-value="fieldFor(target)?.choices.some(item => item === value)"
                        @update:model-value="include(target, value, $event === true)"/>
                </div>
                <p v-if="fieldFor(target)!.choices.length < 2" class="text-xs text-error">{{ text('minimum') }}</p>
            </template>
        </fieldset>
    </details>
</template>
