import {computed, nextTick, shallowRef, watch, type Ref} from 'vue'
import {listen} from '@tauri-apps/api/event'
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'
import {pluginConfig} from '#shared/plugin/config'
import {pluginWindowFromLabel, sessionUuidFromLabel, WindowLabel} from '#shared/constants/app'
import type {ContributionPoints, SessionContext} from '#shared/plugin/api'
import type {WindowKind} from '#shared/plugin/manifest'
import {pluginEnabled} from '#shared/plugin/resolve'
import {getAt, withAt, withoutAt} from '#shared/utils/settings/paths'
import {workspaceSwitches, type AppSettingPath} from '#shared/utils/settings/scopes'
import {commandRegistrations} from '~/utils/commands'
import {fileMenuItems, fileTypes, homeActions, linkExtractors, pluginWindowDefs, settingsPages} from '~/utils/contributions'
import {findSettings, type SettingsSearchGroup} from '~/utils/settingsSearch'
import {editorRegistrations} from '~/utils/editor'
import {viewRegistrations} from '~/utils/views'
import {excludedPlugins, loadInstalledPlugins, missingPlugins, pluginEntries, workspacePlugins} from '~/utils/plugins/catalog'
import {pluginAssetUrl} from '~/utils/fileUrl'
import {useAppSettings} from '~/composables/app/useAppSettings'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {useTrust} from '~/composables/app/useTrust'
import useQuickToasts from '~/composables/utility/useQuickToasts'
import {createPluginHost, type PluginHost} from '~/utils/plugins/host'
import {hostServices} from '~/utils/plugins/services'

/** One host per window: each window is its own JavaScript realm. */
let host: PluginHost | undefined

/** A detached snapshot of this webview, not the scope being edited in Settings. */
export function pluginInventory() {
    if (!host) return
    const snapshot = host.inspect()
    return {...snapshot, excluded: excludedPlugins(snapshot.window)}
}

/** Reactive: tabs and views restored before the session starts draw once it does. */
const session = shallowRef<SessionContext>()
/** Writes the session window's pending state, before a reload. */
let flushSession: (() => Promise<boolean>) | undefined
/** Which plugin registered a definition, for `PluginMount`'s error message. */
const owners = new WeakMap<object, string>()

/** The name of the plugin that registered `def`; `undefined` for the kernel's own. */
export function contributionOwner(def: object): string | undefined {
    const id = owners.get(def)
    return id && (pluginEntries().find(e => e.manifest.id === id)?.manifest.name ?? id)
}

/** The id of the plugin that registered `def`; `undefined` for the kernel's own. */
export const contributionPlugin = (def: object): string | undefined => owners.get(def)

/** Where each contribution point's definitions go. */
const REGISTRIES: { [P in keyof ContributionPoints]: (def: ContributionPoints[P]) => () => void } = {
    ...commandRegistrations,
    ...editorRegistrations,
    ...viewRegistrations,
    fileType: fileTypes.register,
    fileMenuItem: fileMenuItems.register,
    settingsPage: settingsPages.register,
    homeAction: homeActions.register,
    linkExtractor: linkExtractors.register,
    pluginWindow: pluginWindowDefs.register,
}

/** Which kind of window a label names; `undefined` for windows without plugins (About). */
export function windowKindOf(label: string): WindowKind | 'plugin' | undefined {
    if (label === WindowLabel.main) return 'main'
    if (label === WindowLabel.settings) return 'settings'
    if (sessionUuidFromLabel(label)) return 'session'
    if (pluginWindowFromLabel(label)) return 'plugin'
}

/**
 * Starts this window's plugins and follows the user's on/off from then on. Called by `initialize.client.ts` once the
 * settings and their scope are loaded, so the first activation already sees the right ones.
 */
