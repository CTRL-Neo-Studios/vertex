<script setup lang="ts">
import type {MaybeRefOrGetter, ShallowRef} from "vue";
import type {PanelArea} from "#shared/types/app/settings";
import PanelButtons from "~/components/LayoutComponents/PanelButtons.vue";
import {SESSION_PANELS, type PanelPaneState} from "~/composables/active/usePanels";
import {PANEL_DRAG, usePanelDrag} from "~/composables/utility/usePanelDrag";
import {useScrollFade} from "~/composables/utility/useScrollFade";
import type {PanelViewAction, PanelViewProps} from "#shared/plugin/api";
import {PANEL_ACTIONS, panelViews} from "~/utils/panelViews";
import {pluginSession} from "~/utils/plugins/runtime";
import {paneRules} from "~/utils/views";
import {comeIn} from "#shared/plugin/motion";

/**
 * One pane of a panel: its view buttons, a row with the view's name and header actions, and the view. On a side: a
 * grid or list on the left, pills on the right (the strips hold them in the `strip` style), and on macOS the right side's first
 * pane has its buttons, name and actions in the panel's header instead (`inHeader`), drawn by `DashboardSidePanel`. At the
 * bottom: one compact row with the pills (the left strip holds them in the `strip` style), name, actions and
 * `#trailing` (the area's collapse button).
 */
const props = defineProps<{
    area: PanelArea
    pane: PanelPaneState
    /** This pane's slot for its view's `usePanelActions`; the panel owns it, so its header can draw them too. */
    actions: ShallowRef<MaybeRefOrGetter<PanelViewAction[]> | undefined>
    inHeader?: boolean
}>()

const {t} = useI18n()
const panels = inject(SESSION_PANELS)!
const drag = inject(PANEL_DRAG, () => usePanelDrag(panels.move), true)
/** This pane's actions slot: written by its view (and cleared below), read by this pane's and the panel's header. */
const slot = props.actions
provide(PANEL_ACTIONS, slot)

const strip = computed(() => panels.style.value === 'strip')
const kbds = computed(() => panels.kbdsOf(props.area))
const view = computed(() => panelViews.get(props.pane.active))
// Views draw once the session is ready (`pluginSession`), so they always get it; `actions` fills this pane's slot, as
// `usePanelActions` does.
const viewProps = computed<PanelViewProps | undefined>(() => {
    const session = pluginSession()
    return session && {
        session,
        placement: 'panel',
        actions: list => {
            slot.value = list
        },
    }
})
// A view's actions leave with it (a component's `usePanelActions` clears its own; a `mount` view's are cleared here).
watch(() => props.pane.active, () => {
    slot.value = undefined
})
const actions = computed(() => toValue(props.actions.value) ?? [])
// Keep the action row's height stable between views. In strip mode the right panel's header already draws
// the first pane's name and actions.
const showBar = computed(() => !props.inHeader || !strip.value)
const barLabel = computed(() => (strip.value || props.area === 'right') && view.value ? t(view.value.label) : '')
/** The rest of the row is a window drag region, optionally with a plugin's rule (Now Playing's line). */
const rule = computed(() => {
    const def = [...paneRules.items.values()][0]
    const session = pluginSession()
    return def && session && {def, props: {area: props.area, session}}
})

// Another view comes in from the side its button is on, or from above or below where the buttons are under each other.
const box = useTemplateRef<HTMLElement>('box')
watch(() => props.pane.active, (now, was) => {
    const at = (id: string) => props.pane.slots.findIndex(({slot}) => slot === id)
    const side = at(was) < 0 ? 0 : Math.sign(at(now) - at(was))
    if (box.value) comeIn(box.value, side, strip.value || (props.area === 'left' && panels.navigation.value === 'list'))
}, {flush: 'post'})

const scrollAreaRef = useTemplateRef<{ $el: HTMLElement }>('scrollAreaRef')
const fade = useScrollFade(() => scrollAreaRef.value?.$el)
</script>

