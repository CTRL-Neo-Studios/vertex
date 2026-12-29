<script setup lang="ts">
import {getCurrentWindow} from '@tauri-apps/api/window'
import {Routes} from '#shared/constants/app'
import {fileNameFromPath} from '#shared/utils/fs/filenames'
import {useAppSessions} from '~/composables/app/useAppSessions'

const {failure} = defineProps<{failure: string}>()
const {currentAppSession} = useAppSessions()
const path = computed(() => currentAppSession.value?.rootFileOrFolderAbsolutePath)
const window = getCurrentWindow()
// Rebuild from disk, not from a partial index or a stale settings scope.
const page = location
</script>

<template>
    <main data-part="session-opening" class="flex h-screen overflow-auto bg-default p-8" data-tauri-drag-region>
        <div class="m-auto flex min-w-0 max-w-md flex-col items-center gap-3 text-center">
            <div v-if="failure" role="alert" class="space-y-2">
                <h1 class="font-semibold">{{ $t('app.home.restoreFailed') }}</h1>
                <p class="text-sm text-error wrap-anywhere">{{ failure }}</p>
            </div>
            <h1 v-else role="status" class="font-medium wrap-anywhere">
                {{ path ? $t('app.home.opening', {name: fileNameFromPath(path)}) : $t('app.home.loading') }}
            </h1>
            <p v-if="path" class="text-sm text-muted wrap-anywhere">{{ path }}</p>
            <div class="flex flex-wrap justify-center gap-2">
                <UButton v-if="failure" data-part="retry-session" icon="i-lucide-refresh-cw" :label="$t('app.home.retry')" @click="page.replace(Routes.loading)"/>
                <UButton data-part="close-session" variant="ghost" color="neutral" :label="$t('app.commands.closeWindow')" @click="window.close()"/>
            </div>
        </div>
    </main>
</template>
