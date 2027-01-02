import {describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref, watch} from 'vue'
import type {HostServices, PluginContext, PluginDefinition, PluginEntry} from '#shared/plugin/api'
import type {PluginManifest} from '#shared/plugin/manifest'
import {createPluginHost} from './host'

const SESSION = {
    session: {uuid: 's1', workspaceSession: true, rootPath: '/vault'},
    documents: {read: async () => { throw new Error('no file') }, apply: async () => {}, registerBuffer: () => () => {}},
    views: {show: () => false, openInTab: () => {}},
    index: {
        files: () => [], tree: () => [], byPath: () => undefined, byUuid: () => undefined, resolveLink: () => undefined,
        revision: () => 0, capabilities: () => ({text: false, links: false}), onChange: () => () => {},
        backlinks: () => [], forelinks: () => [], links: () => [], unresolved: () => [], on: () => () => {}, search: async () => ({hits: [], more: 0}),
    },
    commands: {list: () => [], paletteGroups: () => []},
    files: {
        assetUrl: () => '', write: async () => {}, create: async () => undefined, edit: async () => {}, move: async () => {},
        undo: async () => {}, redo: async () => {}, importAttachments: async () => [], pick: async () => undefined, vault: () => { throw new Error('none') },
        iconFor: () => undefined, openFolders: ref<string[]>([]), menuFor: () => [], newItems: () => [],
        copy: async () => {}, paste: async () => [], remove: async () => {}, importDrop: async () => [],
        drag: {start: () => {}, rows: () => undefined, carries: () => false}, openWithDefaultApp: async () => {}, reveal: async () => {},
        outside: async () => ({own: [], items: [], folder: '', import: async () => []}),
        relocate: async () => ({done: [], skipped: []}), duplicate: async () => ({done: [], skipped: []}),
    },
    properties: {types: () => ({}), setType: async () => {}},
    tabs: {open: async () => {}, close: async () => {}, active: () => null, list: () => [], recent: () => []},
    editor: {viewOf: () => undefined, embedFor: () => undefined, content: () => undefined, lastShownNote: () => undefined},
    watch: () => () => {},
}

function setup(plugins: Record<string, { manifest?: Partial<PluginManifest>, setup?: (ctx: PluginContext) => void, loadError?: Error }>) {
    const log: string[] = []
    const commands = new Map<string, string>()
    const loaded: string[] = []
    const entries: PluginEntry[] = Object.entries(plugins).map(([id, p]) => ({
        manifest: {id, name: id, version: '1.0.0', apiVersion: 1, ...p.manifest},
        source: 'core',
        load: async () => {
            loaded.push(id)
            if (p.loadError) throw p.loadError
            return {default: {setup: ctx => { log.push(id); return p.setup?.(ctx) }} satisfies PluginDefinition}
        },
    }))
    const onFailed = vi.fn()
    const host = createPluginHost(entries, {
        window: {kind: 'session', label: 'session-s1'},
        config: () => ({value: {}, set: async () => {}, overridden: () => false}),
        services: () => ({}) as HostServices,
        openSettings: async () => {},
        searchSettings: async () => [],
        assetUrl: (id, path) => `${id}/${path}`,
        contribute(point, owner, def) {
            // Commands by their id; other points by `point:owner`, enough to see them come and go.
            const key = point === 'command' ? (def as {id: string}).id : `${point}:${owner}`
            commands.set(key, owner)
            return () => commands.delete(key)
        },
        onFailed,
    })
    return {host, log, commands, loaded, onFailed}
}

const allOn = () => true

