import {Channel, invoke as tauriInvoke, type InvokeArgs} from '@tauri-apps/api/core'
import {shallowRef} from 'vue'

/** The kernel's side (`tauri-plugin-vertex-media`). */
const invoke = <T>(command: string, args?: InvokeArgs) => tauriInvoke<T>(`plugin:vertex-media|${command}`, args)

/** What this system can do (`media_capabilities`); nothing at all on a system Now Playing doesn't support yet. */
export interface Capabilities {
    platform: 'macos' | 'windows' | 'linux' | (string & {})
    levels: boolean
    nowPlaying: boolean
    volume: boolean
    controls: boolean
}

export interface NowPlaying {
    /** The playing app: a bundle id on macOS. */
    app: string | null
    playing: boolean
    title: string | null
    artist: string | null
    album: string | null
    duration: number | null
    /** The position at `timestamp`, in seconds. */
    elapsed: number | null
    rate: number | null
    timestamp: string | null
}

/** The app the controls go to, as the kernel names it, and what it lets them do. */
export interface Player {
    app: string
    state: 'playing' | 'paused'
    can: { playPause: boolean, next: boolean, previous: boolean, seek: boolean }
}

export const media = {
    nowPlaying: () => invoke<NowPlaying | null>('media_now_playing'),
    player: () => invoke<Player | null>('media_player'),
    /** Refused with `not-playing` when another app plays now than the one named. */
    command: (app: string, command: 'play_pause' | 'next' | 'previous') => invoke<void>('media_command', {app, command}),
    seek: (app: string, seconds: number) => invoke<void>('media_seek', {app, seconds}),
    volume: () => invoke<{ volume: number, muted: boolean }>('media_volume'),
    setVolume: (volume: number) => invoke<void>('media_set_volume', {volume}),
}

/** This system's capabilities, asked once for the window; `undefined` until they're known. */
export const capabilities = shallowRef<Capabilities>()
let asked = false
export function useCapabilities() {
    if (!asked) {
        asked = true
        invoke<Capabilities>('media_capabilities').then(c => (capabilities.value = c)).catch(() => {
            capabilities.value = {platform: 'unknown', levels: false, nowPlaying: false, volume: false, controls: false}
        })
    }
    return capabilities
}
/** Whether there's anything to draw: else the row keeps its hairline. */
export const anything = (c: Capabilities | undefined) => !!c && (c.levels || c.nowPlaying || c.volume || c.controls)

/** Where a track is now, in seconds: its position at `timestamp`, moved on by its rate. */
export function position(now: NowPlaying, at = Date.now()): number | undefined {
    if (now.elapsed === null) return undefined
    const since = now.timestamp ? Math.max(0, (at - Date.parse(now.timestamp)) / 1000) : 0
    const moved = now.elapsed + (now.rate ?? 0) * since
    return now.duration === null ? moved : Math.min(now.duration, moved)
}

/**
 * The system's audio as 32 band levels (0–255), the latest frame; one listener for the window however many lines
 * draw it, stopped while the window is hidden. `error` is what the kernel said when it couldn't start (`unsupported`,
 * or the failing step).
 */
export const levels = shallowRef<Uint8Array>()
export const levelsError = shallowRef<string>()
let users = 0
let listening: Promise<number | undefined> | undefined

function start() {
    if (listening || document.hidden) return
    const channel = new Channel<ArrayBuffer>()
    channel.onmessage = frame => (levels.value = new Uint8Array(frame))
    levelsError.value = undefined
    listening = invoke<number>('media_levels_listen', {channel}).catch((e) => {
        levelsError.value = String(e)
        return undefined
    })
}

function stop() {
    const id = listening
    listening = undefined
    levels.value = undefined
    void id?.then(id => id !== undefined && invoke('media_levels_stop', {id}))
}

let watching = false

/** Starts listening for one more user; the returned function lets it go. */
export function useLevels(): () => void {
    if (!watching) {
        watching = true
        document.addEventListener('visibilitychange', () => (document.hidden ? stop() : users > 0 && start()))
    }
    if (users++ === 0) start()
    let done = false
    return () => {
        if (done) return
        done = true
        if (--users === 0) stop()
    }
}
