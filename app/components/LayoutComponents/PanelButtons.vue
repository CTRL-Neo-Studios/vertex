<script setup lang="ts">
import type {ContextMenuItem} from "@nuxt/ui";
import type {PanelSlot, PanelViewId} from "#shared/types/app/settings";
import type {PanelList} from "#shared/utils/panelLayout";
import type {PanelDrag} from "~/composables/utility/usePanelDrag";
import {useScrollFade} from "~/composables/utility/useScrollFade";
import {panelViews} from "~/utils/panelViews";
import {slideMark} from "#shared/plugin/motion";

/**
 * One list of panel view buttons: `grid` or `list` on the left, `list` in Settings, `pills` in a right or bottom
 * header, or `strip` at a window edge. Buttons, separators and splits drag (`drag`, shared by the lists that
 * trade slots) and have a right-click menu (`menu`, by the slot's
 * index in its list; none for the empty space). `slots` holds registered views only (and markers). A split (a new
 * pane) shows only in the strips and the Settings editor; elsewhere each pane has its own list.
 */
const props = defineProps<{
    list: PanelList
    /** The slots shown, with their index in the layout's list. */
    slots: { slot: PanelSlot, index: number }[]
    /** The layout list's length: where a drop past the last slot goes. */
    end: number
    variant: 'grid' | 'list' | 'pills' | 'strip'
    columns?: number
    /** The views shown: one per pane. */
    active?: readonly PanelViewId[]
    /** Whether the active view's panel shows (a strip marks it only then). */
    open?: boolean
    drag: PanelDrag
    menu: (index?: number) => ContextMenuItem[][]
    kbds?: Partial<Record<PanelViewId, string[]>>
}>()
const emit = defineEmits<{ select: [id: PanelViewId] }>()
const {t} = useI18n()

const menuIndex = ref<number>()
const items = computed(() => props.menu(menuIndex.value))
function targetMenu(event: Event) {
    const index = (event.target as Element).closest<HTMLElement>('[data-panel-slot]')?.dataset.panelSlot?.split(':')[1]
    menuIndex.value = index === undefined ? undefined : Number(index)
}
function openMenu(event: Event) {
    const slot = (event.target as Element).closest<HTMLElement>('[data-panel-slot]')
    if (!slot) return
    const rect = slot.getBoundingClientRect()
    slot.focus({preventScroll: true})
    slot.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: rect.left, clientY: rect.bottom,
    }))
}

const isActive = (id: PanelViewId) => !!props.active?.includes(id) && (props.variant !== 'strip' || props.open)
const view = (id: PanelViewId) => panelViews.get(id)!
// A strip's tooltips point away from its window edge; the bottom area's buttons sit in the left strip.
const tooltipSide = computed(() => props.variant === 'strip' ? (props.list === 'right' ? 'left' : 'right') : 'bottom')
const fullWidth = computed(() => props.variant === 'grid' || props.variant === 'list')

const buttons = useTemplateRef<HTMLElement>('buttons')
// One pane shows another view: its mark goes from that button to this. In a strip every pane has one.
let marked: Element[] = []
const pressed = () => [...buttons.value?.querySelectorAll('[aria-pressed=true]') ?? []]
onMounted(() => { marked = pressed() })
watch([() => props.active?.join(), () => props.open], () => {
    const now = pressed(), fresh = now.filter(button => !marked.includes(button)), gone = marked.filter(button => !now.includes(button))
    if (fresh.length === 1) slideMark(gone.length === 1 ? gone[0] : undefined, fresh[0]!)
    marked = now
}, {flush: 'post'})
// Drawn again in the new order: the places the drag gave them are theirs now.
onUpdated(() => { if (buttons.value) props.drag.settle(buttons.value) })
const fade = useScrollFade(() => props.variant === 'pills' ? buttons.value : null, {axis: 'x'})

// Let a mouse wheel reach pills off the end of a narrow header. Trackpads already scroll sideways.
function scrollPills(event: WheelEvent) {
    if (props.variant !== 'pills' || event.deltaX || event.ctrlKey) return
    const list = event.currentTarget as HTMLElement
    if (list.scrollWidth <= list.clientWidth) return
    event.preventDefault()
    list.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : list.clientHeight)
}
</script>

