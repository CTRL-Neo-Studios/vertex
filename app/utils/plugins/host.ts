import {Context, type Fiber} from 'cordis'
import {shallowReactive} from 'vue'
import type {ContributionPoints, HostServices, PluginApis, PluginConfigAccess, PluginContext, PluginEntry, SessionContext, SettingsHit} from '#shared/plugin/api'
import {Execution, ownerKey, reportSlowStop} from './execution'
import {parseRequirement, pluginWindows, type PluginManifest, type WindowKind} from '#shared/plugin/manifest'
import {resolvePlugins, unavailable, type OffReason, type Resolution} from '#shared/plugin/resolve'
import {pluginCommands} from '~/utils/commands'
import {pluginEditor} from '~/utils/editor'
import type {AddContribution} from '~/utils/registry'
import {pluginViews} from '~/utils/views'
import {pluginWindows as ownWindows} from '~/utils/plugins/windows'

export type PluginState =
    | { status: 'off' | 'waiting', reason: OffReason }
    | { status: 'starting' }
    | { status: 'stopping' }
    | { status: 'active', issues?: OffReason[] }
    | { status: 'failed', error: string }

export interface PluginHostOptions {
    /** `plugin`: one of a plugin's own windows, where the entries given are that plugin alone. */
    window: { kind: WindowKind | 'plugin', label: string }
    /** Adds a contribution (a command's id already `<plugin>:<id>`) on behalf of plugin `owner`; returns its removal. */
    contribute<P extends keyof ContributionPoints>(point: P, owner: string, def: ContributionPoints[P]): () => void
    /** A plugin's `ctx.config`: its settings in this window. */
    config(manifest: PluginManifest): PluginConfigAccess<Record<string, unknown>>
    /** A plugin's `ctx.http`, `ctx.secrets`, `ctx.data`, `ctx.dialogs` and `ctx.notifications`; `own` ties a listener to the current scope like a registration. */
    services(manifest: PluginManifest, own: (dispose: () => void) => void): HostServices
    /** `ctx.settings.open`: the Settings window at `/settings/<path>`, on this window's scope. */
    openSettings(path: string): Promise<void>
    /** `ctx.settings.search`. */
    searchSettings(query: string, limit?: number): Promise<SettingsHit[]>
    /** `ctx.plugin.assetUrl`: a URL for a file of an installed plugin's folder. */
    assetUrl(id: string, path: string): string
    /** Restore Nuxt context when Cordis starts a callback on a later turn. */
    inApp?(fn: () => void): void
    /** A plugin failed to load or start, or one of its callbacks threw. */
    onFailed(manifest: PluginManifest, error: unknown): void
}

interface Running {
    entry: PluginEntry
    fiber: Fiber
    executions: Set<Execution>
    /** Undefined for an activation prerequisite that didn't publish an API. */
    events?: string[]
    loading?: AbortController
}

const SESSION = 'vertex:session'
const SERVICE = 'vertex:plugin:'
const service = (id: PropertyKey) => SERVICE + String(id)

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    !!value && typeof (value as PromiseLike<unknown>).then === 'function'

export interface PluginHost {
    states: ReadonlyMap<string, PluginState>
    inspect(): ReturnType<typeof inventory>
    setEntries(entries: readonly PluginEntry[]): void
    apply(isOn: (manifest: PluginManifest) => boolean): Promise<void>
    startSession(context: SessionContext): Promise<void>
    endSession(): Promise<void>
    stopPlugin(id: string): Promise<void>
    stop(): Promise<void>
}

