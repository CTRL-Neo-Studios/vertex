<script setup lang="ts">
import {fileUrl} from "~/utils/fileUrl"
import {readTextFile, writeTextFile} from "@tauri-apps/plugin-fs"
import {pickToSave} from "~/utils/dialogs"
import type {ViewerMountProps, ViewerProps} from "#shared/plugin/api";
import type {SessionMode} from "#shared/constants/app";
import {fileNameFromPath, freeName, getFileExtensionFromPath} from "#shared/utils/fs/filenames";
import {useActiveSessions} from "~/composables/active/useActiveSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useTabEntrance} from "~/composables/active/useTabEntrance";
import {useActiveEditorContent} from "~/composables/active/editor/useActiveEditorContent";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useActiveWorkspaceTools} from "~/composables/active/useActiveWorkspaceTools";
import {useAppNavigator} from "~/composables/app/useAppNavigator";
import {useAppWebviewWindows} from "~/composables/app/useAppWebviewWindows";
import useQuickToasts from "~/composables/utility/useQuickToasts";
import {SHOWN_VIEWER, viewerFor} from "~/utils/viewers";
import {contributionPlugin, pluginSession} from "~/utils/plugins/runtime";
import {SESSION_SAVES} from "~/utils/sessionSaves";

/**
 * The editor for one open file, in either session mode. The viewer is the registered one for its extension
 * (`viewerFor`), drawn with `ViewerProps`; loading, autosave, rename and external-change handling live here once.
 */
const $route = useRoute()
const sessionId = computed(() => $route.params.sessionId as string)
// Keyed by tab. A delayed save still belongs to this file after the route changes.
const tabId = $route.params.tabId as string
const saves = inject(SESSION_SAVES)!
const session = useActiveSessions().getSession(sessionId)
const mode: SessionMode = session?.workspaceSession ? 'workspace' : 'singlespace'

const $navi = useAppNavigator()
const $win = useAppWebviewWindows()
const $qt = useQuickToasts()
const {t} = useI18n()
const $index = useActiveWorkspaceIndex(session)
const $tools = useActiveWorkspaceTools(session)
const {closeTab, activeTabUuid, getActiveTab, isTabOpened, setTabSavedState, tabs} = useActiveTabs(session)
const {content} = useActiveEditorContent(session, getActiveTab(tabId))

const file = computed(() => $index.getFileByUuid(tabId))
const fullFilePath = computed(() => file.value?.fullPath)
const displayPath = computed(() => (mode === 'workspace' ? file.value?.relativePath : file.value?.fullPath) ?? '')
const fileExt = computed(() => getFileExtensionFromPath(fullFilePath.value ?? ''))
const viewer = computed(() => viewerFor(fileExt.value, mode))

