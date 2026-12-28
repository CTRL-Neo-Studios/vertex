import {Context, type Fiber} from 'cordis'
import {shallowReactive} from 'vue'
import type {ContributionPoints, HostServices, PluginApis, PluginConfigAccess, PluginContext, PluginEntry, PluginModule, SessionContext} from '#shared/plugin/api'
import {Execution, reportSlowStop} from './execution'
import {pluginWindows, type PluginManifest, type WindowKind} from '#shared/plugin/manifest'
import {resolvePlugins, unavailable, type Dependency, type OffReason, type Resolution} from '#shared/plugin/resolve'
import {pluginWindows as ownWindows} from '~/utils/plugins/windows'

export type PluginState =
    | { status: 'off', reason: OffReason }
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
    /** `ctx.plugin.assetUrl`: a URL for a file of an installed plugin's folder. */
    assetUrl(id: string, path: string): string
    /** Restore Nuxt context when Cordis starts a callback on a later turn. */
    inApp?(fn: () => void): void
    /** A plugin failed to load or start, or one of its callbacks threw. */
    onFailed(manifest: PluginManifest, error: unknown): void
}

interface Running {
    entry: PluginEntry
    required: Dependency[]
    fiber: Fiber
}

const SESSION = 'vertex:session'
const service = (id: PropertyKey) => `vertex:plugin:${String(id)}`

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    !!value && typeof (value as PromiseLike<unknown>).then === 'function'

export interface PluginHost {
    states: ReadonlyMap<string, PluginState>
    setEntries(entries: readonly PluginEntry[]): void
    apply(isOn: (manifest: PluginManifest) => boolean): Promise<void>
    startSession(context: SessionContext): Promise<void>
    endSession(): Promise<void>
    stopPlugin(id: string): Promise<void>
    stop(): Promise<void>
}

/**
 * One window's plugins: which run, starting them in order, their scopes, their session callbacks and their APIs.
 * `setEntries` replaces the plugins it knows (one installed or removed); a running one stays until the app restarts.
 */
