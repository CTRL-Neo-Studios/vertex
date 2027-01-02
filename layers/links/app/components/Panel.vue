<script setup lang="ts">
import type {PanelViewProps} from "#shared/plugin/api";

const {session} = defineProps<PanelViewProps>()
const {t} = useI18n()

const rows = (uuids: string[]) => uuids.flatMap((uuid) => {
    const file = session.index.byUuid(uuid)
    return file ? [{uuid, path: file.relativePath, name: file.fileName.replace(/\.md$/i, ''), folder: file.relativePath.split('/').at(-2)}] : []
})
/** The files linking to the shown tab's file, and the ones it links to. */
const groups = computed(() => {
    const tabId = session.tabs.active()
    return tabId ? [
        {id: 'to', label: t('plugins.links.to'), empty: t('plugins.links.toEmpty'), files: rows(session.index.backlinks(tabId))},
        {id: 'from', label: t('plugins.links.from'), empty: t('plugins.links.fromEmpty'), files: rows(session.index.forelinks(tabId))},
    ] : []
})

// Only the right-clicked row's menu is built: a note can have a thousand links.
const menuFile = ref<string>()
const menuItems = computed(() => menuFile.value ? session.files.menuFor([menuFile.value]) : [])
</script>

<template>
    <div v-if="groups.some(g => g.files.length)" class="w-full flex flex-col gap-4 select-none">
        <section v-for="group in groups" :key="group.id" :aria-label="group.label" class="flex flex-col gap-1">
            <div class="flex items-center gap-1.5 px-2.5 text-xs text-muted">
                <span class="truncate">{{ group.label }}</span>
                <span class="text-dimmed tabular-nums">{{ group.files.length }}</span>
            </div>
            <UContextMenu v-if="group.files.length" :items="menuItems" size="sm">
                <!-- One column of the panel's width, so a long name is cut instead of widening it. -->
                <div class="grid grid-cols-1">
                    <UTooltip v-for="file in group.files" :key="file.uuid" :text="file.path" :delay-duration="300">
                        <UButton
                            variant="ghost" color="neutral" size="sm"
                            class="min-w-0"
                            @click="session.tabs.open(file.uuid)"
                            @contextmenu="menuFile = file.uuid"
                        >
                            <span class="min-w-0 truncate">{{ file.name }}</span>
                            <!-- Gives way before the name does. -->
                            <span v-if="file.folder" class="min-w-0 shrink-999 truncate font-normal text-dimmed">{{ file.folder }}</span>
                        </UButton>
                    </UTooltip>
                </div>
            </UContextMenu>
            <p v-else class="px-2.5 text-xs text-dimmed">{{ group.empty }}</p>
        </section>
    </div>
    <UEmpty v-else class="h-full" variant="naked" size="sm" icon="i-lucide-link-2" :title="t('plugins.links.empty')"/>
</template>
