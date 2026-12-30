<script setup lang="ts">
import {ScrollAreaRoot, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport} from "reka-ui";
import type {ViewerLayoutEmits, ViewerLayoutProps} from "#shared/plugin/components";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useScrollEdges} from "~/composables/utility/useScrollFade";
import {statusItems} from "~/utils/views";
import {SHOWN_VIEWER} from "~/utils/viewers";

/**
 * Flexible layout wrapper for different viewer/editor types.
 *
 * Supports:
 * - Different scroll behaviors (vertical, both, none)
 * - Optional header with breadcrumbs
 * - Optional status bar
 * - Customizable content area
 * - Different alignment strategies
 */

// Viewers wrap themselves in this, and `SessionTab` hands every viewer the same `ViewerProps`; what a viewer doesn't
// declare falls through to here. This renders a fragment, so such attrs could never land anywhere: dropped, instead
// of a Vue warning per viewer.
defineOptions({inheritAttrs: false})

const fileName = defineModel<string>('fileName')
// The workspace's own view settings, when it overrides them.
const {effective} = useSettingsScope()
const statusBarDisplayMode = computed(() => effective.value?.viewConfig.editorPanel.showStatusBar)
// The viewer's registered status items (default: viewers that load text): `bar` ones in the status bar after the
// viewer's own, `side` ones (the line outline) over the content's right edge. None until their props are ready.
const shown = inject(SHOWN_VIEWER, null)
const markdown = computed(() => shown?.viewer.value?.id === 'markdown')
const status = computed(() => shown?.status.value)
const items = computed(() => {
    const viewer = shown?.viewer.value
    if (!viewer || !status.value) return []
    return [...statusItems.items.values()].filter(item => item.viewers?.includes(viewer.id) ?? viewer.loadsText)
})
const barItems = computed(() => items.value.filter(item => (item.placement ?? 'bar') === 'bar'))
const sideItems = computed(() => items.value.filter(item => item.placement === 'side'))

// One header row for both root variants: left slot, breadcrumbs always centered, right slot.
const [DefineHeaderRow, HeaderRow] = createReusableTemplate()
// Published to plugins as `ViewerLayout` (`ViewerLayoutProps`); `fileName` is its model.
const props = withDefaults(defineProps<Omit<ViewerLayoutProps, 'fileName'>>(), {
    // Defaults
    showHeader: true,
    showBreadcrumbs: true,
    renaming: false,
    filePath: '',
    scrollMode: 'vertical',
    showScrollbar: true,
    showStatusBar: true,
    contentAlignment: 'center',
    contentMaxWidth: 'max-w-2xl',
    contentPadding: true,
    cursorText: true,
    topSpacing: true,
    bottomSpacing: true,
})

const emit = defineEmits<Pick<ViewerLayoutEmits, 'on-rename'>>()

// Compute classes based on props
const contentClasses = computed(() => {
    const classes = ['flex flex-col', 'w-full']
    if (markdown.value) classes.push('note-page')

    // Alignment
    if (props.contentAlignment === 'center') {
        classes.push('items-center')
    } else if (props.contentAlignment === 'start') {
        classes.push('items-start')
    } else if (props.contentAlignment === 'stretch') {
        classes.push('items-stretch')
    }

    classes.push('justify-start')

    // Without scrolling, the content fills what the header spacing leaves, so views inside can be `h-full`.
    if (props.scrollMode === 'none') {
        classes.push('flex-1 min-h-0')
    }

    // Padding
    if (props.contentPadding) {
        classes.push('md:p-0')
    }

    // Spacing
    if (props.bottomSpacing) {
        classes.push('mb-32')
    }
    if (props.topSpacing) {
        classes.push('mt-10')
    }

    // Cursor
    if (props.cursorText) {
        classes.push('cursor-text')
    }

    return classes.join(' ')
})

const viewport = useTemplateRef<{ viewportElement: HTMLElement }>('viewport')
const edges = useScrollEdges(() => viewport.value?.viewportElement)
</script>