/** Only contract identifiers and host-owned state cross this boundary. Never enumerate a service or copy an error. */
function inventory(window: PluginHostOptions['window']['kind'], entries: readonly PluginEntry[],
    running: ReadonlyMap<string, Running>, stopping: ReadonlyMap<string, {run: Running}>, states: PluginHost['states']) {
    const byId = new Map(entries.map(entry => [entry.manifest.id, entry]))
    // A removed or replaced bundle may still own this window until restart.
    for (const [id, run] of running) byId.set(id, run.entry)
    for (const [id, {run}] of stopping) byId.set(id, run.entry)
    const services = new Map<string, {key: string, provider: string, events: string[], consumers: string[]}>()
    const plugins = Array.from(byId, ([id, {manifest, source}]) => {
        const state = states.get(id)
        const run = running.get(id) ?? stopping.get(id)?.run
        const provides = window === 'plugin' ? undefined : manifest.provides
        if (state?.status === 'active' && run?.events) {
            const key = provides ?? id
            services.set(key, {key, provider: id, events: [...run.events], consumers: []})
        }
        const lifetimes = run ? Array.from(run.executions, ({binding, tasks, signal}) => ({
            kind: !binding ? 'plugin' : binding === SESSION ? 'session' : 'service',
            service: binding?.startsWith(SERVICE) ? binding.slice(SERVICE.length) : undefined,
            tasks, stopping: signal.aborted,
        })) : []
        return {
            id, source, status: state?.status ?? 'idle', provides,
            requires: window === 'plugin' ? [] : [...manifest.requires ?? []],
            permissions: [...manifest.permissions ?? []], lifetimes,
            reason: state?.status === 'failed' ? {kind: 'failed', owner: id}
                : state && 'reason' in state ? structuredClone(state.reason) : undefined,
            issues: state?.status === 'active' && state.issues ? structuredClone(state.issues) : undefined,
        }
    })
    for (const plugin of plugins) {
        if (plugin.status !== 'active') continue
        const keys = new Set(plugin.requires.map(entry => parseRequirement(entry).id))
        // Legacy plugin-id bindings can subscribe without a manifest edge.
        for (const lifetime of plugin.lifetimes) if (lifetime.service && !lifetime.stopping) keys.add(lifetime.service)
        for (const key of keys) services.get(key)?.consumers.push(plugin.id)
    }
    return {schema: 1, window, services: [...services.values()], plugins}
}

/**
 * Vertex admits entries for this window. Cordis owns activation order, service withdrawal and reactivation.
 * `setEntries` replaces the plugins it knows (one installed or removed); a running one stays until the app restarts.
 */
