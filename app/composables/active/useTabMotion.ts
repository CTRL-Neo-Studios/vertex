import type {Ref} from 'vue'
import {along, moves, play, slideMark, stop} from '#shared/plugin/motion'

interface Point {x: number, y: number}
interface Seen extends Point {el: HTMLElement, w: number, h: number}
interface Move {from: Point, to: Point, animation?: Animation}
const HERE: Point = {x: 0, y: 0}
const px = ({x, y}: Point) => `${x}px ${y}px`
const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < .5 && Math.abs(a.y - b.y) < .5

/**
 * Moves tabs to a new place in the strip: the others make room for one, close up after one, and part around one you drag;
 * the mark of the open one slides to the next. The list is virtual: a tab whose place in it changes is drawn again under
 * another element, and widths settle a frame or two after one opens. So this watches what's drawn, and before each paint
 * starts every tab that changed place from where it was drawn. Only those on screen are looked at.
 */
export function useTabMotion(list: Ref<HTMLElement | undefined>, tabs: () => readonly string[], active: () => string | undefined, vertical: () => boolean) {
    let seen = new Map<string, Seen>(), known: readonly string[] | undefined, room = 0, listed = '', changed = 0
    let marked: HTMLElement | undefined, open: string | undefined
    /** Where the content stood in the strip (centred while the tabs fit), and how far it was scrolled, when last looked at. */
    let origin = HERE, at = 0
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
        // Within the strip's content: what moves all of it is looked at apart.
        const home = box.getBoundingClientRect(), next = new Map<string, Seen>()
        for (const el of box.querySelectorAll<HTMLElement>('[data-tab]')) {
            const place = el.closest('[data-index]')!.getBoundingClientRect()
            next.set(el.dataset.tab!, {el, x: place.left - home.left, y: place.top - home.top, w: place.width, h: place.height})
        }
        return {box, next}
    }
    const originOf = (content: HTMLElement): Point => ({x: content.offsetLeft, y: content.offsetTop})
    // A side that opens or closes takes the whole strip along (`usePanelMotion`), and has measured it by now.
    useMutationObserver(() => list.value?.closest<HTMLElement>('[data-part=workspace]'), () => {
        const content = list.value?.firstElementChild
        if (!content) return
        origin = originOf(content as HTMLElement)
        at = scrolled()
    }, {attributeFilter: ['data-moving']})

    function follow() {
        const drawn = look(), strip = list.value
        if (!drawn || !strip) return
        const {next} = drawn, size = vertical() ? strip.clientHeight : strip.clientWidth
        const order = tabs(), now = active(), names = `${order.join()} ${now}`
        if (names !== listed) changed = performance.now()
        // Only a tab that comes, goes, changes place or opens (it's a little wider then) moves the others, or a side that
        // opens or closes, not a wider or narrower window.
        const sides = !!strip.closest('[data-moving]')
        const still = !known || !moves() || (!sides && (size !== room || (!dragging && performance.now() - changed > 150)))
        const stands = originOf(drawn.box), carried = {x: origin.x - stands.x, y: origin.y - stands.y}
        for (const [id, tab] of next) {
            const last = seen.get(id), was = last && {el: last.el, x: last.x + carried.x, y: last.y + carried.y}
            const move = moving.get(id), to = dragging ? move?.to ?? HERE : HERE
            if (still) {
                if (!moving.delete(id)) continue
                stop(tab.el)
                tab.el.style.translate = ''
            } else if (was && (was.el !== tab.el || !near(was, tab) || !near(move?.to ?? HERE, to))) {
                const by = offset(move)
                go(id, tab.el, {x: was.x + by.x - tab.x, y: was.y + by.y - tab.y}, to)
            } else if (!was && !known!.includes(id) && tab.el.firstElementChild) {
                play(tab.el.firstElementChild, {opacity: [0, 1], scale: ['.85', '1']})
            }
        }
        for (const id of moving.keys()) if (!order.includes(id)) moving.delete(id)
        // The open tab can come into the strip a frame after it was opened.
        const mark = now === undefined ? undefined : next.get(now)?.el
        if (now === undefined) marked = open = undefined
        else if (mark && (now !== open || mark !== marked)) {
            slideMark(now !== open && !still ? marked : undefined, mark)
            marked = mark
            open = now
        }
        // Fewer or narrower tabs can leave less to scroll: the browser then scrolls back at once.
        const by = scrolled() - at
        at += by
        if (!still) slide(by)
        origin = stands
        seen = next
        known = order
        room = size
        listed = names
    }
    useMutationObserver(list, follow, {childList: true, subtree: true, attributeFilter: ['style', 'data-active']})

    /** Parts the other tabs where `id`, held at a point on screen, would go; its place among them. */
    function part(id: string, x: number, y: number) {
        const drawn = look()
        if (!drawn) return -1
        const {box, next} = drawn, home = box.getBoundingClientRect(), order = tabs(), from = order.indexOf(id), others = order.filter(other => other !== id)
        const across = vertical(), at = across ? y - home.top : x - home.left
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
        const by = vertical() ? {x: 0, y: y - box.top - held.y} : {x: x - box.left - held.x, y: 0}
        moving.set(id, {from: by, to: by})
    }

    const scrolled = () => list.value ? vertical() ? list.value.scrollTop : list.value.scrollLeft : 0
    useEventListener(list, 'scroll', () => { at = scrolled() }, {passive: true})
    const drift = (content: Element) => {
        const [x = 0, y = 0] = getComputedStyle(content).translate.split(' ').map(parseFloat).map(value => value || 0)
        return vertical() ? y : x
    }
    /** Has the tabs glide after the strip scrolled `by`: from where they were, or half the strip away at most, since only those around the new place are drawn. */
    function slide(by: number) {
        const strip = list.value, content = strip?.firstElementChild
        if (!strip || !content || Math.abs(by) < 1 || !known) return
        const most = (vertical() ? strip.clientHeight : strip.clientWidth) / 2
        const from = Math.max(-most, Math.min(most, drift(content) + by))
        play(content, {translate: [vertical() ? `0px ${from}px` : `${from}px 0px`, '0px 0px']})
    }
    /** Scrolls the strip by `scroll`, and has its tabs glide there. */
    function glide(scroll: () => void) {
        const content = list.value?.firstElementChild as HTMLElement | null | undefined
        if (!content) return
        // Still gliding, a tab would be scrolled to where it's drawn, not to where it's going.
        const gliding = drift(content)
        if (gliding) content.style.setProperty('translate', 'none', 'important')
        scroll()
        if (gliding) content.style.removeProperty('translate')
        const by = scrolled() - at
        at += by
        slide(by)
    }

    return {part, close, drop, glide}
}
