import type {InjectionKey} from "vue";
import type {PanelList, PanelSlotRef} from "#shared/utils/panelLayout";

export interface PanelDrag {
    listeners: Record<'dragstart' | 'dragover' | 'dragleave' | 'dragend' | 'drop', (event: DragEvent) => void>
}

const SLOT = '[data-panel-slot]'
const indexOf = (slot: HTMLElement) => Number(slot.dataset.panelSlot!.split(':')[1])

/** A gap between cells belongs to the next cell. A row break, including a short row, belongs to the previous row's end. */
function gapTarget(list: HTMLElement, x: number, y: number) {
    const variant = list.dataset.panelVariant
    let previous: HTMLElement | undefined
    for (const slot of list.querySelectorAll<HTMLElement>(SLOT)) {
        const box = slot.getBoundingClientRect()
        if (variant !== 'pills' && y < box.top) return previous ?? slot
        const inRow = variant === 'pills' || y <= box.bottom
        const inColumn = variant === 'list' || variant === 'strip' || x <= box.right
        if (inRow && inColumn) return slot
        previous = slot
    }
    return previous
}

/** One drag per window. The marker belongs to the actual target, not every pane sharing the same layout list. */
export function usePanelDrag(drop: (from: PanelSlotRef, to: PanelSlotRef) => unknown): PanelDrag {
    let from: PanelSlotRef | undefined
    let to: PanelSlotRef | undefined
    let marker: HTMLElement | undefined

    function onDragstart(event: DragEvent) {
        const slot = (event.target as Element).closest<HTMLElement>(SLOT)
        if (!slot || !event.dataTransfer) return
        from = {list: (event.currentTarget as HTMLElement).dataset.panelList as PanelList, index: indexOf(slot)}
        event.dataTransfer.effectAllowed = 'move'
        // WebKit starts a drag only with some data set.
        event.dataTransfer.setData('text/plain', slot.dataset.panelSlot!)
    }

    function clearTarget() {
        if (marker) delete marker.dataset.panelDrop
        marker = undefined
        to = undefined
    }

    function onDragover(event: DragEvent) {
        if (!from) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
        const list = event.currentTarget as HTMLElement
        const {clientX: x, clientY: y} = event
        const direct = (event.target as Element).closest<HTMLElement>(SLOT)
        const slot = direct ?? gapTarget(list, x, y)
        let index = Number(list.dataset.panelEnd)
        let edge = 'top'
        if (slot) {
            const box = slot.getBoundingClientRect()
            const grid = list.dataset.panelVariant === 'grid'
            // A separator spans the grid. It and a one-column grid use the same axis as a list.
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
        if (marker && list.contains(marker) && !list.contains(event.relatedTarget as Node | null)) clearTarget()
    }

    function onDragend() {
        clearTarget()
        from = undefined
    }

    function onDrop(event: DragEvent) {
        const source = from
        const destination = to
        onDragend()
        if (!source || !destination) return
        event.preventDefault()
        void drop(source, destination)
    }

    return {listeners: {dragstart: onDragstart, dragover: onDragover, dragleave: onDragleave, dragend: onDragend, drop: onDrop}}
}

/** The window's drag state, provided by the session layout to every list of panel buttons. */
export const PANEL_DRAG: InjectionKey<PanelDrag> = Symbol('panelDrag')
