import {afterEach, expect, it, vi} from 'vitest'
import {ref} from 'vue'
import {useThemeRecovery} from './useThemeRecovery'

const {listen, invoke} = vi.hoisted(() => ({listen: vi.fn(), invoke: vi.fn()}))
vi.mock('@tauri-apps/api/event', () => ({listen}))
vi.mock('~/utils/vertexInvoke', () => ({vertexInvoke: invoke}))

afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
})

it('ignores a forged restore and a stale startup reply after another window enters recovery', async () => {
    const active = ref(true)
    vi.stubGlobal('useState', () => active)
    const initial = Promise.withResolvers<boolean>()
    const started = Promise.withResolvers<undefined>()
    invoke.mockImplementationOnce(() => {
        started.resolve(undefined)
        return initial.promise
    }).mockResolvedValue(true)
    const recovery = useThemeRecovery()
    const loading = recovery.initialize()
    await started.promise
    const notify = listen.mock.calls[0]![1]
    await notify({payload: false})
    initial.resolve(false)
    await loading
    expect(recovery.active.value).toBe(true)

    invoke.mockResolvedValue(false)
    await notify({payload: true})
    expect(recovery.active.value).toBe(false)
})
