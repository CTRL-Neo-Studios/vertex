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

type Listener = (message: WindowMessage) => void
const key = (plugin: string, id: string) => `${plugin}\u0000${id}`

type Forget = (() => void) | undefined
type Own = (dispose: () => void) => Forget
interface Channel {
    listeners: Map<() => void, Listener>
    forget?: Forget
    dispose(): void
}

// Share native listeners while any handle is live. Late events from a retired pair can only see its empty map.
let current: {windows: Map<string, Set<Channel>>, stops: UnlistenFn[], ready: Promise<unknown>} | undefined
function listenForWindows() {
    const windows = new Map<string, Set<Channel>>()
    const stops: UnlistenFn[] = []
    const track = (stop: UnlistenFn) => {
        if (windows.size) stops.push(stop)
        else stop()
    }
    const ready = Promise.all([
        listen<{ plugin: string, id: string, message: WindowMessage }>(MESSAGE, ({payload}) => {
            for (const {listeners} of windows.get(key(payload.plugin, payload.id)) ?? []) {
                for (const stop of [...listeners.keys()]) listeners.get(stop)?.(payload.message)
            }
        }).then(track),
        listen<{ plugin: string, id: string }>(CLOSED, ({payload}) => {
            for (const channel of windows.get(key(payload.plugin, payload.id)) ?? []) channel.dispose()
        }).then(track),
    ])
    return {windows, stops, ready}
}

/**
 * `ctx.windows.open` and `isOpen` for `plugin`, in a session window: the kernel opens the window its manifest declares
 * (or brings it forward). The caller owns the channel, not the native window, which other handles may share.
 */
export function pluginWindows(plugin: string, own: Own) {
    const session = () => {
        const uuid = sessionUuidFromLabel(getCurrentWebviewWindow().label)
        if (!uuid) throw new Error(`${plugin}: its windows open from a session window`)
        return uuid
    }
    return {
        async open(id: string, options?: { params?: Record<string, WindowMessage> }): Promise<PluginWindowHandle> {
            const label = pluginWindowLabel(plugin, id, session())
            const k = key(plugin, id)
            const events = current ??= listenForWindows()
            const handles = events.windows.get(k) ?? new Set<Channel>()
            const listeners = new Map<() => void, Listener>()
            const {promise: closed, resolve} = Promise.withResolvers<undefined>()
            const channel: Channel = {
                listeners,
                dispose() {
                    if (!handles.delete(channel)) return
                    for (const stop of listeners.keys()) stop()
                    channel.forget?.()
                    resolve(undefined)
                    if (!handles.size) events.windows.delete(k)
                    if (!events.windows.size) {
                        current = undefined
                        for (const stop of events.stops) stop()
                    }
                },
            }
            handles.add(channel)
            events.windows.set(k, handles)
            const live = () => handles.has(channel)
            // Bind to the opening scope before either async registration or the kernel call can outlive it.
            channel.forget = own(channel.dispose)
            try {
                await events.ready
                if (live()) await vertexInvoke('window_open', {request: {kind: 'plugin', plugin, id, params: options?.params ?? {}}})
            } catch (error) {
                channel.dispose()
                throw error
            }
            return {
                async post(message) {
                    if (!live()) throw new Error(`${plugin}: window channel ${id} is closed`)
                    await vertexInvoke('window_message', {to: {plugin, id}, message})
                },
                on(fn) {
                    let unregister: Forget
                    const stop = () => {
                        if (listeners.delete(stop)) unregister?.()
                    }
                    if (live()) {
                        listeners.set(stop, fn)
                        unregister = own(stop)
                    }
                    return stop
                },
                async focus() {
                    const window = live() && await WebviewWindow.getByLabel(label)
                    if (!window || !live()) return
                    await window.unminimize()
                    if (live()) await window.setFocus()
                },
                async close() {
                    const window = live() && await WebviewWindow.getByLabel(label)
                    if (window && live()) await window.close()
                },
                closed,
            }
        },
        isOpen: async (id: string) => !!(await WebviewWindow.getByLabel(pluginWindowLabel(plugin, id, session()))),
    }
}

/**
 * The props a plugin's window draws with, in that window: its params, its channel to its session window, itself.
 * `onTitle` hears each title the plugin sets (the page draws it: the system's title is hidden).
 */
export async function windowProps(params: Record<string, WindowMessage>, onTitle: (title: string) => void): Promise<WindowProps> {
    const window = getCurrentWebviewWindow()
    if (!pluginWindowFromLabel(window.label)) throw new Error('not a plugin window')
    const listeners = new Set<Listener>()
    await listen<{ message: WindowMessage }>(MESSAGE, ({payload}) => {
        for (const fn of [...listeners]) fn(payload.message)
    })
    const channel: WindowChannel = {
        post: message => vertexInvoke('window_message', {message}),
        on(fn) {
            listeners.add(fn)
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
            close: () => window.close(),
        },
    }
}
