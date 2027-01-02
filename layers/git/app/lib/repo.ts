import type {SessionContext} from "#shared/plugin/api";
import type {GitFile, GitStatus} from "../../shared/types";
import {useGitSignIn} from "./signIn";
import {GitError, gitClient} from "./client";

type GitErrorKey = keyof typeof GitError
/** Why there's no status to show: no git, or the workspace isn't in a repository. */
export type GitProblem = typeof GitError.missing | typeof GitError.notRepo
/** The setup wizard's steps (`GitSetup`), in order. */
export type GitSetupStep = 'create' | 'identity' | 'remote' | 'push'
/** Setup steps a failure can send the user back to: the name and email, or a remote. */
export type GitSetupFix = Extract<GitSetupStep, 'identity' | 'remote'>

/** The `GitError` key of an error (its toast strings are `plugins.git.errors.<key>`), `undefined` for git's own messages. */
export const errorKey = (error: string) => (Object.keys(GitError) as GitErrorKey[]).find(k => GitError[k] === error)

/** What a new repository leaves out: system clutter, Vertex's trash and its temp files. */
const IGNORED = ['.DS_Store', 'Thumbs.db', 'desktop.ini', '.vertex/trash/', '.vertex/**/*.tmp']
/** Chats stored in the workspace: encrypted files git can't merge, so two devices changing one chat conflict. */
const CHATS = '.vertex/chats/'

/** Workspace roots known to be in a repository (with git to read it), for views that only make sense there. */
const repoRoots = reactive(new Set<string>())
export const isGitRepo = (root: string | undefined) => !!root && repoRoots.has(root)
/** Workspace roots whose auto-sync stopped after the remote refused to sign in; an operation that works resumes it. */
export const autoSyncPaused = reactive(new Set<string>())

/**
 * Keeps `isGitRepo` current for a workspace window: checked when it opens, and again when its `.git` folder comes or
 * goes (a known repository's everyday writes there don't count). The Git view's own status keeps it current too. Runs
 * in the git plugin's `onSession` callback; it stops with the session.
 */
export function watchGitPresence(session: SessionContext) {
    const root = session.session.rootPath
    if (!root) return
    const check = () => gitClient.status(root).then(() => void repoRoots.add(root), () => void repoRoots.delete(root))
    void check()
    const recheck = useDebounceFn(check, 500)
    const gitDir = `${root.replaceAll('\\', '/')}/.git`
    onScopeDispose(session.index.on(event => {
        if (event.type !== 'changed') return
        if (event.paths.some(path => {
            const p = path.replaceAll('\\', '/')
            return p === gitDir || (!repoRoots.has(root) && p.startsWith(`${gitDir}/`))
        })) void recheck()
    }))
}

/**
 * A workspace's repository for the views that show it: its status, kept fresh from the watcher (the working copy and
 * `.git/` both), window focus and every operation; the operations, one at a time from here, each failure explained
 * in a toast with the next step.
 */
