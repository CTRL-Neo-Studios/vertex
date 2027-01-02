import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {computed, ref, unref} from 'vue'
import {useAppSettings} from './useAppSettings'
import {useTrust} from './useTrust'

const client = vi.hoisted(() => ({
    getSettings: vi.fn(), setSettings: vi.fn(), getTrust: vi.fn(), onTrustChanged: vi.fn(),
    getWorkspaceSettings: vi.fn(), updateWorkspaceSettings: vi.fn(), onWorkspaceSettingsChanged: vi.fn(),
}))
vi.mock('~/utils/stateClient', () => ({stateClient: client}))
vi.mock('~/utils/plugins/catalog', () => ({pluginManifests: () => []}))

beforeEach(() => {
    const state = new Map<string, unknown>()
    vi.stubGlobal('useState', (key: string, init: () => unknown) => {
        if (!state.has(key)) state.set(key, ref(init()))
        return state.get(key)
    })
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('unref', unref)
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetAllMocks()
})

it('never submits a snapshot built from fallback settings, even if the lock clears before save', async () => {
    client.getSettings.mockRejectedValueOnce(new Error('locked')).mockResolvedValueOnce({recoverSessions: 'both', deviceId: 'kept'})
    const settings = useAppSettings()
    const fallback = await settings.load()
    expect(settings.isLoaded.value).toBe(false)
    expect(await settings.save({...fallback, language: 'en'})).toBe(false)
    expect(client.setSettings).not.toHaveBeenCalled()
    expect(settings.config.value).toMatchObject({deviceId: 'kept', recoverSessions: 'both'})
    client.setSettings.mockResolvedValueOnce(undefined)
    expect(await settings.save({language: 'en'})).toBe(true)
    expect(client.setSettings).toHaveBeenCalledWith(expect.objectContaining({deviceId: 'kept', recoverSessions: 'both', language: 'en'}))
})

it('reads legacy settings without rewriting them, retains personal styling after a failed edit and accepts the next save', async () => {
    const themeConfig = {roundedRadius: 0, appFont: 'Not installed', primaryColor: 'violet'}
    const customCss = ':root { --ui-text: #135; }'
    client.getSettings.mockResolvedValueOnce({deviceId: 'original', openLastOpenedWindows: true, themeConfig, advancedThemeConfig: {customCss}})
    client.setSettings.mockRejectedValueOnce(new Error('edit denied')).mockResolvedValueOnce(undefined)
    const settings = useAppSettings()
    await settings.load()
    expect(client.setSettings).not.toHaveBeenCalled()
    expect(await settings.save({recoverSessions: 'none'})).toBe(false)
    expect(settings.config.value).toMatchObject({deviceId: 'original', recoverSessions: 'workspaces', themeConfig, advancedThemeConfig: {customCss}})
    expect(await settings.save({recoverSessions: 'both'})).toBe(true)
    expect(settings.config.value).toMatchObject({deviceId: 'original', recoverSessions: 'both'})
    settings.set({recoverSessions: 'none'})
    client.setSettings.mockRejectedValueOnce(new Error('draft denied'))
    expect(await settings.save()).toBe(false)
    expect(settings.config.value?.recoverSessions).toBe('both')
})

it('drops a failed trust subscription and retries instead of caching the rejection', async () => {
    const stop = vi.fn()
    client.onTrustChanged.mockResolvedValue(stop)
    client.getTrust.mockRejectedValueOnce(new Error('locked')).mockResolvedValueOnce({folders: {'/notes': {trustedAt: 't'}}})
    const trust = useTrust()
    await expect(trust.load()).rejects.toThrow('locked')
    expect(trust.records.value.folders).toEqual({})
    expect(stop).toHaveBeenCalledOnce()
    await trust.load()
    expect(trust.records.value.folders['/notes']?.trustedAt).toBe('t')
})

