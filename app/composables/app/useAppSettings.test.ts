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

it('keeps the loaded values after a failed migration or edit and accepts the next save', async () => {
    client.getSettings.mockResolvedValueOnce({deviceId: 'original', openLastOpenedWindows: true})
    client.setSettings.mockRejectedValueOnce(new Error('migration denied')).mockRejectedValueOnce(new Error('edit denied')).mockResolvedValueOnce(undefined)
    const settings = useAppSettings()
    await settings.load()
    expect(await settings.save({recoverSessions: 'none'})).toBe(false)
    expect(settings.config.value).toMatchObject({deviceId: 'original', recoverSessions: 'workspaces'})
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
