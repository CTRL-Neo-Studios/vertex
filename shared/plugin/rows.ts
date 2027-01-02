import {onScopeDispose} from 'vue'
import {createRows, moves, rowsAt, type Rows} from './motion'

/**
 * Moves the rows of a virtual list, or any other whose rows have names: `rows` are those drawn, by name. A list like that
 * draws a row that got another place under another element, so each change is announced before it's drawn (from a watcher
 * of what's listed), and what's drawn in the next frames goes on from there, before it's painted. `landing`: where on
 * screen rows come from that were dropped there.
 */
export function useRowMotion(area: () => HTMLElement | undefined, rows: () => Iterable<readonly [string, HTMLElement]>) {
    /** What the rows looked like, for those that go: their elements are soon others'. */
    let pictures = new Map<string, HTMLElement>(), layer: HTMLElement | undefined
    const motion = createRows<string>((key, top) => {
        const list = area(), picture = pictures.get(key)
        if (!list || !picture) return
        if (!layer?.isConnected) {
            layer = document.createElement('div')
            layer.inert = true
            layer.ariaHidden = 'true'
            Object.assign(layer.style, {position: 'absolute', overflow: 'hidden', pointerEvents: 'none', zIndex: '1'})
            list.append(layer)
        }
        const {left, top: start} = list.getBoundingClientRect()
        Object.assign(layer.style, {left: '0', top: '0', width: `${list.clientWidth}px`, height: `${list.clientHeight}px`})
        const at = layer.getBoundingClientRect()
        Object.assign(layer.style, {left: `${left - at.left}px`, top: `${start - at.top}px`})
        picture.style.top = `${top - start}px`
        picture.style.left = `${-list.scrollLeft}px`
        layer.append(picture)
        return picture
    })
    let before: Rows<string> | undefined, height = 0, moved = false, frames = 0

    /** Before each paint: what was announced and is now drawn. */
    function follow() {
        const list = area()
        if (!before || !list) return
        const drawn = [...rows()], floor = list.getBoundingClientRect().bottom
        // The rest of the rows can follow a frame later.
        if (moved) return void motion.goOn(drawn, floor)
        if (drawn.length === before.size && drawn.every(([key], i) => key === [...before!.keys()][i])) return
        moved = true
        motion.move(before, drawn, floor, list.scrollHeight >= height)
    }
    // Its own pictures change nothing in the rows.
    const changes = new MutationObserver(records => { if (records.some(({target}) => target !== layer && !layer?.contains(target))) follow() })
    onScopeDispose(() => changes.disconnect())

    return function announce(landing?: ReadonlyMap<string, number>) {
        const list = area()
        if (!list || !moves()) return
        before = rowsAt(rows())
        for (const [key, top] of landing ?? []) {
            const place = before.get(key)
            if (place) place.top = top - place.height / 2
        }
        pictures = new Map([...before].map(([key, {el, height}]) => {
            const picture = el.cloneNode(true) as HTMLElement
            // Nothing finds it by its name or place any more.
            for (const part of [picture, ...picture.querySelectorAll<HTMLElement>('[data-id], [id]')]) for (const name of ['id', 'data-id', 'data-index', 'data-row', 'data-flow']) part.removeAttribute(name)
            Object.assign(picture.style, {position: 'absolute', transform: 'none', width: `${el.offsetWidth}px`, height: `${height}px`, margin: '0'})
            return [key, picture]
        }))
        height = list.scrollHeight
        moved = false
        changes.disconnect()
        changes.observe(list, {childList: true, subtree: true, attributeFilter: ['style']})
        const waiting = frames > 0
        frames = 5
        if (waiting) return
        const tick = () => {
            if (--frames > 0) return requestAnimationFrame(tick)
            before = undefined
            changes.disconnect()
        }
        requestAnimationFrame(tick)
    }
}
