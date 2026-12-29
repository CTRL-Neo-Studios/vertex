<script setup lang="ts">
import {TabsContent, TabsList, TabsRoot, TabsTrigger} from 'reka-ui'
import type {AppThemeConfig} from '#shared/types/app/settings'
import {withAt, withoutAt} from '#shared/utils/settings/paths'
import {stockPreset, themeSchema, type ThemePreset} from '#shared/utils/themePreset'

const sections = ['palette', 'type', 'surfaces', 'editor', 'layout', 'motion', 'fields'] as const
type Section = typeof sections[number]
const props = defineProps<{fallback: AppThemeConfig}>()
const model = defineModel<ThemePreset>({required: true})
const emit = defineEmits<{valid: [boolean]}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.design.${key}`)
const personal = toRef(props, 'fallback')
const active = ref<Section>('palette')
const tone = ref<'light' | 'dark'>('light')

// Incomplete colors and labels stay editable across tabs, never in the applied preset.
const pending = shallowRef<Partial<ThemePreset>>()
const draft = computed(() => pending.value ? {...model.value, ...pending.value} : model.value)
const problem = shallowRef<PropertyKey[]>([])
const valid = computed(() => !pending.value)
const problemLabel = computed(() => {
    const mode = problem.value.find(key => key === 'light' || key === 'dark')
    const part = text(String(problem.value[0]))
    return mode ? `${part} · ${t(`app.settings.theme.${mode}`)}` : part
})
function change(path: string, value?: unknown) {
    const next = value === undefined ? withoutAt(draft.value, path) : withAt(draft.value, path, value)
    const result = themeSchema.safeParse(next)
    if (result.success) {
        pending.value = undefined
        model.value = result.data
    } else {
        const part = path.split('.')[0] as Section
        pending.value = {...pending.value, [part]: next[part]}
        problem.value = result.error.issues[0]!.path
    }
    emit('valid', result.success)
}
function set(part: Section, key: string, value?: string | number) {
    change(`${part}.${key}`, value)
}
const colors = computed(() => active.value === 'palette' ? draft.value.palette?.[tone.value] : draft.value.editor?.code?.[tone.value])
function color(key: string, value: string) {
    const path = active.value === 'palette' ? 'palette' : 'editor.code'
    change(`${path}.${tone.value}.${key}`, value || undefined)
}

const fonts = computed(() => {
    const editor = active.value === 'editor'
    return [
        {key: 'font', label: editor ? 'editorFont' : 'appFont', inherited: editor ? personal.value.editorFont : personal.value.appFont},
        {key: 'mono', label: editor ? 'editorMonoFont' : 'appMonoFont', inherited: editor ? personal.value.editorMonoFont : personal.value.appMonoFont},
    ] as const
})
const metrics = computed(() => {
    const {type, editor, surfaces, motion} = draft.value
    const stock = stockPreset
    switch (active.value) {
        case 'type': return [['size', type?.size, 1, .875, 1.25, .025]] as const
        case 'editor': return [
            ['size', editor?.size, text('auto'), .875, 1.75, .025],
            ['measure', editor?.measure, stock.editor.measure, 28, 80, 1],
            ['lineHeight', editor?.lineHeight, stock.editor.lineHeight, 1.3, 2.2, .05],
        ] as const
        case 'surfaces': return [
            ['radius', surfaces?.radius, personal.value.roundedRadius, 0, 2, .125],
            ['inset', surfaces?.inset, stock.surfaces.inset, 0, 20, 1],
            ['sheetRadius', surfaces?.sheetRadius, stock.surfaces.sheetRadius, 0, 28, 1],
        ] as const
        case 'motion': return (['feedback', 'enter', 'exit'] as const).map(key => [key, motion?.[key], stock.motion[key], 0, 400, 1] as const)
        default: return []
    }
})
</script>

<template>
    <TabsRoot v-model="active" data-theme-design :data-design-valid="valid" class="min-w-0 space-y-3">
        <TabsList class="flex flex-wrap gap-1" :aria-label="text('sections')">
            <TabsTrigger
                v-for="item in sections" :key="item" :value="item" :data-design-section="item"
                class="rounded-md px-2 py-1.5 text-sm text-muted hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary data-[state=active]:bg-elevated data-[state=active]:text-highlighted data-[state=active]:font-medium">
                {{ text(item) }}
            </TabsTrigger>
        </TabsList>
        <p v-if="!valid" role="alert" class="text-sm text-error wrap-anywhere">{{ t('app.settings.design.invalid', {field: problemLabel}) }}</p>
        <TabsContent :key="active" :value="active" class="min-w-0 space-y-4">
            <SettingsThemeDesignChoices
                v-if="active === 'palette' || active === 'surfaces' || active === 'motion' || active === 'fields'"
                :preset="draft" :section="active" @choice="change" @fields="change('fields', $event)"/>
            <SettingsThemeLayoutEditor v-if="active === 'layout'" :model-value="draft.layout ?? stockPreset.layout" @update:model-value="change('layout', $event)"/>
            <template v-if="active === 'type' || active === 'editor'">
                <div v-for="{key, label, inherited} in fonts" :key="key" class="space-y-1.5">
                    <p class="text-sm">{{ t(`app.settings.theme.${label}`) }}</p>
                    <div class="flex flex-wrap items-center gap-1.5" :data-design-font="key">
                        <SettingsThemeFontPicker
                            :monospace="key === 'mono'" :aria-label="t(`app.settings.theme.${label}`)"
                            class="max-w-full" :model-value="draft[active]?.[key] ?? inherited" :default-value="inherited"
                            @update:model-value="set(active, key, $event)"/>
                        <UButton
                            size="sm" color="neutral" variant="ghost" :label="text(draft[active]?.[key] ? 'inherit' : 'keepFont')"
                            @click="set(active, key, draft[active]?.[key] ? undefined : inherited)"/>
                    </div>
                    <p v-if="!valid && problem[0] === active && problem[1] === key" class="text-xs text-error">{{ text('fontError') }}</p>
                </div>
            </template>
            <p v-if="active === 'motion'" class="text-xs text-muted">{{ text('reduced') }}</p>
            <div v-if="metrics.length" class="space-y-2">
                <div v-for="[key, value, inherited, min, max, step] in metrics" :key="key" class="flex flex-wrap items-center justify-between gap-1.5">
                    <span class="text-sm">{{ text(key) }}</span>
                    <UInputNumber
                        class="w-36 max-w-full" size="sm" :model-value="value ?? null" :min="min" :max="max" :step="step"
                        :data-design-number="key" :aria-label="text(key)" :placeholder="String(inherited)" disable-wheel-change
                        :starting-value="typeof inherited === 'number' ? inherited : 1" :step-snapping="step === 1 && key !== 'measure'"
                        :format-options="{maximumFractionDigits: 4}" @update:model-value="set(active, key, $event ?? undefined)"/>
                </div>
                <p class="text-xs text-muted">{{ text('emptyNumber') }}</p>
            </div>
            <SettingsThemeDesignColors
                v-if="active === 'palette' || active === 'editor'" v-model:tone="tone"
                :code="active === 'editor'" :colors="colors" @change="color"/>
        </TabsContent>
    </TabsRoot>
</template>
