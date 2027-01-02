<script setup lang="ts">
import type {ActiveTab} from '#shared/types/active/tabs'
import {isImage, isPlainTextFile} from '#shared/utils/fs/filenames'
import {pluginSession} from '~/utils/plugins/runtime'
import {previewText} from '~/utils/previewText'
import {tabKinds} from '~/utils/views'

/** What a tab holds, in its tooltip: its whole name, where it is, and its first lines or its picture. Read once shown. */
const props = defineProps<{ tab: ActiveTab, title: string, folder?: string }>()
const session = pluginSession()
const node = props.tab.kind ? undefined : session?.index.byUuid(props.tab.fileUuid)
const image = node && isImage(node.fileExt) ? session!.files.assetUrl(node.fullPath) : undefined
const text = shallowRef('')

onMounted(async () => {
    try {
        const source = props.tab.kind
            ? await tabKinds.get(props.tab.kind)?.preview?.(props.tab.fileUuid)
            : node && isPlainTextFile(node.fileExt) ? (await session!.documents.read(node.uuid)).text : undefined
        text.value = previewText(source ?? '', props.title.replace(/\.md$/, ''))
    } catch {
        // A file that can't be read has no preview; its name still says which it is.
    }
})
</script>

<template>
    <div class="grid w-64 gap-1 py-0.5" data-part="tab-preview">
        <p class="text-sm font-medium wrap-anywhere">{{ title }}</p>
        <p v-if="folder" class="text-muted wrap-anywhere">{{ folder }}</p>
        <img v-if="image" :src="image" alt="" class="mt-1 max-h-36 w-full rounded-sm object-contain">
        <p v-if="text" class="mt-1 line-clamp-5 leading-relaxed text-toned wrap-anywhere">{{ text }}</p>
    </div>
</template>
