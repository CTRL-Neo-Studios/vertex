import {foldEffect, unfoldEffect} from '@codemirror/language'
import type {TransactionSpec} from '@codemirror/state'
import {type EditorView, ViewPlugin, type ViewUpdate} from '@codemirror/view'
import {copyMotion, createRows, glided, moves, play, rowsAt, stop} from './motion'

/** What a note scrolls in. */
const paperOf = (view: EditorView) => view.dom.closest<HTMLElement>('[data-part=paper]') ?? view.scrollDOM
const floorOf = (view: EditorView) => paperOf(view).getBoundingClientRect().bottom

/** The lines on screen, by where they are in the text: the editor can draw one under another element. */
function shown(view: EditorView) {
    const {top, bottom} = paperOf(view).getBoundingClientRect()
    return [...view.contentDOM.children].flatMap((el): [number, HTMLElement][] => {
        const box = el.getBoundingClientRect()
        return el instanceof HTMLElement && box.height && box.bottom > top - 200 && box.top < bottom + 200 ? [[view.posAtDOM(el), el]] : []
    })
}
/** The marks beside lines (fold arrows, line numbers) with their line, both at rest. */
function marked(view: EditorView, lines: [number, HTMLElement][]) {
    const at = new Map(lines.map(([, el]) => [Math.round(el.getBoundingClientRect().top), el]))
    return [...view.scrollDOM.querySelectorAll(':scope > .cm-gutters .cm-gutterElement')].flatMap((mark): [Element, HTMLElement][] => {
        const line = at.get(Math.round(mark.getBoundingClientRect().top))
        return line ? [[mark, line]] : []
    })
}

/** Moves a note's lines when part of it opens or closes. What you type never moves by itself. */
class FoldMotion {
    private readonly pictures = new Map<number, HTMLElement>()
    private layer: HTMLElement | undefined
    private readonly lines = createRows<number>((line, top) => this.leave(line, top))
    constructor(private readonly view: EditorView) {
        view.dom.addEventListener('mousedown', this.press, true)
    }

    /** A callout folds itself, in this same press (the editor package's widget, which keeps the event from the editor). */
    private readonly press = ({target}: MouseEvent) => {
        if (target instanceof Element && target.closest('.callout-fold')) this.about()
    }

    /** A line that's gone, drawn where it was until it's covered. */
    private leave(line: number, top: number) {
        const picture = this.pictures.get(line), {dom, contentDOM} = this.view
        if (!picture) return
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
        picture.style.top = `${top - dom.getBoundingClientRect().top}px`
        this.layer.firstElementChild!.append(picture)
        return picture
    }

    /**
     * Something is about to open or close. The lines are at their new places by the time the editor has measured them, and
     * move there before the next paint, but after all of its own measuring, which can take several rounds.
     */
    about() {
        const {view} = this
        if (!moves()) return
        const {contentDOM, dom} = view, drawn = shown(view), before = rowsAt(drawn), height = contentDOM.offsetHeight
        const box = contentDOM.getBoundingClientRect(), {paddingLeft, paddingRight} = getComputedStyle(contentDOM), inset = parseFloat(paddingLeft) || 0
        const place = {position: 'absolute', margin: '0', display: 'block', left: `${box.left - dom.getBoundingClientRect().left + inset}px`, width: `${box.width - inset - (parseFloat(paddingRight) || 0)}px`}
        this.pictures.clear()
        for (const [at, line] of drawn) {
            const picture = line.cloneNode(true) as HTMLElement, fields = line.querySelectorAll('input')
            for (const [i, field] of picture.querySelectorAll('input').entries()) field.value = fields[i]!.value
            Object.assign(picture.style, place)
            this.pictures.set(at, picture)
        }
        for (const [, line] of drawn) stop(line)
        this.measured(lines => this.lines.move(before, lines, floorOf(view), contentDOM.offsetHeight >= height))
    }

    private measured(move: (lines: [number, HTMLElement][]) => Animation | undefined) {
        const {view} = this
        for (const el of [...this.marks(), ...this.layers()]) stop(el)
        view.requestMeasure({read: () => {}, write: () => queueMicrotask(() => {
            const lines = shown(view), marks = marked(view, lines)
            if (!move(lines)) return
            for (const [mark, line] of marks) copyMotion(mark, line)
            // The cursor and the selection are drawn apart from the lines, where those end up: they wait there.
            for (const layer of this.layers()) play(layer, {opacity: [0, 0, 1], offset: [0, .99, 1]})
        })})
    }

    private marks() {
        return this.view.scrollDOM.querySelectorAll(':scope > .cm-gutters .cm-gutterElement')
    }

    private layers() {
        return this.view.scrollDOM.querySelectorAll('.cm-cursorLayer, .cm-selectionLayer')
    }

    /** Plugins hear of a change before the lines are drawn again, so this still sees the old ones. */
    update({transactions, view}: ViewUpdate) {
        const folds = transactions.flatMap(tr => tr.effects).filter(effect => effect.is(foldEffect) || effect.is(unfoldEffect))
        if (folds.length === 1) return this.about()
        // Whatever is drawn again meanwhile (another size, another selection, the window left), the editor measures its
        // lines, the cursor's too: it has to find them where they end up. They go on from where they were before this is
        // painted.
        if (this.lines.rest()) this.measured(lines => this.lines.goOn(lines, floorOf(view)))
    }

    destroy() {
        this.view.dom.removeEventListener('mousedown', this.press, true)
        this.layer?.remove()
    }
}

/** Folding in a note or a code file moves the lines below it, as a folder does in Files. */
export const foldMotion = ViewPlugin.fromClass(FoldMotion)

/** Dispatches what scrolls the note somewhere, and has it glide there. */
export function glideTo(view: EditorView, ...specs: TransactionSpec[]) {
    const paper = paperOf(view), was = paper.scrollTop
    view.dispatch(...specs)
    // The editor scrolls once it has measured its lines.
    view.requestMeasure({read: () => {}, write: () => queueMicrotask(() => glided(paper, paper.scrollTop - was))})
}

/** To call before a widget among the lines opens or closes. */
export function foldPart(view: EditorView) {
    view.plugin(foldMotion)?.about()
}
