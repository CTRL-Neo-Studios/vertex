import {Context} from 'cordis'
import {effectScope, onScopeDispose, ref, watch} from 'vue'

declare module 'cordis' {
    interface Context {
        r0Source: {read(): 'A' | 'B'}
    }
}

function expect(actual: unknown, expected: unknown) {
    if (actual !== expected) throw new Error(`Cordis lifecycle: expected ${expected}, got ${actual}`)
}

export async function lifecycle() {
    const root = new Context()
    const first = root.isolate('r0Source')
    const next = root.isolate('r0Source')
    const tick = ref(0)
    const events: string[] = []
    function trace(expected: string) {
        const actual = events.join(' ')
        expect(actual, expected)
        events.length = 0
        return actual
    }
    const errors: unknown[] = []
    root[Context.components].on('error', (_, error) => { errors.push(error) })

    const consume = (ctx: Context) => {
        const source = ctx.r0Source
        const scope = effectScope(true)
        scope.run(() => {
            events.push(`bind:${source.read()}`)
            watch(tick, () => { events.push(`read:${source.read()}`) }, {flush: 'sync'})
            onScopeDispose(() => { events.push(`stop:${source.read()}`) })
        })
        return () => scope.stop()
    }
    const provide = (ctx: Context, id: 'A' | 'B') => {
        ctx.provide('r0Source', {read: () => id} satisfies Context['r0Source'])
        return () => { events.push(`release:${id}`) }
    }
    const current = first.inject(['r0Source'], consume)
    const replacement = next.inject(['r0Source'], consume)
    const load = Promise.withResolvers<undefined>()
    const response = Promise.withResolvers<undefined>()
    try {
        // A provision made during loading must never activate its consumer if the workspace closes.
        const started = Promise.withResolvers<undefined>()
        let abortedBeforeLoadFinished = false
        const workspace = first.use(async (ctx: Context) => {
            ctx.effect(() => provide(ctx, 'A'))
            ctx.effect(() => watch(tick, () => { events.push('loading') }, {flush: 'sync'}))
            started.resolve(undefined)
            await load.promise
            abortedBeforeLoadFinished = ctx.fiber.signal.aborted
        })
        await Promise.race([started.promise, workspace])
        expect(workspace.state, 'LOADING')
        tick.value++
        const signal = workspace.signal
        const close = workspace.dispose()
        // Allow a full event-loop turn before completing the loader, not just synchronous disposal.
        await new Promise(resolve => setTimeout(resolve, 0))
        load.resolve(undefined)
        await close
        tick.value++
        expect(workspace.state, 'DISPOSED')
        expect(signal.aborted, true)
        const closedWhileLoading = trace('loading release:A')

        const failure = new Error('R0 provider failed')
        const broken = first.use((ctx: Context) => {
            ctx.effect(() => provide(ctx, 'A'))
            throw failure
        })
        const failed = await broken.settle()
        expect(failed.state === 'FAILED' && failed.reason, failure)
        expect(errors[0], failure)
        expect(first.get('r0Source'), undefined)
        expect((await current.settle()).state, 'PENDING')
        trace('release:A')
        await broken.dispose()

        const a = first.use(provide, 'A')
        await a
        await current
        const isolated = (await replacement.settle()).state
        expect(isolated, 'PENDING')
        tick.value++
        const work = current.task(async () => {
            const delay = Promise.withResolvers<undefined>()
            const timer = setTimeout(delay.resolve, 1000)
            current.signal.addEventListener('abort', () => {
                clearTimeout(timer)
                events.push('cancel')
                delay.resolve(undefined)
            }, {once: true})
            await delay.promise
            events.push('drain')
        })
        await a.dispose()
        await work
        tick.value++
        const teardown = trace('bind:A read:A cancel drain stop:A release:A')

        const b = first.use(provide, 'B')
        await b
        await current
        tick.value++
        const late = new Error('R0 late rejection')
        const result = current.task(() => response.promise).catch((error: unknown) => error)
        const oldSignal = current.signal
        const closing = b.dispose()
        const reopened = next.use(provide, 'A')
        await reopened
        await replacement
        expect(oldSignal.aborted, true)
        const rebound = trace('bind:B read:B bind:A')
        response.reject(late)
        expect(await result, late)
        await closing
        tick.value++
        const afterRejection = (await replacement.settle()).state
        expect(afterRejection, 'ACTIVE')
        await reopened.dispose()
        tick.value++
        const drained = trace('stop:B release:B read:A stop:A release:A')
        expect(errors.length, 1)
        return {closedWhileLoading, abortedBeforeLoadFinished, failed: failed.state, isolated, teardown, rebound, afterRejection, drained}
    } finally {
        load.resolve(undefined)
        response.resolve(undefined)
        await root.fiber.dispose()
    }
}