export async function startPlugins(t: (key: string, params?: Record<string, unknown>) => string) {
    const label = getCurrentWebviewWindow().label
    const kind = windowKindOf(label)
    if (!kind) return
    const toasts = useQuickToasts()
    const appSettings = useAppSettings()
    const scope = useSettingsScope()
    const trust = useTrust()
    // The Settings window edits other scopes; its own plugins follow the global settings, as a plugin's window does.
    const settings = kind === 'settings' || kind === 'plugin' ? appSettings.config : scope.effective
    // A plugin's own window runs its plugin alone, on while its session window runs it (the kernel's grant says so).
    const owner = pluginWindowFromLabel(label)?.plugin
    const enabled = () => (owner ? {[owner]: true} : settings.value?.plugins.enabled ?? {})
    /** A session window's workspace, the one a plugin's `workspace` config writes go to. */
    const workspace = () => (kind === 'session' ? scope.root.value : null)
    const nuxtApp = useNuxtApp()
    // Reka must measure failure toasts after UApp mounts, not during the webview's initial layout.
    let mounted = false
    nuxtApp.hook('app:mounted', () => { mounted = true })
    // A session window runs its workspace's accepted plugins; the Settings window knows those of the one it edits; a
    // plugin's window loads its session's copy of its plugin (the kernel puts that workspace in its URL).
    const listed = () => (kind === 'settings' ? scope.root.value : kind === 'plugin' ? new URL(location.href).searchParams.get('root') : workspace())
    const runsWorkspace = kind === 'session' || kind === 'plugin'
    const listInstalled = () => loadInstalledPlugins(nuxtApp.vueApp, nuxtApp.$i18n, listed(), runsWorkspace).catch(e => console.error('[plugins] the installed plugins:', e))
    const i18n = nuxtApp.$i18n
    /** `ctx.i18n`: the app's strings, a plugin's own among them (`loadInstalledPlugins` merges them). */
    const strings = {
        t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params ?? {}),
        get locale() {
            return i18n.locale.value
        },
    }
    // The main window and a plugin's own window have no workspace, and no trust to read.
    if (kind !== 'main' && kind !== 'plugin') await trust.load().catch(e => console.error('[plugins] trust unavailable:', e))
    await listInstalled()
    const entries = () => (owner ? pluginEntries().filter(e => e.manifest.id === owner) : pluginEntries())
    /** What `ctx.settings.search` looks through: loaded by the first search, with the other language, which it finds too. */
    let settingsIndex: Promise<Ref<SettingsSearchGroup[]>> | undefined
    const settingsGroups = () => settingsIndex ??= Promise.all([
        import('~/composables/app/useSettingsSearch'),
        i18n.loadLocaleMessages(i18n.locale.value === 'en' ? 'zh-CN' : 'en'),
    ]).then(([{useSettingsSearch}]) => nuxtApp.runWithContext(() => useSettingsSearch().groups))

    host = createPluginHost(entries(), {
        window: {kind, label},
        inApp: fn => nuxtApp.runWithContext(fn),
        contribute(point, owner, def) {
            const remove = REGISTRIES[point](def)
            owners.set(def, owner)
            return remove
        },
        config(manifest) {
            const id = manifest.id
            const at = (path: string) => `plugins.config.${id}.${path}` as AppSettingPath
            const current = computed(() => pluginConfig(manifest, getAt(settings.value, `plugins.config.${id}`)))
            return {
                get value() {
                    return current.value
                },
                async set(patch, target = 'global') {
                    const entries = Object.entries(patch).map(([path, v]) => [at(path), v] as const)
                    if (target === 'workspace') {
                        if (!workspace()) throw new Error(`${id}: this window has no workspace to write to`)
                        const refused = entries.filter(([path]) => !scope.overridable(path)).map(([path]) => path)
                        if (refused.length) throw new Error(`${id}: a workspace can't override ${refused.join(', ')}`)
                        if (await scope.set(Object.fromEntries(entries)) === false) throw new Error(`${id}: workspace settings unavailable; retry the edit`)
                        return
                    }
                    const next = entries.reduce((s, [path, v]) => (v === null ? withoutAt(s, path) : withAt(s, path, v)), appSettings.config.value!)
                    if (!(await appSettings.save(next))) throw new Error(`${id}: the settings couldn't be saved`)
                },
                overridden: path => !!workspace() && scope.overridden(at(path)),
            }
        },
        services: (manifest, own) => hostServices(manifest, workspace(), own, {trust, i18n: strings}),
        openSettings: path => appSettings.createOrFocusSettingsWindow(workspace(), `/settings/${path}`),
        async searchSettings(query, limit = 20) {
            return findSettings((await settingsGroups()).value, query, limit).map(({id, label, page, icon, to}) => ({
                id, label, page, icon, open: () => appSettings.createOrFocusSettingsWindow(workspace(), nuxtApp.$router.resolve(to).fullPath),
            }))
        },
        assetUrl: pluginAssetUrl,
        onFailed(manifest, error) {
            console.error(`[plugins] ${manifest.id} failed:`, error)
            const notify = () => toasts.error(t('app.plugins.failed', {name: manifest.name}), error instanceof Error ? error.message : String(error))
            if (mounted) notify()
            else nuxtApp.hooks.hookOnce('app:mounted', notify)
        },
    })
    Object.defineProperty(globalThis, 'vertexPluginInventory', {value: pluginInventory, configurable: import.meta.dev})
    // A failed read must not run a plugin the user might have disabled.
    const ready = computed(() => appSettings.isLoaded.value && (kind !== 'session' || scope.loaded.value))
    const apply = () => host!.apply(manifest => ready.value && pluginEnabled(manifest, enabled()))
    await apply()
    // A plugin's window doesn't follow on and off, installs or updates: it closes with its session window.
    if (kind === 'plugin') return
    watch([ready, () => JSON.stringify(enabled())], apply)
    const running = (id: string) => ['active', 'failed'].includes(host!.states.get(id)?.status ?? '')
    const copies = () => new Map(pluginEntries().map(e => [e.manifest.id, e.source]))
    let started = copies()
    let reloading = false
    async function reload() {
        if (reloading) return
        reloading = true
        let reason = 'app.plugins.reloadEditing'
        try {
            // Let the editor's current model update reach the tab before snapshotting pending writes.
            await nextTick()
            const flush = flushSession
            if (kind !== 'session' || (flush && await flush() && flush === flushSession)) {
                location.reload()
                return
            }
        } catch (error) {
            console.error('[plugins] could not save before reloading:', error)
            reason = 'app.plugins.reloadSaveFailed'
        }
        reloading = false
        toasts.warning(t('app.plugins.reloadBlocked'), t(reason), [
            {label: t('app.plugins.retryReload'), onClick: () => void reload()},
        ])
    }

    let listing = false
    let requested = false
    /**
     * Lists the plugins again (an install or removal, a trust change, another workspace edited in Settings). A running
     * plugin whose copy changed (the workspace's accepted, or no longer) reloads the window, its session written first;
     * else the host knows the list from now on and may turn one on.
     */
    async function relist() {
        // A single install can announce both a trust change and a catalog change. Never apply an older list last.
        requested = true
        if (listing) return
        listing = true
        try {
            while (requested) {
                requested = false
                await listInstalled()
                if (requested) continue
                const now = copies()
                if ([...started].some(([id, source]) => running(id) && now.has(id) && now.get(id) !== source)) {
                    await reload()
                    continue
                }
                started = now
                host!.setEntries(pluginEntries())
                await apply()
                askAboutWorkspace()
            }
        } finally {
            listing = false
        }
    }
    await listen('vertex://plugins-changed', () => void relist())
    watch(trust.records, () => void relist())
    if (kind === 'settings') watch(scope.root, () => void relist())
    // A plugin's files were replaced (a folder install copied again, an update): the windows running that copy reload,
    // their session written first.
    await listen<{ id: string, root?: string | null }>('vertex://plugin-updated', async ({payload}) => {
        const source = started.get(payload.id)
        if (!running(payload.id) || (payload.root ? payload.root !== workspace() || source !== 'workspace' : source !== 'global')) return
        await reload()
    })

    /** A session window says once which of its workspace's plugins it would run but can't yet: new or changed ones, and missing ones. */
    const asked = new Set<string>()
    function askAboutWorkspace() {
        const root = workspace()
        if (!root) return
        const pending = workspacePlugins().filter(p => p.manifest && !p.listed.accepted && pluginEnabled({...p.manifest, enabledByDefault: false}, enabled())
            && !asked.has(`${p.listed.id}:${p.listed.hash}`))
        if (pending.length && scope.trusted.value) {
            for (const p of pending) asked.add(`${p.listed.id}:${p.listed.hash}`)
            toasts.warning(t('app.plugins.workspaceChanged', {count: pending.length}), pending.map(p => p.manifest!.name).join(', '), [
                {label: t('app.plugins.review'), onClick: () => void trust.acceptPlugins(root, pending)},
            ])
        }
        const missing = missingPlugins(workspaceSwitches(scope.local.value)).filter(id => !asked.has(`missing:${id}`))
        if (missing.length) {
            for (const id of missing) asked.add(`missing:${id}`)
            toasts.warning(t('app.plugins.workspaceMissing', {count: missing.length}), missing.join(', '), [
                {label: t('app.plugins.review'), onClick: () => void appSettings.createOrFocusSettingsWindow(root, '/settings/plugins')},
            ])
        }
    }
    // Before UApp mounts, Reka observes a zero-size toast and resizes it during WebKit's first layout.
    if (kind === 'session') nuxtApp.hook('app:mounted', askAboutWorkspace)
    // An automatic check found updates: the main and session windows say so once per check; Settings → Plugins lists them.
    if (kind !== 'settings') {
        await listen<{ id: string }[]>('vertex://plugin-updates', ({payload}) => {
            if (!payload.length || !appSettings.config.value?.plugins.checkUpdates) return
            const names = payload.map(u => pluginEntries().find(e => e.manifest.id === u.id)?.manifest.name ?? u.id).join(', ')
            toasts.success(t('app.plugins.updatesWaiting', {count: payload.length}), names, [
                {label: t('app.plugins.review'), onClick: () => void appSettings.createOrFocusSettingsWindow(workspace(), '/settings/plugins')},
            ])
        })
    }
}

let opening: SessionContext | undefined

/** The session layout's side of the host: its session is ready, or ending. */
export const pluginSessions = {
    /** The session is ready; `flush` writes its pending state (before a plugin's update reloads the window). */
    async start(context: SessionContext, flush: () => Promise<boolean>) {
        opening = context
        flushSession = flush
        await host?.startSession(context)
        // Views can read the session stores created by onSession as soon as they mount.
        if (opening === context) session.value = context
    },
    end() {
        opening = undefined
        session.value = undefined
        flushSession = undefined
        return host?.endSession()
    },
}

/**
 * This window's session as plugins get it (`SessionContext`), for what draws their UI (tabs, views); `undefined` outside
 * one and until it starts. Reactive.
 */
export const pluginSession = (): SessionContext | undefined => session.value

/** Each plugin's state in this window, for Settings → Plugins. */
export const pluginStates = () => host?.states
