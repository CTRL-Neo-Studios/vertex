<script setup lang="ts">
import type {WorkspaceComposition} from '#shared/types/app/settings'
import {workspaceChoices} from '#shared/plugin/composition'
import {workspaceSwitches} from '#shared/utils/settings/scopes'
import {usePluginReason} from '~/composables/plugins/usePluginSwitches'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {useAppSettings} from '~/composables/app/useAppSettings'
import useQuickToasts from '~/composables/utility/useQuickToasts'
import {pluginEntries} from '~/utils/plugins/catalog'
import {contributionPlugin, pluginStates} from '~/utils/plugins/runtime'
import {panelViews, withRegisteredViews} from '~/utils/panelViews'

const emit = defineEmits<{close: []}>()
const {t} = useI18n()
const scope = useSettingsScope()
const app = useAppSettings()
const toast = useQuickToasts()
const root = scope.root.value
const trusted = scope.trusted.value
const entries = pluginEntries()
const nameOf = (id: string) => entries.find(e => e.manifest.id === id)?.manifest.name ?? id
const reasonText = usePluginReason(nameOf)
const base = {...app.config.value?.plugins.enabled, ...workspaceSwitches({plugins: {enabled: scope.local.value.plugins?.enabled}}, trusted)}
const {candidates, resolve, select, canEnable, minimal} = workspaceChoices(entries.map(e => e.manifest), base, trusted)
const saved = scope.composition.value
const before = resolve(saved)
const draft = shallowRef(saved)
const next = computed(() => resolve(draft.value))
const restoring = computed(() => !Object.keys(draft.value.enabled).length && !draft.value.hidden.length)
const saving = ref(false)
const failed = ref(false)

// A draft belongs to the particular workspace, trust decision and catalog the user reviewed.
const inputs = computed(() => JSON.stringify([scope.root.value, scope.trusted.value, scope.local.value.plugins?.enabled,
    scope.composition.value, app.config.value?.plugins.enabled, scope.effective.value?.viewConfig.panels,
    pluginEntries().map(({source, manifest: m}) => [source, m.id, m.version, m.windows, m.provides, m.requires, m.permissions])]))
const initial = inputs.value
const stale = computed(() => !root || !scope.loaded.value || !app.isLoaded.value || inputs.value !== initial)
const dirty = computed(() => {
    const {enabled, hidden} = draft.value
    return hidden.length !== saved.hidden.length || hidden.some(id => !saved.hidden.includes(id))
        || Object.keys(enabled).length !== Object.keys(saved.enabled).length
        || Object.entries(enabled).some(([id, on]) => !Object.hasOwn(saved.enabled, id) || saved.enabled[id] !== on)
})
const errors = computed(() => [
    ...next.value.missing.map(id => t('app.composition.missing', {id})),
    ...Array.from(next.value.off, ([id, reason]) => reason.kind === 'disabled' ? '' : `${nameOf(id)}: ${reasonText(reason)}`).filter(Boolean),
])
const warnings = computed(() => candidates.flatMap(m => {
    if (!next.value.on(m)) return []
    const issues = next.value.issues.get(m.id)?.map(issue => `${m.name}: ${reasonText(issue)}`) ?? []
    if (pluginStates()?.get(m.id)?.status === 'failed') issues.push(t('app.plugins.failed', {name: m.name}))
    return issues
}))
const valid = computed(() => dirty.value && !stale.value && !saving.value && (!errors.value.length || restoring.value))

