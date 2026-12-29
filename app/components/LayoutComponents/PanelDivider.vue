<script setup lang="ts">
import {SplitterResizeHandle} from 'reka-ui'

defineProps<{open: boolean}>()
// Reka looks up the handle when enabled. In a live group a new divider isn't in the DOM during setup.
const mounted = useMounted()
</script>

<template>
    <SplitterResizeHandle
        :disabled="!mounted || !open"
        :inert="!open"
        :aria-label="$t('app.panels.resize')"
        class="focus-visible:bg-primary focus-visible:outline-none"
    />
</template>
