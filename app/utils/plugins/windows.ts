import {listen, type UnlistenFn} from '@tauri-apps/api/event'
import {currentMonitor} from '@tauri-apps/api/window'
import {getCurrentWebviewWindow, WebviewWindow} from '@tauri-apps/api/webviewWindow'
import {LogicalPosition, LogicalSize} from '@tauri-apps/api/dpi'
import {pluginWindowFromLabel, pluginWindowLabel, sessionUuidFromLabel} from '#shared/constants/app'
import type {PluginWindowHandle, WindowChannel, WindowMessage, WindowProps} from '#shared/plugin/api'
import {vertexInvoke} from '~/utils/vertexInvoke'

/** Rust's `PLUGIN_WINDOW_MESSAGE` and `PLUGIN_WINDOW_CLOSED` (`windows.rs`). */
const MESSAGE = 'vertex://plugin-window-message'
const CLOSED = 'vertex://plugin-window-closed'

type Address = {plugin: string, id: string, instance: string}
type Message = {kind: 'message', message: WindowMessage}
type FromChild = Address & (Message | {kind: 'ready'})
type FromSession = {instance: string} & (Message | {kind: 'probe'})
type Receive = (event: FromChild | Address & {kind: 'closed'}) => void
type Forget = (() => void) | undefined
type Own = (dispose: () => void) => Forget
const key = (plugin: string, id: string) => `${plugin}\u0000${id}`

// Tauri's unlisten can finish asynchronously, including when teardown beat registration.
async function release(stop: UnlistenFn) {
    try { await stop() } catch (error) { console.warn('[plugins] window unlisten:', error) }
}

async function listenUntil<T>(signal: AbortSignal, event: string, receive: (payload: T) => void) {
    const stop = await listen<T>(event, ({payload}) => {
        if (!signal.aborted) receive(payload)
    })
    if (signal.aborted) await release(stop)
    else signal.addEventListener('abort', () => void release(stop), {once: true})
}

// Share the two registrations while any handle is live. Never reuse a retired pair on reopen.
let current: {windows: Map<string, Set<Receive>>, lifetime: AbortController, ready: Promise<unknown>} | undefined
function listenForWindows() {
    const windows = new Map<string, Set<Receive>>()
    const lifetime = new AbortController()
    const dispatch: Receive = event => {
        if (typeof event.instance !== 'string' || !event.instance || typeof event.plugin !== 'string' || typeof event.id !== 'string') return
        for (const receive of windows.get(key(event.plugin, event.id)) ?? []) receive(event)
    }
    const ready = Promise.all([
        listenUntil<FromChild>(lifetime.signal, MESSAGE, event => {
            if (event?.kind === 'ready' || (event?.kind === 'message' && event.message !== undefined)) dispatch(event)
        }),
        listenUntil<Address>(lifetime.signal, CLOSED, event => dispatch({...event, kind: 'closed'})),
    ])
    return {windows, lifetime, ready}
}

