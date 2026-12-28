import {afterEach, describe, expect, it, vi} from 'vitest'
import type {PluginManifest} from '#shared/plugin/manifest'
import {dataStore, pluginDialogs, pluginNotifications} from './services'

type Handler = (event: { payload: string }) => unknown
const handlers = vi.hoisted(() => [] as {event: string, handler: Handler}[])
vi.mock('@tauri-apps/api/webviewWindow', () => ({getCurrentWebviewWindow: () => ({label: 'session-a'})}))
/** Registration finishes once `gate.open` resolves (open by default); `calls` lists the commands invoked. */
const gate = vi.hoisted(() => ({open: Promise.resolve() as Promise<void>}))
const calls = vi.hoisted(() => [] as string[])
vi.mock('@tauri-apps/api/event', () => ({
    listen: async (event: string, handler: Handler) => {
        await gate.open
        const subscription = {event, handler}
        handlers.push(subscription)
        return () => handlers.splice(handlers.indexOf(subscription), 1)
    },
}))
type StoreArgs = {root: string | null, expected?: string, value?: unknown}
const data = vi.hoisted(() => vi.fn<(command: string, args: StoreArgs) => unknown>())
afterEach(() => {
    data.mockReset()
    calls.length = 0
    gate.open = Promise.resolve()
})
// `data_get` answers with the scope it was asked for; the dialogs with a path each.
vi.mock('@tauri-apps/api/core', () => ({
    invoke: async (command: string, args: StoreArgs) => {
        calls.push(command)
        if (command.endsWith('dialog_open')) return '/picked/in.ics'
        if (command.endsWith('dialog_save')) return '/picked/out.ics'
        return data(command, args) ?? {value: args.root ?? 'global', revision: 'initial'}
    },
}))
const files = vi.hoisted(() => new Map<string, string>([['/picked/in.ics', 'BEGIN:VCALENDAR'], ['/etc/hosts', 'secret']]))
vi.mock('@tauri-apps/plugin-fs', () => ({
    readTextFile: async (path: string) => files.get(path) ?? '',
    writeTextFile: async (path: string, text: string) => void files.set(path, text),
}))
const shown = vi.hoisted(() => [] as unknown[])
vi.mock('@tauri-apps/plugin-notification', () => ({
    isPermissionGranted: async () => true,
    requestPermission: async () => 'granted',
    sendNotification: (n: unknown) => void shown.push(n),
}))

describe('dataStore.onChange', () => {
    it('hears only its own plugin and scope, until removed', async () => {
        const seen: unknown[] = []
        const disposers: (() => void)[] = []
        const own = (dispose: () => void) => disposers.push(dispose)
        dataStore('notes', null, own).onChange(v => seen.push(v))
        const off = dataStore('notes', '/vault', own).onChange(v => seen.push(v))
        const fire = (plugin: string, window = '') => Promise.all(handlers
            .filter(h => h.event === `vertex://plugin-data-changed${window}`).map(h => h.handler({payload: plugin})))
        await vi.waitFor(() => expect(handlers).toHaveLength(2))

        await fire('notes')
        await fire('notes', '/session-a')
        await fire('notes', '/session-b')
        await fire('other')
        expect(seen).toEqual(['global', '/vault'])

        off()
        await fire('notes', '/session-a')
        expect(seen).toEqual(['global', '/vault'])
        disposers.forEach(d => d())
        await vi.waitFor(() => expect(handlers).toHaveLength(0))
    })

    it('lets set wait for a listener still registering, so a window hears its own write', async () => {
        let open!: () => void
        gate.open = new Promise<void>(resolve => open = resolve)
        const store = dataStore('notes', null, () => {})
        const off = store.onChange(() => {})
        const written = store.set({n: 1})
        await Promise.resolve()
        expect(calls).not.toContain('plugin:vertex|data_set')
        open()
        await written
        expect(calls).toContain('plugin:vertex|data_set')
        off()
    })

    it('ignores an older refresh that resolves after a newer change or disposal', async () => {
        const store = dataStore('notes', null, () => {})
        const seen: unknown[] = []
        const off = store.onChange(value => seen.push(value))
        await store.get()
        const older = Promise.withResolvers<{value: number}>()
        const fire = () => handlers[0]!.handler({payload: 'notes'})
        data.mockReturnValueOnce(older.promise).mockReturnValueOnce({value: 2})
        const first = fire()
        await fire()
        older.resolve({value: 1})
        await first
        const last = fire()
        off()
        await last
        expect(seen).toEqual([2])
    })
})

