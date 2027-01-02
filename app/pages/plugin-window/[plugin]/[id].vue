<script setup lang="ts">
/**
 * One of a plugin's own windows (the kernel's `plugin:` label, `windows.rs`): what its plugin's `ctx.windows.define`
 * draws, with the params it was opened with and its channel to its session window. Only that plugin runs here
 * (`startPlugins`), and nothing of the workspace is reachable.
 */
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'
import {platform} from '@tauri-apps/plugin-os'
import {pluginWindowFromLabel} from '#shared/constants/app'
import type {WindowMessage, WindowProps} from '#shared/plugin/api'
import {pluginWindowDefs} from '~/utils/contributions'
import {windowProps} from '~/utils/plugins/windows'

const {t} = useI18n()
const window = getCurrentWebviewWindow()
const target = pluginWindowFromLabel(window.label)
const def = computed(() => target && pluginWindowDefs.get(`${target.plugin}:${target.id}`))
/** Its manifest's `bare`, which the kernel put in the URL: no bar, nothing behind the plugin's UI. */
const query = new URL(location.href).searchParams
const bare = query.get('bare') === '1'
const mac = platform() === 'macos'
if (bare) document.documentElement.style.background = document.body.style.background = 'transparent'

/** What it was opened with: a JSON object the kernel put in the URL. */
function params(): Record<string, WindowMessage> {
    try {
        const value: unknown = JSON.parse(query.get('params') ?? '{}')
        return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, WindowMessage> : {}
    } catch {
        return {}
    }
}

const title = ref('')
const props = shallowRef<WindowProps>()
const lifetime = new AbortController()
const stop = () => lifetime.abort()
onBeforeUnmount(stop)
onMounted(async () => {
    globalThis.addEventListener('pagehide', stop, {once: true, signal: lifetime.signal})
    try {
        if (!bare) title.value = await window.title()
        if (lifetime.signal.aborted) return
        props.value = await windowProps(params(), next => (title.value = next), query.get('instance') ?? '', lifetime)
    } catch (error) {
        if (lifetime.signal.aborted) return
        stop()
        console.error('[plugins] window startup:', error)
        await window.close().catch(error => console.error('[plugins] window close:', error))
    }
})
</script>

<template>
    <div class="h-screen w-full flex flex-col overflow-hidden" :class="{'bg-default': !bare}">
        <div v-if="!bare" class="shrink-0 text-sm font-medium text-muted truncate select-none" :class="mac ? 'h-10 px-20 text-center leading-10' : 'h-(--window-top) ps-4 pe-(--window-end) leading-(--window-top)'" data-tauri-drag-region>{{ title }}</div>
        <PluginMount v-if="def && props" :ui="def" :props="props" class="min-h-0 flex-1"/>
        <p v-else-if="!def" class="p-6 text-center text-sm text-muted" data-plugin-window-missing>{{ t('app.plugins.windowMissing') }}</p>
    </div>
</template>
