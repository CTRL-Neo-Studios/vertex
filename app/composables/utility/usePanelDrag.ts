import type {InjectionKey} from "vue";
import type {PanelList, PanelSlotRef} from "#shared/utils/panelLayout";
import {play} from "#shared/plugin/motion";

export interface PanelDrag {
    listeners: Record<'dragstart' | 'dragover' | 'dragleave' | 'dragend' | 'drop', (event: DragEvent) => void>
    /** A list was drawn again: the order a drag showed in it is no longer needed. */
    settle(list: HTMLElement): void
}

const SLOT = '[data-panel-slot]'
const indexOf = (slot: HTMLElement) => Number(slot.dataset.panelSlot!.split(':')[1])
const slotsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(SLOT)]

/** A gap between cells belongs to the next cell. A row break, including a short row, belongs to the previous row's end. */
function gapTarget(list: HTMLElement, x: number, y: number) {
    const variant = list.dataset.panelVariant
    let previous: HTMLElement | undefined
    for (const slot of slotsOf(list)) {
        const box = slot.getBoundingClientRect()
        if (variant !== 'pills' && y < box.top) return previous ?? slot
        const inRow = variant === 'pills' || y <= box.bottom
        const inColumn = variant === 'list' || variant === 'strip' || x <= box.right
        if (inRow && inColumn) return slot
        previous = slot
    }
    return previous
}

/** WebKit says a drag has left an element also when it goes on to something inside it. */
export function stillOver({clientX: x, clientY: y, relatedTarget}: DragEvent, el: HTMLElement) {
    const {left, right, top, bottom} = el.getBoundingClientRect()
    return el.contains(relatedTarget as Node | null) || (x > left && x < right && y > top && y < bottom)
}

/** Whether the pointer is before a slot's middle, in reading order. By where the slot belongs, not where it's passing. */
function before(list: HTMLElement, slot: HTMLElement, x: number, y: number) {
    const home = list.getBoundingClientRect(), left = home.left + slot.offsetLeft - list.scrollLeft, top = home.top + slot.offsetTop - list.scrollTop
    const variant = list.dataset.panelVariant
    if (variant === 'pills') return x < left + slot.offsetWidth / 2
    // A separator spans the grid. It and a one-column grid use the same axis as a list.
    if (variant === 'grid' && slot.offsetWidth < list.clientWidth / 2) return y < top || (y <= top + slot.offsetHeight && x < left + slot.offsetWidth / 2)
    return y < top + slot.offsetHeight / 2
}

/**
 * One drag per window. In the list it started in, the others part where it would go (their CSS `order`: moving the dragged
 * element itself would end the drag). In another list a line shows where; it belongs to the actual target, not every
 * pane sharing the same layout list.
 */
