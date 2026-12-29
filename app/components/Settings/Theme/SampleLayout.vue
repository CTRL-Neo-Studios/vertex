<script setup lang="ts">
import type {ThemeLayout} from '#shared/utils/themeLayout'

const {layout, miniature, replay = 0} = defineProps<{layout: ThemeLayout, miniature?: boolean, replay?: number}>()
const {t} = useI18n()
const nav = computed(() => layout.navigation)
const groups = computed(() => nav.value.kind === 'row' ? nav.value.items : nav.value.content.items)
</script>

<template>
    <span
        class="sample" :class="{miniature}" :data-theme-nav="nav.kind"
        :data-side="nav.kind === 'rail' ? nav.side : undefined"
        :style="nav.kind === 'rail' ? {'--rail': `${nav.width * (miniature ? .25 : .6)}px`} : undefined"
    >
        <span :key="replay" class="navigation" :class="{replaying: replay}">
            <span v-for="(group, i) in groups" :key="i" class="controls" :class="{tabs: group === 'tabs'}">
                <template v-for="control in typeof group === 'string' ? [group] : group.items" :key="control">
                    <UIcon v-if="control === 'workspace'" name="i-lucide-folder-open" aria-hidden="true"/>
                    <slot v-else-if="control === 'tabs-menu'" name="menu">
                        <UIcon name="i-lucide-chevron-down" aria-hidden="true"/>
                    </slot>
                    <span v-else class="tab" aria-hidden="true">
                        <template v-for="(part, index) in layout.tab.items" :key="index">
                            <UIcon v-if="part === 'icon'" name="i-lucide-file-text" class="shrink-0"/>
                            <UIcon v-else-if="part === 'close'" name="i-lucide-x" class="shrink-0 opacity-60"/>
                            <span v-else-if="part === 'status'" class="signal"/>
                            <span v-else class="truncate" :data-part="miniature ? undefined : 'tab-title'">
                                {{ t('app.settings.gallery.title') }}
                                <small v-if="typeof part !== 'string'" class="block truncate opacity-80">{{ t('app.settings.gallery.collection') }}</small>
                            </span>
                        </template>
                    </span>
                </template>
            </span>
        </span>
        <span class="paper"><slot/></span>
    </span>
</template>

<style scoped>
.sample {
    --accent: var(--ui-primary);
    --gap: 6px;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    color: var(--ui-text-highlighted);
    background: var(--vertex-ground);
}
.navigation, .controls, .tab { display: flex; align-items: center; gap: var(--gap); min-width: 0; }
.navigation { padding: var(--gap); font-size: var(--text-xs); }
.controls { justify-content: space-between; }
.tabs { flex: 1; }
.tab {
    padding: 0 var(--gap);
    min-height: var(--vertex-control-height);
    font-weight: 600;
    border-radius: calc(2 * var(--ui-radius));
    background: color-mix(in oklab, var(--accent) 11%, transparent);
}
.signal { flex: none; width: .5em; height: .5em; border-radius: 50%; background: var(--accent); }
.paper {
    display: block;
    min-width: 0;
    min-height: 0;
    flex: 1;
    margin: 0 var(--vertex-inset) var(--vertex-inset);
    overflow: auto;
    background: var(--ui-bg);
    border-radius: var(--vertex-sheet-radius);
    box-shadow: var(--vertex-elevation);
}
[data-side=left] { flex-direction: row; }
[data-side=right] { flex-direction: row-reverse; }
[data-side] .navigation { width: min(var(--rail), 36%); flex-direction: column; align-items: stretch; }
[data-side] .tabs { align-items: start; }
[data-side] .paper { margin-block-start: var(--vertex-inset); }
.miniature { --gap: 4px; }
.miniature .navigation { font-size: 10px; }
.miniature .controls > :not(.tab) { flex: none; }
.miniature .paper { overflow: hidden; padding: 8px; }
.miniature .tab { min-height: 1.85em; gap: 2px; padding-inline: 2px; }

/* Clip only the moving edge; the paragraph keeps its measure throughout the replay. */
@media (prefers-reduced-motion: no-preference) {
    .replaying { --clip: inset(0 0 100%); }
    :root:not([data-reduce]) .replaying {
        animation: reveal var(--enter) var(--ease) calc(var(--exit) + 140ms) backwards, retract var(--exit) var(--ease);
    }
    [data-side=left] .replaying { --clip: inset(0 100% 0 0); }
    [data-side=right] .replaying { --clip: inset(0 0 0 100%); }
}
@keyframes retract { from { clip-path: inset(0); } to { clip-path: var(--clip); } }
@keyframes reveal { from { clip-path: var(--clip); } to { clip-path: inset(0); } }
</style>
