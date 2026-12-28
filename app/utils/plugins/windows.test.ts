import {beforeEach, describe, expect, it, vi} from 'vitest'
import {pluginWindows, windowProps} from './windows'

type Handler = (event: {payload: Record<string, unknown>}) => void
const {handlers, listen, invoke, view} = vi.hoisted(() => {
    const handlers = new Map<Handler, string>()
    const listen = vi.fn(async (event: string, fn: Handler) => {
        handlers.set(fn, event)
        return () => { handlers.delete(fn) }
    })
    const invoke = vi.fn<(command: string, args: unknown) => Promise<string | undefined>>(async command => command === 'window_open' ? 'first' : undefined)
    return {handlers, listen, invoke, view: {label: 'session-s1', close: vi.fn(async () => {})}}
})
vi.mock('@tauri-apps/api/event', () => ({listen}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({getCurrentWebviewWindow: () => view, WebviewWindow: {}}))
vi.mock('~/utils/vertexInvoke', () => ({vertexInvoke: invoke}))

beforeEach(() => {
    view.label = 'session-s1'
    vi.clearAllMocks()
})

function emit(kind: 'message' | 'closed' | 'ready' | 'probe', instance = 'first', plugin = 'tasks') {
    const address = {plugin, id: 'list', instance}
    const payload = kind === 'closed' ? address : {...address, kind, message: 'hello'}
    for (const [fn, name] of handlers) {
        if (name === `vertex://plugin-window-${kind === 'closed' ? 'closed' : 'message'}`) fn({payload})
    }
}

function owner(plugin = 'tasks') {
    const cleanups = new Set<() => void>()
    const lifetime = new AbortController()
    const windows = pluginWindows(plugin, dispose => {
        cleanups.add(dispose)
        return () => cleanups.delete(dispose)
    }, lifetime.signal)
    return {windows, lifetime, cleanups, stop: () => cleanups.forEach(dispose => dispose())}
}

function delayRegistration() {
    const pending = Promise.withResolvers<undefined>(), stopped = Promise.withResolvers<undefined>()
    listen.mockImplementationOnce(async (event, fn) => {
        await pending.promise
        handlers.set(fn, event)
        return () => {
            handlers.delete(fn)
            stopped.resolve(undefined)
        }
    })
    return {pending, stopped}
}

describe('pluginWindows', () => {
    it('ends only the disposed handle, then forgets the others on native close', async () => {
        const first = owner(), second = owner(), other = owner('notes')
        const a = await first.windows.open('list')
        const b = await second.windows.open('list')
        const c = await other.windows.open('list')
        const heard = vi.fn(), notes = vi.fn()
        a.on(heard)
        b.on(heard)
        c.on(notes)
        first.stop()
        await a.closed
        expect(a.signal.aborted).toBe(true)
        expect(await a.ready).toBe(false)
        emit('message')
        expect(heard).toHaveBeenCalledExactlyOnceWith('hello')
        expect(notes).not.toHaveBeenCalled()
        emit('closed')
        await b.closed
        expect(second.cleanups.size).toBe(0)
        emit('message', 'first', 'notes')
        expect(notes).toHaveBeenCalledOnce()
        const reopened = await second.windows.open('list')
        b.on(heard)
        emit('message')
        expect(heard).toHaveBeenCalledOnce()
        await expect(b.post('old')).rejects.toThrow('closed')
        await b.close()
        expect(invoke).not.toHaveBeenCalledWith('window_message', expect.anything())
        emit('closed')
        await reopened.closed
        other.stop()
        await c.closed
        expect(handlers.size).toBe(0)
    })

    it('waits for the listener and binds posts, focus and close to the native generation', async () => {
        const {windows} = owner()
        const handle = await windows.open<{type: 'load'}, {type: 'cancel'}>('list')
        const sent = handle.post({type: 'load'})
        emit('ready', 'stale')
        await Promise.resolve()
        expect(invoke).toHaveBeenCalledOnce()
        emit('ready')
        expect(await handle.ready).toBe(true)
        await sent
        const target = {to: {plugin: 'tasks', id: 'list'}, instance: 'first'}
        expect(invoke).toHaveBeenLastCalledWith('window_message', {...target, frame: {kind: 'message', message: {type: 'load'}}})
        await handle.focus()
        expect(invoke).toHaveBeenLastCalledWith('window_message', {...target, frame: {kind: 'focus'}})
        await handle.close()
        expect(invoke).toHaveBeenLastCalledWith('window_message', {...target, frame: {kind: 'close'}})
        emit('closed')
        await handle.closed
        expect(handlers.size).toBe(0)
    })

    it('settles waiting work on a startup close, without replaying anything on reopen', async () => {
        const {windows} = owner()
        const handle = await windows.open('list')
        const pending = handle.post('obsolete')
        emit('closed')
        expect(await handle.ready).toBe(false)
        await handle.closed
        await expect(pending).rejects.toThrow('closed')
        expect(handlers.size).toBe(0)
        invoke.mockImplementationOnce(async () => {
            emit('closed')
            emit('message', 'second')
            emit('ready', 'second')
            return 'second'
        })
        const reopened = await windows.open('list')
        const heard = vi.fn()
        reopened.on(heard)
        expect(await reopened.ready).toBe(true)
        emit('message')
        emit('closed')
        expect(reopened.signal.aborted).toBe(false)
        expect(heard).not.toHaveBeenCalled()
        emit('message', 'second')
        expect(heard).toHaveBeenCalledExactlyOnceWith('hello')
        expect(invoke).not.toHaveBeenCalledWith('window_message', expect.anything())
        emit('closed', 'second')
        await reopened.closed
    })

    it('remembers a close that beats the open reply, even if readiness then arrives late', async () => {
        const {windows, cleanups} = owner()
        invoke.mockImplementationOnce(async () => {
            emit('closed')
            emit('ready')
            return 'first'
        })
        const handle = await windows.open('list')
        expect(await handle.ready).toBe(false)
        await handle.closed
        expect(cleanups.size).toBe(0)
        expect(handlers.size).toBe(0)
    })

    it('cancels before the native open finishes and cannot wire its late reply to a replacement', async () => {
        const started = Promise.withResolvers<undefined>(), pending = Promise.withResolvers<string>()
        invoke.mockImplementationOnce(() => {
            started.resolve(undefined)
            return pending.promise
        })
        const old = owner(), next = owner()
        const opening = old.windows.open('list')
        await started.promise
        old.lifetime.abort()
        const stale = await opening
        await stale.closed
        expect(await stale.ready).toBe(false)
        expect(handlers.size).toBe(0)
        const replacement = await next.windows.open('list')
        pending.resolve('first')
        const late = vi.fn(), active = vi.fn()
        stale.on(late)
        const off = replacement.on(active)
        emit('message')
        expect(late).not.toHaveBeenCalled()
        expect(active).toHaveBeenCalledOnce()
        off()
        emit('message')
        expect(active).toHaveBeenCalledOnce()
        expect(old.cleanups.size).toBe(0)
        next.stop()
        expect(handlers.size).toBe(0)
    })

    it('releases a late native listener and recovers after registration or open failure', async () => {
        const first = owner()
        const {pending, stopped} = delayRegistration()
        const scope = new AbortController()
        const opening = first.windows.open('list', {signal: scope.signal})
        scope.abort()
        const handle = await opening
        await handle.closed
        expect(await handle.ready).toBe(false)
        expect(first.cleanups.size).toBe(0)
        pending.resolve(undefined)
        await stopped.promise
        expect(invoke).not.toHaveBeenCalled()
        expect(handlers.size).toBe(0)

        const next = owner()
        listen.mockRejectedValueOnce(new Error('listen failed'))
        await expect(next.windows.open('list')).rejects.toThrow('listen failed')
        expect(handlers.size).toBe(0)
        invoke.mockRejectedValueOnce(new Error('denied'))
        await expect(next.windows.open('list')).rejects.toThrow('denied')
        expect(handlers.size).toBe(0)
        expect(next.cleanups.size).toBe(0)
        const live = await next.windows.open('list')
        emit('ready')
        expect(await live.ready).toBe(true)
        next.stop()
    })
})

describe('windowProps', () => {
    it('announces readiness only with a listener, answers discovery and ignores a replaced instance', async () => {
        view.label = 'plugin:tasks:list:s1'
        const props = await windowProps({}, vi.fn(), 'first', new AbortController())
        emit('probe')
        emit('message')
        expect(invoke).not.toHaveBeenCalled()
        const heard = vi.fn()
        const off = props!.channel.on(heard)
        expect(invoke).toHaveBeenCalledExactlyOnceWith('window_message', {instance: 'first', frame: {kind: 'ready'}})
        emit('probe', 'stale')
        emit('message', 'stale')
        expect(invoke).toHaveBeenCalledOnce()
        expect(heard).not.toHaveBeenCalled()
        emit('probe')
        expect(invoke).toHaveBeenCalledTimes(2)
        emit('message')
        expect(heard).toHaveBeenCalledExactlyOnceWith('hello')
        off()
        emit('probe')
        expect(invoke).toHaveBeenCalledTimes(2)
        await props!.channel.post('reply')
        expect(invoke).toHaveBeenLastCalledWith('window_message', {instance: 'first', frame: {kind: 'message', message: 'reply'}})
        await props!.window.close()
        expect(props!.channel.signal.aborted).toBe(true)
        expect(handlers.size).toBe(0)
        await expect(props!.channel.post('late')).rejects.toMatchObject({name: 'AbortError'})
    })

    it('settles a child unmounted during listen and immediately releases the late registration', async () => {
        view.label = 'plugin:tasks:list:s1'
        const {pending, stopped} = delayRegistration()
        const lifetime = new AbortController()
        const opening = windowProps({}, vi.fn(), 'first', lifetime)
        lifetime.abort()
        expect(await opening).toBeUndefined()
        pending.resolve(undefined)
        await stopped.promise
        expect(handlers.size).toBe(0)
        expect(invoke).not.toHaveBeenCalled()
    })
})
