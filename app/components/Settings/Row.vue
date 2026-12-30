<script setup lang="ts">
import type {SettingsRowProps} from "#shared/plugin/components";
import type {AppSettingPath} from "#shared/utils/settings/scopes";
import {useSettingsScope} from "~/composables/app/useSettingsScope";

/**
 * One setting: label and description on the left, its control on the right; `stacked`, the control below at full
 * width, and without a `label` the content alone. A section's content is rows, so every one has the same padding.
 * The short description wraps; `info` holds what takes more. With `setting`, it
 * follows the Settings window's scope: in a workspace, a setting it can't override is disabled ("Global only"), and
 * an overridden one says so with a button back to the global value. Its label is its anchor (`data-settings-label`):
 * Settings search finds a result's row by it. Published to plugins (`SettingsRowProps`).
 */
const props = defineProps<SettingsRowProps>()
const scope = useSettingsScope()
const id = useId()
const setting = computed(() => props.setting as AppSettingPath | undefined)
const locked = computed(() => setting.value !== undefined && !scope.overridable(setting.value))
const overridden = computed(() => setting.value !== undefined && scope.overridden(setting.value))
</script>

<template>
    <div
        class="px-4 py-3 rounded-lg motion-safe:transition-shadow"
        :class="stacked ? 'space-y-2' : 'flex flex-wrap items-center gap-x-4 gap-y-2 min-h-12'"
        :tabindex="label ? -1 : undefined"
        data-settings-row
        :data-settings-label="label"
    >
        <div v-if="label || !stacked" class="flex items-center gap-2" :class="!stacked && 'flex-auto basis-52 min-w-0'">
            <UIcon v-if="icon" :name="icon" class="size-5 shrink-0 text-muted"/>
            <div class="flex-1 min-w-0">
                <div class="text-sm font-medium text-default flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <span :id="id" class="wrap-anywhere">{{ label }}</span>
                    <SettingsInfo v-if="info" :text="info" :subject="label"/>
                    <UBadge v-if="locked" size="sm" color="neutral" variant="subtle" icon="i-lucide-lock" :label="$t('app.settings.scope.globalOnly')"/>
                    <UBadge v-else-if="overridden" size="sm" color="primary" variant="subtle" :label="$t('app.settings.scope.changed')"/>
                </div>
                <div v-if="error || description" :id="`${id}-description`" class="mt-0.5 text-xs/5 wrap-anywhere" :class="error ? 'text-error' : 'text-muted'">{{ error || description }}</div>
            </div>
            <UButton
                v-if="overridden && !locked"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-undo-2"
                :label="$t('app.settings.scope.useGlobal')"
                @click="scope.reset([setting!])"
            />
        </div>
        <fieldset
            class="min-w-0 max-w-full"
            :class="stacked ? 'w-full' : 'flex flex-wrap items-center gap-2 [&>*]:max-w-full'"
            :aria-labelledby="label ? id : undefined"
            :aria-describedby="error || description ? `${id}-description` : undefined"
            :disabled="locked"
        >
            <slot/>
        </fieldset>
    </div>
</template>
