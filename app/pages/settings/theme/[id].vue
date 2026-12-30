<script setup lang="ts">
import {useThemeStudio, type ThemeDraft} from '~/composables/app/useThemeStudio'
import type {AppearanceSnapshot} from '~/composables/app/useAppearanceWrite'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {stockDesign} from '#shared/utils/appearance'
import {Routes} from '#shared/constants/app'

/**
 * One theme's own page (`/settings/theme/<id>`). Edits show in the preview alone until they're saved, and are still here
 * after leaving without saving. Saving one of Vertex's themes, or an installed one, makes a copy.
 */
definePageMeta({layout: 'settings', key: route => route.path})
const {t} = useI18n()
const a = (key: string) => t(`app.settings.appearance.${key}`)
const scope = useSettingsScope()
const {items, own, locked, workspace, error, busy, recovery, drafts, draftKey, capture, save, remove, exportDesign} = useThemeStudio()
const back = `${Routes.settings}/theme`
const id = useRoute().params.id as string
const card = items.value.find(item => item.id === id)

const name = card && (card.official ? t('app.settings.appearance.copyName', {name: card.preset.name ?? card.name}) : card.name)
const key = draftKey(id)
const draft = ref<ThemeDraft>(drafts.get(key) ?? {preset: card?.preset ?? stockDesign.preset, name: name ?? ''})
const changed = () => !!card && (draft.value.name !== name || JSON.stringify(draft.value.preset) !== JSON.stringify(card.preset))
let left = false
onBeforeUnmount(() => {
    if (!left && changed()) drafts.set(key, draft.value)
})

// What a save compares with. A change made elsewhere since says so once; saving again keeps yours.
let seen: AppearanceSnapshot | undefined
onMounted(async () => { seen = await capture().catch(() => undefined) })

const systemDark = usePreferredDark()
const tone = ref<'light' | 'dark'>(card?.side ?? (useColorMode().value === 'dark' || (useColorMode().value === 'system' && systemDark.value) ? 'dark' : 'light'))
const design = computed(() => ({preset: draft.value.preset, theme: stockDesign.theme}))
const valid = ref(true)
const disabled = computed(() => locked.value || busy.value || recovery.value)
const covered = computed(() => own.value.some(item => item !== 'colorMode'))

function leave() {
    left = true
    drafts.delete(key)
    return navigateTo(back)
}
async function commit() {
    if (!card || !valid.value) return
    if (await save(card, draft.value, seen)) {
        left = true
        await navigateTo(back)
    } else seen = await capture().catch(() => undefined)
}
// Another scope has other themes.
watch(scope.root, () => navigateTo(back))
const confirming = ref(false)
async function erase() {
    confirming.value = false
    if (card && await remove(card)) await leave()
}
watch(error, async message => {
    if (!message) return
    await nextTick()
    document.querySelector('[data-appearance-error]')?.scrollIntoView({block: 'nearest'})
})
</script>

<template>
    <SettingsScrollLayout :title="card?.name ?? t('app.settings.theme.title')">
        <template #header-leading>
            <NuxtLink :to="back" data-theme-back class="me-1 flex items-center gap-2 rounded-md font-semibold text-muted hover:text-highlighted focus-visible:outline-2 focus-visible:outline-primary">
                {{ t('app.settings.theme.title') }}<span aria-hidden="true" class="font-normal text-dimmed">/</span>
            </NuxtLink>
        </template>
        <template v-if="card" #header-trailing>
            <UButton data-theme-cancel size="sm" color="neutral" variant="soft" :disabled="busy" :label="a('cancel')" @click="leave"/>
            <UButton data-theme-commit size="sm" :disabled="!valid || !draft.name.trim() || disabled" :loading="busy" :label="t(`app.settings.theme.${card.official ? 'saveCopy' : 'save'}`)" @click="commit"/>
        </template>
        <UEmpty v-if="!card" variant="naked" icon="i-lucide-palette" :title="t('app.settings.theme.gone')" :actions="[{label: t('app.settings.theme.title'), to: back, color: 'neutral', variant: 'soft'}]"/>
        <div v-else class="@container space-y-7" data-theme-editing>
            <UAlert v-if="error" data-appearance-error role="alert" color="error" variant="subtle" :title="t('app.settings.theme.saveFailed')" :description="error"/>
            <!-- Stays in sight above what's being changed, where the window is tall enough for both. -->
            <div class="stage-bar">
                <SettingsThemeStage :design :dark="tone === 'dark'" data-theme-stage/>
            </div>
            <SettingsSection :title="t('app.settings.theme.about')" :description="t(`app.settings.theme.${card.official ? 'aboutCopy' : 'aboutOwn'}`, {name: card.name})">
                <SettingsRow :label="a('name')">
                    <UInput v-model="draft.name" data-theme-name class="w-60" :maxlength="80" :aria-label="a('name')"/>
                </SettingsRow>
                <SettingsRow v-if="covered" stacked>
                    <p class="text-xs/5 text-muted">{{ t('app.settings.theme.covered') }}</p>
                </SettingsRow>
            </SettingsSection>
            <SettingsThemeEditor v-model="draft.preset" v-model:tone="tone" @valid="valid = $event"/>
            <SettingsSection :title="t('app.settings.theme.also')">
                <SettingsRow :label="a('export')" :description="a('exportDescription')">
                    <UButton data-theme-export size="sm" color="neutral" variant="soft" icon="i-lucide-download" :disabled="busy || !valid || !draft.name.trim()" :label="a('exportAction')" @click="exportDesign(true, design, draft.name.trim(), card.snippets)"/>
                </SettingsRow>
                <SettingsRow v-if="card.copy !== undefined" :label="t('app.settings.theme.delete')" :description="t(`app.settings.theme.${workspace ? 'deleteHere' : 'deleteDescription'}`)">
                    <UPopover v-model:open="confirming" :content="{align: 'end'}">
                        <UButton data-theme-delete size="sm" color="error" variant="soft" :disabled="disabled" :label="t('app.settings.theme.deleteAction')"/>
                        <template #content>
                            <div class="flex max-w-64 flex-col gap-3 p-3 text-sm">
                                <p>{{ t('app.settings.theme.deleteConfirm', {name: card.name}) }}</p>
                                <UButton data-theme-delete-confirm block size="sm" color="error" :label="t('app.settings.theme.deleteAction')" @click="erase"/>
                            </div>
                        </template>
                    </UPopover>
                </SettingsRow>
            </SettingsSection>
        </div>
    </SettingsScrollLayout>
</template>

<style scoped>
.stage-bar :deep(.stage) { height: 15rem; }
@media (min-height: 38rem) {
    .stage-bar { position: sticky; top: 0; z-index: 10; margin-inline: -.75rem; padding: .25rem .75rem .75rem; background: linear-gradient(var(--ui-bg) 88%, transparent); }
}
</style>
