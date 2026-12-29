<script setup lang="ts">
import {useAppTheme} from "~/composables/app/useAppTheme";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useTrust} from "~/composables/app/useTrust";
import type {AppThemeConfig} from "#shared/types/app/settings";
import {parsePreset, railPreset, stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {useThemeRecovery} from '~/composables/app/useThemeRecovery'

definePageMeta({
    layout: 'settings'
})

const {t} = useI18n()
const {theme, defaults, update, isDirty, reset} = useAppTheme()
const personal = Object.keys(defaults) as (keyof AppThemeConfig)[]
const scope = useSettingsScope()
const trust = useTrust()
const recovery = useThemeRecovery()
const PRESET = 'advancedThemeConfig.preset'
const locked = computed(() => scope.root.value !== null && !scope.trusted.value)
const source = computed(() => scope.value(PRESET) || '')
const saved = computed(() => parsePreset(source.value))
const layout = computed(() => saved.value.preset.layout ?? stockPreset.layout)
const draft = ref('')
const error = ref('')
const busy = ref(false)

function resetDraft() {
    const {preset, error: problem} = saved.value
    draft.value = problem ? source.value : JSON.stringify(preset, null, 2)
    error.value = problem ?? ''
}
watch([source, scope.root], resetDraft, {immediate: true})

async function apply(source: string) {
    const {preset, error: problem} = parsePreset(source)
    if (problem) {
        error.value = problem
        return
    }
    if (locked.value || busy.value) return
    busy.value = true
    try {
        if (await scope.set({[PRESET]: JSON.stringify(preset)}) === false) {
            error.value = t('app.settings.theme.saveFailed')
        } else error.value = ''
    } catch (cause) {
        error.value = String(cause)
    } finally {
        busy.value = false
    }
}

function choose(example: ThemePreset) {
    return apply(JSON.stringify({...saved.value.preset, layout: example.layout}))
}

const COLOR_KEYS: (keyof AppThemeConfig)[] = ['primaryColor', 'neutralColor', 'blackAsPrimary', 'colorMode']
const SHAPE_KEYS: (keyof AppThemeConfig)[] = ['roundedRadius']
const FONT_KEYS = ['appFont', 'appMonoFont', 'editorFont', 'editorMonoFont'] as const

// Saved when the editor loses focus or on ⌘S, not per keystroke; follows the scope (and other windows) otherwise.
const CSS = 'advancedThemeConfig.customCss' as const
const css = ref('')
watch(() => scope.value(CSS), value => css.value = value ?? '', {immediate: true})
const saveCss = () => css.value !== (scope.value(CSS) ?? '') && scope.set({[CSS]: css.value})
const cssOff = computed(() => scope.root.value !== null && scope.overridden(CSS) && !scope.trusted.value)
</script>

<template>
    <SettingsScrollLayout :title="t('app.settings.theme.title')">
        <template #header-trailing>
            <UButton
                v-if="isDirty(personal) || scope.isDirty([PRESET])"
                icon="i-lucide-rotate-ccw"
                color="neutral"
                variant="outline"
                size="sm"
                :label="t(scope.root.value ? 'app.settings.scope.useGlobalAll' : 'app.settings.theme.reset')"
                @click="scope.reset([PRESET, ...personal.map(key => `themeConfig.${key}` as const)])"
            />
        </template>

        <div class="space-y-4">
            <UAlert
                v-if="recovery.active.value"
                data-part="theme-recovery"
                color="warning" variant="subtle"
                :ui="{title: 'text-highlighted', description: 'text-default'}"
                :title="t('app.settings.theme.recovery')"
                :description="t('app.settings.theme.recoveryDescription')"
            >
                <template #actions>
                    <UButton data-restore-theme color="neutral" variant="outline" :label="t('app.settings.theme.restore')" @click="recovery.set(false)"/>
                </template>
            </UAlert>
            <SettingsSection :title="t('app.settings.theme.preset')" :dirty="scope.isDirty([PRESET])" @reset="scope.reset([PRESET])">
                <SettingsRow :setting="PRESET" :label="t('app.settings.theme.layout')" :description="t('app.settings.theme.layoutDescription')">
                    <UButtonGroup size="sm">
                        <UButton
                            v-for="example in [stockPreset, railPreset]" :key="example.layout.navigation.kind"
                            :data-theme-layout="example.layout.navigation.kind"
                            :aria-pressed="layout.navigation.kind === example.layout.navigation.kind"
                            :variant="layout.navigation.kind === example.layout.navigation.kind ? 'soft' : 'ghost'"
                            :disabled="locked || busy || !!saved.error"
                            :label="t(`app.settings.theme.${example.layout.navigation.kind}`)"
                            @click="choose(example)"
                        />
                    </UButtonGroup>
                </SettingsRow>
                <SettingsRow v-if="locked" stacked>
                    <UAlert color="warning" variant="subtle" :title="t('app.settings.theme.presetUntrusted')"/>
                </SettingsRow>
                <SettingsRow stacked :label="t('app.settings.theme.json')" :description="t('app.settings.theme.jsonDescription')">
                    <p v-if="error" data-theme-error role="alert" class="text-error text-sm wrap-anywhere">{{ t('app.settings.theme.invalid', {reason: error}) }}</p>
                    <details>
                        <summary class="cursor-pointer text-sm text-primary">{{ t('app.settings.theme.edit') }}</summary>
                        <UTextarea
                            v-model="draft" data-theme-json :aria-label="t('app.settings.theme.json')" :readonly="locked || busy"
                            class="my-2 w-full font-mono" :rows="10" :spellcheck="false" autocapitalize="off"
                        />
                        <div class="flex gap-2">
                            <UButton data-apply-theme :label="t('app.settings.theme.apply')" :disabled="locked" :loading="busy" @click="apply(draft)"/>
                            <UButton color="neutral" variant="ghost" :label="t('app.settings.theme.discard')" @click="resetDraft"/>
                        </div>
                    </details>
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.theme.preview')">
                <SettingsRow stacked>
                    <SettingsThemePreview/>
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.theme.colors')" :dirty="isDirty(COLOR_KEYS)" @reset="reset(COLOR_KEYS)">
                <SettingsRow setting="themeConfig.primaryColor" :label="t('app.settings.theme.primary')" :description="t('app.settings.theme.primaryDescription')">
                    <SettingsThemeColorMenu alias="primary"/>
                </SettingsRow>
                <SettingsRow setting="themeConfig.neutralColor" :label="t('app.settings.theme.neutral')" :description="t('app.settings.theme.neutralDescription')">
                    <SettingsThemeColorMenu alias="neutral"/>
                </SettingsRow>
                <SettingsRow setting="themeConfig.colorMode" :label="t('app.settings.theme.colorMode')" :description="t('app.settings.theme.colorModeDescription')">
                    <SettingsThemeColorModeTabs/>
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.theme.shape')" :dirty="isDirty(SHAPE_KEYS)" @reset="reset(SHAPE_KEYS)">
                <SettingsRow setting="themeConfig.roundedRadius" :label="t('app.settings.theme.radius')" :description="t('app.settings.theme.radiusDescription')">
                    <SettingsThemeRadiusPicker/>
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.theme.fonts')" :dirty="isDirty([...FONT_KEYS])" @reset="reset([...FONT_KEYS])">
                <SettingsRow
                    v-for="key in FONT_KEYS"
                    :key
                    :setting="`themeConfig.${key}`"
                    :label="t(`app.settings.theme.${key}`)"
                    :description="t(`app.settings.theme.${key}Description`)"
                >
                    <SettingsThemeFontPicker
                        :model-value="theme[key]"
                        :monospace="key.endsWith('MonoFont')"
                        :default-value="defaults[key]"
                        :aria-label="t(`app.settings.theme.${key}`)"
                        @update:model-value="update({ [key]: $event })"
                    />
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.theme.customCss')" :dirty="scope.isDirty([CSS])" @reset="scope.reset([CSS])">
                <SettingsRow v-if="cssOff" stacked>
                    <UAlert
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-shield-alert"
                        :title="t('app.settings.theme.customCssUntrusted')"
                        :actions="[{label: t('app.settings.theme.trustWorkspace'), color: 'warning', variant: 'outline', onClick: () => trust.trustFolder(scope.root.value!, true)}]"
                    />
                </SettingsRow>
                <SettingsRow stacked :setting="CSS" :label="t('app.settings.theme.customCssLabel')" :description="t('app.settings.theme.customCssDescription')">
                    <SettingsCssEditor
                        v-model="css"
                        :readonly="cssOff || !scope.overridable(CSS)"
                        :placeholder="t('app.settings.theme.customCssPlaceholder')"
                        @save="saveCss"
                    />
                </SettingsRow>
            </SettingsSection>
        </div>
    </SettingsScrollLayout>
</template>