const isContentSaved = computed(() => getActiveTab(tabId)?.changesSaved ?? true)
const isContentLoaded = ref(false)
const renaming = ref(false)
const fileName = ref(fileNameFromPath(fullFilePath.value ?? '', true))
const INVALID_CHARS = /[\\/:*?"<>|]/

// A viewer without a buffer hook may still hold edits it hasn't emitted.
const composing = ref(false)
let disposed = false
const copying = ref(false)
const failure = computed(() => saves.failures.get(tabId))
const busy = () => composing.value || copying.value || renaming.value || (!!fullFilePath.value && fileName.value !== fileNameFromPath(fullFilePath.value, true))
const blocksFlush = (reason: 'reload' | 'close') => busy() || !!(reason === 'reload' && viewer.value && contributionPlugin(viewer.value) && !saves.buffers.has(tabId))
saves.blockers.add(blocksFlush)
// Status items draw once the session is handed to plugins (`pluginSession()`), so they always get it.
provide(SHOWN_VIEWER, {viewer, status: computed(() => {
    const session = pluginSession()
    return session && {text: content.value, filePath: displayPath.value, fileId: tabId, session}
})})

const setText = (value: string) => { content.value = value }
const viewerProps = computed((): ViewerProps | ViewerMountProps => {
    const props: ViewerProps = {
        sessionId: sessionId.value,
        // Drawn only once it's set (the template waits).
        session: pluginSession()!,
        fileId: tabId,
        filePath: displayPath.value,
        fileName: fileName.value,
        'onUpdate:fileName': value => { fileName.value = value },
        contentSaved: isContentSaved.value,
        'onUpdate:contentSaved': value => {
            if (!value || !saves.dirty(tabId)) setTabSavedState(tabId, value)
        },
        renaming: renaming.value,
        disabled: !isContentLoaded.value,
        assetUrl: fileUrl(fullFilePath.value ?? ''),
        onRename,
    }
    if (!viewer.value?.loadsText) return props
    return viewer.value.mount ? {...props, modelValue: content.value, setText} : {...props, modelValue: content.value, 'onUpdate:modelValue': setText}
})

async function goToTab(uuid?: string | null) {
    const tab = uuid ? getActiveTab(uuid) : undefined
    await (mode === 'workspace' ? $navi.toWorkspaceTab(sessionId, tab) : tab ? $navi.toSinglespaceTab(sessionId, tab) : $navi.toSinglespaceEmptyTab(sessionId))
}

const writeText = (text: string) => $tools.saveContent(tabId, text)

// Once blocked, keep the draft current without repeating a failed write on every pause.
const saveSoon = useDebounceFn(() => !disposed && !failure.value && saves.trySave(tabId), 500, {maxWait: 1000})
let revision = 0
// Register each change immediately. Only the disk write waits for debounce.
watch(content, text => {
    if (!isContentLoaded.value || !saves.tabs.has(tabId)) return
    revision++
    saves.edit(tabId, text, writeText)
    if (!failure.value) void saveSoon()
}, {flush: 'sync'})

const shownIn = useTemplateRef<HTMLElement>('shownIn')
const enter = useTabEntrance(session)
onMounted(async () => {
    if (!isTabOpened(tabId)) return goToTab()
    // Reopening a tab with a failed or outstanding write must not replace its buffer with the older disk copy.
    if (viewer.value?.loadsText && fullFilePath.value && !saves.dirty(tabId)) {
        const path = fullFilePath.value
        const text = await readTextFile(path).catch(async error => {
            // Renamed as it opens: on disk first, here a moment later.
            await until(fullFilePath).not.toBe(path, {timeout: 2000})
            if (!fullFilePath.value || fullFilePath.value === path) throw error
            return readTextFile(fullFilePath.value)
        })
        if (disposed) return
        if (!saves.dirty(tabId)) content.value = text
    }
    if (saves.dirty(tabId)) setTabSavedState(tabId, false)
    if (viewer.value?.loadsText) saves.tabs.set(tabId, {
        disk: saves.base(tabId) ?? content.value,
        read: () => content.value,
        replace: setText,
        blocked: busy,
    })
    isContentLoaded.value = true
    await nextTick()
    if (shownIn.value) enter(shownIn.value, tabId)
})

async function reload(text: string) {
    revision++
    isContentLoaded.value = false
    content.value = text
    saves.adopted(tabId, text)
    await nextTick()
    isContentLoaded.value = true
}

// Never replace either version. Only reload once an exclusive write has preserved this exact draft.
async function saveCopy() {
    if (busy()) return
    copying.value = true
    try {
        const name = file.value?.fileName
        const target = await pickToSave({title: t('app.editor.ui.saveCopy'), defaultPath: name && freeName(name, [name])})
        if (!target || disposed) return
        const removed = await saves.serialize(async () => {
            if (disposed || !failure.value) return
            const draft = saves.current(tabId)
            if (draft === undefined) return
            const original = fullFilePath.value
            await writeTextFile(target, draft, {createNew: true})
            const disk = original && await readTextFile(original)
            if (disposed || composing.value || fullFilePath.value !== original || saves.current(tabId) !== draft) return
            if (disk !== undefined) return reload(disk)
            // An external deletion left no original to reload.
            saves.adopted(tabId, draft)
            return true
        })
        if (removed) {
            copying.value = false
            if (mode === 'singlespace') await $win.getCurrentAppWindow().close()
            else {
                closeTab(tabId)
                await goToTab(activeTabUuid.value)
            }
        }
    } catch (error) {
        $qt.error(t('app.editor.ui.saveFailed'), String(error))
    } finally {
        copying.value = false
    }
}

async function retry() {
    const focused = document.activeElement
    const saved = await saves.confirm(tabId)
    if (disposed || !(focused instanceof HTMLElement) || document.activeElement !== document.body) return
    if (saved) pluginSession()?.editor.viewOf(tabId)?.focus()
    else focused.focus()
}

const unsubscribe = $index.on(async (event) => {
    const current = fullFilePath.value
    if (event.type === 'remove') {
        const removed = event.removedNodes.map(n => n.uuid).filter(uuid => {
            if (!saves.dirty(uuid)) return true
            void saves.trySave(uuid)
            return false
        })
        if (mode === 'singlespace') {
            if (removed.includes(tabId)) await $win.getCurrentAppWindow().close()
            return
        }
        removed.forEach(uuid => closeTab(uuid))
        if (removed.includes(tabId)) await goToTab(tabs.value.length ? activeTabUuid.value : undefined)
    } else if (event.type === 'modify' && event.path === current) {
        // Changed by another program. Reload only if nothing is unsaved here, so no edits are lost.
        if (!isContentLoaded.value || !isContentSaved.value || saves.dirty(tabId) || !viewer.value?.loadsText) return
        const before = revision
        const fresh = await readTextFile(event.path)
        if (disposed || !isContentSaved.value || saves.dirty(tabId) || revision !== before || fresh === content.value) return
        await reload(fresh)
    } else if (event.type === 'rename' && event.newPath === current) {
        fileName.value = fileNameFromPath(event.newPath, true)
    }
})

onBeforeUnmount(() => {
    disposed = true
    unsubscribe()
    saves.blockers.delete(blocksFlush)
    if (saves.dirty(tabId) && (!failure.value || saves.buffers.has(tabId))) void saves.trySave(tabId)
    saves.tabs.delete(tabId)
})

async function onRename(oldValue: string) {
    if (!fileName.value || INVALID_CHARS.test(fileName.value) || fileName.value === oldValue) {
        fileName.value = oldValue
        return
    }
    renaming.value = true
    try {
        // Drain before the path changes. Waiting on rename inside the writer would deadlock link rewrites.
        if (await saves.trySave(tabId)) await $tools.renameFile(tabId, fileName.value)
        else fileName.value = oldValue
    } catch (error) {
        console.error('[SessionTab] rename failed', error)
        $qt.error(t('app.generic.ui.renameFailed'), String(error))
        fileName.value = oldValue
    } finally {
        renaming.value = false
    }
}
</script>

<template>
    <div class="w-full h-full flex flex-col" data-flow @compositionstart.capture="composing = true" @compositionend.capture="composing = false">
        <div
            v-if="failure"
            data-part="save-status"
            :data-state="failure.kind"
            class="shrink-0 flex flex-wrap items-center gap-1 px-3 py-1 bg-warning/10 text-xs text-highlighted max-h-1/2 overflow-auto"
        >
            <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0"/>
            <div role="status" class="flex-1 min-w-28">
                {{ t(failure.retrying ? 'app.editor.ui.saving' : failure.kind === 'conflict' ? 'app.editor.ui.saveConflict' : 'app.editor.ui.saveFailed') }}
                <div v-if="failure.detail" :title="failure.detail" class="truncate text-default">{{ failure.detail }}</div>
            </div>
            <UButton size="xs" color="neutral" variant="ghost" :disabled="copying || failure.retrying" :label="t('app.editor.ui.saveCopy')" @click="saveCopy"/>
            <UButton v-if="file" data-part="save-retry" size="xs" color="neutral" variant="outline" :disabled="copying || failure.retrying" :label="t('app.editor.ui.retrySave')" @click="retry"/>
        </div>
        <div ref="shownIn" class="relative flex-1 min-h-0" data-flow="off">
            <!-- Only a slow one shows that it's loading. -->
            <div v-if="!isContentLoaded || !pluginSession()" class="h-full max-h-svh w-full flex items-center justify-center animate-[fade-in_200ms_ease-out_150ms_both]">
                <UIcon name="i-lucide-loader-circle" class="text-muted animate-spin size-6"/>
            </div>
            <textarea v-else-if="!file && failure" readonly class="h-full w-full p-3" :value="content" :aria-label="t('app.editor.ui.saveConflict')"/>
            <PluginMount v-else-if="viewer" :ui="viewer" :props="viewerProps"/>
            <div v-else class="h-full w-full flex items-center justify-center text-muted text-sm">
                {{ t('app.editor.ui.noViewer', {ext: fileExt}) }}
            </div>
        </div>
    </div>
</template>
