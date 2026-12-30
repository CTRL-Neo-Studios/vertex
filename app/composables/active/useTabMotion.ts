import type {Ref} from 'vue'
import {along, moves, play, stop} from '#shared/plugin/motion'

interface Point {x: number, y: number}
interface Seen extends Point {el: HTMLElement, w: number, h: number}
interface Move {from: Point, to: Point, animation?: Animation}
const HERE: Point = {x: 0, y: 0}
const px = ({x, y}: Point) => `${x}px ${y}px`
const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < .5 && Math.abs(a.y - b.y) < .5

/**
 * Moves tabs to a new place in the strip: the others make room for one, close up after one, and part around one you drag.
 * The list is virtual: a tab whose place in it changes is drawn again under another element, and its width settles a frame
 * or two after it opens. So this watches what's drawn, and before each paint starts every tab that changed place from
 * where it was drawn. Only those on screen are looked at.
 */
export function useTabMotion(list: Ref<HTMLElement | undefined>, tabs: () => readonly string[], vertical: () => boolean) {
    let seen = new Map<string, Seen>(), room = 0, listed = '', changed = 0
    const moving = new Map<string, Move>()
    let dragging: {id: string, size: number} | undefined

    /** How far from its place a tab is drawn now. */
    function offset(move: Move | undefined): Point {
        if (!move) return HERE
        const done = along(move.animation) ?? 1
        return {x: move.from.x + (move.to.x - move.from.x) * done, y: move.from.y + (move.to.y - move.from.y) * done}
    }
    function go(id: string, el: HTMLElement, from: Point, to: Point = HERE) {
        el.style.translate = near(to, HERE) ? '' : px(to)
        if (near(from, to)) {
            stop(el)
            moving.set(id, {from: to, to})
        } else moving.set(id, {from, to, animation: play(el, {translate: [px(from), px(to)]})})
    }
    function look() {
        const box = list.value?.firstElementChild as HTMLElement | null | undefined
        if (!box) return
        // Within the strip's content, so scrolling it is no movement.
        const home = box.getBoundingClientRect(), next = new Map<string, Seen>()
        for (const el of box.querySelectorAll<HTMLElement>('[data-tab]')) {
            const place = el.closest('[data-index]')!.getBoundingClientRect()
            next.set(el.dataset.tab!, {el, x: place.left - home.left + box.offsetLeft, y: place.top - home.top + box.offsetTop, w: place.width, h: place.height})
        }
        return {box, next}
    }

    function follow() {
        const drawn = look(), strip = list.value
        if (!drawn || !strip) return
        const {next} = drawn, size = vertical() ? strip.clientHeight : strip.clientWidth
        const order = tabs(), names = order.join()
        if (names !== listed) changed = performance.now()
        // Only a tab that comes, goes or changes place moves the others. Going to another tab, which makes it a little wider,
        // doesn't, nor does a wider or narrower strip.
        const still = !listed || size !== room || !moves() || (!dragging && performance.now() - changed > 150)
        for (const [id, tab] of next) {
            const was = seen.get(id), move = moving.get(id), to = dragging ? move?.to ?? HERE : HERE
            if (still) {
                if (!moving.delete(id)) continue
                stop(tab.el)
                tab.el.style.translate = ''
            } else if (was && (was.el !== tab.el || !near(was, tab) || !near(move?.to ?? HERE, to))) {
                const by = offset(move)
                go(id, tab.el, {x: was.x + by.x - tab.x, y: was.y + by.y - tab.y}, to)
            }
        }
        for (const id of moving.keys()) if (!order.includes(id)) moving.delete(id)
        seen = next
        room = size
        listed = names
    }
    useMutationObserver(list, follow, {childList: true, subtree: true, attributeFilter: ['style']})

    /** Parts the other tabs where `id`, held at a point on screen, would go; its place among them. */
    function part(id: string, x: number, y: number) {
        const drawn = look()
        if (!drawn) return -1
        const {box, next} = drawn, home = box.getBoundingClientRect(), order = tabs(), from = order.indexOf(id), others = order.filter(other => other !== id)
        const across = vertical(), at = across ? y - home.top + box.offsetTop : x - home.left + box.offsetLeft
        const held = next.get(id)
        if (dragging?.id !== id) dragging = {id, size: held ? across ? held.h : held.w : 0}
        const middle = (tab: Seen) => across ? tab.y + tab.h / 2 : tab.x + tab.w / 2
        let to = -1, last = -1
        for (const [i, other] of others.entries()) {
            const tab = next.get(other)
            if (!tab) continue
            last = i
            if (middle(tab) <= at) continue
            to = i
            break
        }
        if (to < 0) to = last + 1
        const size = dragging.size + (across ? 4 : 2)
        for (const [i, other] of others.entries()) {
            const tab = next.get(other)
            if (!tab) continue
            const by = i >= from && i < to ? -size : i < from && i >= to ? size : 0
            const shift = across ? {x: 0, y: by} : {x: by, y: 0}
            if (!near(moving.get(other)?.to ?? HERE, shift)) go(other, tab.el, offset(moving.get(other)), shift)
        }
        seen = next
        return to
    }
    /** Closes the gap again: the drag left the strip, or was given up. */
    function close() {
        for (const [id, move] of moving) {
            const el = seen.get(id)?.el
            if (el && !near(move.to, HERE)) go(id, el, offset(move))
        }
        dragging = undefined
    }
    /** Lets go of the dragged tab at a point on screen: the caller moves it in the list, and it goes there from here. */
    function drop(id: string, x: number, y: number) {
        const box = list.value?.firstElementChild?.getBoundingClientRect(), held = seen.get(id)
        dragging = undefined
        if (!box || !held) return
        const {offsetLeft, offsetTop} = list.value!.firstElementChild as HTMLElement
        const by = vertical() ? {x: 0, y: y - box.top + offsetTop - held.y} : {x: x - box.left + offsetLeft - held.x, y: 0}
        moving.set(id, {from: by, to: by})
    }

    return {part, close, drop}
}
