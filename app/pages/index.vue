<script setup lang="ts">
import type {AppSession} from '#shared/types/app/sessions'
import {useAppSessionActions} from '~/composables/app/useAppSessionActions'
import {useAppSessions} from '~/composables/app/useAppSessions'
import {useAppSettings} from '~/composables/app/useAppSettings'
import {useRecents, type RecentEntry} from '~/composables/app/useRecents'
import {useScrollFade} from '~/composables/utility/useScrollFade'
import {homeActions} from '~/utils/contributions'
import WorkspaceBadge from '~/components/WorkspaceBadge.vue'

const {t} = useI18n()
const $act = useAppSessionActions()
const $sessions = useAppSessions()
const $settings = useAppSettings()
const {workspaces, files, pending, run, open, setPinned, remove} = useRecents()
const {sessionsError} = $sessions
const restoring = ref(false)
const missing = ref<AppSession[]>([])
const failed = ref<string[]>([])
const missingAtLaunch = computed(() => [...workspaces.value, ...files.value].filter(entry =>
    entry.problem === 'missing' && missing.value.some(s => s.uuid === entry.session.uuid)))

async function restore() {
    if (restoring.value) return
    restoring.value = true
    try {
        if (sessionsError.value) await $sessions.load()
        if (!$settings.isLoaded.value || !$settings.config.value) return
        const result = await $sessions.recoverSavedAppSessions($settings.config.value.recoverSessions)
        missing.value = result.missing
        failed.value = result.failed
    } catch (error) {
        if (!sessionsError.value) failed.value = [String(error)]
    } finally {
        restoring.value = false
    }
}

onMounted(() => {
    if (!sessionsError.value) void restore()
})

const start = useTemplateRef<HTMLElement>('start'), recents = useTemplateRef<HTMLElement>('recents')
const startFade = useScrollFade(start), recentsFade = useScrollFade(recents)

const actions = computed(() => [
    {id: 'newFile', label: t('app.home.newFile'), icon: 'i-lucide-file-plus', run: $act.createNewFileForSinglespace},
    {id: 'newWorkspace', label: t('app.home.newWorkspace'), icon: 'i-lucide-folder-plus', run: $act.newWorkspaceAction},
    ...[...homeActions.items.values()].map(action => ({
        id: action.id, label: t(action.label), icon: action.icon, run: () => action.run({openWorkspace: $act.openWorkspaceFromPath}),
    })),
    {id: 'openFile', label: t('app.home.openFile'), icon: 'i-lucide-file', run: $act.openSinglespaceAction},
    {id: 'openFolder', label: t('app.home.openFolder'), icon: 'i-lucide-folder-open', run: $act.openWorkspaceAction},
])
const sections = computed(() => [
    {title: t('app.workspaces.openList'), entries: workspaces.value.filter(e => e.session.open)},
    {title: t('app.home.openFiles'), entries: files.value.filter(e => e.session.open)},
    {title: t('app.home.recentWorkspaces'), entries: workspaces.value.filter(e => !e.session.open)},
    {title: t('app.home.recentFiles'), entries: files.value.filter(e => !e.session.open)},
].filter(section => section.entries.length))

function label(entry: RecentEntry) {
    if (pending.value.has(entry.session.uuid)) return t('app.home.opening', {name: entry.name})
    if (entry.session.open) return t('app.home.switchTo', {name: entry.name})
    return entry.name
}
</script>

