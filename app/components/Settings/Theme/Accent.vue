<script setup lang="ts">
import colors from 'tailwindcss/colors'
import type {AppThemeConfig} from '#shared/types/app/settings'
import type {ThemePreset} from '#shared/utils/themePreset'

/** The accent: six to click, and every other one behind the last. */
const {theme, own} = defineProps<{theme: AppThemeConfig, palette: ThemePreset['palette'], own: boolean}>()
const emit = defineEmits<{update: [patch: Partial<AppThemeConfig>]}>()
const {t} = useI18n()
const COMMON = ['violet', 'indigo', 'sky', 'green', 'amber', 'rose']
const shade = (color: string) => (colors as unknown as Record<string, Record<number, string>>)[color]?.[500]
const picked = (color: string) => own && !theme.blackAsPrimary && theme.primaryColor === color
const other = computed(() => own && (theme.blackAsPrimary || !COMMON.includes(theme.primaryColor)))
</script>

<template>
    <div role="group" :aria-label="t('app.settings.theme.primary')" class="flex items-center gap-2 px-1" data-theme-accent>
        <button
            v-for="color in COMMON" :key="color" type="button" class="dot" :data-accent="color"
            :aria-label="t(`app.settings.theme.accents.${color}`)" :aria-pressed="picked(color)" :style="{'--dot': shade(color)}"
            @click="emit('update', {primaryColor: color, blackAsPrimary: false})"/>
        <SettingsThemeColorMenu alias="primary" :theme :palette="own ? undefined : palette" @update="emit('update', $event)">
            <button
                type="button" class="dot more" data-accent="more" :aria-label="t('app.settings.theme.accents.more')" :aria-pressed="other"
                :style="{'--dot': other ? theme.blackAsPrimary ? 'var(--ui-text-highlighted)' : shade(theme.primaryColor) : undefined}">
                <UIcon v-if="!other" name="i-lucide-ellipsis" class="size-3.5"/>
            </button>
        </SettingsThemeColorMenu>
    </div>
</template>

<style scoped>
.dot {
    display: grid;
    place-items: center;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 50%;
    background: var(--dot, color-mix(in oklab, var(--ui-text-highlighted) 12%, transparent));
    color: var(--ui-text);
    cursor: pointer;
    transition: scale var(--vertex-feedback) ease;
}
.dot:hover { scale: 1.12; }
.dot[aria-pressed=true] { box-shadow: 0 0 0 2px var(--settings-card), 0 0 0 4px var(--dot); }
.dot:focus-visible { outline: 2px solid var(--ui-text-highlighted); outline-offset: 3px; }
.dot:disabled { cursor: not-allowed; opacity: .5; }
</style>