describe('shared document updates', () => {
    it('recomputes against the winner and reports only the committed transition', async () => {
        let value: string[] = [], revision = 0
        data.mockImplementation((command, args) => {
            if (command.endsWith('data_get')) return {value, revision: String(revision)}
            if (args.expected !== String(revision)) return false
            value = args.value as string[]
            revision++
            return true
        })
        const add = (name: string) => dataStore<string[]>('notes', null, () => {}).update(current => [...current!, name])
        const [a, b] = await Promise.all([add('a'), add('b')])
        expect(a).toEqual({changed: true, previous: [], value: ['a']})
        expect(b).toEqual({changed: true, previous: ['a'], value: ['a', 'b']})
        expect(value).toEqual(['a', 'b'])
    })

    it('never overwrites after a failed initial read and recovers without retrying a failed write', async () => {
        const store = dataStore<string[]>('notes', null, () => {})
        data.mockRejectedValueOnce(new Error('locked'))
        await expect(store.get()).rejects.toThrow('locked')
        await expect(store.set([])).rejects.toThrow('read')
        expect(data).toHaveBeenCalledTimes(1)
        const loaded = {value: ['private'], revision: 'before'}
        const append = (values: string[] = []) => [...values, 'new']
        data.mockReturnValueOnce(loaded).mockRejectedValueOnce(new Error('disk full'))
        await expect(store.update(append)).rejects.toThrow('disk full')
        expect(data).toHaveBeenCalledTimes(3)
        data.mockReturnValueOnce(loaded).mockReturnValueOnce(true)
        await expect(store.update(append)).resolves.toEqual({changed: true, previous: ['private'], value: ['private', 'new']})
    })

    it('does not commit a cancelled, skipped or asynchronous transform', async () => {
        const store = dataStore('notes', null, () => {})
        const controller = new AbortController()
        const change = vi.fn()
        const pending = store.update(change, {signal: controller.signal})
        controller.abort()
        await expect(pending).rejects.toMatchObject({name: 'AbortError'})
        expect(change).not.toHaveBeenCalled()
        await expect(store.update(() => undefined)).resolves.toMatchObject({changed: false, value: 'global'})
        await expect(store.update(async () => 1)).rejects.toThrow('synchronously')
        expect(calls).not.toContain('plugin:vertex|data_set')
    })
})

describe('pluginDialogs', () => {
    it('reads only what its Open dialog picked and writes only what its Save dialog did', async () => {
        const dialogs = pluginDialogs('tasks')
        await expect(dialogs.readText('/picked/in.ics')).rejects.toThrow("wasn't picked")
        expect(await dialogs.open()).toBe('/picked/in.ics')
        expect(await dialogs.readText('/picked/in.ics')).toBe('BEGIN:VCALENDAR')
        await expect(dialogs.readText('/etc/hosts')).rejects.toThrow("wasn't picked")
        await expect(dialogs.writeText('/picked/in.ics', 'x')).rejects.toThrow("wasn't picked")

        expect(await dialogs.save()).toBe('/picked/out.ics')
        await dialogs.writeText('/picked/out.ics', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR')
        expect(files.get('/picked/out.ics')).toBe('BEGIN:VCALENDAR\r\nEND:VCALENDAR')
        // Another plugin's picks are its own.
        await expect(pluginDialogs('other').readText('/picked/in.ics')).rejects.toThrow("wasn't picked")
    })
})

describe('pluginNotifications', () => {
    const manifest = (permissions: PluginManifest['permissions']) => ({id: 'tasks', name: 'Tasks', version: '1.0.0', apiVersion: 1, permissions}) as PluginManifest
    it('sends only for a plugin that asks for the permission', async () => {
        await expect(pluginNotifications(manifest(['network'])).send({title: 'Due'})).rejects.toThrow('"notifications" permission')
        expect(shown).toEqual([])
        expect(await pluginNotifications(manifest(['notifications'])).send({title: 'Due', body: 'Ship invoice'})).toBe(true)
        expect(shown).toEqual([{title: 'Due', body: 'Ship invoice'}])
    })
})
