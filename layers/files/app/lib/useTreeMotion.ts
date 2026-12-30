import type {Ref} from 'vue'
import {useMutationObserver} from '@vueuse/core'
import {createFold, moves, play, rowsAt, type Rows} from '#shared/plugin/motion'

interface Row {id: string, el: HTMLElement, index: number, level: number}

/**
 * Moves the tree's rows. Its list is virtual: whatever changes, a row that got another place is drawn again. So each
 * change is announced here before it's drawn (`folding`, `dropping`), and what's drawn next goes on from there,
 * before it's painted. `leaving` is a layer over the tree for rows that are already gone.
 */
export function useTreeMotion(root: () => HTMLElement | undefined, leaving: Readonly<Ref<HTMLElement | null>>) {
    const fold = createFold<string>((el, top) => {
        const layer = leaving.value, tree = root()
        if (!layer || !tree) return
        const ghost = el.isConnected ? el.cloneNode(true) as HTMLElement : el
        // Only a picture of the row: nothing finds it by its name or place any more.
        for (const part of [ghost, ...ghost.querySelectorAll<HTMLElement>('[data-id]')]) for (const name of ['data-id', 'data-index']) part.removeAttribute(name)
        const home = layer.getBoundingClientRect(), box = tree.getBoundingClientRect()
        for (const name of ['--view-x', '--view-w', '--row-w']) layer.style.setProperty(name, tree.style.getPropertyValue(name))
        const width = Math.max(tree.clientWidth, parseFloat(tree.style.getPropertyValue('--row-w')) || 0)
        Object.assign(ghost.style, {position: 'absolute', transform: 'none', minWidth: '0', width: `${width}px`, top: `${top - home.top}px`, left: `${box.left - home.left - tree.scrollLeft}px`})
        layer.append(ghost)
        return ghost
    })

    function rows(): Row[] {
        return [...root()?.querySelectorAll<HTMLElement>('li[data-index]') ?? []].flatMap(el => {
            const inner = el.querySelector<HTMLElement>('[data-id]')
            return inner ? [{id: inner.dataset.id!, el, index: Number(el.dataset.index), level: Number(inner.dataset.level)}] : []
        }).sort((a, b) => a.index - b.index)
    }
    const drawn = (list: Row[]) => list.map(({id, el}) => [id, el] as const)
    /** The bottom of a folder's row and the height of the rows shown inside it. */
    function inside(list: Row[], places: Rows<string>, folder: string) {
        const at = list.findIndex(({id}) => id === folder), head = places.get(folder)
        if (at < 0 || !head) return
        let last = head
        for (const row of list.slice(at + 1)) {
            if (row.level <= list[at]!.level) break
            last = places.get(row.id)!
        }
        return {edge: head.top + head.height, height: last.top + last.height - head.top - head.height}
    }

    interface Change {before: Rows<string>, list: Row[]}
    const look = (): Change => { const list = rows(); return {list, before: rowsAt(drawn(list))} }
    let folder: (Change & {id: string}) | undefined
    let dropped: (Change & {ids: Set<string>, y: number}) | undefined
    let frames = 0

    /** Before each paint: what was announced and is now drawn. */
    function follow() {
        if (folder) turn(folder)
        if (dropped) land(dropped)
    }
    function turn({id, before, list: old}: NonNullable<typeof folder>) {
        const list = rows(), tree = root()
        if (!tree || (list.length === old.length && list.every((row, i) => row.id === old[i]!.id))) return
        const was = inside(old, before, id), now = inside(list, rowsAt(drawn(list)), id)
        if (!was || !now) return
        fold({spot: id, before, drawn: drawn(list), edge: [was.edge, now.edge], height: [was.height, now.height], floor: tree.getBoundingClientRect().bottom})
        // The rest of its rows can follow a frame later.
        folder = {id, list, before: rowsAt(drawn(list))}
    }
    function land(drop: NonNullable<typeof dropped>) {
        const list = rows(), now = rowsAt(drawn(list))
        for (const [id, {el, top, height}] of now) {
            const was = drop.before.get(id)
            // A row that got another place is another element.
            if (was?.el === el) continue
            // It comes from where it was let go of, the others from where they were.
            if (drop.ids.has(id)) {
                drop.ids.delete(id)
                play(el, {translate: [`0px ${drop.y - top - height / 2}px`, '0px 0px']})
            } else if (was) play(el, {translate: [`0px ${was.top - top}px`, '0px 0px']})
        }
        drop.before = rowsAt(drawn(list))
    }
    useMutationObserver(root, follow, {childList: true, subtree: true, attributeFilter: ['style']})
    /** A few frames: rows a change brings can take one or two to be drawn. */
    function expect() {
        const waiting = frames > 0
        frames = 8
        if (waiting) return
        const tick = () => {
            if (--frames > 0) return requestAnimationFrame(tick)
            folder = undefined
        }
        requestAnimationFrame(tick)
    }

    return {
        /** Folders are about to open or close. */
        folding(ids: string[]) {
            if (!moves()) return
            const change = look(), first = change.list.find(({id}) => ids.includes(id))
            if (!first) return
            // Several at once move together only inside each other, as a file's own folders do.
            const end = change.list.find(row => row.index > first.index && row.level <= first.level)?.index ?? Infinity
            if (change.list.some(row => row.index >= end && ids.includes(row.id))) return
            folder = {...change, id: first.id}
            expect()
        },
        /** Rows are about to come from a drop at `y` on screen. Returns what to run once they're there. */
        dropping(ids: string[], y: number) {
            const drop = dropped = {...look(), ids: new Set(ids), y}
            return () => setTimeout(() => { if (dropped === drop) dropped = undefined }, 200)
        },
    }
}
