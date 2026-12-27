import {describe, expect, it, vi} from 'vitest'
import {pluginWindows} from './windows'

type Handler = (event: {payload: {plugin: string, id: string, message?: string}}) => void
const {handlers, listen, invoke, getByLabel} = vi.hoisted(() => {
    const handlers = new Map<Handler, string>()
    const listen = vi.fn(async (event: string, fn: Handler) => {
        handlers.set(fn, event)
        return () => { handlers.delete(fn) }
    })
    return {handlers, listen, invoke: vi.fn<() => Promise<void>>(), getByLabel: vi.fn()}
})
vi.mock('@tauri-apps/api/event', () => ({listen}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: () => ({label: 'session-s1'}), WebviewWindow: {getByLabel},
}))
vi.mock('~/utils/vertexInvoke', () => ({vertexInvoke: invoke}))

function emit(event: 'message' | 'closed', plugin = 'tasks') {
    for (const [fn, name] of handlers) {
        if (name === `vertex://plugin-window-${event}`) fn({payload: {plugin, id: 'list', message: 'ready'}})
    }
}

function owner(plugin = 'tasks') {
    const cleanups = new Set<() => void>()
    const windows = pluginWindows(plugin, dispose => {
        cleanups.add(dispose)
        return () => cleanups.delete(dispose)
    })
    return {windows, cleanups, stop: () => cleanups.forEach(dispose => dispose())}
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
        emit('message')
        expect(heard).toHaveBeenCalledExactlyOnceWith('ready')
        expect(notes).not.toHaveBeenCalled()
        emit('closed')
        await b.closed
        expect(second.cleanups.size).toBe(0)
        emit('message', 'notes')
        expect(notes).toHaveBeenCalledOnce()
        const reopened = await second.windows.open('list')
        b.on(heard)
        emit('message')
        expect(heard).toHaveBeenCalledOnce()
        await expect(b.post('old')).rejects.toThrow('closed')
        await b.close()
        expect(getByLabel).not.toHaveBeenCalled()
        emit('closed')
        await reopened.closed
        other.stop()
        await c.closed
        expect(handlers.size).toBe(0)
    })

    it('cannot wire a late open to a replacement with the same id', async () => {
        const started = Promise.withResolvers<undefined>(), pending = Promise.withResolvers<undefined>()
        invoke.mockImplementationOnce(() => {
            started.resolve(undefined)
            return pending.promise
        })
        const old = owner(), next = owner()
        const opening = old.windows.open('list')
        await started.promise
        old.stop()
        const replacement = await next.windows.open('list')
        pending.resolve(undefined)
        const stale = await opening
        const late = vi.fn(), active = vi.fn()
        stale.on(late)
        const off = replacement.on(active)
        await stale.closed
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

    it('releases both native registrations even when teardown beats registration or opening fails', async () => {
        const first = owner()
        const pending = Promise.withResolvers<undefined>()
        listen.mockImplementationOnce(async (event, fn) => {
            await pending.promise
            handlers.set(fn, event)
            return () => { handlers.delete(fn) }
        })
        invoke.mockClear()
        const opening = first.windows.open('list')
        first.stop()
        pending.resolve(undefined)
        await (await opening).closed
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
    })
})
