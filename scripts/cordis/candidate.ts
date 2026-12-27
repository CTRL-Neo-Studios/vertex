import {Context} from 'cordis'
import {effectScope, getCurrentScope, onScopeDispose} from 'vue'
import type {PluginContext, PluginDefinition, PluginEntry} from '#shared/plugin/api'

const service = (id: PropertyKey) => `vertex:${String(id)}`

type Run = (fn: () => unknown) => unknown

function trial(inApp: Run) {
    const root = new Context()
    const providers = new Map<string, () => Promise<void>>()
    const pending = new Set<Promise<unknown>>()
    const failures: unknown[] = []

    function track(task: Promise<unknown>) {
        pending.add(task)
        task.then(() => pending.delete(task), error => {
            pending.delete(task)
            failures.push(error)
        })
    }
    // A callback can start another binding. Missing optional services have no work to wait for.
    root[Context.components].on('status', fiber => {
        if (fiber.inertia) track(fiber.inertia)
    })
    root[Context.components].on('error', (_, error) => { failures.push(error) })
    async function settled() {
        while (pending.size) await Promise.allSettled(pending)
        if (failures.length) throw new AggregateError(failures.splice(0), 'Cordis trial callback failed')
    }

    // Cordis components start asynchronously. Effects run synchronously, as Vertex setup requires.
    function execute(fn: () => unknown) {
        let result: unknown
        onScopeDispose(root.effect(function* () {
            const scope = effectScope(true)
            yield () => scope.stop()
            result = scope.run(fn)
        }))
        if (result instanceof Promise) track(result)
        return result
    }

    function publish(id: string, api: object) {
        const owner = getCurrentScope()!
        const name = service(id)
        let withdraw = root.provide(name, api)
        providers.set(id, async () => {
            await withdraw() // Cordis drains dependent executions before releasing the service.
            if (!owner.active) throw new Error(`${id} stopped during replacement`)
            withdraw = root.provide(name, api)
        })
        onScopeDispose(() => {
            providers.delete(id)
            track(withdraw())
        })
    }

    function setup(host: PluginContext, definition: PluginDefinition) {
        return execute(() => {
            const plugin = getCurrentScope()!
            const {id, source} = host.plugin
            if (source !== 'core' && typeof document !== 'undefined') {
                for (const style of document.querySelectorAll(`style[data-plugin="${CSS.escape(id)}"]`)) {
                    onScopeDispose(() => style.remove())
                }
            }
            let api: object | undefined
            const result = definition.setup({
                ...host,
                provide(value) { api = value },
                use: target => root.get(service(target)),
                onSession(fn) {
                    host.onSession(session => execute(() => fn(session)))
                },
                whenPlugin(target, fn) {
                    const owner = getCurrentScope() ?? plugin
                    if (!owner.active) return
                    const name = service(target)
                    const binding = root.inject([name], async ctx => {
                        if (!owner.active) return
                        // Either session end or provider loss stops this one integration, not its plugin.
                        const scope = owner.run(() => effectScope())!
                        ctx.effect(() => () => scope.stop())
                        await inApp(() => scope.run(() => fn(ctx.get(name))))
                    })
                    owner.run(() => onScopeDispose(() => track(binding.dispose())))
                },
            })
            // Never expose a provider that threw during setup. Preserve the host's async-setup check.
            if (api && result === undefined) publish(id, api)
            return result
        })
    }

    return {setup, providers, settled, dispose: root.fiber.dispose}
}

// One adaptation at window boot. The Node comparison creates a fresh root per independent host.
interface TrialControls {
    providers: Map<string, () => Promise<void>>
    settled(): Promise<void>
    dispose(): Promise<void>
}
let current: TrialControls | undefined

export function adapt(entries: readonly PluginEntry[], inApp: Run = fn => fn()): PluginEntry[] {
    const runtime = trial(inApp)
    current = runtime
    return entries.map(entry => ({
        ...entry,
        async load() {
            const module = await entry.load()
            if (typeof module?.default?.setup !== 'function') return module
            return {default: {setup: (host: PluginContext) => runtime.setup(host, module.default)}}
        },
    }))
}

export async function settled(): Promise<void> {
    await current!.settled()
}

export async function replace(id: string): Promise<void> {
    const runtime = current!
    await runtime.settled()
    const rebind = runtime.providers.get(id)
    if (!rebind) throw new Error(`No active provider for ${id}`)
    await rebind()
    await runtime.settled()
}

/** Node probe only, after the Vertex host has stopped its entries. */
export async function dispose(): Promise<void> {
    const runtime = current!
    current = undefined
    await runtime.dispose()
    await runtime.settled()
}
