import {pluginWindows, WINDOW_KINDS, type PluginManifest} from "#shared/plugin/manifest";
import {pluginEnabled, resolvePlugins, type OffReason} from "#shared/plugin/resolve";
import type {AppSettingPath} from "#shared/utils/settings/scopes";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {installedOrigin, pluginEntries, scopeEntries, workspacePlugins} from "~/utils/plugins/catalog";
import {shareableSource} from "~/utils/plugins/origin";
import {pluginStates} from "~/utils/plugins/runtime";
import {stateClient} from "~/utils/stateClient";
import RestartModal from "~/components/Modals/RestartModal.vue";

export const enabledPath = (id: string) => `plugins.enabled.${id}` as AppSettingPath
export const sourcePath = (id: string) => `plugins.sources.${id}` as AppSettingPath

/**
 * Settings → Plugins' switches, in the scope being edited. A workspace may turn any plugin off; one it turns on that's
 * off in the user's settings runs only once the workspace is trusted. A plugin turned off runs on until Vertex
 * restarts (its windows keep their grants till then): turning some off asks once to restart, and their rows say they
 * wait for one.
 */
export function usePluginSwitches() {
    const {t, locale} = useI18n()
    const scope = useSettingsScope()
    const restartModal = useOverlay().create(RestartModal)

    const entries = computed(() => scope.root.value ? scopeEntries() : pluginEntries())
    const manifests = computed(() => entries.value.map(e => e.manifest))
    const nameOf = (id: string) => manifests.value.find(m => m.id === id)?.name ?? id
    /** Where a plugin came from: the edited workspace's copy's record, else the installed one's, else what the workspace says. */
    const sourceOf = (id: string) => (scope.root.value ? workspacePlugins().find(p => p.listed.id === id)?.listed.record?.source : undefined)
        ?? installedOrigin(id)?.record?.source
        ?? (scope.local.value.plugins?.sources as Record<string, string> | undefined)?.[id]

    /** The switch: this scope's own choice (a workspace's even before it applies), else the effective one, else the default. */
    const isOn = (m: PluginManifest) => (scope.value(enabledPath(m.id)) as boolean | undefined) ?? m.enabledByDefault ?? true

    /** An update can change a live grant even without changing a switch. */
    const waiting = ref<string[]>([])
    watch([entries, () => scope.effective.value?.plugins.enabled], async (_, __, onCleanup) => {
        let current = true
        onCleanup(() => { current = false })
        const ids = await stateClient.pluginsWaitingRestart()
        if (current) waiting.value = ids
    }, {immediate: true})

    /** Asks once to restart, naming those of `plugins` that still run. */
    async function offerRestart(plugins: readonly { id: string, name: string }[]) {
        waiting.value = await stateClient.pluginsWaitingRestart()
        const names = plugins.filter(p => waiting.value.includes(p.id)).map(p => p.name)
        if (names.length && await restartModal.open({name: new Intl.ListFormat(locale.value).format(names)})) await stateClient.restart()
    }

    /** Turns `plugins` on or off in one write. A workspace that turns a community plugin on says where it came from, for its other devices. */
    async function setOn(plugins: readonly PluginManifest[], on: boolean) {
        const patch: Partial<Record<AppSettingPath, unknown>> = {}
        for (const m of plugins) {
            patch[enabledPath(m.id)] = on
            const source = on && scope.root.value ? sourceOf(m.id) : undefined
            if (shareableSource(source)) patch[sourcePath(m.id)] = source
        }
        await scope.set(patch)
        if (on) waiting.value = await stateClient.pluginsWaitingRestart()
        else await offerRestart(plugins)
    }

    const enabled = (m: PluginManifest) => pluginEnabled(m, scope.effective.value?.plugins.enabled ?? {})
    /** Turned on by this workspace but not running, as it isn't trusted. */
    const blocked = (m: PluginManifest) => scope.root.value !== null && !scope.trusted.value && isOn(m) && !enabled(m)

    // A workspace's overrides and accepted copies apply only to its session, never the main or Settings window.
    const resolutions = computed(() => {
        const installed = new Set<string>()
        for (const m of manifests.value) {
            installed.add(m.id)
            if (m.provides) installed.add(m.provides)
        }
        const windows = scope.root.value ? WINDOW_KINDS.filter(kind => kind === 'session') : WINDOW_KINDS
        return windows.map(kind => {
            const candidates = manifests.value.filter(m => pluginWindows(m).includes(kind))
            return {kind, ...resolvePlugins(candidates, enabled, installed)}
        })
    })

    const reasonText = usePluginReason(nameOf)

    /** Only Settings' host can report startup failures here. Other windows are resolved from the edited scope. */
    function diagnostics(m: PluginManifest, workspace = false) {
        const entry = entries.value.find(e => e.manifest.id === m.id)
        if (!entry || (entry.source === 'workspace') !== workspace) return {}
        const errors: string[] = []
        const warnings: string[] = []
        for (const {kind, off, issues} of resolutions.value) {
            const state = kind === 'settings' ? pluginStates()?.get(m.id) : undefined
            if (state?.status === 'failed') {
                errors.push(t('app.settings.plugins.failedHere', {error: state.error}))
                continue
            }
            const reason = state?.status === 'waiting' ? state.reason : off.get(m.id)
            const window = t(`app.settings.plugins.window.${kind}`)
            if (reason) {
                if (reason.kind !== 'disabled') warnings.push(t('app.settings.plugins.reason.waiting', {window, reason: reasonText(reason)}))
                continue
            }
            const problems = state?.status === 'active' ? state.issues ?? issues.get(m.id) : issues.get(m.id)
            for (const issue of problems ?? []) warnings.push(t('app.settings.plugins.reason.optional', {window, reason: reasonText(issue)}))
        }
        return {error: errors.join(' · ') || undefined, warning: warnings.join(' · ') || undefined}
    }

    return {manifests, nameOf, sourceOf, isOn, setOn, waiting, offerRestart, blocked, diagnostics}
}

/** Same dependency explanation in Settings and a workspace's composition preview. */
export function usePluginReason(nameOf: (id: string) => string) {
    const {t, locale} = useI18n()
    return (reason: OffReason): string => {
        switch (reason.kind) {
            case 'disabled': return ''
            case 'missing': return t('app.settings.plugins.reason.missing', {name: reason.requirement})
            case 'requirementOff':
            case 'requirementFailed': {
                const name = reason.provider ? `${nameOf(reason.provider)} (${reason.requirement})` : nameOf(reason.requirement)
                return t(`app.settings.plugins.reason.${reason.kind}`, {name})
            }
            case 'duplicate': return t('app.settings.plugins.reason.duplicate', {
                service: reason.service, providers: new Intl.ListFormat(locale.value).format(reason.providers.map(nameOf)),
            })
            case 'incompatible': return t('app.settings.plugins.reason.incompatible', {
                requirement: reason.requirement, provider: nameOf(reason.provider), provided: reason.provided,
            })
            case 'cycle': {
                const names = reason.cycle.map(nameOf).join(' → ')
                return t('app.settings.plugins.reason.cycle', {names: reason.services?.length ? `${names} (${reason.services.join(', ')})` : names})
            }
        }
    }
}
