<script setup lang="ts">
import type {Design} from '#shared/utils/appearance'
import {stockPreset} from '#shared/utils/themePreset'
import {stageStyle} from '~/utils/themeStyle'

/**
 * A picture of the workspace in a theme: its tones, type, corners and tab layout. Only a picture, so pointing at a theme
 * can show it at once and nothing behind it changes.
 */
const {design, dark, small = false} = defineProps<{design: Design, dark: boolean, small?: boolean}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.theme.sample.${key}`)
const layout = computed(() => design.preset.layout ?? stockPreset.layout)
const nav = computed(() => layout.value.navigation)
const rail = computed(() => nav.value.kind === 'rail' ? nav.value : undefined)
/** The tab bar's or rail's parts in order; a group of buttons is one row. */
const groups = computed(() => (nav.value.kind === 'rail' ? nav.value.content.items : nav.value.items)
    .map(item => typeof item === 'string' ? [item] : item.items))
const FILES = ['drafts', 'beach', 'ferry', 'light', 'harbour'] as const
const TABS = ['harbour', 'ferry', 'tides'] as const
</script>

<template>
    <div
        class="stage" :class="{small}" :data-theme-nav="nav.kind" :data-side="rail?.side"
        :style="{...stageStyle(design, dark), '--rail': rail && `${rail.width}px`}" role="img" :aria-label="t('app.settings.theme.preview')"
    >
        <div v-if="!rail" class="files">
            <span v-if="nav.kind === 'row' && nav.items[0] === 'workspace'" class="workspace"><i/>{{ text('workspace') }}</span>
            <span v-for="file in FILES" :key="file" class="row" :data-on="file === 'ferry'">{{ text(file) }}</span>
        </div>
        <div class="bar">
            <span v-for="(group, i) in groups" :key="i" class="group" :class="{tabs: group[0] === 'tabs'}">
                <template v-for="control in group" :key="control">
                    <template v-if="control === 'tabs'">
                        <span v-for="tab in TABS" :key="tab" class="row tab" :data-on="tab === 'ferry'">
                            <template v-for="(part, column) in layout.tab.items" :key="column">
                                <UIcon v-if="part === 'icon' && rail" name="i-lucide-file-text"/>
                                <UIcon v-else-if="part === 'close' && tab === 'ferry'" name="i-lucide-x" class="close"/>
                                <span v-else-if="part === 'title'" class="name">{{ text(tab) }}</span>
                                <span v-else-if="typeof part === 'object'" class="name">{{ text(tab) }}<small>{{ text(tab === 'ferry' ? 'drafts' : 'places') }}</small></span>
                            </template>
                        </span>
                    </template>
                    <UIcon v-else-if="control === 'tabs-menu'" name="i-lucide-chevron-down" class="menu"/>
                    <span v-else-if="rail || i" class="workspace"><i/>{{ text('workspace') }}</span>
                </template>
            </span>
        </div>
        <div class="page">
            <div class="note">
                <strong>{{ text('ferry') }}</strong>
                <p>{{ text('paragraph') }}</p>
                <i18n-t keypath="app.settings.theme.sample.see" tag="p" scope="global">
                    <template #link><u>{{ text('tides') }}</u></template>
                    <template #code><code>22:45</code></template>
                </i18n-t>
            </div>
        </div>
    </div>
</template>

<style>
/* Registered as colours, so the whole picture fades from one theme to the next, and by day and night no text is lost halfway. */
@property --surface { syntax: '<color>'; inherits: true; initial-value: white; }
@property --ink { syntax: '<color>'; inherits: true; initial-value: black; }
@property --accent { syntax: '<color>'; inherits: true; initial-value: black; }
@property --ground { syntax: '<color>'; inherits: true; initial-value: white; }
@property --text { syntax: '<color>'; inherits: true; initial-value: black; }
@property --quiet { syntax: '<color>'; inherits: true; initial-value: black; }
</style>

<style scoped>
.stage {
    display: grid;
    grid-template: 44px minmax(0, 1fr) / 172px minmax(0, 1fr);
    height: 19.5rem;
    overflow: hidden;
    border-radius: .875rem;
    background: var(--ground);
    color: var(--text);
    font: 400 var(--ui-size) / 1.4 var(--ui-font);
    box-shadow: 0 1px 2px rgb(0 0 0 / 8%), 0 8px 24px rgb(0 0 0 / 10%);
    user-select: none;
    transition: 250ms ease;
    transition-property: --surface, --ink, --accent, --ground, --text, --quiet;
}
.files { grid-row: 1 / -1; display: flex; flex-direction: column; gap: 1px; min-width: 0; padding: 7px 0 0 9px; }
.files .workspace { height: 30px; margin-bottom: 6px; }
.workspace { display: flex; align-items: center; gap: 7px; padding-inline: 8px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.workspace i { width: 14px; height: 14px; border-radius: 4px; background: var(--accent); }
.row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: calc(var(--control) - 3px);
    padding-inline: 9px;
    border-radius: calc(var(--radius) * 1.75);
    white-space: nowrap;
}
.row[data-on=true] { background: color-mix(in oklab, var(--accent) 18%, transparent); color: var(--ink); font-weight: 600; }
.bar { display: flex; align-items: center; min-width: 0; padding-inline: 10px 14px; }
.group { display: flex; align-items: center; min-width: 0; }
.tabs { flex: 1; justify-content: center; gap: 3px; }
.tab { padding-inline: 11px; color: var(--quiet); }
.name { overflow: hidden; text-overflow: ellipsis; }
.name small { display: block; font-size: .85em; font-weight: 400; color: var(--quiet); }
/* With the workspace in the same row there's room for two. */
.bar:has(.workspace) .tab:last-child { display: none; }
[data-side] .bar .tab:last-child { display: flex; }
.close, .menu { flex: none; width: 14px; height: 14px; opacity: .7; }
.page {
    grid-column: 2;
    min-width: 0;
    margin: 0 var(--inset) var(--inset);
    padding: 1.75rem 1.5rem 0;
    overflow: hidden;
    border-radius: var(--sheet-radius);
    background: var(--surface);
    box-shadow: var(--shadow);
}
/* The text goes on under the edge. */
.page { position: relative; }
.page::after { content: ''; position: absolute; inset: auto 0 0; height: 2.5rem; background: linear-gradient(transparent, var(--surface)); }
.note { max-width: calc(var(--measure) * .72); margin-inline: auto; font: 400 var(--note-size) / var(--leading) var(--note-font); color: var(--ink); }
.note strong { display: block; margin-bottom: .45em; font-size: 1.65em; line-height: 1.2; font-weight: 650; letter-spacing: -.02em; }
.note p { margin-bottom: .75em; }
.note u { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 3px; }
.note code { padding: .12em .4em; border-radius: calc(var(--radius) + 2px); background: color-mix(in oklab, var(--ink) 9%, transparent); font: .86em var(--code-font); }

[data-side] { grid-template: minmax(0, 1fr) / min(var(--rail), 36%) minmax(0, 1fr); }
[data-side=right] { grid-template-columns: minmax(0, 1fr) min(var(--rail), 36%); }
[data-side] .bar { flex-direction: column; align-items: stretch; gap: 6px; padding: 9px 0 9px 9px; }
[data-side] .bar .group { justify-content: space-between; }
[data-side] .bar .tabs { flex: none; flex-direction: column; align-items: stretch; gap: 2px; }
[data-side] .tab { height: auto; min-height: calc(var(--control) - 3px); padding-block: 4px; }
[data-side] .tab .name { flex: 1; }
[data-side] .page { margin-block-start: var(--inset); }
[data-side=right] .bar { order: 1; padding: 9px 9px 9px 0; }
[data-side=right] .page { grid-column: 1; grid-row: 1; }

/* Beside another, as in a shared theme's review: the page and the tabs, half the size. */
.small { height: 9rem; grid-template-columns: 0 minmax(0, 1fr); border-radius: .5rem; font-size: 9px; box-shadow: none; }
.small .files, .small .workspace, .small .tab:last-child { display: none; }
.small .page { padding: .875rem .75rem 0; }
.small .note { font-size: 11px; }
.small[data-side] { grid-template-columns: 34% minmax(0, 1fr); }
.small[data-side=right] { grid-template-columns: minmax(0, 1fr) 34%; }

@container (width < 34rem) {
    .stage:not([data-side]) { grid-template-columns: 0 minmax(0, 1fr); }
    .files, .tab:last-child { display: none; }
    .page { padding-inline: 1.125rem; }
}
@media (prefers-reduced-motion: reduce) { .stage { transition: none; } }
</style>
