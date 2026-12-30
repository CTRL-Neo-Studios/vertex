<script setup lang="ts">
import {withAt, withoutAt} from '#shared/utils/settings/paths'
import {stockDesign} from '#shared/utils/appearance'
import {MAX_MOTION, stockPreset, themeChoices, themeSchema, type ThemePreset} from '#shared/utils/themePreset'

/** Everything a theme sets, as settings groups. An incomplete colour or name stays in its field, never in the theme. */
const model = defineModel<ThemePreset>({required: true})
const tone = defineModel<'light' | 'dark'>('tone', {required: true})
const emit = defineEmits<{valid: [boolean]}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.design.${key}`)

type Part = 'palette' | 'type' | 'surfaces' | 'editor' | 'layout' | 'motion' | 'fields'
const pending = shallowRef<Partial<ThemePreset>>()
const draft = computed(() => pending.value ? {...model.value, ...pending.value} : model.value)
const problem = shallowRef<PropertyKey[]>([])
const valid = computed(() => !pending.value)
const wrong = (part: Part, key?: string) => !valid.value && problem.value[0] === part && (!key || problem.value.includes(key))
function change(path: string, value?: unknown) {
    const next = value === undefined ? withoutAt(draft.value, path) : withAt(draft.value, path, value)
    const result = themeSchema.safeParse(next)
    if (result.success) {
        pending.value = undefined
        model.value = result.data
    } else {
        const part = path.split('.')[0] as Part
        pending.value = {...pending.value, [part]: next[part]}
        problem.value = result.error.issues[0]!.path
    }
    emit('valid', result.success)
}

const TONES = ['light', 'dark'] as const
const MAIN = ['surface', 'ink', 'accent'], MORE = ['secondary', 'success', 'info', 'warning', 'error']
const CODE = ['background', 'normal', 'comment', 'keyword', 'string', 'function', 'important', 'operator', 'property', 'punctuation', 'tag', 'value']
const setColor = (path: 'palette' | 'editor.code', key: string, value: string) => change(`${path}.${tone.value}.${key}`, value || undefined)

const fonts = stockDesign.theme
type Row = {path: string, key: string, value?: number, fallback: number | string, range: [number, number, number]}
const numbers = computed(() => {
    const {type, editor, surfaces, motion} = draft.value, stock = stockPreset
    const row = (path: string, value: number | undefined, fallback: number | string, ...range: Row['range']): Row => ({path, key: path.split('.')[1]!, value, fallback, range})
    return {
        text: [row('editor.size', editor?.size, text('auto'), .875, 1.75, .025), row('editor.measure', editor?.measure, stock.editor.measure, 28, 80, 1),
            row('editor.lineHeight', editor?.lineHeight, stock.editor.lineHeight, 1.3, 2.2, .05)],
        ui: [row('type.size', type?.size, 1, .875, 1.25, .025)],
        shape: [row('surfaces.radius', surfaces?.radius, fonts.roundedRadius, 0, 2, .125), row('surfaces.sheetRadius', surfaces?.sheetRadius, stock.surfaces.sheetRadius, 0, 28, 1),
            row('surfaces.inset', surfaces?.inset, stock.surfaces.inset, 0, 20, 1)],
        motion: (['feedback', 'enter', 'exit'] as const).map(key => row(`motion.${key}`, motion?.[key], stock.motion[key], 0, MAX_MOTION, 1)),
    }
})
</script>

<template>
    <div data-theme-design :data-design-valid="valid" class="space-y-7">
        <SettingsSection :title="text('palette')" :description="text('swatches')" data-design-section="palette">
            <template #actions>
                <UButton
                    v-for="mode in TONES" :key="mode" color="neutral" size="sm" :label="t(`app.settings.theme.${mode}`)"
                    :icon="mode === 'light' ? 'i-lucide-sun' : 'i-lucide-moon'" :variant="mode === tone ? 'soft' : 'ghost'" :class="mode === tone && 'bg-accented/60'"
                    :data-design-tone="mode" :aria-pressed="mode === tone" @click="tone = mode"/>
            </template>
            <SettingsRow stacked>
                <SettingsThemeDesignColors :keys="MAIN" :colors="draft.palette?.[tone]" @change="(key, value) => setColor('palette', key, value)"/>
            </SettingsRow>
            <SettingsRow stacked>
                <details data-design-more>
                    <summary class="cursor-pointer text-sm text-toned">{{ text('moreColors') }}</summary>
                    <SettingsThemeDesignColors class="pt-3" :keys="MORE" :colors="draft.palette?.[tone]" @change="(key, value) => setColor('palette', key, value)"/>
                </details>
            </SettingsRow>
            <SettingsRow :label="text('mode')" :description="text('modeHint')">
                <SettingsThemeChoices target="palette.mode" :choices="themeChoices['palette.mode']" :value="draft.palette?.mode" @pick="change('palette.mode', $event)"/>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('text')" data-design-section="editor">
            <SettingsRow :label="t('app.settings.theme.editorFont')" :error="wrong('editor', 'font') ? text('fontError') : undefined">
                <SettingsThemeRelease v-if="draft.editor?.font" :label="t('app.settings.theme.editorFont')" @click="change('editor.font')"/>
                <SettingsThemeFontPicker data-design-font="editor" :aria-label="t('app.settings.theme.editorFont')" :model-value="draft.editor?.font ?? fonts.editorFont" :default-value="fonts.editorFont" @update:model-value="change('editor.font', $event)"/>
            </SettingsRow>
            <SettingsRow v-for="row in numbers.text" :key="row.path" :label="text(row.key)">
                <SettingsThemeNumber v-bind="row" :label="text(row.key)" @change="change(row.path, $event)"/>
            </SettingsRow>
            <SettingsRow :label="t('app.settings.theme.appFont')" :error="wrong('type', 'font') ? text('fontError') : undefined">
                <SettingsThemeRelease v-if="draft.type?.font" :label="t('app.settings.theme.appFont')" @click="change('type.font')"/>
                <SettingsThemeFontPicker data-design-font="type" :aria-label="t('app.settings.theme.appFont')" :model-value="draft.type?.font ?? fonts.appFont" :default-value="fonts.appFont" @update:model-value="change('type.font', $event)"/>
            </SettingsRow>
            <SettingsRow v-for="row in numbers.ui" :key="row.path" :label="text('uiSize')">
                <SettingsThemeNumber v-bind="row" key="uiSize" :label="text('uiSize')" @change="change(row.path, $event)"/>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('surfaces')" data-design-section="surfaces">
            <SettingsRow :label="text('density')" :description="text('densityHint')">
                <SettingsThemeChoices target="surfaces.density" :choices="themeChoices['surfaces.density']" :value="draft.surfaces?.density" @pick="change('surfaces.density', $event)"/>
            </SettingsRow>
            <SettingsRow v-for="row in numbers.shape" :key="row.path" :label="text(row.key)">
                <SettingsThemeNumber v-bind="row" :label="text(row.key)" @change="change(row.path, $event)"/>
            </SettingsRow>
            <SettingsRow :label="text('elevation')">
                <SettingsThemeChoices target="surfaces.elevation" :choices="themeChoices['surfaces.elevation']" :value="draft.surfaces?.elevation" @pick="change('surfaces.elevation', $event)"/>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('layout')" data-design-section="layout">
            <SettingsRow stacked>
                <SettingsThemeLayoutEditor :model-value="draft.layout ?? stockPreset.layout" @update:model-value="change('layout', $event)"/>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('code')" data-design-section="code">
            <SettingsRow v-for="part in (['editor', 'type'] as const)" :key="part" :label="t(`app.settings.theme.${part === 'editor' ? 'editorMonoFont' : 'appMonoFont'}`)" :error="wrong(part, 'mono') ? text('fontError') : undefined">
                <SettingsThemeRelease v-if="draft[part]?.mono" :label="t(`app.settings.theme.${part === 'editor' ? 'editorMonoFont' : 'appMonoFont'}`)" @click="change(`${part}.mono`)"/>
                <SettingsThemeFontPicker monospace :aria-label="t(`app.settings.theme.${part === 'editor' ? 'editorMonoFont' : 'appMonoFont'}`)" :model-value="draft[part]?.mono ?? fonts.editorMonoFont" :default-value="fonts.editorMonoFont" @update:model-value="change(`${part}.mono`, $event)"/>
            </SettingsRow>
            <SettingsRow stacked>
                <details data-design-code>
                    <summary class="cursor-pointer text-sm text-toned">{{ text('syntax') }} · {{ t(`app.settings.theme.${tone}`) }}</summary>
                    <SettingsThemeDesignColors class="pt-3" :keys="CODE" :colors="draft.editor?.code?.[tone]" @change="(key, value) => setColor('editor.code', key, value)"/>
                </details>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('motion')" :description="text('reduced')" data-design-section="motion">
            <SettingsRow v-for="row in numbers.motion" :key="row.path" :label="text(row.key)">
                <SettingsThemeNumber v-bind="row" :label="text(row.key)" @change="change(row.path, $event)"/>
            </SettingsRow>
            <SettingsRow :label="text('ease')">
                <SettingsThemeChoices target="motion.ease" :choices="themeChoices['motion.ease']" :value="draft.motion?.ease" @pick="change('motion.ease', $event)"/>
            </SettingsRow>
        </SettingsSection>

        <SettingsSection :title="text('fields')" :description="text('shortcuts')" data-design-section="fields">
            <SettingsRow stacked>
                <SettingsThemeOptions :preset="draft" @choice="change" @fields="change('fields', $event)"/>
            </SettingsRow>
        </SettingsSection>
    </div>
</template>
