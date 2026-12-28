<script setup lang="ts">
import {fileUrl} from "~/utils/fileUrl"
import {readTextFile} from "@tauri-apps/plugin-fs"
import type {ViewerMountProps, ViewerProps} from "#shared/plugin/api";
import type {SessionMode} from "#shared/constants/app";
import {fileNameFromPath, getFileExtensionFromPath} from "#shared/utils/fs/filenames";
import {useActiveSessions} from "~/composables/active/useActiveSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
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
const busy = () => composing.value || renaming.value || fileName.value !== fileNameFromPath(fullFilePath.value ?? '', true)
const blocksReload = () => busy() || !!(viewer.value && contributionPlugin(viewer.value) && !saves.buffers.has(tabId))
saves.blockers.add(blocksReload)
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

async function autosave() {
    try {
        await saves.save(tabId)
    } catch (error) {
        // Keep the tab marked unsaved so the user knows; previously a failed write was silent.
        console.error('[SessionTab] autosave failed', error)
        $qt.error(t('app.editor.ui.saveFailed'), String(error))
    }
}
const saveSoon = useDebounceFn(() => !disposed && autosave(), 500, {maxWait: 1000})
let revision = 0
// Register each change immediately. Only the disk write waits for debounce.
watch(content, text => {
    if (!isContentLoaded.value || !viewer.value?.loadsText) return
    revision++
    saves.edit(tabId, text, writeText)
    void saveSoon()
}, {flush: 'sync'})

onMounted(async () => {
    if (!isTabOpened(tabId)) return goToTab()
    // Reopening a tab with a failed or outstanding write must not replace its buffer with the older disk copy.
    if (viewer.value?.loadsText && fullFilePath.value && !saves.dirty(tabId)) {
        const text = await readTextFile(fullFilePath.value)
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
})

const unsubscribe = $index.on(async (event) => {
    const current = fullFilePath.value
    if (event.type === 'remove') {
        if (mode === 'singlespace') return $win.getCurrentAppWindow().close()
        const removed = event.removedNodes.map(n => n.uuid)
        removed.forEach(uuid => closeTab(uuid))
        if (removed.includes(tabId)) await goToTab(tabs.value.length ? activeTabUuid.value : undefined)
    } else if (event.type === 'modify' && event.path === current) {
        // Changed by another program. Reload only if nothing is unsaved here, so no edits are lost.
        if (!isContentLoaded.value || !isContentSaved.value || saves.dirty(tabId) || !viewer.value?.loadsText) return
        const before = revision
        const fresh = await readTextFile(event.path)
        if (disposed || !isContentSaved.value || saves.dirty(tabId) || revision !== before || fresh === content.value) return
        revision++
        isContentLoaded.value = false
        content.value = fresh
        saves.adopted(tabId, fresh)
        await nextTick()
        isContentLoaded.value = true
    } else if (event.type === 'rename' && event.newPath === current) {
        fileName.value = fileNameFromPath(event.newPath, true)
    }
})

onBeforeUnmount(() => {
    disposed = true
    unsubscribe()
    saves.blockers.delete(blocksReload)
    if (saves.dirty(tabId)) void autosave()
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
        await saves.save(tabId)
        await $tools.renameFile(tabId, fileName.value)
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
    <div class="w-full h-full relative" @compositionstart.capture="composing = true" @compositionend.capture="composing = false">
        <div v-if="!isContentLoaded || !pluginSession()" class="h-full max-h-svh w-full flex items-center justify-center">
            <UIcon name="i-lucide-loader-circle" class="text-muted animate-spin size-6"/>
        </div>
        <PluginMount v-else-if="viewer" :ui="viewer" :props="viewerProps"/>
        <div v-else class="h-full w-full flex items-center justify-center text-muted text-sm">
            {{ t('app.editor.ui.noViewer', {ext: fileExt}) }}
        </div>
    </div>
</template>
