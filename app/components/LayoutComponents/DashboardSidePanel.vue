<script setup lang="ts">
import type {MaybeRefOrGetter, ShallowRef} from "vue";
import {SplitterGroup, SplitterPanel} from "reka-ui";
import PanelDivider from "./PanelDivider.vue";
import type {PanelSide} from "#shared/types/app/settings";
import WorkspaceSwitcher from "~/components/WorkspaceSwitcher.vue";
import PanelButtons from "~/components/LayoutComponents/PanelButtons.vue";
import PanelPane from "~/components/LayoutComponents/PanelPane.vue";
import {SESSION_PANELS} from "~/composables/active/usePanels";
import {PANEL_DRAG, usePanelDrag} from "~/composables/utility/usePanelDrag";
import type {PanelViewAction} from "#shared/plugin/api";
import {panelViews} from "~/utils/panelViews";

/**
 * One side panel (left or right): its panes stacked (split by the layout's `split` slots, resized by dragging between
 * them), each showing one view from the registry (`app/utils/panelViews.ts`, see `PanelPane`). The left header can
 * host the workspace switcher; the right holds its first pane's buttons (or, with `strip`, its name and actions).
 */
const props = defineProps<{ side: PanelSide, dockWorkspace?: boolean }>()
const emit = defineEmits<{'resize-start': []}>()
// Start local persistence from the prior Nuxt UI cookie, if this device has one.
const legacy = useCookie<{size: number}>(`dashboard-sidebar-${props.side}`, {readonly: true}).value?.size
const initial = legacy && legacy >= 12 && legacy <= 30 ? legacy : props.side === 'left' ? 15 : 13

const {t} = useI18n()
const panels = inject(SESSION_PANELS)!
// One drag state for the window, so a slot can go from one list to another.
const drag = inject(PANEL_DRAG, () => usePanelDrag(panels.move), true)

const state = computed(() => panels.areas.value[props.side])
const strip = computed(() => panels.style.value === 'strip')
const kbds = computed(() => panels.kbdsOf(props.side))

// Each pane's slot for its view's header actions, by position; owned here so the header can draw the first pane's.
const actionSlots: ShallowRef<MaybeRefOrGetter<PanelViewAction[]> | undefined>[] = []
const actionsOf = (index: number) => (actionSlots[index] ??= shallowRef())
const first = computed(() => state.value.panes[0])
const firstActions = computed(() => toValue(actionsOf(0).value) ?? [])
const firstLabel = computed(() => {
    const view = first.value && panelViews.get(first.value.active)
    return view ? t(view.label) : ''
})
</script>

<template>
    <!-- UDashboardSidebar, not UDashboardPanel: a panel goes full-width below `lg`. `root: flex` undoes the sidebar's
    own `hidden lg:flex`; without a toggle its mobile menu never opens. Not `collapsible`: the collapsed state is ours.
    Stable ids keep each resized width across windows and launches. -->
    <UDashboardSidebar
        :data-part="side"
        :data-open="state.open"
        :inert="!state.open"
        :id="side"
        :side
        data-tauri-drag-region
        :min-size="12"
        :max-size="30"
        :default-size="initial"
        :toggle="false"
        resizable
        :ui="{ root: 'flex min-w-0 border-none', header: 'contents', body: 'ps-2 pe-0 py-0 gap-0' }"
    >
        <template #resize-handle="{ onMouseDown, onTouchStart, onDoubleClick }">
            <UDashboardResizeHandle
                :inert="!state.open"
                :class="['block after:absolute after:inset-y-0 after:w-px hover:after:bg-primary after:transition-colors', side === 'left' ? 'after:right-0' : 'after:left-0']"
                @mousedown="onMouseDown($event); emit('resize-start')"
                @touchstart="onTouchStart($event); emit('resize-start')"
                @dblclick="onDoubleClick"
            />
        </template>
        <template #header>
            <!-- `deep`: Tauri drags from anywhere inside, the navbar's own slot wrappers and gaps too (it can't mark
            those); buttons and other controls still click. -->
            <UDashboardNavbar :toggle="false" :ui="{ root: 'border-none h-(--ui-header-height) px-2 sm:px-2 gap-0 w-full', center: 'flex flex-1 min-w-0 items-center gap-1', left: 'hidden', right: 'hidden' }" data-tauri-drag-region="deep">
                <template v-if="side === 'left'">
                    <WorkspaceSwitcher v-if="dockWorkspace"/>
                </template>
                <template v-else-if="first">
                    <span v-if="strip" class="ps-1 text-sm font-medium text-toned truncate">{{ firstLabel }}</span>
                    <div class="grow"/>
                    <template v-if="strip">
                        <UTooltip v-for="action in firstActions" :key="action.id" :text="action.label" :content="{ side: 'bottom' }">
                            <UButton color="neutral" variant="ghost" size="xs" class="text-muted" :icon="action.icon" :aria-label="action.label" :disabled="action.disabled" :data-panel-action="action.id" @click="action.onSelect()"/>
                        </UTooltip>
                    </template>
                    <PanelButtons
                        v-else
                        list="right"
                        variant="pills"
                        :slots="first.slots"
                        :end="first.end"
                        :active="[first.active]"
                        open
                        :drag
                        :menu="index => panels.slotMenu('right', index, first)"
                        :kbds
                        @select="id => panels.select('right', id)"
                    />
                </template>
            </UDashboardNavbar>
        </template>
        <template #default>
            <!-- Sizes are kept per side and set of panes (`localStorage`), shared by every window like the widths. -->
            <SplitterGroup direction="vertical" :auto-save-id="`vertex-panes-${side}`" class="flex-1 min-h-0">
                <template v-for="(pane, index) in state.panes" :key="index">
                    <PanelDivider
                        v-if="index > 0"
                        :open="state.open"
                        class="relative shrink-0 my-1 h-px bg-default transition-colors data-[state=hover]:bg-primary data-[state=drag]:bg-primary after:absolute after:inset-x-0 after:-inset-y-1.5 cursor-ns-resize"
                    />
                    <SplitterPanel :id="`${side}-pane-${index}`" :order="index" :min-size="10">
                        <PanelPane :area="side" :pane :actions="actionsOf(index)" :in-header="side === 'right' && index === 0"/>
                    </SplitterPanel>
                </template>
            </SplitterGroup>
        </template>
    </UDashboardSidebar>
</template>
