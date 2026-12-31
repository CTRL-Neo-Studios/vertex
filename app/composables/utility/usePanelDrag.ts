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
 * element itself would end the drag). In another list an empty place stands where it would go; what makes room for that
 * moves by itself (`data-flow`).
 */
export function usePanelDrag(drop: (from: PanelSlotRef, to: PanelSlotRef) => unknown): PanelDrag {
    let from: PanelSlotRef | undefined
    let to: PanelSlotRef | undefined
    let place: HTMLElement | undefined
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
        place?.remove()
        place = undefined
        to = undefined
    }

    function part(list: HTMLElement, x: number, y: number) {
        const slots = slotsOf(list), order = slots.slice().sort((a, b) => Number(a.style.order) - Number(b.style.order))
        const others = order.filter(slot => slot !== source)
        const found = others.findIndex(slot => before(list, slot, x, y)), at = found < 0 ? others.length : found
        const next = others[at]
        // Past the last visible slot, keep any unseen entries before this pane's boundary.
        to = {list: list.dataset.panelList as PanelList, index: next ? indexOf(next) : Number(list.dataset.panelEnd)}
        if (list !== home) return makeRoom(list, next)
        others.splice(at, 0, source!)
        if (others.some((slot, i) => slot !== order[i])) arrange(list, others)
    }

    /** An empty place as big as a button of this list. */
    function makeRoom(list: HTMLElement, next: HTMLElement | undefined) {
        if (place?.parentElement !== list) {
            place?.remove()
            const button = list.querySelector('.panel-button')
            place = button ? button.cloneNode() as HTMLElement : document.createElement('div')
            for (const name of ['id', 'data-panel-slot', 'data-part', 'aria-pressed', 'draggable']) place.removeAttribute(name)
            if (!button) place.className = 'size-7'
            place.inert = true
            place.style.visibility = 'hidden'
        } else if (next ? place.nextElementSibling === next : !place.nextElementSibling) return
        list.insertBefore(place, next ?? null)
    }

    function onDragover(event: DragEvent) {
        if (!from) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
        const list = event.currentTarget as HTMLElement
        const {clientX: x, clientY: y} = event
        if (list === home && source?.isConnected) clearTarget()
        else restore()
        part(list, x, y)
    }

    function onDragleave(event: DragEvent) {
        const list = event.currentTarget as HTMLElement
        if (stillOver(event, list)) return
        if (list === home) {
            to = undefined
            restore()
        } else if (place?.parentElement === list) clearTarget()
    }

    function onDragend() {
        // Dropped, its place stands until the button is there.
        if (from) clearTarget()
        restore()
        delete source?.dataset.lifted
        from = source = home = undefined
    }

    function onDrop(event: DragEvent) {
        const origin = from, destination = to, list = home, last = place
        if (!origin || !destination) return onDragend()
        event.preventDefault()
        delete source?.dataset.lifted
        from = to = source = home = undefined
        void drop(origin, destination)
        // Nothing drawn again by then: it was put back where it was, or it couldn't be saved.
        setTimeout(() => {
            if (list) settle(list)
            if (last && last === place && !from) clearTarget()
        }, 1000)
    }

    function settle(list: HTMLElement) {
        // Still in the air: something else drew the list again.
        if (source && list === home) return
        // The button itself stands there now.
        if (!from && place?.parentElement === list) clearTarget()
        for (const slot of slotsOf(list)) slot.style.order = ''
    }

    return {settle, listeners: {dragstart: onDragstart, dragover: onDragover, dragleave: onDragleave, dragend: onDragend, drop: onDrop}}
}

/** The window's drag state, provided by the session layout to every list of panel buttons. */
export const PANEL_DRAG: InjectionKey<PanelDrag> = Symbol('panelDrag')
