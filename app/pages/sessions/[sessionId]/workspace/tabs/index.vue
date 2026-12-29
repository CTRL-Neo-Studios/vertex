<script setup lang="ts">
import {registeredCommands} from '~/utils/commands'
import NewFileModal from '~/components/Modals/NewFileModal.vue'
definePageMeta({
    layout: 'session'
})
const {t} = useI18n()
const newFile = useOverlay().create(NewFileModal, {destroyOnClose: true})
</script>

<template>
    <div data-part="empty-workspace" class="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center">
        <div class="text-muted">{{ t('app.editor.ui.selectFile') }}</div>
        <UButton
            icon="i-lucide-file-plus" color="neutral" :label="t('app.editor.ui.filetree.newMarkdownFile')"
            @click="newFile.open({asFolder: false, asLevel: 'same', fileExt: 'md'})"/>
        <UButton
            v-if="registeredCommands.has('plugins.compose')" color="neutral" variant="link" icon="i-lucide-panels-top-left"
            :label="t('app.commands.composeWorkspace')" @click="registeredCommands.get('plugins.compose')?.run()"/>
    </div>
</template>