export function createPluginHost(initial: readonly PluginEntry[], options: PluginHostOptions): PluginHost {
    /** Every plugin made for this window, by id; reactive, for Settings → Plugins. */
    const states = shallowReactive(new Map<string, PluginState>())
    let installed = new Set<string>()
    let forWindow: PluginEntry[] = []
    function setEntries(entries: readonly PluginEntry[]) {
        for (const [id, r] of running) {
            if (!r.fiber.isReady && !entries.includes(r.entry)) void stopPlugin(id)
        }
        installed = new Set()
        for (const {manifest} of entries) {
            installed.add(manifest.id)
            if (manifest.provides) installed.add(manifest.provides)
        }
        forWindow = options.window.kind === 'plugin' ? [...entries] : entries.filter(e => pluginWindows(e.manifest).includes(options.window.kind as WindowKind))
        for (const id of states.keys()) if (!installed.has(id) && !running.has(id)) {
            states.delete(id)
            failed.delete(id)
        }
    }
    const running = new Map<string, Running>()
    /** Failed while on: not retried until it's turned off and on again. */
    const failed = new Set<string>()
    const root = new Context()
    // Track which key changed for computed lookups; the objects themselves only live in Cordis.
    const published = shallowReactive(new Set<string>())
    let resolution: Resolution
    const stopping = new Map<string, {run: Running, done: Promise<void>}>()
    let closed = false
    setEntries(initial)

    // Wait for newly available bindings, never for missing optional services or the work they start.
    const starting = new Set<Promise<void>>()
    root[Context.events].on('internal/status', fiber => {
        // Cordis display names are not identities (it drops the name "apply").
        const r = running.get(fiber.config)
        const entry = r?.fiber === fiber ? r.entry : undefined
        if (fiber.inertia && (entry || fiber.state !== 'UNLOADING')) {
            const started = fiber.inertia
            starting.add(started)
            void started.then(() => starting.delete(started))
        }
        if (!entry) return
        const {id, provides} = entry.manifest
        const status = fiber.snapshot
        switch (status.state) {
            case 'LOADING':
                states.set(id, {status: 'starting'})
                break
            case 'ACTIVE':
                published.add(provides ?? id)
                states.set(id, {status: 'active'})
                break
            case 'UNLOADING':
                published.delete(provides ?? id)
                states.set(id, {status: 'stopping'})
                break
            case 'PENDING':
                waiting(id, status.inject)
                break
            case 'FAILED':
                fail(entry, status.reason)
        }
    })
    async function ready() {
        while (starting.size) await Promise.all(starting)
    }

    /** Internal teardown, not a Settings switch: grants still belong to the window until restart. */
    function stopPlugin(id: string): Promise<void> {
        const r = running.get(id)
        if (!r) return stopping.get(id)?.done ?? Promise.resolve()
        running.delete(id)
        published.delete(r.entry.manifest.provides ?? id)
        states.set(id, {status: 'stopping'})
        r.loading?.abort()
        const done = r.fiber.dispose().finally(() => {
            stopping.delete(id)
            if (states.get(id)?.status === 'stopping') states.delete(id)
        })
        stopping.set(id, {run: r, done})
        if (r.loading) reportSlowStop(id, done)
        return done
    }

    function waiting(id: string, missing: string[]) {
        const edge = resolution.dependencies.get(id)?.find(d => !d.optional && missing.includes(service(d.id)))
        if (!edge) return
        const reason = unavailable(edge, failed.has(edge.provider) ? 'requirementFailed' : 'requirementOff')
        states.set(id, {status: 'waiting', reason})
    }

    function updateIssues() {
        for (const [id, {fiber}] of running) {
            const status = fiber.snapshot
            if (status.state === 'PENDING') {
                waiting(id, status.inject)
                continue
            }
            const state = states.get(id)
            if (state?.status !== 'active') continue
            let issues = resolution.issues.get(id)
            if (failed.size) for (const edge of resolution.dependencies.get(id) ?? []) {
                if (edge.optional && failed.has(edge.provider)) issues = [...issues ?? [], unavailable(edge, 'requirementFailed')]
            }
            if (issues) states.set(id, {status: 'active', issues})
            else if (state.issues) states.set(id, {status: 'active'})
        }
    }

    function fail(entry: PluginEntry, error: unknown) {
        const {id} = entry.manifest
        void stopPlugin(id)
        failed.add(id)
        states.set(id, {status: 'failed', error: messageOf(error)})
        updateIssues()
        options.onFailed(entry.manifest, error)
    }

    function context(r: Running, owner: Execution, provide: PluginContext['provide']): PluginContext {
        const {manifest, source} = r.entry
        const id = manifest.id
        const own = owner.own.bind(owner)
        const lookup = (target: PropertyKey) => {
            const key = String(target)
            if (key.includes('@') && !manifest.requires?.some(entry => entry === key || entry === `${key}?`)) {
                throw new Error(`${id} did not declare service ${key} in requires`)
            }
            return key
        }
        const add: AddContribution = (point, def) => owner.register(() => options.contribute(point, id, def))
        return {
            lifetime: owner,
            plugin: {id, name: manifest.name, version: manifest.version, source, assetUrl: path => options.assetUrl(id, path)},
            config: options.config(manifest),
            ...options.services(manifest, own),
            window: {...options.window},
            commands: pluginCommands(manifest, add),
            views: pluginViews(source, add),
            files: {
                type: def => add('fileType', def),
                menuItem: def => add('fileMenuItem', def),
            },
            settings: {
                page: def => add('settingsPage', def),
                open: path => options.openSettings(path),
                search: (query, limit) => options.searchSettings(query, limit),
            },
            home: {action: def => add('homeAction', def)},
            editor: pluginEditor(add),
            index: {linkExtractor: def => add('linkExtractor', def)},
            windows: {
                define: def => add('pluginWindow', {...def, plugin: id}),
                ...ownWindows(id, own, owner.signal),
            },
            onSession(fn) {
                owner.bind(SESSION, (session, lifetime) => fn(session as SessionContext, lifetime))
            },
            provide,
            use<K extends keyof PluginApis>(target: K) {
                const key = lookup(target)
                return published.has(key) ? root.get(service(key))?.api as PluginApis[K] | undefined : undefined
            },
            whenPlugin<K extends keyof PluginApis>(target: K, fn: (api: PluginApis[K], lifetime: PluginContext['lifetime']) => unknown) {
                owner.bind(service(lookup(target)), (value, lifetime) => {
                    const {api} = value as {api?: PluginApis[K]}
                    if (api) return fn(api, lifetime)
                })
            },
        }
    }

    function mount(entry: PluginEntry) {
        const {id} = entry.manifest
        const provides = options.window.kind === 'plugin' ? undefined : entry.manifest.provides
        const inject = resolution.dependencies.get(id)!.filter(d => !d.optional).map(d => service(d.id))
        const key = ownerKey()
        const r: Running = {entry, executions: new Set(), fiber: root.use({
            name: id,
            inject,
            provide: [key, service(id), ...(provides ? [service(provides)] : [])],
            async apply(ctx: Context, id: string) {
                // Cordis defers its own abort until apply returns. A withdrawal must cancel a pending import now.
                const controller = new AbortController()
                const signal = inject.length
                    ? AbortSignal.any([controller.signal, ...inject.map(key => ctx.get(key).signal)])
                    : controller.signal
                if (signal.aborted) return
                r.loading = controller
                let module
                try {
                    module = await entry.load(signal)
                } catch (error) {
                    if (signal.aborted) return
                    throw error
                } finally {
                    r.loading = undefined
                }
                if (signal.aborted || ctx.fiber.isDisposed) return
                if (typeof module?.default?.setup !== 'function') throw new Error('its entry has no default export from definePlugin')
                const owner = new Execution(ctx, key, id, error => {
                    if (running.get(id) === r) fail(entry, error)
                }, options.inApp ?? (fn => fn()), r.executions)
                if (module.styles) {
                    const style = document.createElement('style')
                    style.dataset.plugin = id
                    style.textContent = module.styles
                    owner.onDispose(() => style.remove())
                    document.head.append(style)
                }
                let api: object | undefined
                let events: string[] | undefined
                const result = owner.run(() => module.default.setup(context(r, owner, (value, metadata) => {
                    if (api) throw new Error(`${id} provided ${provides ?? id} twice`)
                    if (!value || typeof value !== 'object') throw new Error(`${id} must provide an API object`)
                    const names = metadata ? [...metadata.events] : []
                    for (const name of names) {
                        if (typeof name !== 'string' || !/^on[A-Z]\w*$/.test(name) || typeof Object.getOwnPropertyDescriptor(value, name)?.value !== 'function') {
                            throw new Error(`${id} must name an API subscription method in events`)
                        }
                    }
                    api = value
                    events = names
                })))
                if (isThenable(result)) {
                    result.then(undefined, () => {})
                    throw new Error('setup must be synchronous, but it returned a promise')
                }
                if (provides) {
                    if (!api) throw new Error(`${id} did not provide ${provides} during setup`)
                    ctx.set(service(provides), {api, signal: owner.signal})
                }
                r.events = events
                // A plugin-id prerequisite retains the activation but cannot bypass the contract major.
                ctx.set(service(id), {api: provides ? undefined : api, signal: owner.signal})
            },
        }, id)}
        running.set(id, r)
        const status = r.fiber.snapshot
        if (status.state === 'PENDING') waiting(id, status.inject)
        else states.set(id, {status: 'starting'})
    }

    async function applyNow(isOn: (manifest: PluginManifest) => boolean) {
        if (closed) return
        await Promise.all(Array.from(stopping.values(), s => s.done))
        if (closed) return
        // In its own window a plugin runs alone, whatever it requires.
        const manifests = forWindow.map(e => options.window.kind === 'plugin'
            ? {...e.manifest, requires: [], provides: undefined}
            : running.get(e.manifest.id)?.entry.manifest ?? e.manifest)
        const retained = [...running.values()].filter(r => r.fiber.isReady).map(r => r.entry.manifest)
        resolution = resolvePlugins(manifests, isOn, installed, retained)
        for (const entry of forWindow) {
            const {id} = entry.manifest
            const reason = resolution.off.get(id)
            if (!reason) {
                if (!running.has(id) && !failed.has(id)) mount(entry)
                continue
            }
            // Existing grants and active plugins stay until restart. Never let a waiting import start after switch-off.
            if (running.get(id)?.fiber.isReady) continue
            if (running.has(id)) void stopPlugin(id)
            failed.delete(id)
            states.set(id, {status: reason.kind === 'disabled' ? 'off' : 'waiting', reason})
        }
        await ready()
        updateIssues()
    }

    let queue = Promise.resolve()
    let session: Fiber | undefined
    let ending = Promise.resolve()
    let generation = 0
    function endSession() {
        generation++
        if (session) {
            ending = session.dispose()
            session = undefined
        }
        return ending
    }

    return {
        states,
        inspect: () => inventory(options.window.kind, forWindow, running, stopping, states),
        /** The plugins this window knows: the core ones and the installed ones, after an install or a removal. */
        setEntries,
        /** Serialize catalog changes, but don't wait for a superseded import before signalling cancellation. */
        apply(isOn: (manifest: PluginManifest) => boolean) {
            for (const [id, r] of running) if (!r.fiber.isReady && !isOn(r.entry.manifest)) void stopPlugin(id)
            queue = queue.then(() => applyNow(isOn))
            return queue
        },
        /** The window's session is ready: release the waiting `onSession` callbacks. */
        async startSession(context) {
            const previous = endSession()
            const mine = generation
            await previous
            if (closed || generation !== mine) return
            session = root.use({provide: [SESSION], apply: (ctx: Context) => { ctx.set(SESSION, context) }})
            await session.settle()
            await ready()
        },
        endSession,
        stopPlugin,
        async stop() {
            closed = true
            const pending = [endSession(), queue, ...Array.from(stopping.values(), s => s.done)]
            for (const id of running.keys()) pending.push(stopPlugin(id))
            await Promise.all(pending)
            await root.fiber.dispose()
        },
    }
}
