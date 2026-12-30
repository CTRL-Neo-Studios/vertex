/**
 * How Vertex moves: only what gets another place, so you don't lose it, and quicker than you'd notice. The time and the
 * curve are the theme's (`--vertex-pane-enter`, `--vertex-pane-ease`), nought under reduced motion. What is interrupted
 * goes on from where it's drawn. For the kernel and Vertex's own plugins; not part of the SDK.
 */
let timing: {duration: number, easing: string} | undefined
/** Read once per task: every animation started would have the next read recalculate the page's styles. */
function theme() {
    if (timing) return timing
    const style = getComputedStyle(document.documentElement), time = style.getPropertyValue('--vertex-pane-enter').trim()
    timing = {duration: (parseFloat(time) || 0) * (time.endsWith('ms') ? 1 : 1000), easing: style.getPropertyValue('--vertex-pane-ease').trim() || 'ease-out'}
    queueMicrotask(() => { timing = undefined })
    return timing
}

/** Whether anything moves now: not under reduced motion, nor in a theme without it. */
export const moves = () => theme().duration > 0

const MOVING = 'vertex-moving', CUT = 'vertex-cut'

export function stop(el: Element, ids = [MOVING, CUT]) {
    for (const animation of el.getAnimations()) if (ids.includes(animation.id)) animation.cancel()
}

/** Runs `frames`, in place of what `el` was doing under the same `id`. Nothing when nothing moves. */
export function play(el: Element, frames: PropertyIndexedKeyframes, id = MOVING) {
    stop(el, [id])
    return moves() ? el.animate(frames, {...theme(), id}) : undefined
}

/** How far along `animation` is, its curve included; `undefined` once it's over. */
export const along = (animation: Animation | undefined) => animation?.effect?.getComputedTiming().progress ?? undefined

/** Lights an element for a moment, to say "this". */
export function lightUp(el: Element) {
    const lit = {backgroundColor: 'color-mix(in oklab, var(--ui-primary) 24%, transparent)', borderRadius: '6px'}
    el.animate([lit, {...lit, backgroundColor: 'transparent'}], {duration: 500, easing: 'ease-in'})
}

let said: HTMLElement | undefined
/** A button says that it's done, with a tick in place of its icon (main.css). `text` is for who can't see it. */
export function tickOff(button: HTMLElement, text: string) {
    button.dataset.copied = 'true'
    setTimeout(() => { delete button.dataset.copied }, 1300)
    if (!said?.isConnected) {
        said = document.createElement('div')
        said.role = 'status'
        said.className = 'sr-only'
        document.body.append(said)
    }
    said.textContent = ''
    // A change is read out, not what was there when it was added.
    setTimeout(() => { said!.textContent = text }, 50)
}

interface Place {el: HTMLElement, top: number, height: number}
/** Rows by name, where they are drawn, also halfway through a movement. */
export type Rows<K> = Map<K, Place>
export function rowsAt<K>(drawn: Iterable<readonly [K, HTMLElement]>): Rows<K> {
    return new Map([...drawn].map(([key, el]) => {
        const {top, height} = el.getBoundingClientRect()
        return [key, {el, top, height}]
    }))
}

export interface Fold<K> {
    /** What opens or closes: doing it again meanwhile turns the same movement around. */
    spot: K
    /** The rows drawn before (`rowsAt`), and those drawn now. */
    before: Rows<K>
    drawn: Iterable<readonly [K, HTMLElement]>
    /** Where the content that opens or closes starts on screen, and how high it is, before and now. */
    edge: readonly [number, number]
    height: readonly [number, number]
    /** The bottom of what's in view: nothing travels further than that. */
    floor: number
}

/**
 * Opens or closes part of a list whose rows are already at their new places: what's below slides there, and the part
 * itself is uncovered or covered by it. Only rows on screen move, so a long list costs as much as a short one.
 * `leave(el, top)` draws a row that's gone where it was, over the list; it's removed again here.
 */
export function createFold<K>(leave: (el: HTMLElement, top: number) => HTMLElement | undefined) {
    let running: {spot: K, from: number, to: number, animation: Animation} | undefined
    let leaving: HTMLElement[] = []
    return function fold({spot, before, drawn, edge, height, floor}: Fold<K>) {
        const inView = (at: 0 | 1) => Math.min(height[at], Math.max(0, floor - edge[at]))
        const done = running?.spot === spot ? along(running.animation) : undefined
        const from = done === undefined ? inView(0) : running!.from + (running!.to - running!.from) * done, to = inView(1)
        running = undefined
        for (const el of leaving) el.remove()
        leaving = []
        const now = [...drawn]
        for (const [, el] of now) stop(el)
        if (!moves()) return
        const after = rowsAt(now)
        const rise = edge[0] - edge[1], shift = rise + from - to
        const started: (Animation | undefined)[] = []
        const slide = (el: HTMLElement, start: number, end = 0) => {
            const animation = Math.abs(start - end) < .5 ? undefined : play(el, {translate: [`0px ${start}px`, `0px ${end}px`]})
            started.push(animation)
            return animation
        }
        /** Covers a row up to where the rows below are, all along: what's past that is cut off. */
        const cut = (el: HTMLElement, bottom: number) => play(el, {clipPath: [from, to].map(end => `inset(0px -100vw ${bottom - end}px 0px)`)}, CUT)
        for (const [key, row] of after) {
            const was = before.get(key), inside = row.top > edge[1] - 1 && row.top < edge[1] + height[1] - 1
            if (inside) started.push(cut(row.el, row.top - edge[1] + row.height))
            const start = was && was.top < floor ? was.top - row.top : inside || row.top < edge[1] ? rise : shift
            slide(row.el, start, was && row.top > floor ? was.top - shift - row.top : 0)
        }
        for (const [key, was] of before) {
            if (after.has(key) || was.top > floor || was.top + was.height < edge[0] + 1) continue
            const el = leave(was.el, was.top)
            if (!el) continue
            leaving.push(el)
            const inside = was.top < edge[0] + height[0] - 1
            if (inside) cut(el, was.top - edge[0] + was.height)
            const gone = slide(el, 0, inside ? -rise : -shift) ?? el.getAnimations()[0]
            if (gone) gone.finished.then(() => el.remove(), () => {})
            else el.remove()
        }
        const animation = started.find(started => started)
        if (animation) running = {spot, from, to, animation}
    }
}