<template>
    <!-- On a side, the panel's padding is here, where a list can put its scrollbar in it (`panel-scroll`). -->
    <div :class="['h-full min-h-0 flex flex-col', area !== 'bottom' && 'pe-2 [--panel-gutter:-6px]']" data-tauri-drag-region>
        <div v-if="area === 'bottom'" data-part="bottom-row" class="flex items-center gap-1 h-8 shrink-0" data-flow data-tauri-drag-region>
            <PanelButtons
                v-if="!strip"
                list="bottom"
                variant="pills"
                :slots="pane.slots"
                :end="pane.end"
                :active="[pane.active]"
                open
                :drag
                :menu="index => panels.slotMenu('bottom', index, pane)"
                :kbds
                @select="id => panels.select('bottom', id)"
            />
            <span v-if="view" class="ps-1 text-[13px] font-medium text-default truncate select-none" data-tauri-drag-region>{{ t(view.label) }}</span>
            <UTooltip v-for="action in actions" :key="action.id" :text="action.label" :content="{ side: 'top' }">
                <UButton color="neutral" variant="ghost" size="xs" class="text-default" :icon="action.icon" :aria-label="action.label" :disabled="action.disabled" :data-panel-action="action.id" @click="action.onSelect()"/>
            </UTooltip>
            <div class="relative flex-1 self-stretch ms-1" data-tauri-drag-region>
                <PluginMount v-if="rule" class="absolute inset-0" :ui="rule.def" :props="rule.props"/>
            </div>
            <UTooltip v-if="view?.tab" :text="t('app.panels.openInTab')" :content="{ side: 'top' }">
                <UButton color="neutral" variant="ghost" size="xs" class="text-default" icon="i-lucide-square-arrow-out-up-left" :aria-label="t('app.panels.openInTab')" @click="panels.openInTab(pane.active)"/>
            </UTooltip>
            <slot name="trailing"/>
        </div>
        <template v-else-if="!strip">
            <PanelButtons
                v-if="area === 'left'"
                class="min-h-0 max-h-[min(40%,12rem)] shrink-0 overflow-y-auto mb-1.5"
                list="left"
                :variant="panels.navigation.value"
                :columns="panels.columns.value"
                :slots="pane.slots"
                :end="pane.end"
                :active="[pane.active]"
                open
                :drag
                :menu="index => panels.slotMenu('left', index, pane)"
                :kbds
                @select="id => panels.select('left', id)"
            />
            <div v-else-if="!inHeader" class="flex items-center pb-1" data-tauri-drag-region>
                <div class="grow" data-tauri-drag-region/>
                <PanelButtons
                    list="right"
                    variant="pills"
                    :slots="pane.slots"
                    :end="pane.end"
                    :active="[pane.active]"
                    open
                    :drag
                    :menu="index => panels.slotMenu('right', index, pane)"
                    :kbds
                    @select="id => panels.select('right', id)"
                />
            </div>
        </template>
        <div v-if="area !== 'bottom' && showBar" class="flex items-center gap-0.5 px-1 pb-1 min-h-7" data-flow data-tauri-drag-region>
            <span v-if="barLabel" class="text-[13px] font-medium text-default truncate select-none" data-tauri-drag-region>{{ barLabel }}</span>
            <UTooltip v-for="action in actions" :key="action.id" :text="action.label" :content="{ side: 'bottom' }">
                <UButton color="neutral" variant="ghost" size="xs" class="text-default" :icon="action.icon" :aria-label="action.label" :disabled="action.disabled" :data-panel-action="action.id" @click="action.onSelect()"/>
            </UTooltip>
            <div class="relative flex-1 self-stretch ms-1" data-tauri-drag-region>
                <PluginMount v-if="rule" class="absolute inset-0" :ui="rule.def" :props="rule.props"/>
            </div>
            <UTooltip v-if="view?.tab" :text="t('app.panels.openInTab')" :content="{ side: 'bottom' }">
                <UButton color="neutral" variant="ghost" size="xs" class="text-default" icon="i-lucide-square-arrow-out-up-left" :aria-label="t('app.panels.openInTab')" @click="panels.openInTab(pane.active)"/>
            </UTooltip>
        </div>
        <!-- The view's box: views size themselves to it (`h-full`, `flex-1`). -->
        <div ref="box" class="relative flex-1 min-h-0 flex flex-col" data-flow>
            <UScrollArea
                v-if="view?.scroll"
                ref="scrollAreaRef"
                orientation="vertical"
                :class="['panel-scroll h-full relative', fade]"
                data-tauri-drag-region
            >
                <div class="w-full">
                    <PluginMount v-if="viewProps" :key="view.id" :ui="view" :props="viewProps" class="w-full h-full mt-2"/>
                </div>
            </UScrollArea>
            <PluginMount v-else-if="viewProps && view && (view.component || view.mount)" :key="view.id" :ui="view" :props="viewProps"/>
        </div>
    </div>
</template>
