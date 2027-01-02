<script setup lang="ts">
/** Beside a setting changed by hand: back to what the theme itself uses. */
defineProps<{label: string}>()
</script>

<template>
    <UButton
        icon="i-lucide-undo-2" size="xs" color="neutral" variant="ghost" data-theme-release
        :aria-label="$t('app.settings.theme.release', {setting: label})"/>
</template>