<template>
    <DefineHeaderRow>
        <div data-part="tools" class="group/header w-full h-full flex items-center p-2 relative">
            <slot name="header-left"/>
            <div class="grow" v-if="!markdown || !showBreadcrumbs"/>
            <!-- The filename stays in the tools, not a second title above the note's own heading. -->
            <div
                v-if="showBreadcrumbs"
                data-part="breadcrumbs"
                class="flex items-center opacity-0 group-hover/header:opacity-100 focus-within:opacity-100 motion-safe:transition-opacity"
                :class="markdown ? 'flex-1 min-w-0 overflow-x-auto no-scrollbar justify-center-safe' : 'absolute inset-y-0 left-1/2 -translate-x-1/2 max-w-1/2 justify-center'"
            >
                <EditorHeaderBreadcrumbs
                    :renaming="renaming"
                    v-model="fileName"
                    :relativeFilePath="filePath"
                    @on-rename="(oldValue, newValue) => emit('on-rename', oldValue, newValue)"
                    class="w-fit"
                />
            </div>
            <slot name="header-right"/>
        </div>
    </DefineHeaderRow>

    <!-- Root container with conditional scroll. Sized by its container (the editor's pane), not the window: the bottom
    area can take part of the height. -->
    <div
        v-if="scrollMode === 'none'"
        class="w-full h-full flex flex-col relative"
        :class="ui?.root"
    >
        <!-- Header (no scroll) -->
        <div v-if="showHeader" class="absolute z-10 bg-linear-to-t from-transparent via-default to-default left-0 right-0 top-0 h-10">
            <HeaderRow/>
        </div>

        <!-- Content (no scroll) -->
        <div :class="contentClasses">
            <slot :content-width-class="contentMaxWidth"/>
        </div>

        <!-- Status bar (no scroll) -->
        <div v-if="showStatusBar" class="bg-default absolute z-10 left-0 right-0 bottom-0 h-fit">
            <div class="bg-submuted inline-flex justify-center items-center w-full border-t border-default p-1 px-3 pb-1.5">
                <slot name="status-bar"/>
                <PluginMount v-for="item in barItems" :key="item.id" :ui="item" :props="status!"/>
            </div>
        </div>

        <!-- Side items -->
        <div v-if="sideItems.length" class="absolute right-8 top-1/2 -translate-y-1/2 z-10">
            <PluginMount v-for="item in sideItems" :key="item.id" :ui="item" :props="status!"/>
        </div>
    </div>

    <!-- Root container with scroll -->
    <ScrollAreaRoot
        v-else
        class="w-full h-full flex flex-col relative"
        :class="{'markdown-sheet': markdown}"
    >
        <!-- The note scrolls between its tools and status and dissolves into both; other viewers run under their header. -->
        <div v-if="showHeader" :class="markdown ? 'h-10 shrink-0' : 'absolute z-10 bg-linear-to-t from-transparent via-default to-default left-0 right-0 top-0 h-10'">
            <HeaderRow/>
        </div>

        <div class="relative flex-1 min-h-0">
            <ScrollAreaViewport ref="viewport" data-part="paper" :class="['size-full', cursorText && 'cursor-text']">
                <div :class="contentClasses">
                    <slot :content-width-class="contentMaxWidth"/>
                </div>
            </ScrollAreaViewport>

            <!-- Drawn over the text, not a mask on it: a mask would cut off the editor's own menus and tooltips. -->
            <div class="edge edge-top" :data-shown="edges.top" aria-hidden="true"/>
            <div class="edge edge-bottom" :data-shown="edges.bottom" aria-hidden="true"/>

            <ScrollAreaScrollbar v-if="showScrollbar" class="scrollbar w-3" orientation="vertical">
                <ScrollAreaThumb class="thumb"/>
            </ScrollAreaScrollbar>
            <ScrollAreaScrollbar v-if="showScrollbar && scrollMode === 'both'" class="scrollbar h-3 flex-col" orientation="horizontal">
                <ScrollAreaThumb class="thumb"/>
            </ScrollAreaScrollbar>
        </div>

        <!-- Status bar (with scroll) -->
		<div
			v-if="showStatusBar"
			:class="[
				'group/sb z-10 flex justify-center items-end',
				markdown ? 'note-status relative shrink-0' : 'absolute left-0 right-0 bottom-2',
				statusBarDisplayMode == 'always-hidden' ? 'hidden' : ''
			]"
		>
			<!-- iOS-style home indicator pill (only in show-on-hover mode) -->
			<div
				v-if="statusBarDisplayMode == 'show-on-hover'"
				class="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1.5 w-16 rounded-full bg-muted transition duration-300 group-hover/sb:opacity-0 group-hover/sb:scale-x-200"
			/>

			<!-- Actual status bar -->
			<div
				:class="[
					'bg-submuted inline-flex justify-start items-center w-fit border border-default p-1 px-3 pb-1.5 rounded-md origin-bottom transition duration-300 backdrop-blur-lg',
					statusBarDisplayMode == 'show-on-hover'
					? 'opacity-0 translate-y-1 group-hover/sb:h-fit scale-0 group-hover/sb:opacity-100 group-hover/sb:translate-y-0 group-hover/sb:scale-100'
					: ''
				]"
			>
				<slot name="status-bar" />
				<PluginMount v-for="item in barItems" :key="item.id" :ui="item" :props="status!"/>
			</div>
		</div>

        <!-- Side items -->
        <div v-if="sideItems.length" data-part="side-status" class="absolute right-8 top-1/2 -translate-y-1/2 z-10">
            <PluginMount v-for="item in sideItems" :key="item.id" :ui="item" :props="status!"/>
        </div>
    </ScrollAreaRoot>
