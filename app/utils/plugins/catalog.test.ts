import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createApp} from 'vue'
import {brokenPlugins, excludedPlugins, loadInstalledPlugins, pluginEntries, scopeEntries, workspacePlugins, type Listed} from './catalog'

const {invoke, run} = vi.hoisted(() => ({invoke: vi.fn(), run: vi.fn()}))
vi.mock('#build/core-plugins.mjs', () => ({corePlugins: [{source: 'core', manifest: {id: 'notes'}}]}))
vi.mock('@tauri-apps/api/app', () => ({getVersion: () => '1.0.0'}))
vi.mock('~/utils/vertexInvoke', () => ({vertexInvoke: invoke}))
vi.mock('~/utils/plugins/community', () => ({importPluginCode: run}))

function listed(id: string, scope: Listed['scope'] = 'global'): Listed {
    return {
        id, scope, manifest: {id, name: id, version: '1', apiVersion: 1, enabledByDefault: true},
        hash: `${scope}-hash`, accepted: scope === 'workspace', pinPath: null,
        error: null, record: null, claimed: null, locales: {},
    }
}

async function discover(items: Listed[], runs = true) {
    invoke.mockResolvedValueOnce(items)
    await loadInstalledPlugins(createApp({}), {availableLocales: [], mergeLocaleMessage: vi.fn()}, '/vault', runs)
    return pluginEntries().find(e => e.manifest.id === 'graph')
}

beforeEach(() => {
    invoke.mockReset()
    run.mockReset().mockResolvedValue({default: {setup: vi.fn()}})
})

describe('installed plugin catalog', () => {
    it('separates rejected copies from the active window without exporting unvalidated metadata', async () => {
        await discover([
            listed('graph'), listed('graph', 'workspace'), {...listed('notes-view', 'workspace'), accepted: false},
            {...listed('broken'), error: '/private/path', manifest: {name: 'private prompt'}},
            {...listed('/private/path'), error: 'private diagnostic'},
        ])
        expect(excludedPlugins('session')).toEqual([
            {id: 'broken', source: 'global', reason: 'invalid'},
            {id: 'graph', source: 'global', reason: 'overridden'},
            {id: 'notes-view', source: 'workspace', reason: 'notAccepted'},
        ])
        expect(excludedPlugins('plugin')).toEqual([])
    })

    it('lists broken and untrusted copies without letting them replace an eligible plugin', async () => {
        const global = listed('graph')
        const entry = await discover([
            global, {...listed('graph', 'workspace'), accepted: false}, listed('notes', 'workspace'),
            {...listed('modern'), manifest: {id: 'modern', name: 'Modern', version: '1', apiVersion: 2}},
            {...listed('future', 'workspace'), manifest: {id: 'future', name: 'Future', version: '1', apiVersion: 1, minAppVersion: '2'}},
            {...listed('incomplete'), hash: null},
        ])
        expect(pluginEntries().map(e => e.source)).toEqual(['core', 'global'])
        expect(entry?.manifest.enabledByDefault).toBe(false)
        expect(brokenPlugins().map(p => p.id)).toEqual(['modern', 'incomplete'])
        expect(workspacePlugins().filter(p => p.errors.length).map(p => p.listed.id)).toEqual(['notes', 'future'])
        expect(invoke).toHaveBeenCalledOnce()
        expect(run).not.toHaveBeenCalled()
        invoke.mockResolvedValueOnce({code: 'global()', hash: 'global-hash', styles: null})
        const signal = new AbortController().signal
        await entry!.load(signal)
        expect(run).toHaveBeenCalledExactlyOnceWith('global()', expect.anything(), signal)
    })

    it('keeps Settings on the installed copy but loads the accepted override lazily in its workspace', async () => {
        const items = [listed('graph'), listed('graph', 'workspace')]
        expect((await discover(items, false))?.source).toBe('global')
        expect(scopeEntries().find(e => e.manifest.id === 'graph')?.source).toBe('workspace')
        const entry = await discover(items)
        expect(run).not.toHaveBeenCalled()
        invoke.mockResolvedValueOnce({code: 'workspace()', hash: 'workspace-hash', styles: 'p{}'})
        const signal = new AbortController().signal
        expect((await entry!.load(signal)).styles).toBe('p{}')
        expect(invoke).toHaveBeenLastCalledWith('plugin_read', {id: 'graph', workspace: true})
        expect(run).toHaveBeenCalledExactlyOnceWith('workspace()', expect.anything(), signal)
    })

    it.each(['global', 'workspace'] as const)('rejects a new %s bundle before import even if newly accepted', async scope => {
        const entry = await discover([listed('graph', scope)])
        invoke.mockResolvedValueOnce({code: 'changed()', hash: 'new-hash', styles: null})
        await expect(entry!.load(new AbortController().signal)).rejects.toThrow('changed')
        expect(run).not.toHaveBeenCalled()
    })
})