/** The caller owns this channel, not the native window, which other handles may share. */
export function pluginWindows(plugin: string, own: Own, owner: AbortSignal) {
    const session = () => {
        const uuid = sessionUuidFromLabel(getCurrentWebviewWindow().label)
        if (!uuid) throw new Error(`${plugin}: its windows open from a session window`)
        return uuid
    }
    return {
        async open<ToWindow = WindowMessage, ToSession = WindowMessage>(id: string, options?: {
            params?: Record<string, WindowMessage>, signal?: AbortSignal
        }): Promise<PluginWindowHandle<ToWindow, ToSession>> {
            session()
            const lifetime = new AbortController()
            const signal = AbortSignal.any(options?.signal ? [lifetime.signal, owner, options.signal] : [lifetime.signal, owner])
            const ready = Promise.withResolvers<boolean>()
            const closed = Promise.withResolvers<undefined>()
            const listeners = new Map<() => void, (message: ToSession) => void>()
            let instance: string | undefined
            let forget: Forget, leave: Forget
            const dispose = () => lifetime.abort()
            const finish = () => {
                leave?.()
                for (const stop of listeners.keys()) stop()
                forget?.()
                forget = leave = undefined
                ready.resolve(false)
                closed.resolve(undefined)
            }
            const send = (frame: {kind: 'focus' | 'close'} | {kind: 'message', message: ToWindow}) =>
                vertexInvoke('window_message', {to: {plugin, id}, instance, frame})
            const handle: PluginWindowHandle<ToWindow, ToSession> = {
                signal,
                ready: ready.promise,
                closed: closed.promise,
                async post(message) {
                    if (!await ready.promise || signal.aborted) throw new Error(`${plugin}: window channel ${id} is closed`)
                    await send({kind: 'message', message})
                },
                on(fn) {
                    let unregister: Forget
                    const stop = () => {
                        if (listeners.delete(stop)) unregister?.()
                    }
                    if (!signal.aborted) {
                        listeners.set(stop, fn)
                        unregister = own(stop)
                    }
                    return stop
                },
                async focus() { if (!signal.aborted) await send({kind: 'focus'}) },
                async close() { if (!signal.aborted) await send({kind: 'close'}) },
            }
            if (signal.aborted) {
                finish()
                return handle
            }
            signal.addEventListener('abort', finish, {once: true})
            forget = own(dispose)
            if (signal.aborted) return handle

            const k = key(plugin, id)
            const events = current ??= listenForWindows()
            const handles = events.windows.get(k) ?? new Set<Receive>()
            // A control event can beat the open result. Remember only startup state, never a user message.
            let early: Map<string, 'closed' | 'ready'> | undefined
            const receive: Receive = event => {
                if (!instance) {
                    if (event.kind !== 'message' && early?.get(event.instance) !== 'closed') {
                        (early ??= new Map()).set(event.instance, event.kind)
                    }
                } else if (event.instance === instance) {
                    if (event.kind === 'closed') dispose()
                    else if (event.kind === 'ready') ready.resolve(true)
                    else for (const stop of [...listeners.keys()]) listeners.get(stop)?.(event.message as ToSession)
                }
            }
            handles.add(receive)
            events.windows.set(k, handles)
            leave = () => {
                handles.delete(receive)
                if (!handles.size) events.windows.delete(k)
                if (!events.windows.size) {
                    current = undefined
                    events.lifetime.abort()
                }
            }
            try {
                await Promise.race([events.ready, closed.promise])
                if (signal.aborted) return handle
                const request = {kind: 'plugin', plugin, id, params: options?.params ?? {}}
                const opened = await Promise.race([vertexInvoke<string | null>('window_open', {request}), closed.promise])
                if (typeof opened !== 'string' || !opened || early?.get(opened) === 'closed') dispose()
                else {
                    instance = opened
                    if (early?.get(instance) === 'ready') ready.resolve(true)
                }
                early = undefined
            } catch (error) {
                if (signal.aborted) return handle
                dispose()
                throw error
            }
            return handle
        },
        isOpen: async (id: string) => !!(await WebviewWindow.getByLabel(pluginWindowLabel(plugin, id, session()))),
    }
}

/** The child registers transport before mounting the plugin, and announces readiness only once it can receive. */
export async function windowProps(params: Record<string, WindowMessage>, onTitle: (title: string) => void,
    instance: string, lifetime: AbortController): Promise<WindowProps | undefined> {
    const window = getCurrentWebviewWindow()
    if (!pluginWindowFromLabel(window.label) || !instance) throw new Error('not a plugin window')
    const {signal} = lifetime
    if (signal.aborted) return
    const listeners = new Set<(message: WindowMessage) => void>()
    const ended = Promise.withResolvers<undefined>()
    signal.addEventListener('abort', () => {
        listeners.clear()
        ended.resolve(undefined)
    }, {once: true})
    const close = async () => {
        if (signal.aborted) return
        await window.close()
        lifetime.abort()
    }
    const announce = () => {
        void vertexInvoke('window_message', {instance, frame: {kind: 'ready'}}).catch(error => {
            if (signal.aborted) return
            console.error('[plugins] window readiness:', error)
            void close().catch(error => console.error('[plugins] window close:', error))
        })
    }
    const registration = listenUntil<FromSession>(signal, MESSAGE, event => {
        if (event?.instance !== instance) return
        if (event.kind === 'probe' && listeners.size) announce()
        if (event.kind === 'message' && event.message !== undefined) {
            for (const fn of [...listeners]) if (listeners.has(fn)) fn(event.message)
        }
    })
    await Promise.race([registration, ended.promise])
    if (signal.aborted) return
    const channel: WindowChannel = {
        signal,
        async post(message) {
            signal.throwIfAborted()
            await vertexInvoke('window_message', {instance, frame: {kind: 'message', message}})
        },
        on(fn) {
            if (!signal.aborted) {
                const first = !listeners.size
                listeners.add(fn)
                if (first) announce()
            }
            return () => void listeners.delete(fn)
        },
    }
    return {
        params,
        channel,
        window: {
            setTitle: async (title) => {
                await window.setTitle(title)
                onTitle(title)
            },
            setSize: (width, height) => window.setSize(new LogicalSize(width, height)),
            setAlwaysOnTop: on => window.setAlwaysOnTop(on),
            position: async () => {
                const {x, y} = (await window.outerPosition()).toLogical(await window.scaleFactor())
                return {x, y}
            },
            setPosition: (x, y) => window.setPosition(new LogicalPosition(x, y)),
            workArea: async () => {
                const monitor = await currentMonitor()
                if (!monitor) throw new Error('the window is on no screen')
                const {x, y} = monitor.workArea.position.toLogical(monitor.scaleFactor)
                const {width, height} = monitor.workArea.size.toLogical(monitor.scaleFactor)
                return {x, y, width, height}
            },
            close,
        },
    }
}
