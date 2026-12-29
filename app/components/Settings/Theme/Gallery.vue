<script setup lang="ts">
import {stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {cssFontName} from '~/utils/themeStyle'

const {items, selected = ''} = defineProps<{items: {id: string, name: string, preset: ThemePreset}[], selected?: string}>()
const emit = defineEmits<{select: [id: string], duplicate: [id: string]}>()
const {t} = useI18n()
const reduced = usePreferredReducedMotion()
const replay = ref({id: '', count: 0})
const defaults = {
    light: {surface: '#ffffff', ink: '#18181b', accent: '#615fff'},
    dark: {surface: '#18181b', ink: '#ffffff', accent: '#7c86ff'},
}
const cards = computed(() => items.map(({id, name, preset}) => {
    const layout = preset.layout ?? stockPreset.layout
    const shape = {...stockPreset.surfaces, ...preset.surfaces}
    const motion = {...stockPreset.motion, ...preset.motion}
    const font = preset.editor?.font ?? 'Geist'
    const palettes = (['light', 'dark'] as const).map(mode => {
        const colors = {...defaults[mode], ...preset.palette?.[mode]}
        return {mode, ...colors, label: t('app.settings.gallery.palette', {...colors, mode: t(`app.settings.theme.${mode}`)})}
    })
    const still = reduced.value === 'reduce' ? t('app.settings.gallery.reduced')
        : !motion.enter && !motion.exit ? t('app.settings.gallery.still') : ''
    const style = {
        '--vertex-inset': `${shape.inset / 2}px`, '--vertex-sheet-radius': `${shape.sheetRadius / 2}px`,
        '--vertex-elevation': shape.elevation === 'none' ? 'none' : '0 1px 4px rgb(0 0 0 / 10%)',
        '--ui-radius': `${(preset.surfaces?.radius ?? .25) / 2}rem`,
        '--sample-font': `'${cssFontName(font)}', 'Geist', sans-serif`,
        '--sample-size': `${Math.min(.875, Math.max(.75, (preset.editor?.size ?? 1) * .8))}rem`,
        '--sample-leading': preset.editor?.lineHeight ?? stockPreset.editor.lineHeight,
        '--exit': `${motion.exit}ms`, '--enter': `${motion.enter}ms`,
        '--ease': motion.ease === 'standard' ? 'cubic-bezier(.2,.78,.24,1)' : motion.ease,
        '--light': palettes[0]!.surface, '--light-ink': palettes[0]!.ink, '--light-accent': palettes[0]!.accent,
        '--dark': palettes[1]!.surface, '--dark-ink': palettes[1]!.ink, '--dark-accent': palettes[1]!.accent,
    }
    return {id, name, layout, font, palettes, style, still, play: still || t('app.settings.gallery.replay', {name})}
}))
</script>

<template>
    <div class="gallery">
        <article v-for="card in cards" :key="card.id" :data-theme-card="card.id" class="min-w-0 rounded-lg bg-default" :class="selected === card.id ? 'ring-2 ring-primary' : 'ring ring-default'">
            <button
                type="button" :data-theme-select="card.id" :aria-pressed="selected === card.id"
                :aria-label="`${t('app.settings.gallery.select', {name: card.name})}, ${t(`app.settings.theme.${card.layout.navigation.kind}`)}, ${card.font}`"
                class="block w-full text-left rounded-lg cursor-pointer hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                @click="emit('select', card.id)"
            >
                <SettingsThemeSampleLayout
                    :layout="card.layout" miniature :style="card.style" class="thumbnail overflow-hidden rounded-t-lg"
                    :replay="replay.id === card.id ? replay.count : 0" aria-hidden="true"
                >
                    <span class="paragraph">{{ t('app.settings.gallery.paragraph') }}</span>
                </SettingsThemeSampleLayout>
                <span class="flex items-center justify-between gap-1 px-2 pt-2 pb-1 text-sm font-semibold text-highlighted">
                    <span class="wrap-anywhere">{{ card.name }}</span>
                    <UIcon v-if="selected === card.id" name="i-lucide-check" class="size-4 text-primary shrink-0"/>
                </span>
            </button>
            <div class="flex flex-wrap items-center justify-between px-1.5 pb-1.5">
                <div class="flex gap-1">
                    <span
                        v-for="swatch in card.palettes" :key="swatch.mode" role="img" :aria-label="swatch.label" :title="swatch.label"
                        class="flex items-center gap-1 rounded px-1 py-0.5 ring ring-default" :style="{color: swatch.ink, backgroundColor: swatch.surface}"
                    >
                        <UIcon :name="swatch.mode === 'light' ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-3"/>
                        <span class="size-2.5 rounded-sm" :style="{backgroundColor: swatch.accent}"/>
                    </span>
                </div>
                <div class="flex">
                    <UTooltip :text="card.play">
                        <UButton
                            :data-theme-replay="card.id" :aria-label="card.play" :disabled="!!card.still"
                            icon="i-lucide-rotate-cw" variant="ghost" color="neutral" size="xs"
                            @click="replay = {id: card.id, count: replay.count + 1}"
                        />
                    </UTooltip>
                    <UTooltip :text="t('app.settings.gallery.duplicate', {name: card.name})">
                        <UButton
                            :data-theme-duplicate="card.id" :aria-label="t('app.settings.gallery.duplicate', {name: card.name})"
                            icon="i-lucide-copy-plus" variant="ghost" color="neutral" size="xs" @click="emit('duplicate', card.id)"
                        />
                    </UTooltip>
                </div>
            </div>
        </article>
    </div>
</template>

<style scoped>
.gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10.25rem), 1fr)); gap: .75rem; }
.thumbnail {
    height: 8rem;
    --ui-bg: var(--light);
    --ui-primary: var(--light-accent);
    --ui-text-highlighted: var(--light-ink);
    --vertex-ground: color-mix(in oklab, var(--ui-bg) 92%, var(--ui-text-highlighted));
}
.dark .thumbnail { --ui-bg: var(--dark); --ui-primary: var(--dark-accent); --ui-text-highlighted: var(--dark-ink); }
.paragraph { display: block; font: var(--sample-size) / min(var(--sample-leading), 1.6) var(--sample-font); }
</style>