export function usePanelDrag(drop: (from: PanelSlotRef, to: PanelSlotRef) => unknown): PanelDrag {
    let from: PanelSlotRef | undefined
    let to: PanelSlotRef | undefined
    let marker: HTMLElement | undefined
    let source: HTMLElement | undefined, home: HTMLElement | undefined

    /** Puts slots in `order` and moves each from where it's drawn. */
    function arrange(list: HTMLElement, order: HTMLElement[]) {
        const was = order.map(slot => slot.getBoundingClientRect())
        for (const [i, slot] of order.entries()) slot.style.order = String(i)
        const at = order.map(slot => {
            const {left, top} = slot.getBoundingClientRect()
            const [x = 0, y = 0] = getComputedStyle(slot).translate.split(' ').map(part => parseFloat(part) || 0)
            return {left: left - x, top: top - y}
        })
        for (const [i, slot] of order.entries()) {
            const x = was[i]!.left - at[i]!.left, y = was[i]!.top - at[i]!.top
            if (slot !== source && Math.abs(x) + Math.abs(y) > .5) play(slot, {translate: [`${x}px ${y}px`, '0px 0px']})
        }
    }
    /** As they are in the layout again. */
    function restore() {
        if (!home || !slotsOf(home).some(slot => slot.style.order)) return
        arrange(home, slotsOf(home))
        for (const slot of slotsOf(home)) slot.style.order = ''
    }

    function onDragstart(event: DragEvent) {
        const slot = (event.target as Element).closest<HTMLElement>(SLOT)
        if (!slot || !event.dataTransfer) return
        home = event.currentTarget as HTMLElement
        source = slot
        from = {list: home.dataset.panelList as PanelList, index: indexOf(slot)}
        event.dataTransfer.effectAllowed = 'move'
        // WebKit starts a drag only with some data set.
        event.dataTransfer.setData('text/plain', slot.dataset.panelSlot!)
        // After the browser has taken its picture.
        setTimeout(() => { if (source === slot) slot.dataset.lifted = '' })
    }

    function clearTarget() {
        if (marker) delete marker.dataset.panelDrop
        marker = undefined
        to = undefined
    }

    function part(list: HTMLElement, x: number, y: number) {
        const slots = slotsOf(list), order = slots.slice().sort((a, b) => Number(a.style.order) - Number(b.style.order))
        const others = order.filter(slot => slot !== source)
        const found = others.findIndex(slot => before(list, slot, x, y)), at = found < 0 ? others.length : found
        const next = others[at]
        // Past the last visible slot, keep any unseen entries before this pane's boundary.
        to = {list: list.dataset.panelList as PanelList, index: next ? indexOf(next) : Number(list.dataset.panelEnd)}
        others.splice(at, 0, source!)
        if (others.some((slot, i) => slot !== order[i])) arrange(list, others)
    }

    function onDragover(event: DragEvent) {
        if (!from) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
        const list = event.currentTarget as HTMLElement
        const {clientX: x, clientY: y} = event
        if (list === home && source?.isConnected) {
            clearTarget()
            return part(list, x, y)
        }
        restore()
        const direct = (event.target as Element).closest<HTMLElement>(SLOT)
        const slot = direct ?? gapTarget(list, x, y)
        let index = Number(list.dataset.panelEnd)
        let edge = 'top'
        if (slot) {
            const box = slot.getBoundingClientRect()
            const grid = list.dataset.panelVariant === 'grid'
            const sideways = list.dataset.panelVariant === 'pills' || (grid && box.width < list.clientWidth / 2)
            let after = sideways ? x > box.left + box.width / 2 : y > box.top + box.height / 2
            if (grid && (y < box.top || y > box.bottom)) after = y > box.bottom
            edge = sideways ? (after ? 'right' : 'left') : (after ? 'bottom' : 'top')
            // Past the last visible slot, keep any unseen entries before this pane's boundary.
            if (direct || !after || slot.nextElementSibling) index = indexOf(slot) + Number(after)
        }
        const target = slot ?? list
        if (marker === target && marker.dataset.panelDrop === edge && to?.index === index) return
        clearTarget()
        marker = target
        marker.dataset.panelDrop = edge
        to = {list: list.dataset.panelList as PanelList, index}
    }

    function onDragleave(event: DragEvent) {
        const list = event.currentTarget as HTMLElement
        if (stillOver(event, list)) return
        if (list === home) {
            to = undefined
            restore()
        } else if (marker && list.contains(marker)) clearTarget()
    }

    function onDragend() {
        clearTarget()
        restore()
        delete source?.dataset.lifted
        from = source = home = undefined
    }

    function onDrop(event: DragEvent) {
        const origin = from, destination = to, list = home
        if (!origin || !destination) return onDragend()
        event.preventDefault()
        clearTarget()
        delete source?.dataset.lifted
        from = source = home = undefined
        void drop(origin, destination)
        // Nothing drawn again by then: it was put back where it was, or it couldn't be saved.
        if (list) setTimeout(() => settle(list), 1000)
    }

    function settle(list: HTMLElement) {
        // Still in the air: something else drew the list again.
        if (source && list === home) return
        for (const slot of slotsOf(list)) slot.style.order = ''
    }

    return {settle, listeners: {dragstart: onDragstart, dragover: onDragover, dragleave: onDragleave, dragend: onDragend, drop: onDrop}}
}

/** The window's drag state, provided by the session layout to every list of panel buttons. */
export const PANEL_DRAG: InjectionKey<PanelDrag> = Symbol('panelDrag')