const views = computed(() => {
    const layout = scope.effective.value?.viewConfig.panels
    if (!layout) return []
    const {hidden} = withRegisteredViews(layout)
    return [...panelViews.values()].filter(view => !hidden.includes(view.id)).map(view => ({
        id: view.id, label: t(view.label), owner: contributionPlugin(view),
    }))
})
function show(id: string, on: boolean) {
    const hidden = draft.value.hidden
    draft.value = {...draft.value, hidden: on ? hidden.filter(v => v !== id) : [...hidden, id]}
}
const changes = computed(() => {
    const lines: string[] = []
    for (const m of candidates) {
        const enabled = next.value.on(m)
        const title = m.provides ? `${m.name} · ${m.provides}` : m.name
        if (enabled !== before.on(m)) {
            const permissions = enabled && m.permissions?.length ? ` · ${m.permissions.join(', ')}` : ''
            lines.push(t(enabled ? 'app.composition.enable' : 'app.composition.disable', {name: title + permissions}))
        } else if (enabled && before.off.has(m.id) && !next.value.off.has(m.id)) lines.push(t('app.composition.resume', {name: title}))
    }
    for (const id of new Set([...saved.hidden, ...draft.value.hidden])) {
        const hidden = draft.value.hidden.includes(id)
        if (hidden === saved.hidden.includes(id)) continue
        const name = views.value.find(v => v.id === id)?.label ?? id
        lines.push(t(hidden ? 'app.composition.hide' : 'app.composition.show', {name}))
    }
    return lines
})
function choose(value: WorkspaceComposition) {
    draft.value = value
    failed.value = false
}
async function apply() {
    if (!valid.value) return
    saving.value = true
    try {
        const result = await scope.set({'plugins.composition': restoring.value ? null : draft.value})
        if (result === false) { failed.value = true; return }
        emit('close')
        toast.success(t('app.composition.saved'), t('app.composition.restart'))
    } catch (error) {
        console.error('[composition] save failed:', error)
        failed.value = true
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <UModal
        :title="t('app.commands.composeWorkspace')" :description="t('app.composition.description')"
        :close="{onClick: () => emit('close')}" :dismissible="!saving"
        :ui="{content: 'sm:max-w-4xl', footer: 'justify-between'}"
    >
        <template #body>
            <div data-composition class="space-y-4 text-sm">
                <div class="flex flex-wrap gap-2 items-center">
                    <UButton data-composition-default color="neutral" variant="outline" icon="i-lucide-rotate-ccw" :label="t('app.composition.default')" @click="choose({enabled: {}, hidden: []})"/>
                    <UButton data-composition-minimal color="neutral" variant="outline" icon="i-lucide-notebook" :label="t('app.composition.minimal')" @click="choose(minimal())"/>
                    <span class="text-muted">{{ t('app.composition.presets') }}</span>
                </div>
                <UAlert v-if="!trusted" variant="subtle" color="warning" icon="i-lucide-shield-alert" :title="t('app.composition.trust')"/>
                <div class="grid gap-4 sm:grid-cols-2 items-start">
                    <div class="max-h-[45vh] overflow-y-auto pe-3 space-y-3" role="group" :aria-label="t('app.composition.choices')">
                        <h3 class="font-semibold">{{ t('app.composition.views') }}</h3>
                        <p class="text-xs text-muted">{{ t('app.composition.viewHint') }}</p>
                        <div class="grid grid-cols-2 gap-2">
                            <USwitch
                                v-for="view in views" :key="view.id" size="sm" :label="view.label" :data-composition-view="view.id"
                                :disabled="saving || !!view.owner && next.off.has(view.owner)"
                                :model-value="!draft.hidden.includes(view.id) && !(view.owner && next.off.has(view.owner))"
                                @update:model-value="show(view.id, $event)"/>
                        </div>
                        <h3 class="font-semibold border-t border-default pt-3">{{ t('app.composition.plugins') }}</h3>
                        <div v-for="m in candidates" :key="m.id" class="flex items-center justify-between gap-2">
                            <div class="min-w-0 wrap-anywhere">
                                <p class="font-medium">{{ m.name }}</p>
                                <p class="text-xs text-muted">{{ m.id }}<span v-if="m.provides"> · {{ t('app.settings.plugins.provides', {service: m.provides}) }}</span></p>
                                <p v-if="m.requires?.length" class="text-xs text-muted">{{ t('app.settings.plugins.needs', {names: m.requires.join(', ')}) }}</p>
                                <p v-if="m.permissions?.length" class="text-xs text-warning">{{ t('app.settings.plugins.uses', {list: m.permissions.map(p => t(`app.settings.plugins.permission.${p}`)).join(', ')}) }}</p>
                            </div>
                            <USwitch
                                :data-composition-plugin="m.id" :aria-label="m.name" :model-value="next.on(m)" :disabled="saving || !canEnable(m)"
                                @update:model-value="choose(select(draft, m, $event))"/>
                        </div>
                    </div>
                    <div class="rounded-lg bg-muted p-4 space-y-3 max-h-[45vh] overflow-y-auto wrap-anywhere" data-composition-preview aria-live="polite">
                        <h3 class="font-semibold">{{ t('app.composition.preview') }}</h3>
                        <div v-if="errors.length" data-composition-errors class="text-error space-y-1">
                            <p v-for="error in errors" :key="error">{{ error }}</p>
                            <p>{{ t(restoring && dirty ? 'app.composition.restoreWarning' : 'app.composition.repair') }}</p>
                        </div>
                        <p v-for="warning in warnings" :key="warning" class="text-warning">{{ warning }}</p>
                        <ul v-if="changes.length" class="list-disc ps-4 space-y-1">
                            <li v-for="line in changes" :key="line">{{ line }}</li>
                        </ul>
                        <p v-else class="text-muted">{{ t(dirty ? 'app.composition.overrides' : 'app.composition.unchanged') }}</p>
                        <p class="text-xs text-muted">{{ t('app.composition.restart') }}</p>
                    </div>
                </div>
                <UAlert v-if="stale && !saving || failed" color="error" variant="subtle" :title="t(stale ? 'app.composition.stale' : 'app.settings.plugins.saveFailed')"/>
            </div>
        </template>
        <template #footer>
            <UButton color="neutral" variant="link" size="sm" :label="t('app.composition.manage')" @click="app.createOrFocusSettingsWindow(root, '/settings/plugins')"/>
            <div class="flex items-center gap-2">
                <UButton data-composition-cancel color="neutral" variant="ghost" :disabled="saving" :label="t('app.generic.cancel')" @click="emit('close')"/>
                <UButton data-composition-apply :disabled="!valid" :loading="saving" :label="t('app.composition.apply')" @click="apply"/>
            </div>
        </template>
    </UModal>
</template>