</template>

<style scoped>
/* The editor keeps its caret clear of these (`scrollMargins` in `useActiveEditorExtensions`). */
.edge {
    position: absolute;
    inset-inline: 0;
    z-index: 5;
    pointer-events: none;
    opacity: 0;
    transition: opacity 200ms ease;
}
.edge[data-shown=true] { opacity: 1; }
.edge::before {
    content: '';
    position: absolute;
    inset: 0;
    -webkit-backdrop-filter: blur(2px);
    backdrop-filter: blur(2px);
}
/* Solid for the first few pixels and easing off, so the line crossing the edge is gone before it's cut. */
.edge { --ease-off: var(--ui-bg) 20%, color-mix(in oklab, var(--ui-bg) 72%, transparent) 45%, color-mix(in oklab, var(--ui-bg) 28%, transparent) 72%, transparent; }
.edge-top { top: 0; height: 56px; background: linear-gradient(var(--ease-off)); }
.edge-top::before { mask-image: linear-gradient(#000, transparent); }
.edge-bottom { bottom: 0; height: 64px; background: linear-gradient(to top, var(--ease-off)); }
.edge-bottom::before { mask-image: linear-gradient(transparent, #000); }

.scrollbar {
    display: flex;
    z-index: 20;
    padding: 4px;
    cursor: default;
    user-select: none;
    touch-action: none;
}
.thumb { flex: 1; border-radius: 9999px; background: var(--scroll-thumb); }
.scrollbar:hover .thumb, .thumb:active { background: var(--scroll-thumb-active); }

.markdown-sheet { container-type: inline-size; }
.markdown-sheet [data-part=tools] {
    color: var(--vertex-hint);
    padding-inline: clamp(4px, 2cqw, 14px);
    overflow-x: auto;
    scrollbar-width: none;
}
.markdown-sheet [data-part=tools] :deep(button:not([aria-pressed=true])) { color: inherit; }
.markdown-sheet [data-part=breadcrumbs] { transition-duration: var(--vertex-feedback); }
.note-page {
    padding-inline: clamp(24px, 8cqw, 82px);
    margin-top: clamp(8px, 9vh - 2.5rem, 48px);
}
.markdown-sheet [data-part=side-status] {
    right: 12px;
    max-width: calc(min(8cqw, 82px) - 12px);
    max-height: calc(100% - 6rem);
    overflow: auto;
    scrollbar-width: none;
}

/* A real flex row, so even a taller plugin status bar never covers the last line. */
.note-status > div:last-child {
    max-width: 100%;
    overflow-x: auto;
    color: var(--vertex-hint);
    background: var(--ui-bg);
    border: 0;
    border-radius: 0;
    padding-bottom: 8px;
}

@container (width < 500px) {
    .note-page { padding-inline: 16px; }
    .markdown-sheet [data-part=side-status] { display: none; }
}
</style>
