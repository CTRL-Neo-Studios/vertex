<script setup lang="ts">
import {themeContrast} from '#shared/utils/themePreset'

/** Some of a theme's colours for one tone. An unfinished one stays in its field and says what's missing. */
const {keys, colors} = defineProps<{keys: string[], colors?: Record<string, string | undefined>}>()
const emit = defineEmits<{change: [key: string, value: string]}>()
const {t} = useI18n()
const label = (key: string) => t(`app.settings.design.${key}`)
const valid = (value?: string): value is string => !!value && /^#[\da-f]{6}$/i.test(value)
const invalid = (key: string) => !!colors?.[key] && !valid(colors[key])
const contrast = computed(() => {
    if (!keys.includes('ink')) return {}
    const {surface, ink, accent} = colors ?? {}
    return {
        ink: valid(surface) && valid(ink) ? themeContrast(surface, ink) : undefined,
        accent: valid(surface) && valid(accent) ? themeContrast(surface, accent) : undefined,
    }
})
const unpaired = computed(() => keys.includes('ink') && !!(colors?.ink || colors?.surface) && !contrast.value.ink)
</script>

<template>
    <div class="space-y-3">
        <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
            <div v-for="key in keys" :key="key" class="min-w-0 space-y-1">
                <p class="text-xs text-toned">{{ label(key) }}</p>
                <div class="flex items-center gap-1.5">
                    <UPopover>
                        <UButton
                            variant="soft" color="neutral" size="xs" class="shrink-0"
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
        <div v-if="keys.includes('ink')" role="status" class="space-y-1 text-xs">
            <p v-if="unpaired" class="text-error">{{ label('pair') }}</p>
            <template v-for="(ratio, token) in contrast" :key="token">
                <p v-if="ratio" :data-design-contrast="token" :class="ratio < 4.5 ? token === 'ink' ? 'text-error' : 'text-warning' : 'text-muted'">
                    {{ t('app.settings.design.ratio', {color: label(token), ratio: Math.floor(ratio * 100) / 100}) }}
                    {{ ratio < 4.5 ? label(token === 'ink' ? 'lowInk' : 'lowAccent') : label('pass') }}
                </p>
            </template>
        </div>
    </div>
</template>
