<script setup lang="ts">
/**
 * The info button beside a row's label or a section's title: what takes more than a line to say (why, what's sent,
 * what trust means), a click away instead of under every label.
 */
defineProps<{ text: string, subject?: string }>()
</script>

<template>
    <UPopover :content="{side: 'bottom', align: 'start'}">
        <UButton
            icon="i-lucide-circle-help"
            size="xs"
            color="neutral"
            variant="link"
            class="shrink-0 p-1 text-muted hover:text-default"
            :aria-label="subject ? $t('app.settings.navigation.help', {subject}) : $t('app.settings.info')"
            data-settings-info
        />
        <template #content>
            <p class="max-w-[min(20rem,90vw)] max-h-[60vh] overflow-y-auto p-3 text-sm text-toned whitespace-pre-line wrap-anywhere">{{ text }}</p>
        </template>
    </UPopover>
</template>