export function useGitRepo(session: SessionContext, options: { setup?: (step: GitSetupFix) => void } = {}) {
    const {t} = useI18n()
    const toast = useToast()
    const root = session.session.rootPath
    const status = shallowRef<GitStatus>()
    const problem = ref<GitProblem>()
    /** What's running (translated), `undefined` when idle. */
    const busy = ref<string>()

    let loading: Promise<void> | undefined
    let stale = false
    /** Re-reads the status; a call while one runs makes it read once more after. */
    function refresh(): Promise<void> {
        if (!root) return Promise.resolve()
        if (loading) {
            stale = true
            return loading
        }
        loading = (async () => {
            do {
                stale = false
                try {
                    status.value = await gitClient.status(root)
                    problem.value = undefined
                    repoRoots.add(root)
                } catch (e) {
                    const error = String(e)
                    if (error === GitError.missing || error === GitError.notRepo) {
                        problem.value = error
                        status.value = undefined
                        repoRoots.delete(root)
                    } else console.error('[git] status', error)
                }
            } while (stale)
        })().finally(() => {
            loading = undefined
        })
        return loading
    }

    // A burst of events (a commit writes dozens of objects) is one refresh.
    const refreshSoon = useDebounceFn(refresh, 250)
    onBeforeUnmount(session.index.on(event => {
        if (event.type === 'changed' && !problem.value) void refreshSoon()
    }))
    // Outside a repository only presence, focus and explicit commands matter, not every note save.
    watch(() => isGitRepo(root), present => {
        if (present && problem.value) void refresh()
    })
    // A commit made in a terminal, or a repository outside the watched folder.
    const focused = useWindowFocus()
    watch(focused, now => now && void refresh())
    onMounted(refresh)

    function explain(error: string) {
        const key = errorKey(error)
        const action = (label: string, onClick: () => void) => [{label, color: 'neutral' as const, variant: 'outline' as const, onClick}]
        const {setup} = options
        const actions = key === 'rejected' ? action(t('plugins.git.pullAction'), () => void pull())
            : key === 'conflict' && status.value?.merging ? action(t(status.value.rebasing ? 'plugins.git.rebasing.abort' : 'plugins.git.merging.abort'), () => void mergeAbort())
                : key === 'identity' && setup ? action(t('plugins.git.setup.identityAction'), () => setup('identity'))
                    : key === 'noRemote' && setup ? action(t('plugins.git.setup.remoteAction'), () => setup('remote'))
                        : undefined
        toast.add({
            title: key ? t(`plugins.git.errors.${key}.title`) : t('plugins.git.errors.failed'),
            description: key ? t(`plugins.git.errors.${key}.description`) : error,
            color: 'error',
            icon: 'i-lucide-circle-alert',
            actions,
        })
    }

    const askToken = useGitSignIn()
    const signIn = async (root: string) => askToken((await gitClient.remotes(root).catch(() => [])).map(r => r.url))

    /**
     * Runs `op` as `label`, then refreshes; false (after explaining why, from the fresh status) when it failed. A remote
     * that refuses to sign in asks for a token, and `op` runs again once one is saved.
     */
    async function run(label: string, op: (root: string) => Promise<unknown>): Promise<boolean> {
        if (!root) return false
        busy.value = label
        let error: string | undefined
        do {
            try {
                await op(root)
                error = undefined
            } catch (e) {
                error = String(e)
            }
        } while (error === GitError.auth && await signIn(root))
        busy.value = undefined
        if (!error) autoSyncPaused.delete(root)
        await refresh()
        if (error) explain(error)
        return !error
    }

    /** A file's paths for git commands: a staged rename's old path goes with it. */
    const pathsOf = (files: readonly GitFile[]) => files.flatMap(f => (f.origPath ? [f.path, f.origPath] : [f.path]))

    const stage = (files: readonly GitFile[]) => run(t('plugins.git.working'), r => gitClient.stage(r, pathsOf(files)))
    const unstage = (files: readonly GitFile[]) => run(t('plugins.git.working'), r => gitClient.unstage(r, pathsOf(files)))
    const discard = (files: readonly GitFile[]) => run(t('plugins.git.working'), r => gitClient.discard(r, pathsOf(files)))
    const fetch = () => run(t('plugins.git.fetching'), gitClient.fetch)
    const pull = () => run(t('plugins.git.pulling'), gitClient.pull)
    const push = () => run(t('plugins.git.pushing'), gitClient.push)
    const mergeAbort = () => run(t('plugins.git.working'), gitClient.mergeAbort)
    const switchBranch = (name: string, create: boolean) => run(t('plugins.git.switching'), r => gitClient.switch(r, name, create))
    /** Makes the workspace a repository with a `.gitignore`; `syncChats` keeps workspace-stored chats in it. */
    const init = (syncChats: boolean) => run(t('plugins.git.creating'), r => gitClient.init(r, syncChats ? IGNORED : [...IGNORED, CHATS]))
    /** Commits what's staged, or every change when nothing is; an empty message is "Update N file(s)". */
    const commit = (message: string) => {
        const all = !status.value?.files.some(isStaged)
        const count = status.value?.files.filter(f => all || isStaged(f)).length ?? 0
        return run(t('plugins.git.committing'), r => gitClient.commit(r, message || t('plugins.git.syncMessage', {count}), all))
    }
    /** The name and email this repository's commits get. */
    const setIdentity = (name: string, email: string) => run(t('plugins.git.working'), r => gitClient.identitySet(r, name, email))
    /** Points `origin` at `url` (adding it when there's none). */
    const connect = (url: string) => run(t('plugins.git.working'), r => gitClient.remoteSet(r, 'origin', url))
    /** Takes one side of conflicted files: `remote` (the side being brought in) or this device's. */
    const resolve = (files: readonly GitFile[], remote: boolean) => run(t('plugins.git.working'), r => gitClient.resolve(r, files.map(f => f.path), remote))
    /** Commits the merge, or continues the rebase, once every conflict is resolved. */
    const finishMerge = () => run(t('plugins.git.committing'), gitClient.mergeContinue)

    /** Commit every change (with `message`, or a default), pull, push: the one button for keeping devices in step. */
    async function sync(message: string) {
        await refresh()
        const current = status.value
        if (!current) return false
        if (current.merging) {
            explain(GitError.conflict)
            return false
        }
        const count = current.files.length
        if (count && !await run(t('plugins.git.committing'), r => gitClient.commit(r, message || t('plugins.git.syncMessage', {count}), true))) return false
        // A branch that tracks nothing yet has nothing to pull; its first push sets the upstream.
        if (current.upstream && !await pull()) return false
        return push()
    }

    return {status, problem, busy, refresh, init, stage, unstage, discard, commit, setIdentity, connect, resolve, finishMerge, fetch, pull, push, sync, mergeAbort, switchBranch}
}

/** Whether a file has changes staged for the next commit. */
export const isStaged = (f: GitFile) => f.index !== '.' && f.index !== '?' && !f.conflicted
/** Whether a file has changes not staged yet (new files included; conflicts have their own list). */
export const isUnstaged = (f: GitFile) => f.worktree !== '.' && !f.conflicted