export function createPluginHost(initial: readonly PluginEntry[], options: PluginHostOptions): PluginHost {
    /** Every plugin made for this window, by id; reactive, for Settings → Plugins. */
    const states = shallowReactive(new Map<string, PluginState>())
    let byId = new Map<string, PluginEntry>()
    let installed = new Set<string>()
    let forWindow: PluginEntry[] = []
    function setEntries(entries: readonly PluginEntry[]) {
        for (const id of loading.keys()) if (!entries.includes(byId.get(id)!)) void stopPlugin(id)
        byId = new Map([...[...running.values()].map(r => [r.entry.manifest.id, r.entry] as const), ...entries.map(e => [e.manifest.id, e] as const)])
        installed = new Set()
        for (const {manifest} of entries) {
            installed.add(manifest.id)
            if (manifest.provides) installed.add(manifest.provides)
        }
        forWindow = options.window.kind === 'plugin' ? [...entries] : entries.filter(e => pluginWindows(e.manifest).includes(options.window.kind as WindowKind))
        for (const id of states.keys()) if (!byId.has(id)) states.delete(id)
    }
    const running = new Map<string, Running>()
    /** Failed while on: not retried until it's turned off and on again. */
    const failed = new Set<string>()
    const root = new Context()
    // Track which key changed for computed lookups; the objects themselves only live in Cordis.
    const published = shallowReactive(new Set<string>())
    let resolution: Resolution
    const loading = new Map<string, AbortController>()
    const stopping = new Map<string, Promise<void>>()
    let closed = false
    setEntries(initial)

    // Wait for newly available bindings, never for missing optional services or the work they start.
    const starting = new Set<Promise<void>>()
    root[Context.components].on('status', fiber => {
        if (fiber.state === 'UNLOADING' || !fiber.inertia) return
        const started = fiber.inertia
        starting.add(started)
        void started.then(() => starting.delete(started))
    })
    async function ready() {
        while (starting.size) await Promise.all(starting)
    }

    /** Internal teardown, not a Settings switch: grants still belong to the window until restart. */
    function stopPlugin(id: string): Promise<void> {
        const load = loading.get(id)
        if (load) {
            if (!load.signal.aborted) {
                states.set(id, {status: 'stopping'})
                load.abort()
                reportSlowStop(id, queue)
            }
            return queue
        }
        const r = running.get(id)
        if (!r) return stopping.get(id) ?? Promise.resolve()
        running.delete(id)
        published.delete(r.entry.manifest.provides ?? id)
        states.set(id, {status: 'stopping'})
        for (const [other, dependent] of running) {
            const edge = dependent.required.find(d => d.provider === id)
            if (!edge) continue
            void stopPlugin(other)
            states.set(other, {status: 'off', reason: unavailable(edge, 'requirementFailed')})
        }
        const done = r.fiber.dispose().finally(() => {
            stopping.delete(id)
            if (states.get(id)?.status === 'stopping') states.delete(id)
        })
        stopping.set(id, done)
        return done
    }

    function updateIssues() {
        for (const id of running.keys()) {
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
        /** Registers `def` at `point` for this plugin; the removal belongs to the current scope (see `own`) and runs once. */
        const add = <P extends keyof ContributionPoints>(point: P, def: ContributionPoints[P]) => {
            const remove = options.contribute(point, id, def)
            let removed = false
            const once = () => {
                if (removed) return
                removed = true
                remove()
            }
            const forget = own(once)
            return () => {
                forget?.()
                once()
            }
        }
        return {
            lifetime: owner,
            plugin: {id, name: manifest.name, version: manifest.version, source, assetUrl: path => options.assetUrl(id, path)},
            config: options.config(manifest),
            ...options.services(manifest, own),
            window: {...options.window},
            commands: {
                register: command => add('command', {...command, id: `${id}:${command.id}`, plugin: id}),
                paletteGroup: def => add('paletteGroup', def),
            },
            views: {
                panel: def => add('panel', def),
                tabKind: def => add('tabKind', def),
                fileViewer: def => add('viewer', def),
                statusItem: def => add('statusItem', def),
                overlay: def => add('overlay', def),
                paneRule: def => {
                    if (source !== 'core') throw new Error('ctx.views.paneRule is for Vertex\'s own plugins')
                    return add('paneRule', def)
                },
            },
            files: {
                type: def => add('fileType', def),
                menuItem: def => add('fileMenuItem', def),
            },
            settings: {page: def => add('settingsPage', def), open: path => options.openSettings(path)},
            home: {action: def => add('homeAction', def)},
            editor: {
                extension: (extension, options) => add('editorExtension', {extension, nested: options?.nested}),
                codeBlock: def => add('codeBlock', def),
                embed: def => add('embed', def),
                markdown: syntax => add('markdownSyntax', syntax),
                slashItem: def => add('slashItem', def),
                toolbarItem: def => add('toolbarItem', def),
                noteMenuItem: def => add('noteMenuItem', def),
            },
            index: {linkExtractor: def => add('linkExtractor', def)},
            windows: {
                define: def => add('pluginWindow', {...def, plugin: id}),
                ...ownWindows(id, own),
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

    async function start(entry: PluginEntry, module: PluginModule) {
        const {id} = entry.manifest
        const provides = options.window.kind === 'plugin' ? undefined : entry.manifest.provides
        const required = resolution.dependencies.get(id)!.filter(d => !d.optional)
        const requirement = required.find(d => states.get(d.provider)?.status !== 'active')
        if (requirement) {
            states.set(id, {status: 'off', reason: unavailable(requirement, 'requirementFailed')})
            return
        }
        const r: Running = {entry, required, fiber: root.use({
            name: id,
            inject: required.map(d => service(d.id)),
            apply(ctx: Context) {
                const owner = new Execution(ctx, id, error => {
                    if (running.get(id) === r) fail(entry, error)
                }, options.inApp ?? (fn => fn()))
                if (module.styles) {
                    const style = document.createElement('style')
                    style.dataset.plugin = id
                    style.textContent = module.styles
                    owner.onDispose(() => style.remove())
                    document.head.append(style)
                }
                let api: object | undefined
                const result = owner.run(() => module.default.setup(context(r, owner, value => {
                    if (api) throw new Error(`${id} provided ${provides ?? id} twice`)
                    if (!value || typeof value !== 'object') throw new Error(`${id} must provide an API object`)
                    api = value
                })))
                if (isThenable(result)) {
                    result.then(undefined, () => {})
                    throw new Error('setup must be synchronous, but it returned a promise')
                }
                if (provides) {
                    if (!api) throw new Error(`${id} did not provide ${provides} during setup`)
                    ctx.provide(service(provides), {api})
                }
                // A plugin-id prerequisite retains the activation but cannot bypass the contract major.
                ctx.provide(service(id), provides ? {} : {api})
            },
        })}
        running.set(id, r)
        const status = await r.fiber.settle()
        if (running.get(id) !== r) return
        if (status.state === 'FAILED') fail(entry, status.reason)
        else if (status.state === 'ACTIVE') {
            published.add(provides ?? id)
            states.set(id, {status: 'active'})
        }
    }

    async function applyNow(isOn: (manifest: PluginManifest) => boolean) {
        if (closed) return
        await Promise.all(stopping.values())
        if (closed) return
        // In its own window a plugin runs alone, whatever it requires.
        const manifests = forWindow.map(e => options.window.kind === 'plugin'
            ? {...e.manifest, requires: [], provides: undefined}
            : running.get(e.manifest.id)?.entry.manifest ?? e.manifest)
        resolution = resolvePlugins(manifests, isOn, installed, [...running.values()].map(r => r.entry.manifest))
        const {order, off} = resolution
        // A running plugin turned off runs on until the app restarts: Rust can't take its window's grants back before
        // then, and nothing guarantees a plugin can undo itself.
        for (const [id, reason] of off) {
            if (running.has(id)) continue
            failed.delete(id)
            states.set(id, {status: 'off', reason})
        }
        const toStart = order.filter(id => !running.has(id) && !failed.has(id))
        for (const id of toStart) states.set(id, {status: 'starting'})
        // Fetched together, started in order.
        const loaded = await Promise.all(toStart.map(async id => {
            const entry = byId.get(id)!
            const controller = new AbortController()
            loading.set(id, controller)
            const {signal} = controller
            try {
                const module = await entry.load(signal)
                return {entry, signal, module}
            } catch (error) {
                return {entry, signal, error}
            }
        }))
        for (const result of loaded) {
            const {entry, signal} = result
            const {id} = entry.manifest
            loading.delete(id)
            if (signal.aborted) {
                states.delete(id)
                continue
            }
            if (!result.module || typeof result.module.default?.setup !== 'function') {
                fail(entry, result.error ?? new Error('its entry has no default export from definePlugin'))
                continue
            }
            await start(entry, result.module)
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
        /** The plugins this window knows: the core ones and the installed ones, after an install or a removal. */
        setEntries,
        /** Starts what's newly on, in order; what's turned off runs on until the app restarts. Serialized. */
        apply(isOn: (manifest: PluginManifest) => boolean) {
            queue = queue.then(() => applyNow(isOn))
            return queue
        },
        /** The window's session is ready: run every `onSession` callback, in start order. */
        async startSession(context) {
            const previous = endSession()
            const mine = generation
            await previous
            if (closed || generation !== mine) return
            session = root.use(ctx => { ctx.provide(SESSION, context) })
            await session.settle()
            await ready()
        },
        endSession,
        stopPlugin,
        async stop() {
            closed = true
            for (const id of loading.keys()) void stopPlugin(id)
            const pending = [endSession(), queue, ...stopping.values()]
            for (const id of running.keys()) pending.push(stopPlugin(id))
            await Promise.all(pending)
            await root.fiber.dispose()
        },
    }
}
