<script setup lang="ts">
import {SplitterResizeHandle} from 'reka-ui'

/** The space between two panes, to drag. Its line shows only while the pointer or the keyboard is on it. */
const {axis, gap = false} = defineProps<{open: boolean, axis: 'x' | 'y', gap?: boolean}>()
// Reka looks up the handle when enabled. In a live group a new divider isn't in the DOM during setup.
const mounted = useMounted()
</script>

<template>
    <SplitterResizeHandle
        :disabled="!mounted || !open"
        :inert="!open"
        :aria-label="$t('app.panels.resize')"
        class="relative shrink-0 before:absolute before:rounded-full before:transition-colors data-[state=hover]:before:bg-primary data-[state=drag]:before:bg-primary focus-visible:before:bg-primary focus-visible:outline-none after:absolute"
        :class="axis === 'y'
            ? [gap ? 'h-3' : 'h-0', 'cursor-ns-resize before:inset-x-0 before:top-1/2 before:h-0.5 before:-translate-y-1/2 after:inset-x-0 after:-inset-y-1']
            : [gap ? 'w-3' : 'w-0', 'cursor-ew-resize before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 after:inset-y-0 after:-inset-x-1']"
    />
</template>