<template>
    <main data-part="home" class="grid h-screen grid-cols-2 bg-(--vertex-ground) select-none" data-tauri-drag-region>
        <div ref="start" :class="['flex overflow-auto px-4 py-10', startFade]" data-tauri-drag-region>
            <div class="m-auto grid min-w-0 gap-2" data-tauri-drag-region>
                <img src="/icon.png" alt="" class="size-20 justify-self-center"/>
                <h1 class="mb-4 text-center text-3xl font-semibold">Vertex</h1>
                <UButton
                    v-for="action in actions" :key="action.id" :data-home-action="action.id"
                    color="neutral" variant="ghost" :label="action.label" :icon="action.icon" class="cursor-pointer"
                    :loading="pending.has(action.label)"
                    @click="run(action.label, action.run)"
                />
            </div>
        </div>
        <!-- As in a workspace: what you open is a sheet on the ground. -->
        <div data-part="home-recents" class="m-(--vertex-inset) ms-0 mt-[var(--window-top,var(--vertex-inset))] flex min-h-0 flex-col rounded-(--vertex-sheet-radius) bg-default shadow-(--vertex-elevation)" data-tauri-drag-region>
            <div ref="recents" :class="['flex min-h-0 flex-1 flex-col overflow-auto px-3 py-4', recentsFade]" data-flow data-tauri-drag-region>
                <UAlert
                    v-if="sessionsError" role="alert" color="error" variant="soft"
                    :title="t('app.home.recentsFailed')" :description="sessionsError"
                    :actions="[{label: t('app.home.retry'), onClick: restore}]"
                />
                <UAlert
                    v-if="failed.length" role="alert" color="error" variant="soft"
                    :title="t('app.home.restoreFailed')" :description="failed.join('\n')"
                    :close="{onClick: () => { failed = [] }}" :ui="{description: 'whitespace-pre-line wrap-anywhere'}"
                />
                <UAlert
                    v-if="missingAtLaunch.length" color="warning" variant="soft" icon="i-lucide-folder-x"
                    :title="t('app.home.recoveryMissing', {count: missingAtLaunch.length})"
                    :description="missingAtLaunch.map(e => e.path).join('\n')"
                    :actions="[{label: t('app.home.removeRecent'), color: 'warning', variant: 'soft', onClick: () => missingAtLaunch.forEach(remove)}]"
                    :close="{onClick: () => { missing = [] }}" :ui="{description: 'whitespace-pre-line wrap-anywhere'}"
                />
                <div v-if="restoring" role="status" class="p-2 text-sm text-muted">{{ t('app.home.loading') }}</div>
                <p v-else-if="!sessionsError && !sections.length" data-part="empty-recents" class="m-auto text-center text-sm text-muted">{{ t('app.home.noRecents') }}</p>
                <section v-for="section in sections" :key="section.title" class="mb-4">
                    <h2 class="px-2 py-1 text-xs font-medium text-muted" data-tauri-drag-region>{{ section.title }}</h2>
                    <div v-for="entry in section.entries" :key="entry.session.uuid" class="group flex items-center rounded-md pr-1 hover:bg-elevated/60 focus-within:bg-elevated/60">
                        <button
                            type="button" data-part="recent" :title="entry.path" :data-open="entry.session.open" :data-problem="entry.problem"
                            class="flex min-w-0 grow cursor-pointer items-center gap-3 rounded-md p-2 text-left focus-visible:outline-2 focus-visible:outline-primary"
                            :aria-disabled="pending.has(entry.session.uuid)" :aria-busy="pending.has(entry.session.uuid)" @click="open(entry)"
                        >
                            <WorkspaceBadge v-if="entry.session.sessionType === 'workspace'" :path="entry.path" size="md"/>
                            <UIcon v-else name="i-lucide-file-text" class="mx-1 size-5 shrink-0 text-muted"/>
                            <span class="min-w-0">
                                <span class="block truncate text-sm font-medium">{{ label(entry) }}</span>
                                <span class="block truncate text-xs text-muted">
                                    <span v-if="entry.problem" class="text-warning">{{ t(`app.home.${entry.problem}`) }} · </span>{{ entry.path }}
                                </span>
                            </span>
                        </button>
                        <UTooltip :text="entry.session.pinned ? t('app.home.unpin') : t('app.home.pin')">
                            <UToggle
                                :model-value="entry.session.pinned" icon="i-lucide-pin" size="xs" active-variant="ghost"
                                :class="entry.session.pinned ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'"
                                :aria-label="`${entry.session.pinned ? t('app.home.unpin') : t('app.home.pin')}: ${entry.name}`"
                                @click="setPinned(entry, !entry.session.pinned)"
                            />
                        </UTooltip>
                        <UTooltip v-if="!entry.session.open" :text="t('app.home.removeRecent')">
                            <UButton
                                icon="i-lucide-x" size="xs" color="neutral" variant="ghost" :disabled="pending.has(entry.session.uuid)"
                                :class="entry.problem ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'"
                                :aria-label="`${t('app.home.removeRecent')}: ${entry.name}`" @click="remove(entry)"
                            />
                        </UTooltip>
                    </div>
                </section>
            </div>
        </div>
    </main>
</template>