it('reloads a repaired workspace without applying an edit made before reading its overrides', async () => {
    // The scope's module-level allowlist captures Nuxt's computed global at import time.
    const {useSettingsScope} = await import('./useSettingsScope')
    client.getTrust.mockResolvedValue({folders: {}, files: {}})
    client.onWorkspaceSettingsChanged.mockResolvedValue(vi.fn())
    client.getWorkspaceSettings.mockRejectedValueOnce(new Error('locked')).mockResolvedValueOnce({themeConfig: {primaryColor: 'blue'}})
    const scope = useSettingsScope()
    await expect(scope.open('/notes')).rejects.toThrow('locked')
    expect(scope.loaded.value).toBe(false)
    expect(await scope.set({'themeConfig.primaryColor': 'red'})).toBe(false)
    expect(client.updateWorkspaceSettings).not.toHaveBeenCalled()
    expect(scope.local.value.themeConfig?.primaryColor).toBe('blue')
    expect(scope.loaded.value).toBe(true)
})

it('refreshes only the selected workspace and ignores superseded reads and responses from another scope', async () => {
    const {useSettingsScope} = await import('./useSettingsScope')
    client.getTrust.mockResolvedValue({folders: {}, files: {}})
    client.onWorkspaceSettingsChanged.mockResolvedValue(vi.fn())
    const scope = useSettingsScope()
    const read = (id: string) => ({plugins: {composition: {enabled: {[id]: true}, hidden: []}}})
    client.getWorkspaceSettings.mockResolvedValueOnce(read('first'))
    await scope.open('/notes')
    const invalidate = client.onWorkspaceSettingsChanged.mock.calls[0]![0]
    const pending = Promise.withResolvers<unknown>()
    client.getWorkspaceSettings.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(read('current'))
    invalidate()
    invalidate()
    await Promise.resolve()
    pending.resolve(read('stale'))
    await Promise.resolve()
    expect(scope.composition.value.enabled).toEqual({current: true})
    const late = Promise.withResolvers<unknown>()
    client.getWorkspaceSettings.mockReturnValueOnce(late.promise).mockResolvedValueOnce(read('second'))
    invalidate()
    await scope.open('/other')
    late.resolve(read('stale'))
    await Promise.resolve()
    expect(scope.composition.value.enabled).toEqual({second: true})
    expect(client.getWorkspaceSettings).toHaveBeenLastCalledWith('/other')
})

it('keeps workspace switch choices separate from the base and clears just the edited selection on switch or reset', async () => {
    // Nuxt's computed global must be installed before the scope module initializes its allowlist.
    const {useSettingsScope} = await import('./useSettingsScope')
    client.getSettings.mockResolvedValue({recoverSessions: 'none', deviceId: 'kept'})
    await useAppSettings().load()
    client.getTrust.mockResolvedValue({folders: {}, files: {}})
    client.onWorkspaceSettingsChanged.mockResolvedValue(vi.fn())
    const composition = {enabled: {graph: true, git: false}, hidden: ['files']}
    const local = {plugins: {enabled: {graph: false}, composition}, themeConfig: {primaryColor: 'blue'}}
    client.getWorkspaceSettings.mockResolvedValue(local)
    const scope = useSettingsScope()
    expect(await scope.set({'plugins.composition': composition})).toBe(false)
    expect(client.setSettings).not.toHaveBeenCalled()
    await scope.open('/notes')
    expect(scope.composition.value).toEqual(composition)
    expect(scope.value('plugins.enabled.graph')).toBe(true)
    expect(scope.overridden('plugins.enabled.git')).toBe(true)
    expect(scope.value('plugins.enabled.git')).toBe(false)
    expect(scope.effective.value?.plugins.enabled).toEqual({graph: false, git: false})
    await scope.set({'plugins.enabled.git': true})
    expect(client.updateWorkspaceSettings).toHaveBeenLastCalledWith('/notes', [['plugins.enabled.git', true], ['plugins.composition.enabled.git', null]])
    await scope.reset(['plugins.enabled.graph'])
    expect(client.updateWorkspaceSettings).toHaveBeenLastCalledWith('/notes', [['plugins.enabled.graph', null], ['plugins.composition.enabled.graph', null]])
    await scope.set({'plugins.composition': {...composition, hidden: ['files', 'split'], extra: true}})
    expect(client.updateWorkspaceSettings).toHaveBeenLastCalledWith('/notes', [['plugins.composition', composition]])
    await scope.set({'plugins.composition': null})
    expect(client.updateWorkspaceSettings).toHaveBeenLastCalledWith('/notes', [['plugins.composition', null]])
    expect(scope.local.value).toEqual(local)
    await scope.open(null)
    expect(scope.composition.value).toEqual({enabled: {}, hidden: []})
    expect(scope.overridden('plugins.enabled.git')).toBe(false)
})
