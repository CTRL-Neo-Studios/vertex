<script setup lang="ts">
import {ViewerLayout} from "~/plugin/ui";

/**
 * Image Viewer Component
 * Displays images with zoom, pan, and metadata
 */

const fileName = defineModel<string>('fileName', { required: true })

withDefaults(defineProps<{
    assetUrl: string,
    renaming: boolean,
    filePath?: string,
    disabled?: boolean, // I don't know what to do with this for now, so I'll leave it here
}>(), {
    renaming: false,
    filePath: '',
    disabled: false,
})

const emit = defineEmits<{
    (e: 'rename', oldValue: string, newValue: string): void
}>()

const imageRef = ref<HTMLImageElement>()
const imageSize = ref({ width: 0, height: 0 })
const zoom = ref(100)

function handleImageLoad(event: Event) {
    const img = event.target as HTMLImageElement
    imageSize.value = {
        width: img.naturalWidth,
        height: img.naturalHeight
    }
}

function zoomIn() { // I'm temporarily disabling the image zooming func
    zoom.value = Math.min(zoom.value + 10, 200)
}

function zoomOut() {
    zoom.value = Math.max(zoom.value - 10, 10)
}

function resetZoom() {
    zoom.value = 100
}
</script>

<template>
    <ViewerLayout
        v-model:fileName="fileName"
        @onRename="(oldValue: string, newValue: string) => emit('rename', oldValue, newValue)"
        :filePath="filePath"
        :renaming="renaming"

        scrollMode="none"
        contentAlignment="stretch"
        :contentPadding="false"
        :topSpacing="false"
        :bottomSpacing="false"
        :cursorText="false"
    >
        <template #header-right>
            <div class="flex items-center gap-1">
                <UButton 
                    icon="i-lucide-minus"
                    color="neutral"
                    :aria-label="$t('app.editor.ui.zoomOut')"
                    size="xs"
                    variant="ghost"
                    @click="zoomOut"
                    :disabled="zoom <= 10"
                />
                <UBadge size="sm" color="neutral" variant="soft" class="font-mono min-w-12 justify-center">{{ zoom }}%</UBadge>
                <UButton 
                    icon="i-lucide-plus"
                    color="neutral"
                    :aria-label="$t('app.editor.ui.zoomIn')"
                    size="xs"
                    variant="ghost"
                    @click="zoomIn"
                    :disabled="zoom >= 100"
                />
                <UButton 
                    icon="i-lucide-refresh-ccw"
                    color="neutral"
                    :aria-label="$t('app.editor.ui.zoomReset')"
                    size="xs"
                    variant="ghost"
                    @click="resetZoom"
                />
            </div>
        </template>
        
        <template #default>
            <div class="w-full h-full pb-6 flex items-center justify-center overflow-hidden">
                <img
                    ref="imageRef"
                    :src="assetUrl"
                    :alt="fileName"
                    class="max-w-full max-h-full object-contain transition-transform"
                    :style="{ transform: `scale(${zoom / 100})` }"
                    @load="handleImageLoad"
                />
            </div>
        </template>
        
        <template #status-bar>
            <span class="font-mono text-xs text-dimmed">{{ imageSize.width }} × {{ imageSize.height }} px</span>
        </template>
    </ViewerLayout>
</template>