<template>
    <UContextMenu :items size="sm">
        <div
            :data-panel-list="list"
            :data-panel-end="end"
            :data-panel-variant="variant"
            ref="buttons"
            :style="variant === 'grid' ? { '--columns': columns } : undefined"
            class="relative"
            :class="{
                grid: 'grid',
                list: 'flex flex-col gap-1',
                pills: ['inline-flex items-center gap-0.5 min-w-8 min-h-7 overflow-x-auto no-scrollbar', fade],
                strip: 'flex flex-col items-center gap-1 min-h-8 overflow-y-auto no-scrollbar',
            }[variant]"
            @contextmenu.capture="targetMenu"
            @wheel="scrollPills"
            @keydown.shift.f10.stop.prevent="openMenu"
            @keydown.context-menu.stop.prevent="openMenu"
            v-on="drag.listeners"
            data-flow
            data-tauri-drag-region
        >
            <template v-for="s in slots" :key="s.index">
                <button
                    v-if="s.slot === 'separator' || s.slot === 'split'"
                    type="button"
                    :data-panel-slot="`${list}:${s.index}`"
                    data-tauri-drag-region="false"
                    draggable="true"
                    :class="['col-span-full shrink-0 flex items-center justify-center gap-2 cursor-grab', variant === 'pills' ? 'px-1 self-stretch' : 'py-1 w-full']"
                    aria-haspopup="menu"
                    :aria-label="t(`app.panels.${s.slot}`)"
                    @click="openMenu"
                >
                    <span v-if="s.slot === 'separator'" :class="['bg-accented', variant === 'pills' ? 'w-px h-4' : variant === 'strip' ? 'h-px w-6' : 'h-px w-full']"/>
                    <template v-else>
                        <span :class="['border-t border-dashed border-accented', variant === 'strip' ? 'w-6' : 'flex-1']"/>
                        <template v-if="variant === 'list'">
                            <span class="text-xs text-toned select-none">{{ t('app.panels.split') }}</span>
                            <span class="flex-1 border-t border-dashed border-accented"/>
                        </template>
                    </template>
                </button>
                <UTooltip v-else :text="t(view(s.slot).label)" :kbds="kbds?.[s.slot]" :content="{ side: tooltipSide }">
                    <UButton
                        :data-panel-slot="`${list}:${s.index}`"
                        data-part="panel-button"
                        data-tauri-drag-region="false"
                        draggable="true"
                        color="neutral"
                        variant="ghost"
                        :size="variant === 'pills' ? 'xs' : 'md'"
                        :icon="view(s.slot).icon"
                        :label="variant === 'list' ? t(view(s.slot).label) : undefined"
                        :aria-label="t(view(s.slot).label)"
                        :aria-pressed="active ? isActive(s.slot) : undefined"
                        :aria-haspopup="!active ? 'menu' : undefined"
                        :block="fullWidth"
                        :ui="fullWidth ? { leadingIcon: 'size-4' } : undefined"
                        :class="['panel-button sliding-mark shrink-0 select-none cursor-grab active:cursor-grabbing', {
                            grid: 'min-w-0 h-(--vertex-control-height) p-0 rounded-lg',
                            list: 'group min-w-0 h-(--vertex-control-height) text-[0.8125rem] justify-start',
                            pills: 'size-7 justify-center',
                            strip: 'size-8 justify-center',
                        }[variant]]"
                        @click="active ? emit('select', s.slot) : openMenu($event)"
                    >
                        <template v-if="variant === 'list' && kbds?.[s.slot]?.length" #trailing>
                            <span class="ms-auto flex items-center gap-px opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                                <UKbd v-for="kbd in kbds[s.slot]" :key="kbd" :value="kbd" size="sm" variant="soft" class="bg-accented/50"/>
                            </span>
                        </template>
                    </UButton>
                </UTooltip>
            </template>
        </div>
    </UContextMenu>
</template>

<style scoped>
[data-panel-variant=grid] {
    --gap: 4px;
    gap: var(--gap);
    /* Keep even an incomplete row on the same tracks. Fit fewer columns below a 3rem target. */
    grid-template-columns: repeat(auto-fill, minmax(min(100%, max(3rem, (100% + var(--gap)) / var(--columns) - var(--gap))), 1fr));
}

.panel-button {
    color: var(--vertex-hint);
    transition: background-color var(--vertex-feedback), color var(--vertex-feedback);
}

.panel-button[aria-pressed=true] {
    color: var(--ui-text-highlighted);
    &::before { background-color: color-mix(in oklab, var(--ui-text-highlighted) 10%, transparent); }
}

/* The left side's main buttons are outlined when selected, by the user's choice; elsewhere a fill says it. */
:is([data-panel-variant=grid], [data-panel-variant=list]) .panel-button[aria-pressed=true]::before {
    background-color: var(--ui-bg);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-primary) 48%, var(--vertex-edge));
}

/* While it's dragged its place stays free: the picture of it is under the pointer. */
[data-panel-slot][data-lifted] { opacity: 0; }

[data-panel-slot]:focus-visible {
    outline: 2px solid var(--ui-primary);
    outline-offset: -2px;
}
</style>
