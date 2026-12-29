<script setup lang="ts">
import {themeContrast} from '#shared/utils/themePreset'

const props = defineProps<{code: boolean, colors?: Record<string, string | undefined>}>()
const tone = defineModel<'light' | 'dark'>('tone', {required: true})
const emit = defineEmits<{change: [key: string, value: string]}>()
const {t} = useI18n()
const tones = ['light', 'dark'] as const
const palette = ['surface', 'ink', 'accent', 'secondary', 'success', 'info', 'warning', 'error']
const tokens = ['background', 'normal', 'comment', 'keyword', 'string', 'function', 'important', 'operator', 'property', 'punctuation', 'tag', 'value']
const label = (key: string) => t(`app.settings.design.${key}`)
const valid = (value?: string): value is string => !!value && /^#[\da-f]{6}$/i.test(value)
const invalid = (key: string) => !!props.colors?.[key] && !valid(props.colors[key])
const contrast = computed(() => {
    const {surface, ink, accent} = props.colors ?? {}
    return {
        ink: valid(surface) && valid(ink) ? themeContrast(surface, ink) : undefined,
        accent: valid(surface) && valid(accent) ? themeContrast(surface, accent) : undefined,
    }
})
</script>

<template>
    <fieldset class="min-w-0 space-y-2">
        <legend class="text-sm font-medium">{{ label(code ? 'syntax' : 'swatches') }}</legend>
        <div class="flex flex-wrap gap-1">
            <UButton
                v-for="mode in tones" :key="mode" color="neutral" size="sm" :label="t(`app.settings.theme.${mode}`)"
                :variant="mode === tone ? 'solid' : 'subtle'" :data-design-tone="mode" :aria-pressed="mode === tone" @click="tone = mode"/>
        </div>
        <p class="text-xs text-muted">{{ label('clear') }}</p>
        <div v-if="!code" role="status" class="space-y-1 text-xs">
            <p :class="(colors?.ink || colors?.surface) && !contrast.ink ? 'text-error' : 'text-muted'">{{ label('pair') }}</p>
            <template v-for="(ratio, token) in contrast" :key="token">
                <p v-if="ratio" :data-design-contrast="token" :class="ratio < 4.5 ? token === 'ink' ? 'text-error' : 'text-warning' : 'text-default'">
                    {{ t('app.settings.design.ratio', {color: label(token), ratio: Math.floor(ratio * 100) / 100}) }}
                    {{ ratio < 4.5 ? label(token === 'ink' ? 'lowInk' : 'lowAccent') : label('pass') }}
                </p>
            </template>
        </div>
        <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
            <div v-for="key in code ? tokens : palette" :key="key" class="min-w-0 space-y-1">
                <p class="text-xs">{{ label(key) }}</p>
                <div class="flex items-center gap-1.5">
                    <UPopover>
                        <UButton
                            variant="outline" color="neutral" size="xs" class="shrink-0"
                            :aria-label="t('app.settings.design.pick', {color: label(key)})">
                            <span v-if="valid(colors?.[key])" class="size-5 rounded-sm ring ring-default" :style="{backgroundColor: colors?.[key]}"/>
                            <UIcon v-else name="i-lucide-pipette" class="size-5"/>
                        </UButton>
                        <template #content>
                            <UColorPicker
                                class="m-3" size="sm" :model-value="valid(colors?.[key]) ? colors?.[key] : undefined"
                                @update:model-value="emit('change', key, $event ?? '')"/>
                        </template>
                    </UPopover>
                    <UInput
                        class="min-w-0 flex-1 font-mono" size="sm" :model-value="colors?.[key] ?? ''" :aria-label="label(key)"
                        :placeholder="label('inherit')" :spellcheck="false" autocapitalize="off" :data-design-color="key"
                        :aria-invalid="invalid(key)" :color="invalid(key) ? 'error' : undefined" :highlight="invalid(key)"
                        @update:model-value="emit('change', key, String($event))"/>
                </div>
                <p v-if="invalid(key)" class="text-xs text-error">{{ label('hex') }}</p>
            </div>
        </div>
    </fieldset>
</template>
