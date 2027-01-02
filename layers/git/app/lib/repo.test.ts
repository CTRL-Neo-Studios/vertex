import {it, expect, onTestFinished, vi} from 'vitest'
import {effectScope, onScopeDispose, reactive, ref, shallowRef, watch} from 'vue'
import {useDebounceFn} from '@vueuse/core'
import type {SessionContext} from '#shared/plugin/api'
import {gitClient, GitError} from './client'

vi.mock('./signIn', () => ({useGitSignIn: () => vi.fn()}))

it('leaves a non-repository alone while writing, then refreshes after an external git init', async () => {
    const scope = effectScope(), toast = vi.fn()
    vi.useFakeTimers()
    onTestFinished(() => {
        scope.stop()
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })
    const globals = {
        reactive, ref, shallowRef, watch, onScopeDispose, useDebounceFn,
        onBeforeUnmount: onScopeDispose, onMounted: (run: () => void) => run(),
        useWindowFocus: () => ref(true), useToast: () => ({add: toast}), useI18n: () => ({t: String}),
    }
    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
    // The module creates its reactive repository set on import, after Nuxt's globals are available.
    const {useGitRepo, watchGitPresence} = await import('./repo')
    const root = 'C:/Notes'
    const listeners = new Set<Parameters<SessionContext['index']['on']>[0]>()
    const session = {session: {rootPath: root}, index: {on(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
    }}} as SessionContext
    const change = async (path: string) => {
        for (const listener of listeners) listener({type: 'changed', paths: [path]})
        await vi.advanceTimersByTimeAsync(600)
    }
    const status = vi.spyOn(gitClient, 'status').mockRejectedValue(GitError.notRepo)
    const git = scope.run(() => {
        watchGitPresence(session)
        return useGitRepo(session)
    })!
    await vi.advanceTimersByTimeAsync(0)
    expect(git.problem.value).toBe(GitError.notRepo)
    status.mockClear()
    await change('C:\\Notes\\Draft.md')
    await change('C:\\Notes\\Draft.md')
    expect(status).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    status.mockResolvedValue({top: root, prefix: '', branch: 'main', head: null, upstream: null, ahead: 0, behind: 0, merging: false, rebasing: false, files: []})
    await change('C:\\Notes\\.git\\HEAD')
    expect(git.status.value?.branch).toBe('main')
    status.mockRejectedValue(GitError.notRepo)
    await change('C:\\Notes\\.git')
    expect(git.problem.value).toBe(GitError.notRepo)
    expect(toast).not.toHaveBeenCalled()
})
