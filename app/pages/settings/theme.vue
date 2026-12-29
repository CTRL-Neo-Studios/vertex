<script setup lang="ts">
import {useThemeStudio} from '~/composables/app/useThemeStudio'
import {useThemeRecovery} from '~/composables/app/useThemeRecovery'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {useTrust} from '~/composables/app/useTrust'
import {parsePreset, railPreset, stockPreset} from '#shared/utils/themePreset'
import {themeParts} from '#shared/utils/defaults/themes'
import {appearancePatch, personalKeys, stockDesign} from '#shared/utils/appearance'
import type {MixPolicy, ThemePart} from '#shared/types/app/settings'

definePageMeta({layout: 'settings'})
const {t} = useI18n()
const scope = useSettingsScope(), trust = useTrust(), recovery = useThemeRecovery()
const {current, items, active, draft, policy, sources, pins, revision, valid, editing, name, remember, stylesOff, library, records, rules, includeStyles,
    locked, workspace, error, busy, conflict, list, previous, select, mix, choose, edit, pin, commit, cancel, change, exportDesign, update, reset, applyPreset} = useThemeStudio()
const route = useRoute()
watch(() => route.query.find, find => {
    if (find && draft.value) cancel()
})
const review = useTemplateRef('review')
watch(() => !!draft.value, open => {
    if (open) {
        review.value?.focus({preventScroll: true})
        review.value?.scrollIntoView({block: 'start'})
    }
}, {flush: 'post'})
const a = (key: string) => t(`app.settings.appearance.${key}`)
const policies = computed(() => (['keep', 'author', 'choose'] as MixPolicy[]).map(value => ({value, label: a(value)})))
const choices = computed(() => [
    {label: a('current'), value: 'current'},
    ...workspace.value ? [{label: a('inherit'), value: 'user'}] : [],
    ...items.value.map(card => ({label: card.name, value: card.id})),
])
function sourceLabel(part: ThemePart) {
    const id = sources.value![part]
    if (id === 'edited') return a('edited')
    if (!pins.value.includes(part) && id === 'current' && current.value.inherit.includes(part)) return a('inherit')
    if (pins.value.includes(part) && id === 'user') return t('app.settings.scope.user')
    return choices.value.find(choice => choice.value === id)?.label
}
const css = ref(''), json = ref(''), invalid = ref('')
const PRESET = 'advancedThemeConfig.preset', CSS = 'advancedThemeConfig.customCss'
const defaults = stockDesign.theme
const FONT_KEYS = ['appFont', 'appMonoFont', 'editorFont', 'editorMonoFont'] as const
const mode = computed(() => current.value.preset.palette?.mode ?? current.value.theme.colorMode)
const radius = computed(() => current.value.preset.surfaces?.radius ?? current.value.theme.roundedRadius)
const fonts = computed(() => ({
    appFont: current.value.preset.type?.font, appMonoFont: current.value.preset.type?.mono,
    editorFont: current.value.preset.editor?.font, editorMonoFont: current.value.preset.editor?.mono,
}))
const layout = computed(() => current.value.preset.layout ?? stockPreset.layout)
const dirty = (part: ThemePart) => current.value.pins.includes(part) || (workspace.value
    ? !current.value.inherit.includes(part)
    : JSON.stringify(current.value.preset[part]) !== JSON.stringify(stockDesign.preset[part]) || personalKeys[part].some(k => current.value.theme[k] !== defaults[k]))
const source = computed(() => current.value.options.preset)
const resetItems = computed(() => themeParts.filter(part => dirty(part) && (!locked.value || personalKeys[part].length))
    .map(part => ({label: a(part), onSelect: () => reset([part])})))
const modified = computed(() => !valid.value || Object.values(sources.value ?? {}).includes('edited'))
watch(error, async message => {
    if (!message) return
    await nextTick()
    document.querySelector('[data-appearance-error]')?.scrollIntoView({block: 'nearest'})
})
function resetDraft() {
    const {preset, error: problem} = parsePreset(source.value)
    json.value = problem ? source.value : JSON.stringify(preset, null, 2)
    invalid.value = problem ?? ''
}
watch([source, scope.root], resetDraft, {immediate: true})
watch([scope.root, () => current.value.options.customCss], ([, value]) => { css.value = value }, {immediate: true})
function applyJson() {
    const result = parsePreset(json.value)
    invalid.value = result.error ?? ''
    if (!result.error) void applyPreset(result.preset)
}
function saveCss() {
    if (!locked.value && css.value !== current.value.options.customCss) void change({[CSS]: css.value})
}
function setLayout(rail: boolean) {
    const preset = {...current.value.preset, layout: rail ? railPreset.layout : stockPreset.layout}
    const patch = appearancePatch({preset, theme: current.value.theme}, [...new Set([...current.value.pins, 'layout' as const])],
        current.value.inherit.filter(p => p !== 'layout'))
    return change({[PRESET]: patch[PRESET], 'advancedThemeConfig.inherit': patch['advancedThemeConfig.inherit'],
        'advancedThemeConfig.pins': patch['advancedThemeConfig.pins']})
}
function duplicate() {
    name.value = t('app.settings.appearance.copyName', {name: name.value}).slice(0, 80)
    editing.value = true
}
</script>

