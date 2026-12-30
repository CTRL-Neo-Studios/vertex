import {foldEffect, unfoldEffect} from '@codemirror/language'
import {type EditorView, ViewPlugin, type ViewUpdate} from '@codemirror/view'
import {createUnfold, moves, rowsAt, stop} from './motion'

/** What a note scrolls in. */
const paperOf = (view: EditorView) => view.dom.closest<HTMLElement>('[data-part=paper]') ?? view.scrollDOM

/** The element in the content (a line, a widget) that draws a position. */
function blockAt(view: EditorView, pos: number) {
    const {node, offset} = view.domAtPos(pos, -1)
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

/** Moves a note's lines when part of it opens. Closing is at once, and what you type never moves by itself. */
class FoldMotion {
    private readonly unfold = createUnfold<HTMLElement>()
    private running: Animation | undefined
    constructor(private readonly view: EditorView) {
        view.dom.addEventListener('mousedown', this.press, true)
    }

    /** A callout folds itself, in this same press (the editor package's widget, which keeps the event from the editor). */
    private readonly press = ({target}: MouseEvent) => {
        const callout = target instanceof Element && target.closest('.callout-fold') ? target.closest('.cm-callout-widget') : null
        if (callout instanceof HTMLElement && callout.parentNode === this.view.contentDOM) this.part(callout, callout.classList.contains('is-collapsed'))
    }

    /**
     * Something is about to open. `area` measures where it starts and how high it is once it has. The lines are at their
     * new places by then, and move there before the next paint, but after all the editor's own measuring, which can take
     * several rounds: it draws the cursor by where the lines are.
     */
    private open(spot: HTMLElement, height: number, area: () => readonly [number, number] | undefined) {
        const {view} = this, drawn = shown(view), before = rowsAt(drawn)
        for (const [el] of drawn) stop(el)
        if (!moves()) return
        view.requestMeasure({read: () => {}, write: () => queueMicrotask(() => {
            const now = area()
            if (now) this.running = this.unfold({spot, before, drawn: shown(view), edge: now[0], height: [height, now[1]], floor: paperOf(view).getBoundingClientRect().bottom})
        })})
    }

    /** Before `part`, a widget among the lines, gets another height, comes or goes. */
    part(part: HTMLElement, opens: boolean) {
        if (!opens) return this.rest()
        this.open(part, part.getBoundingClientRect().height, () => {
            const {top, height} = part.getBoundingClientRect()
            return [top, height]
        })
    }

    private rest() {
        for (const [el] of shown(this.view)) stop(el)
    }

    /** Plugins hear of a change before the lines are drawn again, so this still sees the old ones. */
    update({transactions, view, geometryChanged}: ViewUpdate) {
        // Something else got another size meanwhile, so the editor measures its lines, the cursor's too: where they end up.
        if (geometryChanged && this.running?.playState === 'running') this.rest()
        const folds = transactions.flatMap(tr => tr.effects).filter(effect => effect.is(foldEffect) || effect.is(unfoldEffect))
        if (!folds.length) return
        const {from, to} = folds[0]!.value as {from: number, to: number}, spot = blockAt(view, from)
        if (folds.length > 1 || folds[0]!.is(foldEffect) || !spot) return this.rest()
        this.open(spot, 0, () => {
            const head = blockAt(view, from)?.getBoundingClientRect(), end = blockAt(view, to)?.getBoundingClientRect().bottom
            // Its end can be too far away to be drawn: anything past the screen will do.
            return head && [head.bottom, end === undefined || end < head.bottom ? Infinity : end - head.bottom]
        })
    }

    destroy() {
        this.view.dom.removeEventListener('mousedown', this.press, true)
    }
}

/** Opening a fold in a note or a code file moves the lines below it, as a folder does in Files. */
export const foldMotion = ViewPlugin.fromClass(FoldMotion)

/** To call before a widget among the lines opens or closes. */
export function foldPart(view: EditorView, part: HTMLElement, opens: boolean) {
    view.plugin(foldMotion)?.part(part, opens)
}
