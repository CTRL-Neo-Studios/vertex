<script setup lang="ts">
import {themeChoices, type ThemePreset} from '#shared/utils/themePreset'

/** The few settings a theme's author puts forward by name, and choosing which those are. */
type Field = NonNullable<ThemePreset['fields']>[number]
type Target = Field['target']
const {preset} = defineProps<{preset: ThemePreset}>()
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
const rows = computed(() => (preset.fields ?? []).map(field => ({...field, label: field.label === 'Reading space' ? text('readingSpace') : field.label})))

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
    <div class="space-y-4">
        <fieldset v-for="{label, target, choices} in rows" :key="target" class="min-w-0 space-y-1.5">
            <legend class="max-w-full text-sm wrap-anywhere">{{ label }}</legend>
            <SettingsThemeChoices :target :choices :value="current[target]" @pick="emit('choice', target, $event)"/>
        </fieldset>
        <details class="space-y-4" data-design-author>
            <summary class="cursor-pointer text-sm text-toned">{{ text('define') }}</summary>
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
    </div>
</template>
