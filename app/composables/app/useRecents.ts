import {exists} from '@tauri-apps/plugin-fs'
import type {AppSession} from '#shared/types/app/sessions'
import {fileNameFromPath} from '#shared/utils/fs/filenames'
import {useAppSessions} from '~/composables/app/useAppSessions'
import {useAppSessionActions} from '~/composables/app/useAppSessionActions'
import useQuickToasts from '~/composables/utility/useQuickToasts'

type Problem = 'missing' | 'unavailable'

export interface RecentEntry {
    session: AppSession
    name: string
    path: string
    problem?: Problem
}

/** Home and the switcher share the same pinned order, availability and pending actions. */
export function useRecents() {
    const $sessions = useAppSessions()
    const $act = useAppSessionActions()
    const $qt = useQuickToasts()
    const {t} = useNuxtApp().$i18n
    const pending = ref(new Set<string>())
    const problems = ref(new Map<string, Problem>())

    // Don't probe the disk on every tab change or block switching to an open window on a slow volume.
    const paths = computed(() => $sessions.appSessions.value.flatMap(s => s.open ? [] : s.rootFileOrFolderAbsolutePath || []))
    watch(() => paths.value.join('\0'), () => {
        problems.value = new Map()
        const current = problems.value
        for (const path of paths.value) {
            void exists(path).then(found => {
                if (!found) current.set(path, 'missing')
            }, () => current.set(path, 'unavailable'))
        }
    }, {immediate: true})

    const entries = computed<RecentEntry[]>(() => $sessions.appSessions.value
        .filter(s => s.rootFileOrFolderAbsolutePath)
        .map(session => {
            const path = session.rootFileOrFolderAbsolutePath!
            return {session, name: fileNameFromPath(path), path, problem: session.open ? undefined : problems.value.get(path)}
        })
        .sort((a, b) => Number(!!b.session.pinned) - Number(!!a.session.pinned)))

    async function run(id: string, action: () => unknown) {
        if (pending.value.has(id)) return
        pending.value.add(id)
        try {
            await action()
        } catch (error) {
            $qt.error(t('app.home.openFailed', {name: id}), String(error))
        } finally {
            pending.value.delete(id)
        }
    }

    function open(entry: RecentEntry) {
        return run(entry.session.uuid, async () => {
            const openPath = entry.session.sessionType === 'workspace' ? $act.openWorkspaceFromPath : $act.openSinglespaceFromPath
            if (await openPath(entry.path) === 'missing') problems.value.set(entry.path, 'missing')
        })
    }

    const failed = (error: unknown) => $qt.error(t('app.home.recentFailed'), String(error))
    return {
        workspaces: computed(() => entries.value.filter(e => e.session.sessionType === 'workspace')),
        files: computed(() => entries.value.filter(e => e.session.sessionType === 'singlespace')),
        pending, run, open,
        setPinned: (e: RecentEntry, pinned: boolean) => $sessions.updateAppSession(e.session.uuid, {pinned}).catch(failed),
        remove: (e: RecentEntry) => e.session.open ? undefined : $sessions.removeAppSession(e.session.uuid).catch(failed),
    }
}
