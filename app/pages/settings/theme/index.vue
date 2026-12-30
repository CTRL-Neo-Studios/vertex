<script setup lang="ts">
import {SIDES, useThemeStudio, type ThemeCard} from '~/composables/app/useThemeStudio'
import {useThemeRecovery} from '~/composables/app/useThemeRecovery'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {useTrust} from '~/composables/app/useTrust'
import {parsePreset, stockPreset} from '#shared/utils/themePreset'
import {stockDesign} from '#shared/utils/appearance'
import {Routes} from '#shared/constants/app'
import {stageStyle} from '~/utils/themeStyle'
import type {AppThemeConfig, OwnSetting} from '#shared/types/app/settings'

definePageMeta({layout: 'settings'})
const {t} = useI18n()
const scope = useSettingsScope(), trust = useTrust(), recovery = useThemeRecovery()
const {current, items, active, own, keeping, worn, isDark, paired, slot, side, nameOf, split, rulesPatch, note, previous, library, records, locked, workspace, error, busy, FONTS,
    unsaved, pick, undo, update, setLayout, release, reset, applyPreset, change, exportDesign} = useThemeStudio()

// Pointing at a theme, or reaching it with the keyboard, shows it in the preview. Leaving puts yours back.
const looking = ref('')
const shown = computed(() => {
    const card = items.value.find(item => item.id === looking.value)
    return card ? worn(card) : current.value
})
const mode = computed(() => current.value.preset.palette?.mode ?? current.value.theme.colorMode)
const disabled = computed(() => locked.value || busy.value || recovery.active.value)
const activeCard = computed(() => items.value.find(card => card.id === active.value))
/** A shared theme's own rules, or those still on after making a copy of it. */
const rules = computed(() => activeCard.value?.snippets ?? current.value.portableStyles ?? [])
const chip = (card: ThemeCard) => stageStyle(worn(card), isDark(worn(card)))

/** "Your accent and fonts were kept.", for what a picked theme left on. Day or night goes without saying. */
const kept = computed(() => {
    const keys = note.value && 'kept' in note.value ? note.value.kept.filter(key => key !== 'colorMode') : []
    if (!keys.length) return ''
    const accent = keys.some(isAccent), fonts = keys.some(isFont)
    if (!keys.every(key => isAccent(key) || isFont(key))) return t('app.settings.theme.kept.changes')
    return t(`app.settings.theme.kept.${accent && fonts ? 'both' : accent ? 'accent' : 'fonts'}`)
})
const ACCENT: OwnSetting[] = ['primaryColor', 'blackAsPrimary']
const isAccent = (key: OwnSetting) => ACCENT.includes(key), isFont = (key: OwnSetting) => FONTS.includes(key)
const changes = computed(() => own.value.filter(key => key !== 'colorMode'))
const mine = (...keys: OwnSetting[]) => keys.some(key => own.value.includes(key))
const whose = (...keys: OwnSetting[]) => t(`app.settings.theme.${mine(...keys) ? 'yours' : 'themes'}`)

const defaults = stockDesign.theme
const FIRST_FONTS = ['editorFont', 'appFont'] as const
const CODE_FONTS = ['editorMonoFont', 'appMonoFont'] as const
const fontOf = (key: keyof AppThemeConfig) => {
    const {type, editor} = current.value.preset
    return {appFont: type?.font, appMonoFont: type?.mono, editorFont: editor?.font, editorMonoFont: editor?.mono}[key as 'appFont'] ?? String(current.value.theme[key])
}
const radius = computed(() => current.value.preset.surfaces?.radius ?? current.value.theme.roundedRadius)
const layout = computed(() => current.value.preset.layout ?? stockPreset.layout)
/** A theme with paper of its own leaves nothing for the greys to colour. */
const papered = computed(() => !!(current.value.preset.palette?.light?.surface ?? current.value.preset.palette?.dark?.surface))

const css = ref(''), json = ref(''), invalid = ref('')
const PRESET = 'advancedThemeConfig.preset', CSS = 'advancedThemeConfig.customCss'
const source = computed(() => current.value.options.preset)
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
watch(error, async message => {
    if (!message) return
    await nextTick()
    document.querySelector('[data-appearance-error]')?.scrollIntoView({block: 'nearest'})
})
onBeforeUnmount(() => { note.value = null })
</script>

