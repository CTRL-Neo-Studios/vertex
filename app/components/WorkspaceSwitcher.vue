<script setup lang="ts">
import type {DropdownMenuItem} from "@nuxt/ui";
import {fileNameFromPath} from "#shared/utils/fs/filenames";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useAppSessionActions} from "~/composables/app/useAppSessionActions";
import {useRecents, type RecentEntry} from "~/composables/app/useRecents";
import WorkspaceBadge from "~/components/WorkspaceBadge.vue";

/**
 * The title bar's workspace switcher (JetBrains style): New Workspace…, Open…, the open workspaces (this one ticked),
 * then the recent ones. A workspace window shows its own badge and name; a singlespace window only an icon.
 */
const {t} = useI18n()
const {currentAppSession} = useAppSessions()
const $act = useAppSessionActions()
const {pending, workspaces, run, open, remove} = useRecents()

const root = computed(() => currentAppSession.value?.rootFileOrFolderAbsolutePath ?? '')
const isWorkspace = computed(() => currentAppSession.value?.sessionType === 'workspace' && !!root.value)

const description = (entry: RecentEntry) => entry.problem ? `${t(`app.home.${entry.problem}`)} · ${entry.path}` : entry.path
const entryItem = (entry: RecentEntry): DropdownMenuItem => ({
    label: entry.session.open && entry.session.uuid !== currentAppSession.value?.uuid
        ? t('app.home.switchTo', {name: entry.name}) : entry.name,
    description: description(entry),
    slot: 'workspace' as const,
    entry,
    disabled: entry.session.uuid === currentAppSession.value?.uuid,
    onSelect: () => void open(entry),
})

const group = (label: string, list: RecentEntry[]): DropdownMenuItem[][] =>
    list.length ? [[{type: 'label', label}, ...list.map(entryItem)]] : []

const items = computed<DropdownMenuItem[][]>(() => [
    [
        {label: t('app.workspaces.new'), icon: 'i-lucide-folder-plus', onSelect: () => void run(t('app.workspaces.new'), $act.newWorkspaceAction)},
        {label: t('app.home.openFolder'), icon: 'i-lucide-folder-open', onSelect: () => void run(t('app.home.openFolder'), $act.openWorkspaceAction)},
    ],
    ...group(t('app.workspaces.openList'), workspaces.value.filter(e => e.session.open)),
    ...group(t('app.workspaces.recent'), workspaces.value.filter(e => !e.session.open)),
])
const entryOf = (item: DropdownMenuItem) => item.entry as RecentEntry
</script>

<template>
    <UDropdownMenu
        :items
        size="sm"
        :content="{ align: 'start' }"
        :ui="{ content: 'w-80 max-w-[90vw] max-h-[70vh]', itemDescription: 'truncate', itemLabel: 'truncate' }"
    >
        <UButton
            v-if="isWorkspace"
            data-part="workspace-switcher"
            :aria-busy="pending.size > 0"
            color="neutral"
            variant="ghost"
            size="sm"
            :trailing-icon="pending.size ? 'i-lucide-hourglass' : 'i-lucide-chevron-down'"
            class="min-w-0"
            :title="root"
            :aria-label="`${t('app.workspaces.switch')}: ${fileNameFromPath(root)}`"
        >
            <WorkspaceBadge :path="root"/>
            <span data-workspace-name class="truncate font-medium">{{ fileNameFromPath(root) }}</span>
        </UButton>
        <UButton
            v-else data-part="workspace-switcher" :aria-busy="pending.size > 0"
            :icon="pending.size ? 'i-lucide-hourglass' : 'i-lucide-folders'" color="neutral" variant="ghost" size="sm"
            :title="$t('app.workspaces.switch')" :aria-label="$t('app.workspaces.switch')"
        />

        <template #workspace-leading="{ item }">
            <WorkspaceBadge :path="entryOf(item).path" size="md"/>
        </template>
        <template #workspace-description="{ item }">
            <span :title="entryOf(item).path">{{ description(entryOf(item)) }}</span>
        </template>
        <template #workspace-trailing="{ item }">
            <template v-if="entryOf(item).session.uuid === currentAppSession?.uuid">
                <span class="sr-only">{{ t('app.home.inWindow') }}</span>
                <UIcon name="i-lucide-check" class="size-4 shrink-0 self-center text-primary"/>
            </template>
            <template v-else-if="!entryOf(item).session.open">
                <UIcon v-if="entryOf(item).session.pinned" name="i-lucide-pin" class="size-3.5 shrink-0 self-center text-muted group-hover:hidden"/>
                <UButton
                    icon="i-lucide-x"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    class="self-center opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100"
                    :aria-label="`${t('app.home.removeRecent')}: ${entryOf(item).name}`"
                    @pointerdown.stop
                    @pointerup.stop
                    @click.stop.prevent="remove(entryOf(item))"
                />
            </template>
        </template>
    </UDropdownMenu>
</template>
