import {foldEffect, unfoldEffect} from '@codemirror/language'
import {EditorView, ViewPlugin, type ViewUpdate} from '@codemirror/view'
import {createFold, moves, rowsAt, stop} from './motion'

/** What a note scrolls in. */
const paperOf = (view: EditorView) => view.dom.closest<HTMLElement>('[data-part=paper]') ?? view.scrollDOM

/** The element in the content (a line, a widget) that draws a position. */
function blockAt(view: EditorView, pos: number, side: 1 | -1 = 1) {
    const {node, offset} = view.domAtPos(pos, side)
    let el: Node | null = node === view.contentDOM ? node.childNodes[Math.min(offset, node.childNodes.length - 1)] ?? null : node
    while (el && el.parentNode !== view.contentDOM) el = el.parentNode
    return el instanceof HTMLElement ? el : undefined
}

/** The lines on screen and the marks beside them (fold arrows, line numbers). */
function shown(view: EditorView) {
    const {top, bottom} = paperOf(view).getBoundingClientRect()
    return [...view.contentDOM.children, ...view.scrollDOM.querySelectorAll(':scope > .cm-gutters .cm-gutterElement')].flatMap((el): [HTMLElement, HTMLElement][] => {
        const box = el.getBoundingClientRect()
        return el instanceof HTMLElement && box.height && box.bottom > top - 200 && box.top < bottom + 200 ? [[el, el]] : []
    })
}

/** Moves a note's lines when part of it opens or closes. What you type never moves by itself. */
class FoldMotion {
    private readonly turn
    private layer: HTMLElement | undefined
    constructor(private readonly view: EditorView) {
        this.turn = createFold<HTMLElement>((el, top) => this.leave(el, top))
        view.dom.addEventListener('mousedown', this.press, true)
    }

    /** A callout folds itself, in this same press (the editor package's widget, which keeps the event from the editor). */
    private readonly press = ({target}: MouseEvent) => {
        const callout = target instanceof Element && target.closest('.callout-fold') ? target.closest('.cm-callout-widget') : null
        if (callout instanceof HTMLElement && callout.parentNode === this.view.contentDOM) this.part(callout)
    }

    /** A line that's gone, drawn where it was until it's covered. */
    private leave(el: HTMLElement, top: number) {
        if (el.classList.contains('cm-gutterElement')) return
        const {dom, contentDOM} = this.view
        if (!this.layer?.isConnected) {
            this.layer = document.createElement('div')
            this.layer.className = 'cm-scroller'
            this.layer.inert = true
            this.layer.ariaHidden = 'true'
            Object.assign(this.layer.style, {position: 'absolute', inset: '0', overflow: 'visible', pointerEvents: 'none'})
            const content = document.createElement('div')
            content.className = contentDOM.className
            this.layer.append(content)
            dom.append(this.layer)
        }
        const ghost = el.isConnected ? el.cloneNode(true) as HTMLElement : el
        const fields = el.querySelectorAll('input')
        for (const [i, field] of ghost.querySelectorAll('input').entries()) field.value = fields[i]!.value
        const box = contentDOM.getBoundingClientRect(), home = dom.getBoundingClientRect(), {paddingLeft, paddingRight} = getComputedStyle(contentDOM)
        const inset = parseFloat(paddingLeft) || 0
        Object.assign(ghost.style, {position: 'absolute', margin: '0', display: 'block', left: `${box.left - home.left + inset}px`, width: `${box.width - inset - (parseFloat(paddingRight) || 0)}px`, top: `${top - home.top}px`})
        this.layer.firstElementChild!.append(ghost)
        return ghost
    }

    /**
     * Something is about to open or close. `edge` measures where it starts and how high it is: before and once it has
     * changed. The lines are at their new places by then, and move there before the next paint.
     */
    private run(spot: HTMLElement | undefined, edge: () => readonly [number, number] | undefined) {
        if (!moves()) return
        const {view} = this, was = edge(), drawn = shown(view), before = rowsAt(drawn)
        // At rest while the editor measures: it draws the cursor by where the lines are.
        for (const [el] of drawn) stop(el)
        view.requestMeasure({read: () => {}, write: () => {
            const now = edge()
            if (!was || !now) return
            this.turn({
                spot: spot ?? view.contentDOM, before, drawn: shown(view), height: [was[1], now[1]], floor: paperOf(view).getBoundingClientRect().bottom,
                // What isn't drawn has no place of its own.
                edge: [was[1] || !Number.isNaN(was[0]) ? was[0] : now[0], now[1] || !Number.isNaN(now[0]) ? now[0] : was[0]],
            })
        }})
    }

    /** Before `part`, a widget among the lines, gets another height or goes. */
    part(part: HTMLElement) {
        this.run(part, () => {
            const {top, height} = part.getBoundingClientRect()
            return [height ? top : NaN, height]
        })
    }

    /** Plugins hear of a change before the lines are drawn again, so this still sees the old ones. */
    update({transactions, view}: ViewUpdate) {
        const folds = transactions.flatMap(tr => tr.effects).filter(effect => effect.is(foldEffect) || effect.is(unfoldEffect))
        if (folds.length !== 1) return
        const {from, to} = folds[0]!.value as {from: number, to: number}
        let open = folds[0]!.is(foldEffect)
        this.run(blockAt(view, from, -1), () => {
            const head = blockAt(view, from, -1)?.getBoundingClientRect(), shows = open
            open = !open
            if (!head) return
            const end = shows ? blockAt(view, to, -1)?.getBoundingClientRect().bottom : undefined
            // Its end can be too far away to be drawn: anything past the screen will do.
            return [head.bottom, shows ? end === undefined || end < head.bottom ? Infinity : end - head.bottom : 0]
        })
    }

    destroy() {
        this.view.dom.removeEventListener('mousedown', this.press, true)
        this.layer?.remove()
    }
}

/** Folding in a note or a code file moves the lines below it, as a folder does in Files. */
export const foldMotion = ViewPlugin.fromClass(FoldMotion)

/** To call before a widget among the lines opens, closes or changes its height. */
export function foldPart(view: EditorView, part: HTMLElement) {
    view.plugin(foldMotion)?.part(part)
}
