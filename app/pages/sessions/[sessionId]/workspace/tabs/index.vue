<script setup lang="ts">
import {registeredCommands} from '~/utils/commands'
definePageMeta({
    layout: 'session'
})
const {t} = useI18n()
</script>

<template>
    <div class="w-full h-full flex flex-col items-center justify-center">
        <div class="text-muted">{{ t('app.editor.ui.selectFile') }}</div>
        <UButton
            v-if="registeredCommands.has('plugins.compose')" color="neutral" variant="link" icon="i-lucide-panels-top-left"
            :label="t('app.commands.composeWorkspace')" @click="registeredCommands.get('plugins.compose')?.run()"/>
    </div>
</template>
