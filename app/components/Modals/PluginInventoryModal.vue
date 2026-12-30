<script setup lang="ts">
import {writeText} from '@tauri-apps/plugin-clipboard-manager'
import {tickOff} from '#shared/plugin/motion'
import useQuickToasts from '~/composables/utility/useQuickToasts'
import {pluginInventory} from '~/utils/plugins/runtime'

const emit = defineEmits<{close: []}>()
const {t} = useI18n()
const toast = useQuickToasts()
const json = ref<string>()

function refresh() {
    json.value = JSON.stringify(pluginInventory(), null, 2)
}
refresh()

async function copy(event: MouseEvent) {
    if (!json.value) return
    const button = event.currentTarget as HTMLElement
    try {
        await writeText(json.value)
        tickOff(button, t('app.pluginInventory.copied'))
    } catch {
        toast.error(t('app.pluginInventory.copyFailed'))
    }
}
</script>

<template>
    <UModal
        :title="t('app.commands.inspectPlugins')"
        :description="t('app.pluginInventory.description')"
        :close="{onClick: () => emit('close')}"
        :ui="{content: 'sm:max-w-3xl', footer: 'justify-end'}"
    >
        <template #body>
            <pre
                v-if="json" data-plugin-inventory tabindex="0" role="region"
                :aria-label="t('app.commands.inspectPlugins')"
                class="max-h-[55vh] overflow-auto select-text rounded-lg bg-muted p-4 font-mono text-xs leading-5 focus-visible:outline-primary"
            >{{ json }}</pre>
            <p v-else role="status" class="text-sm text-muted">{{ t('app.pluginInventory.unavailable') }}</p>
        </template>
        <template #footer>
            <UButton
                data-inventory-refresh color="neutral" variant="outline" icon="i-lucide-refresh-cw"
                :label="t('app.pluginInventory.refresh')" @click="refresh"/>
            <UButton
                data-inventory-copy icon="i-lucide-copy" :disabled="!json"
                :label="t('app.pluginInventory.copy')" @click="copy"/>
        </template>
    </UModal>
</template>
