import type {Context} from 'cordis'
import {effectScope, getCurrentScope, onScopeDispose, type EffectScope} from 'vue'
import type {PluginLifetime} from '#shared/plugin/api'

const OWNER = 'vertex:owner'
const executions = new WeakMap<EffectScope, Execution>()
const cleanups = new WeakMap<EffectScope, Set<() => void>>()

/** Cordis waits for tasks before releasing dependencies. A task ignoring abort must remain visible as pending. */
export function reportSlowStop(label: string, done: Promise<unknown>) {
    const timer = setTimeout(() => console.warn(`[plugins] ${label} is still stopping after 5 seconds`), 5000)
    const clear = () => clearTimeout(timer)
    void done.then(clear, clear)
}

/** One execution, not one plugin id: a reconnected binding gets a fresh signal and scope. */
export class Execution implements PluginLifetime {
    private readonly scope = effectScope(true)
    private children?: Context
    readonly signal: AbortSignal
    tasks = 0

    constructor(private ctx: Context, private id: string, private fail: (error: unknown) => void,
        private inApp: (fn: () => void) => void, private peers: Set<Execution>, readonly binding?: string) {
        executions.set(this.scope, this)
        this.signal = ctx.fiber.signal
        peers.add(this)
        ctx.effect(() => () => {
            peers.delete(this)
            this.scope.stop()
        })
    }

    private get live() {
        return this.ctx.fiber.isLive && !this.ctx.fiber.isDisposed && !this.signal.aborted
    }

    run<T>(fn: () => T): T | undefined {
        if (!this.live) return
        let result: T | undefined
        this.inApp(() => { result = this.scope.run(fn) })
        return result
    }

    task(fn: (signal: AbortSignal) => unknown) {
        if (!this.live) return
        try {
            const work = this.ctx.fiber.task(() => this.run(() => fn(this.signal)))
            this.tasks++
            const warn = () => reportSlowStop(this.id, work)
            this.signal.addEventListener('abort', warn, {once: true})
            void work.catch(error => { if (this.live) this.fail(error) })
                .finally(() => {
                    this.tasks--
                    this.signal.removeEventListener('abort', warn)
                })
        } catch (error) {
            if (this.live) this.fail(error)
        }
    }

    onDispose(dispose: () => void) {
        if (!this.live) dispose()
        else this.scope.run(() => this.own(dispose))
    }

    /** A component can outlive its plugin. Release once when either owner stops, or on explicit removal. */
    register(add: () => () => void): () => void {
        const scope = getCurrentScope()
        const caller = scope && executions.get(scope)
        if (!this.live || scope?.active === false || caller?.live === false) return () => {}
        const remove = add()
        let active = true
        let forget: (() => void) | undefined
        let forgetPlugin: (() => void) | undefined
        const dispose = () => {
            if (!active) return
            active = false
            forget?.()
            forgetPlugin?.()
            forget = forgetPlugin = undefined
            remove()
        }
        forget = this.own(dispose)
        if (active && scope && caller?.id !== this.id) forgetPlugin = this.scope.run(() => this.own(dispose))
        return dispose
    }

    /** Preserve component ownership as well as registrations made inside session and integration callbacks. */
    own(dispose: () => void) {
        const scope = getCurrentScope() ?? this.scope
        if (!this.live || !scope.active) {
            dispose()
            return
        }
        const existing = cleanups.get(scope)
        const owned = existing ?? new Set<() => void>()
        if (!existing) {
            cleanups.set(scope, owned)
            scope.run(() => onScopeDispose(() => {
                for (const remove of owned) {
                    try { remove() } catch (error) { console.error('[plugins] cleanup:', error) }
                }
                owned.clear()
            }))
        }
        owned.add(dispose)
        return () => { owned.delete(dispose) }
    }

    bind(name: string, callback: (value: unknown, owner: PluginLifetime) => unknown) {
        const scope = getCurrentScope()
        const caller = scope && executions.get(scope)
        const parent = caller?.id === this.id ? caller : this
        if (!parent.live) return
        // A child must drain before either its provider OR its parent releases resources. Cordis otherwise
        // disposes sibling effects (including child fibers and the parent's Vue scope) concurrently.
        if (!parent.children) {
            parent.children = parent.ctx.isolate(OWNER)
            parent.children.provide(OWNER, true)
        }
        const binding = parent.children.inject([OWNER, name], ctx => {
            const child = new Execution(ctx, this.id, this.fail, this.inApp, this.peers, name)
            child.task(() => callback(ctx.get(name), child))
        })
        if (scope && scope !== parent.scope) onScopeDispose(() => { void binding.dispose() })
    }
}