<template>
    <SettingsScrollLayout :title="t('app.settings.theme.title')">
        <template #header-trailing>
            <template v-if="draft">
                <div class="flex gap-2 theme-safety rounded-md p-1">
                    <UButton data-theme-cancel size="sm" color="neutral" variant="ghost" :disabled="busy" :label="a('cancel')" @click="cancel"/>
                    <UButton data-theme-commit size="sm" :disabled="!valid || !name.trim() || conflict || locked" :loading="busy" :label="a('apply')" @click="commit"/>
                </div>
            </template>
            <template v-else>
                <UButton v-if="previous && !locked" class="theme-safety" data-theme-restore size="sm" color="neutral" variant="ghost" :disabled="busy" icon="i-lucide-undo-2" :label="a('restore')" @click="change({...previous})"/>
                <UDropdownMenu v-if="resetItems.length" :items="resetItems">
                    <UButton data-reset-part size="sm" color="neutral" variant="ghost" :disabled="busy" trailing-icon="i-lucide-chevron-down" :label="workspace ? a('inherit') : t('app.settings.resetSection')"/>
                </UDropdownMenu>
                <UTooltip v-if="themeParts.some(dirty)" :text="t('app.settings.theme.reset')">
                    <UButton class="theme-safety" data-theme-reset size="sm" color="neutral" variant="ghost" :disabled="busy" icon="i-lucide-rotate-ccw" :aria-label="t('app.settings.theme.reset')" @click="reset([...themeParts])"/>
                </UTooltip>
            </template>
        </template>
        <div class="space-y-4 @container" data-appearance>
            <UAlert v-if="error" data-appearance-error role="alert" color="error" variant="subtle" :title="t('app.settings.theme.saveFailed')" :description="error"/>
            <UAlert
                v-if="recovery.active.value" data-part="theme-recovery" color="warning" variant="subtle"
                :ui="{title:'text-highlighted', description:'text-default'}" :title="t('app.settings.theme.recovery')" :description="t('app.settings.theme.recoveryDescription')">
                <template #actions><UButton data-restore-theme color="neutral" variant="outline" :label="t('app.settings.theme.restore')" @click="recovery.set(false)"/></template>
            </UAlert>
            <UAlert
                v-if="workspace && !scope.trusted.value" color="warning" variant="subtle" :title="t('app.settings.theme.presetUntrusted')"
                :description="t('app.settings.theme.customCssUntrusted')" :ui="{title:'text-highlighted', description:'text-default'}"
                :actions="[{label:t('app.settings.theme.trustWorkspace'), color:'neutral', variant:'outline', onClick:() => trust.trustFolder(scope.root.value!, true)}]"/>
            <template v-if="draft && sources">
                <section ref="review" tabindex="-1" class="space-y-3 focus-visible:outline-2 focus-visible:outline-primary" data-theme-review>
                    <div class="flex flex-wrap items-center gap-2">
                        <UBadge variant="subtle" color="neutral" :label="t('app.settings.theme.preview')"/>
                        <h2 v-if="!editing" class="font-semibold truncate">{{ name }}</h2>
                        <UInput v-else v-model="name" data-theme-name class="flex-1 min-w-36" :maxlength="80" :aria-label="a('name')"/>
                        <div class="flex ms-auto gap-1">
                            <UButton v-if="!editing" size="sm" data-theme-customize variant="outline" color="neutral" icon="i-lucide-copy" :label="a('customize')" @click="duplicate"/>
                            <UButton size="sm" data-theme-export variant="outline" color="neutral" :disabled="busy || !valid || !name.trim()" icon="i-lucide-download" :label="a('export')" @click="exportDesign()"/>
                        </div>
                    </div>
                    <p class="text-sm text-toned">{{ a('local') }}</p>
                    <div class="flex flex-wrap gap-3 items-center">
                        <USelect data-theme-policy :disabled="modified" :model-value="policy" :items="policies" :aria-label="a('policy')" class="min-w-44" @update:model-value="mix"/>
                        <UCheckbox v-model="remember" data-remember-policy :label="a('remember')"/>
                    </div>
                    <p class="text-sm text-muted">{{ a(modified ? 'editedInfo' : `${policy}Info`) }}</p>
                    <div class="grid grid-cols-1 @md:grid-cols-2 gap-x-4 gap-y-1">
                        <div v-for="part in themeParts" :key="part" class="flex min-w-0 gap-1.5 py-1.5 items-center" :data-mix-part="part">
                            <span class="text-sm font-medium truncate">{{ a(part) }}</span>
                            <USelect v-if="policy === 'choose'" :disabled="!valid" :model-value="sources[part]" :aria-label="a(part)" :items="choices" class="ms-auto w-32 min-w-0" size="xs" @update:model-value="choose(part, $event)">
                                <template #default>{{ sourceLabel(part) }}</template>
                            </USelect>
                            <span v-else class="ms-auto truncate text-xs text-toned" :title="sourceLabel(part)">{{ sourceLabel(part) }}</span>
                            <UTooltip :text="a(pins.includes(part) ? 'unpin' : 'pin')">
                                <UButton :aria-label="`${a(pins.includes(part) ? 'unpin' : 'pin')}: ${a(part)}`" :aria-pressed="pins.includes(part)" size="xs" icon="i-lucide-pin" :variant="pins.includes(part) ? 'soft' : 'ghost'" :color="pins.includes(part) ? 'primary' : 'neutral'" @click="pin(part)"/>
                            </UTooltip>
                        </div>
                    </div>
                    <div v-if="rules?.length" class="theme-safety rounded-md p-2">
                        <UCheckbox v-model="includeStyles" data-package-styles :label="t('app.settings.library.include')"/>
                        <pre v-for="(rule, i) of rules" :key="i" dir="ltr" class="text-xs whitespace-pre-wrap wrap-anywhere">{{ rule.css }}</pre>
                    </div>
                    <UCheckbox v-if="current.personalCss" data-include-css :model-value="!stylesOff" :label="a('includeCss')" @update:model-value="stylesOff = !$event"/>
                </section>
                <SettingsThemePreview v-if="!list" :preset="draft.preset"/>
                <SettingsThemeEditor v-if="editing" :key="revision" :fallback="draft.theme" :model-value="draft.preset" @update:model-value="edit" @valid="valid = $event"/>
            </template>
            <template v-else>
                <fieldset :disabled="locked || busy || recovery.active.value" class="min-w-0 space-y-2">
                    <SettingsThemeGallery :items :selected="active" @select="select" @duplicate="select($event, true)"/>
                    <div class="flex gap-1 flex-wrap justify-end">
                        <UButton size="sm" color="neutral" variant="ghost" data-copy-current icon="i-lucide-copy" :label="a('copyCurrent')" @click="select('current', true)"/>
                        <SettingsThemeLibrary v-if="!workspace" :library :records/>
                        <UButton size="sm" data-export-current color="neutral" variant="ghost" icon="i-lucide-download" :label="a('export')" @click="exportDesign()"/>
                    </div>
                </fieldset>
                <SettingsSection :title="t('app.settings.theme.preset')" :dirty="dirty('layout')" @reset="reset(['layout'])">
                    <SettingsRow :label="t('app.settings.theme.layout')" :description="t('app.settings.theme.layoutDescription')">
                        <UButtonGroup size="sm">
                            <UButton
                                v-for="kind in ['row','rail']" :key="kind" :data-theme-layout="kind" :aria-pressed="layout.navigation.kind === kind"
                                :variant="layout.navigation.kind === kind ? 'soft' : 'ghost'" :disabled="locked || busy || !!current.error"
                                :label="t(`app.settings.theme.${kind}`)" @click="setLayout(kind === 'rail')"/>
                        </UButtonGroup>
                    </SettingsRow>
                </SettingsSection>
                <SettingsSection :title="t('app.settings.theme.colors')" :dirty="dirty('palette')" @reset="reset(['palette'])">
                    <SettingsRow setting="themeConfig.primaryColor" :label="t('app.settings.theme.primary')" :description="t('app.settings.theme.primaryDescription')">
                        <SettingsThemeColorMenu alias="primary" :theme="current.theme" :palette="current.preset.palette" @update="update"/>
                    </SettingsRow>
                    <SettingsRow setting="themeConfig.neutralColor" :label="t('app.settings.theme.neutral')" :description="t('app.settings.theme.neutralDescription')">
                        <SettingsThemeColorMenu alias="neutral" :theme="current.theme" :palette="current.preset.palette" @update="update"/>
                    </SettingsRow>
                    <SettingsRow setting="themeConfig.colorMode" :label="t('app.settings.theme.colorMode')" :description="t('app.settings.theme.colorModeDescription')">
                        <SettingsThemeColorModeTabs :model-value="mode" @update:model-value="update({colorMode:$event})"/>
                    </SettingsRow>
                </SettingsSection>
                <SettingsSection :title="t('app.settings.theme.shape')" :dirty="dirty('surfaces')" @reset="reset(['surfaces'])">
                    <SettingsRow setting="themeConfig.roundedRadius" :label="t('app.settings.theme.radius')" :description="t('app.settings.theme.radiusDescription')">
                        <SettingsThemeRadiusPicker :model-value="radius" @update:model-value="update({roundedRadius:$event})"/>
                    </SettingsRow>
                </SettingsSection>
                <SettingsSection :title="t('app.settings.theme.fonts')" :dirty="dirty('type') || dirty('editor')" @reset="reset(['type','editor'])">
                    <SettingsRow v-for="key in FONT_KEYS" :key :setting="`themeConfig.${key}`" :label="t(`app.settings.theme.${key}`)" :description="t(`app.settings.theme.${key}Description`)">
                        <SettingsThemeFontPicker :model-value="fonts[key] ?? current.theme[key]" :monospace="key.endsWith('MonoFont')" :default-value="defaults[key]" :aria-label="t(`app.settings.theme.${key}`)" @update:model-value="update({[key]:$event})"/>
                    </SettingsRow>
                </SettingsSection>
                <details class="space-y-3" :open="!!invalid" data-appearance-advanced>
                    <summary class="cursor-pointer py-2 font-medium text-sm text-toned">{{ a('advanced') }}</summary>
                    <SettingsSection :title="t('app.settings.theme.json')" :dirty="!locked && scope.isDirty([PRESET])" @reset="change({[PRESET]:null, 'advancedThemeConfig.pins':null, 'advancedThemeConfig.inherit':null, 'advancedThemeConfig.portableStyles':null})">
                        <template #actions>
                            <UButton size="xs" color="neutral" variant="outline" :disabled="locked || busy" :label="t('app.settings.library.json')" @click="exportDesign(false)"/>
                        </template>
                        <SettingsRow stacked :label="t('app.settings.theme.edit')" :description="t('app.settings.theme.jsonDescription')">
                            <p v-if="invalid" data-theme-error role="alert" class="text-error text-sm wrap-anywhere">{{ t('app.settings.theme.invalid', {reason:invalid}) }}</p>
                            <UTextarea v-model="json" data-theme-json :aria-label="t('app.settings.theme.json')" :readonly="locked || busy" class="my-2 w-full font-mono" :rows="10" :spellcheck="false" autocapitalize="off"/>
                            <div class="flex gap-2">
                                <UButton data-apply-theme :label="t('app.settings.theme.apply')" :disabled="locked" :loading="busy" @click="applyJson"/>
                                <UButton color="neutral" variant="ghost" :label="t('app.settings.theme.discard')" @click="resetDraft"/>
                            </div>
                        </SettingsRow>
                    </SettingsSection>
                    <SettingsSection :title="t('app.settings.theme.customCss')" :dirty="scope.isDirty([CSS])" @reset="change({[CSS]:null})">
                        <SettingsRow :label="t('app.settings.appearance.includeCss')" :description="t('app.settings.appearance.cssOrder')">
                            <USwitch :disabled="locked || busy" :model-value="!current.options.stylesOff" :aria-label="a('includeCss')" @update:model-value="change({'advancedThemeConfig.stylesOff':!$event})"/>
                        </SettingsRow>
                        <SettingsRow stacked :setting="CSS" :label="t('app.settings.theme.customCssLabel')" :description="t('app.settings.theme.customCssDescription')">
                            <SettingsCssEditor :key="scope.root.value ?? 'user'" v-model="css" :readonly="locked || busy" :placeholder="t('app.settings.theme.customCssPlaceholder')" @save="saveCss"/>
                        </SettingsRow>
                        <SettingsRow stacked :label="t('app.settings.appearance.snippets')" :description="t('app.settings.appearance.snippetInfo')">
                            <SettingsThemeSnippets :key="scope.root.value ?? 'user'" :items="current.options.snippets ?? []" :disabled="locked || busy" @save="change({'advancedThemeConfig.snippets':$event})"/>
                        </SettingsRow>
                    </SettingsSection>
                </details>
            </template>
        </div>
    </SettingsScrollLayout>
</template>
