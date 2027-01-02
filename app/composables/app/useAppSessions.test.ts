import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {computed, effectScope, nextTick, ref, unref, watch} from 'vue'
import {useAppSessions} from './useAppSessions'
import {useAppSessionActions} from './useAppSessionActions'
import {useRecents} from './useRecents'

const io = vi.hoisted(() => ({listSessions: vi.fn(), exists: vi.fn(), openAppWindow: vi.fn(), add: vi.fn()}))
vi.mock('~/utils/stateClient', () => ({stateClient: io}))
vi.mock('@tauri-apps/plugin-fs', () => ({exists: io.exists}))
vi.mock('./useAppSessionNavigator', () => ({useAppSessionNavigator: () => ({})}))
vi.mock('./useAppWebviewWindows', () => ({useAppWebviewWindows: () => ({isCurrentAppWindowMain: () => true, openAppWindow: io.openAppWindow})}))

beforeEach(() => {
    const state = new Map<string, unknown>()
    vi.stubGlobal('useState', (key: string, init: () => unknown) => {
        if (!state.has(key)) state.set(key, ref(init()))
        return state.get(key)
    })
    vi.stubGlobal('useNuxtApp', () => ({$i18n: {t: (key: string) => key}}))
    vi.stubGlobal('useToast', () => ({add: io.add}))
    for (const [key, value] of Object.entries({computed, ref, unref, watch})) vi.stubGlobal(key, value)
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
})

const workspace = (uuid: string, lastOpened = 0) => ({uuid, rootFileOrFolderAbsolutePath: `/${uuid}`, sessionType: 'workspace', reopen: true, lastOpened})

it('keeps inaccessible and absent paths separate, restoring later windows oldest first despite a native failure', async () => {
    const sessions = useAppSessions()
    io.listSessions.mockResolvedValue([
        workspace('new', 6), {...workspace('file', 5), sessionType: 'singlespace'}, {...workspace('active', 4), open: true},
        workspace('missing', 3), workspace('offline', 2), workspace('rejected', 1), workspace('old'),
    ])
    io.exists.mockImplementation(async path => {
        if (path === '/offline') throw new Error('no access')
        return path !== '/missing'
    })
    io.openAppWindow.mockImplementation(async request => {
        if (request.uuid === 'rejected') throw new Error('cannot create window')
    })
    await sessions.load()
    const {missing, failed} = await sessions.recoverSavedAppSessions('workspaces')
    expect(missing.map(s => s.uuid)).toEqual(['missing'])
    expect(failed).toEqual([expect.stringContaining('/rejected'), expect.stringContaining('/offline')])
    expect(io.openAppWindow.mock.calls.map(([request]) => request.uuid)).toEqual(['old', 'rejected', 'new'])
})

it('offers retry after a failed read and switches to the existing window even when its folder is offline', async () => {
    const sessions = useAppSessions()
    io.listSessions.mockRejectedValueOnce(new Error('locked')).mockResolvedValueOnce([{...workspace('open'), open: true}])
    io.exists.mockRejectedValue(new Error('volume offline'))
    await useAppSessionActions().openWorkspaceFromPath('/open')
    expect(sessions.sessionsError.value).toContain('locked')
    expect(io.openAppWindow).not.toHaveBeenCalled()
    await io.add.mock.calls[0]![0].actions[0].onClick()
    expect(io.openAppWindow).toHaveBeenCalledWith(expect.objectContaining({uuid: 'open'}))
    expect(sessions.sessionsError.value).toBe('')
    expect(io.exists).not.toHaveBeenCalled()
})

it('does not let a slow previous path check mark a newly accessible workspace missing', async () => {
    const sessions = useAppSessions()
    const first = Promise.withResolvers<boolean>()
    io.exists.mockReturnValueOnce(first.promise).mockResolvedValue(true)
    io.listSessions.mockResolvedValueOnce([workspace('work')]).mockResolvedValueOnce([workspace('work'), workspace('other')])
    await sessions.load()
    const scope = effectScope()
    try {
        const recents = scope.run(useRecents)!
        await sessions.load()
        await nextTick()
        first.resolve(false)
        await first.promise
        expect(recents.workspaces.value.map(e => [e.path, e.problem])).toEqual([['/work', undefined], ['/other', undefined]])
    } finally {
        scope.stop()
    }
})
