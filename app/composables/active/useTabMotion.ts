import type {Ref} from 'vue'
import {play, stop} from '#shared/plugin/motion'

/** Parts the tabs around one you drag. The list is virtual, so only those on screen are looked at. */
export function useTabMotion(list: Ref<HTMLElement | undefined>, tabs: () => readonly string[], vertical: () => boolean) {
    /** How far each tab is moved aside. */
    let shifts = new WeakMap<HTMLElement, number>()
    let held: {id: string, size: number} | undefined
    const drawn = () => new Map(Array.from(list.value?.querySelectorAll<HTMLElement>('[data-tab]') ?? [], el => [el.dataset.tab!, el]))
    /** A tab's place in the strip, wherever it's drawn now. */
    function placeOf(tab: HTMLElement) {
        const {left, top, width, height} = tab.closest('[data-index]')!.getBoundingClientRect()
        return vertical() ? {at: top, size: height} : {at: left, size: width}
    }
    function shift(tab: HTMLElement, by: number) {
        if ((shifts.get(tab) ?? 0) === by) return
        const from = getComputedStyle(tab).translate, to = vertical() ? `0px ${by}px` : `${by}px 0px`
        shifts.set(tab, by)
        tab.style.translate = by ? to : ''
        play(tab, {translate: [from === 'none' ? '0px 0px' : from, to]})
    }

    /** Parts the other tabs where `id`, held at a point on screen, would go; its place among them. */
    function part(id: string, x: number, y: number) {
        const shown = drawn(), order = tabs(), from = order.indexOf(id), others = order.filter(other => other !== id), at = vertical() ? y : x
        if (held?.id !== id) {
            const tab = shown.get(id)
            held = {id, size: tab ? placeOf(tab).size : 0}
        }
        let to = -1, last = -1
        for (const [i, other] of others.entries()) {
            const tab = shown.get(other)
            if (!tab) continue
            last = i
            const place = placeOf(tab)
            if (place.at + place.size / 2 <= at) continue
            to = i
            break
        }
        if (to < 0) to = last + 1
        const size = held.size + (vertical() ? 4 : 2)
        for (const [i, other] of others.entries()) {
            const tab = shown.get(other)
            if (tab) shift(tab, i >= from && i < to ? -size : i < from && i >= to ? size : 0)
        }
        return to
    }
    /** Closes the gap again: the drag left the strip, or was given up. */
    function close() {
        for (const tab of drawn().values()) shift(tab, 0)
        held = undefined
    }
    /** The tab is let go of here: they are all where they are drawn next. */
    function drop() {
        for (const tab of drawn().values()) {
            stop(tab)
            tab.style.translate = ''
        }
        shifts = new WeakMap()
        held = undefined
    }

    return {part, close, drop}
}
