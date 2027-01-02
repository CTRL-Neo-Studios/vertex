<script setup lang="ts">
/** The base's toolbar, as Obsidian lays it out: the views menu and results on the left; Sort … New on the right. */
</script>

<template>
    <!-- In a note there may not be room for all of it: it scrolls. -->
    <div class="w-full flex shrink-0 items-center gap-0.5 overflow-x-auto no-scrollbar fade-edges px-2 py-1 [&>button]:shrink-0">
        <BasesViewsMenu/>
        <BasesResultsMenu/>
        <div class="grow"/>
        <BasesSortMenu/>
        <BasesGroupMenu/>
        <BasesFilterMenu/>
        <BasesPropertiesMenu/>
        <BasesSearch/>
        <BasesNewItem/>
    </div>
</template>
