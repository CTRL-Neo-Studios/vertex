<script setup lang="ts">
import colors from 'tailwindcss/colors'
import {NEUTRAL_COLORS, PRIMARY_COLORS} from "~/composables/app/useAppTheme";
import type {AppThemeConfig} from '#shared/types/app/settings'
import type {ThemePreset} from '#shared/utils/themePreset'

/** A palette picker: a swatch-labelled trigger (or the slot's) opening the palette grid (after Nuxt UI's ThemeStudioColorMenu). */
const props = defineProps<{alias: 'primary' | 'neutral', theme: AppThemeConfig, palette: ThemePreset['palette'], disabled?: boolean}>()
const emit = defineEmits<{update: [patch: Partial<AppThemeConfig>]}>()

const appConfig = useAppConfig()

const mode = useColorMode()
const custom = computed(() => {
    const colors = props.palette?.[mode.value === 'dark' ? 'dark' : 'light']
    return props.alias === 'primary' ? colors?.accent : colors?.ink
})
const isBlack = computed(() => !custom.value && props.alias === 'primary' && props.theme.blackAsPrimary)
const value = computed(() => props.alias === 'primary' ? props.theme.primaryColor : props.theme.neutralColor)
const options = computed(() => props.alias === 'primary' ? PRIMARY_COLORS : NEUTRAL_COLORS)

// A 400→600 strip says more about a palette than one dot. Read from tailwind's JS values: Tailwind only
// emits `--color-*` variables for palettes the CSS uses, so most of these have no variable to point at.
function ramp(color: string) {
    const shades = (colors as unknown as Record<string, Record<number, string>>)[color]
    return shades ? `linear-gradient(to right, ${shades[400]}, ${shades[500]}, ${shades[600]})` : undefined
}

function pick(color: string) {
    emit('update', props.alias === 'primary' ? {primaryColor: color, blackAsPrimary: false} : {neutralColor: color})
}
</script>

<template>
    <UPopover :content="{ align: 'end' }" :ui="{ content: 'p-2 grid grid-cols-3 gap-1 w-80' }">
        <slot>
        <UButton
            color="neutral"
            variant="soft"
            class="w-52 capitalize group"
            :disabled="disabled"
            :label="custom ?? (isBlack ? $t('app.generic.black') : value)"
            :trailing-icon="appConfig.ui.icons.chevronDown"
            :ui="{ label: 'flex-1 text-left truncate', trailingIcon: 'text-dimmed transition-transform duration-(--vertex-pane-enter) group-data-[state=open]:rotate-180' }"
        >
            <template #leading>
                <span
                    class="inline-block h-2 w-3 shrink-0 rounded-full"
                    :class="isBlack && 'bg-black dark:bg-white'"
                    :style="isBlack ? undefined : { background: custom ?? ramp(value) }"
                />
            </template>
        </UButton>
        </slot>

        <template #content>
            <UButton
                v-if="alias === 'primary'"
                :label="$t('app.generic.black')"
                size="sm"
                color="neutral"
                variant="subtle"
                class="justify-start"
                :active="isBlack"
                active-color="primary"
                active-variant="subtle"
                @click="emit('update', { blackAsPrimary: true })"
            >
                <template #leading>
                    <span class="inline-block h-2 w-3 shrink-0 rounded-full bg-black dark:bg-white"/>
                </template>
            </UButton>
            <UButton
                v-for="color in options"
                :key="color"
                :label="color"
                size="sm"
                color="neutral"
                variant="subtle"
                class="capitalize justify-start"
                :active="!custom && !isBlack && value === color"
                active-color="primary"
                active-variant="subtle"
                @click="pick(color)"
            >
                <template #leading>
                    <span class="inline-block h-2 w-3 shrink-0 rounded-full" :style="{ background: ramp(color) }"/>
                </template>
            </UButton>
        </template>
    </UPopover>
</template>