describe('createPluginHost', () => {
    it('inspects live APIs without reading values, plugin settings, errors or window data', async () => {
        const getter = vi.fn(() => 'private credential')
        const events: 'onChange'[] = ['onChange']
        const {host} = setup({
            source: {
                manifest: {provides: 'feed@1', permissions: ['secrets'], name: 'private name', version: 'private version'},
                setup: ctx => ctx.provide({onChange: () => () => {}, get token() { return getter() }}, {events}),
            },
            reader: {manifest: {requires: ['feed@1?', 'marker']}},
            marker: {},
            off: {manifest: {requires: ['feed@1']}},
            broken: {loadError: new Error('private prompt in error')},
            needs: {manifest: {requires: ['broken']}},
        })
        await host.apply(m => m.id !== 'off')
        await host.startSession(SESSION)
        events.pop()
        const snapshot = host.inspect()
        expect(snapshot.services).toEqual([{key: 'feed@1', provider: 'source', consumers: ['reader'], events: ['onChange']}])
        expect(snapshot.plugins).toContainEqual(expect.objectContaining({id: 'broken', reason: {kind: 'failed', owner: 'broken'}}))
        expect(snapshot.plugins).toContainEqual(expect.objectContaining({id: 'needs', reason: {kind: 'requirementFailed', requirement: 'broken'}}))
        expect(JSON.stringify(snapshot)).not.toMatch(/private|session-s1|\/vault|token/)
        expect(getter).not.toHaveBeenCalled()
        snapshot.services[0]!.events.pop()
        snapshot.plugins.find(p => p.id === 'source')!.permissions.pop()
        snapshot.plugins.find(p => p.id === 'reader')!.requires.pop()
        Object.assign(snapshot.plugins.find(p => p.id === 'needs')!.reason!, {requirement: 'edited'})
        const next = host.inspect()
        expect(next.services[0]!.events).toEqual(['onChange'])
        expect(next.plugins.find(p => p.id === 'source')!.permissions).toEqual(['secrets'])
        expect(next.plugins.find(p => p.id === 'reader')!.requires).toEqual(['feed@1?', 'marker'])
        expect(next.plugins.find(p => p.id === 'needs')!.reason).toMatchObject({requirement: 'broken'})
        host.setEntries([])
        await host.apply(allOn)
        expect(host.inspect().services).toEqual(next.services)
        await host.stop()
        expect(host.inspect().services).toEqual([])
    })

    it('refuses event metadata that would require reading plugin data or calling a getter', async () => {
        const getter = vi.fn(() => () => {})
        const {host} = setup({
            unsafe: {setup: ctx => ctx.provide({get onSecret() { return getter() }}, {events: ['onSecret']})},
            invalid: {setup: ctx => ctx.provide({'onPrivate/path': () => {}}, {events: ['onPrivate/path']})},
        })
        await host.apply(allOn)
        const snapshot = host.inspect()
        expect(snapshot.plugins.map(p => p.status)).toEqual(['failed', 'failed'])
        expect(snapshot.services).toEqual([])
        expect(getter).not.toHaveBeenCalled()
        await host.stop()
    })

    it('starts plugins after what they require, and never fetches one that is off', async () => {
        const {host, log, loaded} = setup({chat: {manifest: {requires: ['ai']}}, ai: {}, canvas: {}})
        await host.apply(m => m.id !== 'canvas')
        expect(log).toEqual(['ai', 'chat'])
        expect(loaded).not.toContain('canvas')
        expect(host.states.get('canvas')).toEqual({status: 'off', reason: {kind: 'disabled'}})
        expect(host.states.get('chat')).toEqual({status: 'active'})
    })

    it('uses the installed id even when Cordis elides the component display name', async () => {
        const {host, log} = setup({apply: {setup: ctx => ctx.provide({})}, consumer: {manifest: {requires: ['apply']}}})
        await host.apply(allOn)
        expect(log).toEqual(['apply', 'consumer'])
        expect(host.states.get('apply')?.status).toBe('active')
        await host.stop()
    })

    it('only starts plugins made for its window', async () => {
        const {host, log} = setup({main: {manifest: {windows: ['main']}}, both: {manifest: {windows: ['main', 'session']}}})
        await host.apply(allOn)
        expect(log).toEqual(['both'])
        expect(host.states.has('main')).toBe(false)
    })

    it('marks a plugin whose setup throws as failed, removes what it registered, and starts the rest', async () => {
        const {host, commands, onFailed} = setup({
            broken: {setup: ctx => { ctx.commands.register({id: 'x', label: 'x', run() {}}); throw new Error('boom') }},
            dependent: {manifest: {requires: ['broken']}},
            fine: {setup: ctx => { ctx.commands.register({id: 'y', label: 'y', run() {}}) }},
        })
        await host.apply(allOn)
        expect(host.states.get('broken')).toEqual({status: 'failed', error: 'boom'})
        expect(host.states.get('dependent')).toEqual({status: 'waiting', reason: {kind: 'requirementFailed', requirement: 'broken'}})
        expect(host.states.get('fine')).toEqual({status: 'active'})
        expect([...commands.keys()]).toEqual(['fine:y'])
        expect(onFailed).toHaveBeenCalledOnce()
    })

    it('fails a plugin with an async setup or a broken entry', async () => {
        const {host} = setup({
            async: {setup: (async () => {}) as unknown as PluginDefinition['setup']},
            unloadable: {loadError: new Error('chunk missing')},
        })
        await host.apply(allOn)
        expect(host.states.get('async')).toMatchObject({status: 'failed', error: expect.stringMatching(/synchronous/)})
        expect(host.states.get('unloadable')).toEqual({status: 'failed', error: 'chunk missing'})
    })

    it('lets only Vertex\'s own plugins draw the pane rule', async () => {
        const rule = {id: 'line', mount: () => undefined}
        const {host, commands} = setup({core: {setup: ctx => { ctx.views.paneRule(rule) }}})
        await host.apply(allOn)
        expect(commands.has('paneRule:core')).toBe(true)
        host.setEntries([{
            manifest: {id: 'installed', name: 'Installed', version: '1.0.0', apiVersion: 1},
            source: 'global',
            load: async () => ({default: {setup: ctx => { ctx.views.paneRule(rule) }}}),
        }])
        await host.apply(allOn)
        expect(host.states.get('installed')).toEqual({status: 'failed', error: 'ctx.views.paneRule is for Vertex\'s own plugins'})
        expect(commands.has('paneRule:installed')).toBe(false)
    })

    it('starts a plugin installed later, and keeps one removed while it runs', async () => {
        const {host, log} = setup({graph: {}})
        await host.apply(allOn)
        const installed: PluginEntry = {
            manifest: {id: 'calendar', name: 'Calendar', version: '1.0.0', apiVersion: 1},
            source: 'global',
            load: async () => ({default: {setup: () => { log.push('calendar') }}}),
        }
        host.setEntries([installed])
        await host.apply(allOn)
        expect(log).toEqual(['graph', 'calendar'])
        // `graph` is gone from the list but still running: it stops when the app restarts, not now.
        expect(host.states.get('graph')).toEqual({status: 'active'})
        host.setEntries([])
        await host.apply(allOn)
        expect(host.states.get('calendar')).toEqual({status: 'active'})
    })

    it('stops what the plugin set up when its scope stops: registrations and effects', async () => {
        const seen: number[] = []
        const counter = ref(0)
        const {host, commands} = setup({
            a: {setup: ctx => {
                ctx.commands.register({id: 'cmd', label: 'cmd', run() {}})
                ctx.views.tabKind({kind: 'a-tab', describe: () => undefined})
                ctx.home.action({id: 'a-home', label: 'l', icon: 'i', run() {}})
                watch(counter, n => seen.push(n))
            }},
        })
        await host.apply(allOn)
        counter.value = 1
        await nextTick()
        expect(commands.has('a:cmd')).toBe(true)
        await host.stop()
        counter.value = 2
        await nextTick()
        expect(commands.size).toBe(0)
        expect(seen).toEqual([1])
    })

    it('releases component registrations with the plugin and ignores stale calls after replacement', async () => {
        let current!: PluginContext
        const {host, commands} = setup({feature: {setup(ctx) { current = ctx }}})
        const component = effectScope(true)
        await host.apply(allOn)
        const old = current
        const tag = {kind: 'feature', describe: () => undefined}
        const remove = component.run(() => old.views.tabKind(tag))!
        expect(commands.has('tabKind:feature')).toBe(true)
        await host.stopPlugin('feature')
        expect(commands.size).toBe(0)
        await host.apply(allOn)
        current.views.tabKind(tag)
        remove()
        component.stop()
        old.views.tabKind(tag)
        expect(commands.has('tabKind:feature')).toBe(true)
        await host.stop()
        expect(commands.size).toBe(0)
    })

    it('ignores abort-time registrations without withdrawing the live one before tasks drain', async () => {
        const callback = vi.fn()
        const {host, commands} = setup({feature: {setup(ctx) {
            ctx.editor.extension([])
            ctx.lifetime.task(async signal => {
                const stopped = Promise.withResolvers<Event>()
                signal.addEventListener('abort', stopped.resolve, {once: true})
                await stopped.promise
                ctx.editor.extension([])
                callback([...commands.keys()])
            })
        }}})
        await host.apply(allOn)
        await host.stop()
        expect(callback).toHaveBeenCalledWith(['editorExtension:feature'])
        expect(commands.size).toBe(0)
    })

    it('runs onSession callbacks once the session starts, and ends what they registered with the session', async () => {
        const sessions: string[] = []
        const {host, commands} = setup({
            a: {setup: ctx => {
                ctx.commands.register({id: 'always', label: 'always', run() {}})
                ctx.onSession(({session}) => {
                    sessions.push(session.uuid)
                    ctx.commands.register({id: 'session', label: 'session', run() {}})
                })
            }},
        })
        await host.apply(allOn)
        expect(sessions).toEqual([])
        await host.startSession(SESSION)
        expect(sessions).toEqual(['s1'])
        expect([...commands.keys()]).toEqual(['a:always', 'a:session'])
        await host.endSession()
        expect([...commands.keys()]).toEqual(['a:always'])
    })

    it('runs the callbacks of a plugin turned on during a session right away', async () => {
        const sessions: string[] = []
        const {host} = setup({late: {setup: ctx => ctx.onSession(({session}) => { sessions.push(session.uuid) })}})
        await host.apply(() => false)
        await host.startSession(SESSION)
        await host.apply(allOn)
        expect(sessions).toEqual(['s1'])
    })

    it('fails a plugin whose onSession callback throws or rejects', async () => {
        const {host} = setup({
            sync: {setup: ctx => ctx.onSession(() => { throw new Error('sync') })},
            async: {setup: ctx => ctx.onSession(async () => { throw new Error('async') })},
        })
        await host.apply(allOn)
        await host.startSession(SESSION)
        await Promise.resolve()
        expect(host.states.get('sync')).toEqual({status: 'failed', error: 'sync'})
        expect(host.states.get('async')).toEqual({status: 'failed', error: 'async'})
    })

    it('keeps a running plugin that is turned off running until the app restarts', async () => {
        const {host, log} = setup({a: {}, b: {}})
        await host.apply(allOn)
        await host.apply(m => m.id !== 'b')
        expect(host.states.get('b')).toEqual({status: 'active'})
        await host.apply(allOn)
        expect(log).toEqual(['a', 'b'])
    })

    it('retries a failed plugin only after it is turned off and on again', async () => {
        let attempts = 0
        const {host} = setup({flaky: {setup: () => { if (++attempts === 1) throw new Error('first') }}})
        await host.apply(allOn)
        await host.apply(allOn)
        expect(attempts).toBe(1)
        await host.apply(() => false)
        await host.apply(allOn)
        expect(attempts).toBe(2)
        expect(host.states.get('flaky')).toEqual({status: 'active'})
    })

    it('owns registrations made after an await and ignores a superseded callback', async () => {
        const gate = Promise.withResolvers<undefined>()
        const stopped = Promise.withResolvers<undefined>()
        const seen: number[] = []
        const tick = ref(0)
        const {host, commands, onFailed} = setup({a: {setup(ctx) {
            ctx.onSession(async ({session}, owner) => {
                if (session.uuid === 's1') {
                    owner.signal.addEventListener('abort', () => stopped.resolve(undefined))
                    await gate.promise
                    owner.run(() => ctx.commands.register({id: 'late', label: 'late', run() {}}))
                    throw new Error('old rejection')
                }
                await Promise.resolve()
                owner.run(() => {
                    ctx.commands.register({id: 'fresh', label: 'fresh', run() {}})
                    watch(tick, n => seen.push(n), {flush: 'sync'})
                })
            })
        }}})
        await host.apply(allOn)
        await host.startSession(SESSION)
        const next = host.startSession({...SESSION, session: {...SESSION.session, uuid: 's2'}})
        await stopped.promise
        gate.resolve(undefined)
        await next
        expect(onFailed).not.toHaveBeenCalled()
        expect([...commands.keys()]).toEqual(['a:fresh'])
        tick.value++
        await host.endSession()
        tick.value++
        expect(seen).toEqual([1])
        expect(commands.size).toBe(0)
        await host.stop()
    })

    it('drains a session integration before releasing its provider and binds only once to its replacement', async () => {
        const events: string[] = []
        let version = 0
        const {host, commands} = setup({
            consumer: {setup(ctx) {
                ctx.onSession(() => ctx.whenPlugin('provider' as never, (api: {v: number}, owner) => {
                    events.push(`bind ${api.v}`)
                    ctx.commands.register({id: 'feed', label: 'feed', run() {}})
                    owner.onDispose(() => events.push(`cleanup ${api.v}`))
                    owner.task(async signal => {
                        await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}))
                        events.push(`drain ${api.v}`)
                    })
                }))
            }},
            provider: {setup(ctx) {
                const v = ++version
                ctx.provide({v})
                ctx.lifetime.onDispose(() => events.push(`release ${v}`))
            }},
        })
        await host.apply(m => m.id !== 'provider')
        await host.startSession(SESSION)
        await host.apply(allOn)
        const bindings = () => host.inspect().plugins.find(p => p.id === 'consumer')!.lifetimes
        expect(bindings()).toMatchObject([{kind: 'plugin'}, {kind: 'session'}, {kind: 'service', service: 'provider', tasks: 1}])
        expect(host.inspect().services[0]?.consumers).toEqual(['consumer'])
        await host.stopPlugin('provider')
        expect(bindings().map(l => l.kind)).toEqual(['plugin', 'session'])
        expect(commands.size).toBe(0)
        expect(events).toEqual(['bind 1', 'drain 1', 'cleanup 1', 'release 1'])
        await host.apply(allOn)
        expect(commands.has('consumer:feed')).toBe(true)
        await host.endSession()
        expect(bindings().map(l => l.kind)).toEqual(['plugin'])
        expect(host.inspect().services[0]?.consumers).toEqual([])
        expect(commands.size).toBe(0)
        await host.startSession(SESSION)
        await host.stopPlugin('consumer')
        expect(commands.size).toBe(0)
        expect(events.slice(4)).toEqual(['bind 2', 'drain 2', 'cleanup 2', 'bind 2', 'drain 2', 'cleanup 2'])
        await host.stop()
        expect(events.at(-1)).toBe('release 2')
    })

    it('does not let a failed setup register again or break the new activation when it rejects late', async () => {
        const pending = Promise.withResolvers<undefined>()
        let attempt = 0
        const {host, commands, onFailed} = setup({
            again: {setup(ctx) {
                ctx.commands.register({id: 'current', label: 'current', run() {}})
                if (++attempt === 1) return pending.promise.then(() => {
                    ctx.lifetime.run(() => ctx.commands.register({id: 'stale', label: 'stale', run() {}}))
                    throw new Error('rejected after replacement')
                })
            }},
        })
        await host.apply(allOn)
        expect(commands.size).toBe(0)
        await host.apply(() => false)
        await host.apply(allOn)
        pending.resolve(undefined)
        await pending.promise
        await nextTick()
        expect(onFailed).toHaveBeenCalledOnce()
        expect([...commands.keys()]).toEqual(['again:current'])
        expect(host.states.get('again')?.status).toBe('active')
        await host.stop()
    })

    it('cancels an in-flight import when its entry is superseded', async () => {
        const entered = Promise.withResolvers<AbortSignal>()
        const gate = Promise.withResolvers<undefined>()
        const stale = vi.fn(), fresh = vi.fn()
        const {host, onFailed} = setup({})
        const manifest = {id: 'a', name: 'A', version: '1.0.0', apiVersion: 1}
        host.setEntries([{manifest, source: 'global', async load(signal) {
            entered.resolve(signal)
            await gate.promise
            return {default: {setup: stale}}
        }}])
        const first = host.apply(allOn)
        const signal = await entered.promise
        host.setEntries([{manifest, source: 'global', load: async () => ({default: {setup: fresh}})}])
        expect(signal.aborted).toBe(true)
        gate.resolve(undefined)
        await first
        await host.apply(allOn)
        expect(stale).not.toHaveBeenCalled()
        expect(fresh).toHaveBeenCalledOnce()
        expect(onFailed).not.toHaveBeenCalled()
        await host.stop()
    })

    it('starts independent entries while a required provider loads, never importing a switched-off waiter', async () => {
        const {host, onFailed} = setup({})
        const entered = Promise.withResolvers<undefined>()
        const gate = Promise.withResolvers<undefined>()
        const read = vi.fn(async () => ({default: {setup() {}}}))
        const manifest = (id: string) => ({id, name: id, version: '1', apiVersion: 1})
        host.setEntries([
            {manifest: {...manifest('reader'), requires: ['store@1']}, source: 'global', load: read},
            {manifest: {...manifest('storage'), provides: 'store@1'}, source: 'workspace', async load() {
                await gate.promise
                return {default: {setup: ctx => ctx.provide({})}}
            }},
            {manifest: manifest('editor'), source: 'core', load: async () => ({default: {setup() { entered.resolve(undefined) }}})},
        ])
        const first = host.apply(allOn)
        await entered.promise
        expect(host.states.get('reader')?.status).toBe('waiting')
        const second = host.apply(m => m.id !== 'reader')
        gate.resolve(undefined)
        await Promise.all([first, second])
        expect(host.states.get('reader')?.status).toBe('off')
        expect(read).not.toHaveBeenCalled()
        await host.apply(allOn)
        expect(read).toHaveBeenCalledOnce()
        expect(onFailed).not.toHaveBeenCalled()
        await host.stop()
    })

    it('cancels a dependent import on withdrawal without failing its replacement', async () => {
        const {host, onFailed} = setup({})
        const entered = Promise.withResolvers<AbortSignal>()
        const setupConsumer = vi.fn()
        let first = true
        const base = {name: 'Service', version: '1', apiVersion: 1}
        host.setEntries([
            {manifest: {...base, id: 'reader', requires: ['disk']}, source: 'global', async load(signal) {
                if (first) {
                    first = false
                    entered.resolve(signal)
                    await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}))
                    signal.throwIfAborted()
                }
                return {default: {setup: setupConsumer}}
            }},
            {manifest: {...base, id: 'disk'}, source: 'core', load: async () => ({default: {setup() {}}})},
        ])
        const opening = host.apply(allOn)
        const signal = await entered.promise
        await host.stopPlugin('disk')
        await opening
        expect(signal.aborted).toBe(true)
        expect(setupConsumer).not.toHaveBeenCalled()
        expect(host.states.get('reader')?.status).toBe('waiting')
        await host.apply(allOn)
        expect(setupConsumer).toHaveBeenCalledOnce()
        expect(onFailed).not.toHaveBeenCalled()
        await host.stop()
    })

    it('reports a non-cooperating task without releasing its dependency early', async () => {
        vi.useFakeTimers()
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const gate = Promise.withResolvers<undefined>()
        const release = vi.fn()
        const {host} = setup({
            base: {setup: ctx => ctx.lifetime.onDispose(release)},
            child: {manifest: {requires: ['base']}, setup: ctx => ctx.lifetime.task(() => gate.promise)},
        })
        try {
            await host.apply(allOn)
            const closing = host.stopPlugin('base')
            await vi.advanceTimersByTimeAsync(5000)
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('child'))
            expect(host.states.get('base')?.status).toBe('stopping')
            expect(host.inspect().plugins.find(p => p.id === 'child')?.lifetimes).toMatchObject([{tasks: 1, stopping: true}])
            expect(release).not.toHaveBeenCalled()
            gate.resolve(undefined)
            await closing
            expect(release).toHaveBeenCalledOnce()
        } finally {
            gate.resolve(undefined)
            await host.stop()
            warn.mockRestore()
            vi.useRealTimers()
        }
    })

    it.each([true, false])('starts a required service before its consumer despite the optional back edge (consumer first: %s)', async first => {
        const seen: string[] = []
        const client = {
            manifest: {provides: 'canvas@1', requires: ['paint@1']},
            setup(ctx: PluginContext) {
                expect(ctx.use('paint@1' as never)).toEqual({colour: 'red'})
                ctx.provide({title: 'painting'})
            },
        }
        const tools = {
            manifest: {provides: 'paint@1', requires: ['canvas@1?']},
            setup(ctx: PluginContext) {
                ctx.provide({colour: 'red'})
                ctx.whenPlugin('canvas@1' as never, (canvas: {title: string}, owner) => {
                    seen.push(canvas.title)
                    owner.onDispose(() => seen.push('detached'))
                })
            },
        }
        const {host, log} = setup(first ? {client, tools} : {tools, client})
        await host.apply(allOn)
        expect(log).toEqual(['tools', 'client'])
        expect(seen).toEqual(['painting'])
        await host.stopPlugin('tools')
        expect(seen).toEqual(['painting', 'detached'])
        expect(host.states.get('client')).toMatchObject({status: 'waiting', reason: {requirement: 'paint@1', provider: 'tools'}})
        await host.apply(allOn)
        expect(seen).toEqual(['painting', 'detached', 'painting'])
        await host.stop()
    })

    it('rebinds a live consumer to a different installation with the same service, but never to a wrong major', async () => {
        const seen: string[] = []
        let lookup!: () => unknown
        const {host, log, loaded} = setup({
            reader: {manifest: {requires: ['text@1?']}, setup(ctx) {
                lookup = () => ctx.use('text@1' as never)
                ctx.whenPlugin('text@1' as never, (api: {name: string}, owner) => {
                    seen.push(api.name)
                    owner.onDispose(() => seen.push(`-${api.name}`))
                })
            }},
            first: {manifest: {provides: 'text@1'}, setup: ctx => ctx.provide({name: 'one'})},
            second: {manifest: {provides: 'text@1'}, setup: ctx => ctx.provide({name: 'two'})},
            wrong: {manifest: {provides: 'text@2'}, setup: ctx => ctx.provide({name: 'wrong'})},
        })
        await host.apply(allOn)
        expect(loaded).toEqual(['reader'])
        expect(host.states.get('reader')).toMatchObject({status: 'active', issues: [{kind: 'duplicate'}]})
        const choose = (id: string) => host.apply(m => m.id === 'reader' || m.id === id)
        await choose('first')
        expect(lookup()).toEqual({name: 'one'})
        await choose('second')
        expect(loaded).not.toContain('second') // first still owns the slot until restart
        await host.stopPlugin('first')
        await choose('wrong')
        expect(lookup()).toBeUndefined()
        expect(host.states.get('reader')).toMatchObject({status: 'active', issues: [{kind: 'incompatible'}]})
        await host.stopPlugin('wrong')
        await choose('second')
        await choose('second')
        expect(lookup()).toEqual({name: 'two'})
        expect(host.inspect().services).toEqual([{key: 'text@1', provider: 'second', events: [], consumers: ['reader']}])
        expect(host.states.get('reader')).toEqual({status: 'active'})
        expect(log.filter(id => id === 'reader')).toHaveLength(1)
        await host.stop()
        expect(seen).toEqual(['one', '-one', 'two', '-two'])
    })

    it('withholds a missing or failed API from required and optional consumers', async () => {
        for (const throws of [false, true]) {
            const bind = vi.fn()
            const {host, loaded} = setup({
                required: {manifest: {requires: ['store@1']}},
                optional: {manifest: {requires: ['store@1?']}, setup: ctx => ctx.whenPlugin('store@1' as never, bind)},
                disk: {manifest: {provides: 'store@1'}, setup(ctx) {
                    if (throws) {
                        ctx.provide({})
                        throw new Error('failed opening store')
                    }
                }},
            })
            await host.apply(allOn)
            const reason = {kind: 'requirementFailed', requirement: 'store@1', provider: 'disk'}
            expect(host.states.get('disk')).toMatchObject({status: 'failed', error: expect.stringMatching(/store/)})
            expect(host.states.get('required')).toEqual({status: 'waiting', reason})
            expect(host.states.get('optional')).toEqual({status: 'active', issues: [reason]})
            expect(loaded).not.toContain('required')
            expect(bind).not.toHaveBeenCalled()
            await host.stop()
        }
    })

    it('hands a plugin\'s API to the plugins that use it, now or once it starts', async () => {
        const got: unknown[] = []
        const {host} = setup({
            ai: {setup: ctx => ctx.provide({model: 'm'})},
            chat: {manifest: {requires: ['ai']}, setup: ctx => got.push(ctx.use('ai' as never))},
            git: {setup: ctx => ctx.whenPlugin('later' as never, api => got.push(api))},
            later: {setup: ctx => ctx.provide({later: true})},
        })
        await host.apply(m => m.id !== 'later')
        expect(got).toEqual([{model: 'm'}])
        await host.apply(allOn)
        expect(got).toEqual([{model: 'm'}, {later: true}])
    })
})
