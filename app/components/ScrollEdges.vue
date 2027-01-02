<script setup lang="ts">
/**
 * The fades over the ends of a scrolling area (`useScrollEdges`), in a positioned box around it. Drawn over the
 * content, not a mask on it (`useScrollFade`): a mask would cut off menus and tooltips inside the area, and fade
 * whatever sticks to its top (`z-10` stays above these).
 */
defineProps<{ edges: { top: boolean, bottom: boolean } }>()
</script>

<template>
    <div class="edge edge-top" :data-shown="edges.top" aria-hidden="true"/>
    <div class="edge edge-bottom" :data-shown="edges.bottom" aria-hidden="true"/>
</template>

<style scoped>
/* Solid for the first few pixels and easing off, so the line crossing the edge is gone before it's cut. */
.edge {
    --ease-off: var(--ui-bg) 20%, color-mix(in oklab, var(--ui-bg) 72%, transparent) 45%, color-mix(in oklab, var(--ui-bg) 28%, transparent) 72%, transparent;
    position: absolute;
    inset-inline: 0;
    z-index: 5;
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--vertex-feedback) ease;
}
.edge[data-shown=true] { opacity: 1; }
.edge::before {
    content: '';
    position: absolute;
    inset: 0;
    -webkit-backdrop-filter: blur(2px);
    backdrop-filter: blur(2px);
}
.edge-top { top: 0; height: 56px; background: linear-gradient(var(--ease-off)); }
.edge-top::before { mask-image: linear-gradient(#000, transparent); }
.edge-bottom { bottom: 0; height: 64px; background: linear-gradient(to top, var(--ease-off)); }
.edge-bottom::before { mask-image: linear-gradient(transparent, #000); }
</style>
