import {useMutationObserver} from '@vueuse/core'
import {createUnfold, moves, rowsAt, stop, type Rows} from '#shared/plugin/motion'

interface Row {id: string, el: HTMLElement, index: number, level: number}

/**
 * Moves the tree's rows when a folder opens. Its list is virtual: a row that got another place is drawn again. So the
 * change is announced here before it's drawn (`folding`), and what's drawn next goes on from there, before it's painted.
 */
export function useTreeMotion(root: () => HTMLElement | undefined) {
    const unfold = createUnfold<string>()

    function rows(): Row[] {
        return [...root()?.querySelectorAll<HTMLElement>('li[data-index]') ?? []].flatMap(el => {
            const inner = el.querySelector<HTMLElement>('[data-id]')
            return inner ? [{id: inner.dataset.id!, el, index: Number(el.dataset.index), level: Number(inner.dataset.level)}] : []
        }).sort((a, b) => a.index - b.index)
    }
    const drawn = (list: Row[]) => list.map(({id, el}) => [id, el] as const)

    let opening: {id: string, list: Row[], before: Rows<string>} | undefined
    let frames = 0

    /** Before each paint: what was announced and is now drawn. */
    function follow() {
        if (!opening) return
        const {id, list: old, before} = opening, list = rows(), tree = root()
        if (!tree || (list.length === old.length && list.every((row, i) => row.id === old[i]!.id))) return
        const at = list.findIndex(row => row.id === id)
        if (at < 0) return
        const places = rowsAt(drawn(list)), head = places.get(id)!, edge = head.top + head.height
        const next = list.findIndex((row, i) => i > at && row.level <= list[at]!.level)
        const last = places.get(list[(next < 0 ? list.length : next) - 1]!.id)!
        unfold({spot: id, before, drawn: drawn(list), edge, height: [0, last.top + last.height - edge], floor: tree.getBoundingClientRect().bottom})
        // The rest of its rows can follow a frame later.
        opening = {id, list, before: rowsAt(drawn(list))}
    }
    useMutationObserver(root, follow, {childList: true, subtree: true, attributeFilter: ['style']})
    /** A few frames: rows a change brings can take one or two to be drawn. */
    function expect() {
        const waiting = frames > 0
        frames = 4
        if (waiting) return
        const tick = () => {
            if (--frames > 0) return requestAnimationFrame(tick)
            opening = undefined
        }
        requestAnimationFrame(tick)
    }

    /** Folders are about to open or close: `ids` are those that open. Whatever still moved is at once where it was going. */
    return function folding(ids: string[]) {
        const list = rows(), before = rowsAt(drawn(list))
        for (const {el} of list) stop(el)
        opening = undefined
        const first = list.find(({id}) => ids.includes(id))
        if (!first || !moves()) return
        // Several at once move together only inside each other, as a file's own folders do.
        const end = list.find(row => row.index > first.index && row.level <= first.level)?.index ?? Infinity
        if (list.some(row => row.index >= end && ids.includes(row.id))) return
        opening = {id: first.id, list, before}
        expect()
    }
}