<template>
    <SettingsScrollLayout :title="t('app.settings.theme.title')">
        <template #header-trailing>
            <SettingsThemeColorModeTabs :model-value="mode" @update:model-value="update({colorMode: $event})"/>
        </template>
        <div class="space-y-7 @container" data-appearance>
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

            <div class="space-y-3.5">
                <SettingsThemeStage :design="shown" :dark="isDark(shown)" data-theme-stage/>
                <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2" data-theme-sides>
                    <div v-if="paired" role="group" :aria-label="t('app.settings.theme.apart')" class="flex min-w-0 flex-wrap gap-1">
                        <UButton
                            v-for="at in SIDES" :key="at" color="neutral" :icon="at === 'light' ? 'i-lucide-sun' : 'i-lucide-moon'" :data-theme-slot="at"
                            :aria-pressed="at === side" :variant="at === side ? 'soft' : 'ghost'" :class="at === side && 'bg-accented/60'" @click="slot = at"
                        >
                            <span class="font-normal text-muted">{{ t(`app.settings.theme.${at}`) }}</span><span class="truncate">{{ nameOf(at) }}</span>
                        </UButton>
                    </div>
                    <p v-else class="text-sm text-muted">{{ t('app.settings.theme.together', {name: nameOf(side)}) }}</p>
                    <USwitch data-theme-apart :model-value="paired" :disabled="disabled" :label="t('app.settings.theme.apart')" :ui="{label: 'font-normal'}" @update:model-value="split"/>
                </div>
                <div
                    role="group" :aria-label="t('app.settings.theme.title')" class="flex flex-wrap gap-2" data-theme-picks
                    @pointerleave="looking = ''" @focusout="looking = ''"
                >
                    <div
                        v-for="card in items" :key="card.id" class="pick" :data-theme-card="card.id" :data-on="card.id === active" :style="chip(card)"
                        @pointerenter="looking = card.id" @focusin="looking = card.id"
                    >
                        <button
                            type="button" :data-theme-select="card.id" :aria-pressed="card.id === active" :disabled="disabled"
                            @click="pick(card.id)"
                        >
                            <span class="face" aria-hidden="true">Aa</span>
                            <span class="truncate">{{ card.name }}</span>
                        </button>
                        <UButton
                            :to="`${Routes.settings}/theme/${card.id}`" :data-theme-edit="card.id" :data-unsaved="unsaved(card.id)"
                            :aria-label="t(unsaved(card.id) ? 'app.settings.theme.unsaved' : 'app.settings.theme.editTheme', {name: card.name})"
                            icon="i-lucide-pencil" size="xs" color="neutral" variant="link" class="edit" :class="disabled && 'pointer-events-none opacity-50'"/>
                    </div>
                    <SettingsThemeLibrary v-if="!workspace" :library :records :disabled="disabled"/>
                </div>
                <div v-if="note" role="status" class="note" data-theme-note>
                    <p class="min-w-0 flex-1">
                        <i18n-t v-if="note.kind === 'picked'" :keypath="`app.settings.theme.picked${note.by ? 'By' : ''}${workspace ? 'Here' : ''}`" tag="span" scope="global">
                            <template #name><b>{{ note.name }}</b></template><template #when>{{ t(`app.settings.theme.by.${note.by}`) }}</template>
                        </i18n-t>
                        <i18n-t v-else-if="note.kind === 'copied'" keypath="app.settings.theme.copied" tag="span" scope="global">
                            <template #name><b>{{ note.name }}</b></template><template #original>{{ note.original }}</template>
                        </i18n-t>
                        <i18n-t v-else :keypath="`app.settings.theme.${note.kind === 'saved' ? 'savedTheme' : 'back'}`" tag="span" scope="global">
                            <template #name><b>{{ note.kind === 'saved' ? note.name : activeCard?.name }}</b></template>
                        </i18n-t>
                        {{ kept }} <template v-if="'cssOff' in note && note.cssOff">{{ t('app.settings.theme.cssOff') }}</template>
                    </p>
                    <UButton v-if="note.kind === 'picked' || note.kind === 'copied'" data-theme-undo size="sm" color="neutral" variant="soft" class="theme-safety" :disabled="busy || !previous" :label="t('app.settings.theme.undo')" @click="undo"/>
                </div>
                <!-- A shared theme's own rules stay off until you choose them, with the rules in sight. -->
                <div v-if="rules.length" class="note theme-safety flex-col items-stretch" data-theme-styles>
                    <UCheckbox
                        :model-value="!!current.portableStyles?.length" data-package-styles :disabled="disabled" :label="t('app.settings.library.include')"
                        @update:model-value="change(rulesPatch($event ? rules : null))"/>
                    <pre v-for="(rule, i) of rules" :key="i" dir="ltr" class="text-xs whitespace-pre-wrap wrap-anywhere">{{ rule.css }}</pre>
                </div>
            </div>

            <SettingsSection
                :title="t('app.settings.theme.changes')" :description="t('app.settings.theme.changesDescription')" :info="t('app.settings.theme.changesInfo')"
                :dirty="changes.length > 0" @reset="release(changes)"
            >
                <SettingsRow setting="themeConfig.primaryColor" :label="t('app.settings.theme.primary')" :description="whose('primaryColor', 'blackAsPrimary')">
                    <SettingsThemeRelease v-if="mine('primaryColor', 'blackAsPrimary') && !workspace" :label="t('app.settings.theme.primary')" @click="release(['primaryColor', 'blackAsPrimary'])"/>
                    <SettingsThemeAccent :theme="current.theme" :palette="current.preset.palette" :own="mine('primaryColor', 'blackAsPrimary')" @update="update"/>
                </SettingsRow>
                <SettingsRow v-for="key in FIRST_FONTS" :key :setting="`themeConfig.${key}`" :label="t(`app.settings.theme.${key}`)" :description="whose(key)">
                    <SettingsThemeRelease v-if="mine(key) && !workspace" :label="t(`app.settings.theme.${key}`)" @click="release([key])"/>
                    <SettingsThemeFontPicker :model-value="fontOf(key)" :default-value="defaults[key]" :aria-label="t(`app.settings.theme.${key}`)" @update:model-value="update({[key]: $event})"/>
                </SettingsRow>
                <SettingsRow :label="t('app.settings.theme.keep')" :description="t('app.settings.theme.keepDescription')">
                    <USwitch data-theme-keep :model-value="keeping" :disabled="disabled" :aria-label="t('app.settings.theme.keep')" @update:model-value="change({'advancedThemeConfig.policy': $event ? 'keep' : 'author'})"/>
                </SettingsRow>
            </SettingsSection>

            <details class="more one" data-theme-more>
                <summary><UIcon name="i-lucide-chevron-right"/>{{ t('app.settings.theme.more') }}<span>{{ t('app.settings.theme.moreDescription') }}</span></summary>
                <SettingsSection :title="t('app.settings.theme.more')" :description="t('app.settings.theme.changesDescription')">
                    <SettingsRow :label="t('app.settings.theme.layout')" :description="t('app.settings.theme.layoutDescription')">
                        <SettingsThemeRelease v-if="mine('layout')" :label="t('app.settings.theme.layout')" @click="release(['layout'])"/>
                        <UButton
                            v-for="kind in ['row','rail']" :key="kind" size="sm" color="neutral" :data-theme-layout="kind" :aria-pressed="layout.navigation.kind === kind"
                            :variant="layout.navigation.kind === kind ? 'soft' : 'ghost'" :class="layout.navigation.kind === kind && 'bg-accented/60'" :disabled="disabled || !!current.error"
                            :label="t(`app.settings.theme.${kind}`)" @click="setLayout(kind === 'rail')"/>
                    </SettingsRow>
                    <SettingsRow setting="themeConfig.roundedRadius" :label="t('app.settings.theme.radius')" :description="whose('roundedRadius')">
                        <SettingsThemeRelease v-if="mine('roundedRadius') && !workspace" :label="t('app.settings.theme.radius')" @click="release(['roundedRadius'])"/>
                        <SettingsThemeRadiusPicker :model-value="radius" @update:model-value="update({roundedRadius: $event})"/>
                    </SettingsRow>
                    <SettingsRow setting="themeConfig.neutralColor" :label="t('app.settings.theme.neutral')" :description="t(`app.settings.theme.${papered ? 'neutralPaper' : 'neutralDescription'}`)">
                        <SettingsThemeRelease v-if="mine('neutralColor') && !workspace" :label="t('app.settings.theme.neutral')" @click="release(['neutralColor'])"/>
                        <SettingsThemeColorMenu alias="neutral" :theme="current.theme" :palette="current.preset.palette" :disabled="papered" @update="update"/>
                    </SettingsRow>
                    <SettingsRow v-for="key in CODE_FONTS" :key :setting="`themeConfig.${key}`" :label="t(`app.settings.theme.${key}`)" :description="whose(key)">
                        <SettingsThemeRelease v-if="mine(key) && !workspace" :label="t(`app.settings.theme.${key}`)" @click="release([key])"/>
                        <SettingsThemeFontPicker monospace :model-value="fontOf(key)" :default-value="defaults[key]" :aria-label="t(`app.settings.theme.${key}`)" @update:model-value="update({[key]: $event})"/>
                    </SettingsRow>
                </SettingsSection>
            </details>

            <details class="more" :open="!!invalid" data-appearance-advanced>
                <summary><UIcon name="i-lucide-chevron-right"/>{{ t('app.settings.appearance.advanced') }}<span>{{ t('app.settings.appearance.advancedDescription') }}</span></summary>
                <div class="space-y-7">
                    <SettingsSection :title="t('app.settings.appearance.history')">
                        <SettingsRow :label="t('app.settings.appearance.restore')" :description="t('app.settings.appearance.restoreDescription')">
                            <UButton data-theme-restore size="sm" color="neutral" variant="soft" class="theme-safety" :disabled="disabled || !previous" :label="t('app.settings.appearance.restoreAction')" @click="undo"/>
                        </SettingsRow>
                        <SettingsRow v-if="workspace" :label="t('app.settings.appearance.inherit')" :description="t('app.settings.appearance.inheritDescription')">
                            <UButton data-theme-reset size="sm" color="neutral" variant="soft" class="theme-safety" :disabled="disabled" :label="t('app.settings.appearance.inherit')" @click="reset"/>
                        </SettingsRow>
                        <SettingsRow v-else :label="t('app.settings.theme.reset')" :description="t('app.settings.theme.resetDescription')">
                            <UButton data-theme-reset size="sm" color="neutral" variant="soft" class="theme-safety" :disabled="disabled" :label="t('app.settings.theme.resetAction')" @click="reset"/>
                        </SettingsRow>
                        <SettingsRow :label="t('app.settings.appearance.export')" :description="t('app.settings.appearance.exportDescription')">
                            <UButton data-export-current size="sm" color="neutral" variant="soft" icon="i-lucide-download" :disabled="busy" :label="t('app.settings.appearance.exportAction')" @click="exportDesign(true)"/>
                            <UButton data-export-json size="sm" color="neutral" variant="ghost" :disabled="busy" :label="t('app.settings.library.json')" @click="exportDesign(false)"/>
                        </SettingsRow>
                    </SettingsSection>
                    <SettingsSection :title="t('app.settings.theme.customCss')" :dirty="scope.isDirty([CSS])" @reset="change({[CSS]:null})">
                        <SettingsRow :label="t('app.settings.appearance.includeCss')" :description="t('app.settings.appearance.cssOrder')">
                            <USwitch data-include-css :disabled="disabled" :model-value="!current.options.stylesOff" :aria-label="t('app.settings.appearance.includeCss')" @update:model-value="change({'advancedThemeConfig.stylesOff':!$event})"/>
                        </SettingsRow>
                        <SettingsRow stacked :label="t('app.settings.appearance.snippets')" :description="t('app.settings.appearance.snippetInfo')">
                            <SettingsThemeSnippets :key="scope.root.value ?? 'user'" :items="current.options.snippets ?? []" :disabled="disabled" @save="change({'advancedThemeConfig.snippets':$event})"/>
                        </SettingsRow>
                        <SettingsRow stacked :setting="CSS" :label="t('app.settings.theme.customCssLabel')" :description="t('app.settings.theme.customCssDescription')">
                            <SettingsCssEditor :key="scope.root.value ?? 'user'" v-model="css" :readonly="disabled" :placeholder="t('app.settings.theme.customCssPlaceholder')" @save="saveCss"/>
                        </SettingsRow>
                    </SettingsSection>
                    <SettingsSection :title="t('app.settings.theme.json')" :dirty="!locked && scope.isDirty([PRESET])" @reset="reset">
                        <SettingsRow stacked :label="t('app.settings.theme.edit')" :description="t('app.settings.theme.jsonDescription')">
                            <p v-if="invalid" data-theme-error role="alert" class="text-error text-sm wrap-anywhere">{{ t('app.settings.theme.invalid', {reason:invalid}) }}</p>
                            <UTextarea v-model="json" data-theme-json :aria-label="t('app.settings.theme.json')" :readonly="disabled" class="my-2 w-full font-mono" :rows="10" :spellcheck="false" autocapitalize="off"/>
                            <div class="flex gap-2">
                                <UButton data-apply-theme :label="t('app.settings.theme.apply')" :disabled="locked" :loading="busy" @click="applyJson"/>
                                <UButton color="neutral" variant="ghost" :label="t('app.settings.theme.discard')" @click="resetDraft"/>
                            </div>
                        </SettingsRow>
                    </SettingsSection>
                </div>
            </details>
        </div>
    </SettingsScrollLayout>
