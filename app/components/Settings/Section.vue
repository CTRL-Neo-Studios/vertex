<script setup lang="ts">
import type {SettingsSectionEmits, SettingsSectionProps} from "#shared/plugin/components";

/**
 * One settings group: a header (with a reset button while the group differs from its defaults) over a stack of
 * `SettingsRow`s, and nothing else: a row is what pads. As in a row, `info` holds what
 * takes more, `empty` what to say while there are no rows. Published to plugins.
 */
defineProps<SettingsSectionProps>()

defineEmits<SettingsSectionEmits>()
const id = useId()
</script>

<template>
    <section class="rounded-xl motion-safe:transition-shadow" :aria-labelledby="id" :data-settings-title="title" tabindex="-1">
        <header class="flex min-h-9 flex-wrap items-center gap-2 px-1 pb-2">
            <div class="flex-1 basis-40 min-w-0">
                <div class="flex items-center gap-1.5">
                    <h2 :id="id" class="text-sm font-semibold text-highlighted wrap-anywhere">{{ title }}</h2>
                    <SettingsInfo v-if="info" :text="info" :subject="title"/>
                </div>
                <p v-if="description" class="mt-0.5 text-xs/5 text-muted wrap-anywhere">{{ description }}</p>
            </div>
            <UTooltip v-if="dirty" :text="$t('app.settings.resetSection')">
                <UButton
                    icon="i-lucide-rotate-ccw"
                    size="xs"
                    color="primary"
                    variant="ghost"
                    :aria-label="$t('app.settings.resetSection')"
                    @click="$emit('reset')"
                />
            </UTooltip>
            <slot name="actions"/>
        </header>
        <div class="rows rounded-xl bg-(--settings-card)">
            <p v-if="empty" class="px-4 py-2.5 text-sm text-muted" data-settings-empty>{{ empty }}</p>
            <slot/>
        </div>
    </section>
</template>

<style scoped>
/* A line of its own, not a row's border: that would curl up at the row's rounded corners. */
.rows > :deep(:not([data-settings-list-tools])) { position: relative; }
.rows > :deep(* + :not([data-settings-list-tools] + *, [data-settings-list-tools], [data-settings-list-heading] + *))::before {
    content: '';
    position: absolute;
    inset: 0 1rem auto;
    height: 1px;
    background: color-mix(in oklab, var(--ui-text-highlighted) 8%, transparent);
}
</style>