</template>

<style scoped>
.pick {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    max-width: 100%;
    height: 2.75rem;
    border-radius: .75rem;
    background: var(--settings-card);
    color: var(--ui-text);
    font-size: var(--text-sm);
    transition: background-color var(--vertex-feedback) ease;
}
.pick:hover { background: color-mix(in oklab, var(--ui-text-highlighted) 9%, var(--ui-bg)); }
.pick[data-on=true] { background: color-mix(in oklab, var(--ui-primary) 18%, var(--ui-bg)); color: var(--ui-text-highlighted); font-weight: 600; }
.pick > button { display: flex; align-items: center; gap: .625rem; min-width: 0; height: 100%; padding: 0 2.25rem 0 .4375rem; border-radius: inherit; cursor: pointer; }
.pick > button:disabled { cursor: not-allowed; opacity: .6; }
.pick > button:focus-visible { outline: 2px solid var(--ui-primary); outline-offset: 2px; }
.face {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.125rem;
    height: 1.875rem;
    border-radius: .5rem;
    background: var(--surface);
    color: var(--ink);
    font: 600 .875rem var(--note-font);
    box-shadow: inset 0 -3px var(--accent), 0 0 0 1px color-mix(in oklab, var(--ink) 14%, transparent);
}
.edit { position: absolute; inset-inline-end: .375rem; opacity: .55; }
.pick:hover .edit, .edit:focus-visible, .pick[data-on=true] .edit { opacity: 1; }
/* Edits left unsaved on that theme's page. */
.edit[data-unsaved=true]::after { content: ''; position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; border-radius: 50%; background: var(--ui-primary); }
.note {
    display: flex;
    align-items: center;
    gap: .75rem;
    min-height: 2.625rem;
    padding: .375rem .5rem .375rem .875rem;
    border-radius: .625rem;
    font-size: .8125rem;
    background: color-mix(in oklab, var(--ui-text-highlighted) 5%, var(--ui-bg));
}
.note b { font-weight: 600; color: var(--ui-text-highlighted); }
.more > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .375rem;
    padding: .375rem .25rem;
    border-radius: .5rem;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--ui-text-highlighted);
    cursor: pointer;
    list-style: none;
}
.more > summary::-webkit-details-marker { display: none; }
.more > summary:focus-visible { outline: 2px solid var(--ui-primary); }
.more > summary span:last-child { font-size: var(--text-xs); font-weight: 400; color: var(--ui-text-muted); }
.more > summary > :first-child { width: 1rem; height: 1rem; color: var(--ui-text-muted); transition: rotate var(--vertex-feedback) ease; }
.more[open] > summary > :first-child { rotate: 90deg; }
.more[open] > summary { margin-bottom: .75rem; }
/* Its summary is the group's title already. */
.one :deep(section > header) { display: none; }
.one[open] > summary { margin-bottom: .375rem; }
</style>
