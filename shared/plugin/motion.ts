/**
 * How Vertex moves: what you do shows as a quick movement from where things were. The times and the curve are the theme's
 * (`--vertex-pane-enter`, `--vertex-pane-exit`, `--vertex-pane-ease`); the system's Reduce Motion is ignored, on the
 * user's request. Move by `transform`, `translate`, `scale` or `opacity`: what changes the layout is slow. For the
 * kernel and Vertex's own plugins; not part of the SDK.
 */
let timing: {enter: number, exit: number, easing: string} | undefined
/** Read once per task: every animation started would have the next read recalculate the page's styles. */
function theme() {
    if (timing) return timing
    const style = getComputedStyle(document.documentElement)
    const time = (name: string) => {
        const value = style.getPropertyValue(name).trim()
        return (parseFloat(value) || 0) * (value.endsWith('ms') ? 1 : 1000)
    }
    timing = {enter: time('--vertex-pane-enter'), exit: time('--vertex-pane-exit'), easing: style.getPropertyValue('--vertex-pane-ease').trim() || 'ease-out'}
    queueMicrotask(() => { timing = undefined })
    return timing
}

/** Whether anything moves: a theme can be without it, and in a window that isn't seen a movement would never end. */
export const moves = () => !document.hidden && theme().enter > 0

const id = 'vertex-moving'

/** Puts an element, or a `pseudoElement` of it, where it's going, at once. */
export function stop(el: Element, pseudoElement?: string) {
    for (const animation of el.getAnimations({subtree: !!pseudoElement})) {
        const effect = animation.effect as KeyframeEffect
        if (animation.id === id && effect.target === el && (effect.pseudoElement ?? undefined) === pseudoElement) animation.cancel()
    }
}

/**
 * An animation's clock starts when it's made, but drawing what comes with it (a menu, a page laid out again) can take
 * 50 ms and more: half of a short movement, and its fast half, would be over in the first picture there is. In that
 * picture it starts again.
 */
function fromTheStart(animation: Animation) {
    if (sought.has(animation)) return
    const {currentTime, playState, effect} = animation, start = effect?.getTiming().delay ?? 0
    if (playState === 'running' && typeof currentTime === 'number' && currentTime > start) animation.currentTime = start
}

/** Those that go on where another one was. */
const sought = new WeakSet<Animation>()
function seek(animation: Animation, time: number) {
    animation.currentTime = time
    sought.add(animation)
}

/** The same for every CSS animation and transition in the window, Nuxt UI's and plugins' too. */
export function startWhenSeen() {
    function begun(event: AnimationEvent | TransitionEvent) {
        const name = 'animationName' in event ? event.animationName : event.propertyName
        const {target, pseudoElement} = event
        for (const animation of (target as Element).getAnimations({subtree: !!pseudoElement})) {
            const {effect} = animation as Animation & {effect: KeyframeEffect}
            const own = animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? animation.transitionProperty : undefined
            if (own === name && effect.target === target && (effect.pseudoElement ?? '') === pseudoElement) fromTheStart(animation)
        }
    }
    document.addEventListener('animationstart', begun, {capture: true, passive: true})
    document.addEventListener('transitionrun', begun, {capture: true, passive: true})
}

/** Runs `frames`, in place of what `el` was doing; `leaves` for something that goes. Nothing when nothing moves. */
export function play(el: Element, frames: PropertyIndexedKeyframes, leaves = false, pseudoElement?: string) {
    stop(el, pseudoElement)
    const {enter, exit, easing} = theme(), duration = leaves ? exit : enter
    if (!(duration > 0)) return
    const animation = el.animate(frames, {duration, easing, id, pseudoElement})
    requestAnimationFrame(() => fromTheStart(animation))
    return animation
}

/** What's new in the place of something else (another tab, another view) comes in from the `side` it's on: -1, 0 or 1. */
export function comeIn(el: Element, side = 0, down = false) {
    const from = `${side * 24}px`
    return play(el, {opacity: [0, 1], translate: [down ? `0px ${from}` : `${from} 0px`, '0px 0px']})
}

interface Box {left: number, top: number, width: number, height: number}
const marks = new WeakMap<Element, {from?: Box, box: Box, animation?: Animation}>()
/** Where an element's mark is drawn, also on its way; the last place it had, once the element is gone. */
function markAt(el: Element): Box | undefined {
    const mark = marks.get(el), box = el.isConnected ? el.getBoundingClientRect() : mark?.box, done = along(mark?.animation)
    if (!box || !mark?.from || done === undefined) return box
    const {from} = mark, at = (key: keyof Box) => from[key] + (box[key] - from[key]) * done
    return {left: at('left'), top: at('top'), width: at('width'), height: at('height')}
}
/** The mark of what's chosen (its `::before`, class `sliding-mark`) slides over from what was chosen before. */
export function slideMark(was: Element | undefined, now: Element) {
    const from = was && markAt(was), box = now.getBoundingClientRect()
    const animation = from && box.width ? play(now, {transform: [
        `translate(${from.left - box.left}px, ${from.top - box.top}px) scale(${from.width / box.width}, ${from.height / box.height})`, 'none',
    ]}, false, '::before') : undefined
    marks.set(now, {from, box, animation})
}

/** Has `el` do what `other` does now, also halfway; nothing when that's still. */
export function copyMotion(el: Element, other: Element) {
    stop(el)
    const last = other.getAnimations().find(animation => animation.id === id), effect = last?.effect as KeyframeEffect | undefined
    if (!last || !effect) return
    const animation = el.animate(effect.getKeyframes() as Keyframe[], {duration: Number(effect.getTiming().duration), easing: effect.getTiming().easing, id})
    if (sought.has(last)) seek(animation, Number(last.currentTime))
    else requestAnimationFrame(() => fromTheStart(animation))
}

/**
 * Scrolls an area by `scroll`, and has its content glide there: it's drawn at the new place at once, and starts from where
 * it was, or half the area away at most, since a virtual list draws only what's near.
 */
export function glide(area: HTMLElement, scroll: () => void) {
    const was = area.scrollTop, content = area.firstElementChild as HTMLElement | null, gliding = content && drift(content)
    // Still gliding, something would be scrolled to where it's drawn, not to where it's going.
    if (gliding) content.style.setProperty('translate', 'none', 'important')
    scroll()
    if (gliding) content.style.removeProperty('translate')
    glided(area, area.scrollTop - was)
}
const drift = (el: Element) => parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0
/** The same once it has been scrolled `by`. */
export function glided(area: HTMLElement, by: number) {
    const most = area.clientHeight / 2, content = area.firstElementChild
    if (content && Math.abs(by) >= 1) play(content, {translate: [`0px ${Math.max(-most, Math.min(most, drift(content) + by))}px`, '0px 0px']})
}

/** Draws what changes every colour, and has the window fade over to it (main.css). */
export function fadeOver(draw: () => void) {
    // WebKitGTK 2.52 crashes the app on one, with WEBKIT_DISABLE_DMABUF_RENDERER=1 (people set it for NVIDIA cards).
    if (!moves() || !document.startViewTransition || navigator.platform.startsWith('Linux')) return draw()
    const {ready, finished} = document.startViewTransition(async () => {
        draw()
        await new Promise(resolve => setTimeout(resolve))
    })
    // A window that isn't seen doesn't fade.
    for (const promise of [ready, finished]) promise.catch(() => {})
}

/** How far along `animation` is, its curve included; `undefined` once it's over. */
export const along = (animation: Animation | undefined) => animation?.effect?.getComputedTiming().progress ?? undefined

/** Lights an element for half a second, to say "this". */
export function lightUp(el: Element) {
    const lit = 'color-mix(in oklab, var(--ui-primary) 24%, transparent)'
    el.animate({backgroundColor: [lit, lit], borderRadius: ['6px', '6px']}, 500)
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
/** Rows by name, in order, and where they are drawn, also halfway through a movement. */
export type Rows<K> = Map<K, Place>
export function rowsAt<K>(drawn: Iterable<readonly [K, HTMLElement]>): Rows<K> {
    return new Map([...drawn].map(([key, el]): [K, Place] => {
        const {top, height} = el.getBoundingClientRect()
        return [key, {el, top, height}]
    }).sort(([, a], [, b]) => a.top - b.top))
}

const between = (from: number, to: number, done: number) => from + (to - from) * done
/** Rows next to each other that came or went, below the row `at`. */
interface Run<K> {at: K | undefined, rows: [K, Place][], top: number, height: number}
function runsOf<K>(rows: Rows<K>, others: Rows<K>) {
    const runs = new Map<K | undefined, Run<K>>()
    let at: K | undefined
    for (const [key, place] of rows) {
        if (others.has(key)) {
            at = key
            continue
        }
        const run = runs.get(at) ?? {at, rows: [], top: place.top, height: 0}
        run.rows.push([key, place])
        run.height = place.top + place.height - run.top
        runs.set(at, run)
    }
    return runs
}

/**
 * Moves the rows of a list (or the lines of a note) that are already at their new places, both ways: those that came are
 * uncovered, those that went are covered, as pictures (`leave` draws one over the list, at `top` on screen), a row that
 * got higher or lower does the same, and all others slide there. Rows are known by name, since a virtual list draws one
 * that got another place again. Only what's on screen moves, so a long list costs as much as a short one.
 */
export function createRows<K>(leave: (key: K, top: number) => HTMLElement | undefined) {
    interface Change {before: Rows<K>, grew: boolean, held: Map<K | undefined, number>}
    let change: Change | undefined, elapsed = 0
    let started: Animation[] = [], ghosts: HTMLElement[] = []
    let open = new Map<K | undefined, {from: number, to: number, animation: Animation}>()

    function clear() {
        for (const el of ghosts) el.remove()
        ghosts = []
        started = []
        open = new Map()
    }
    function run({before, grew, held}: Change, drawn: Iterable<readonly [K, HTMLElement]>, floor: number, at: number) {
        clear()
        const now = [...drawn]
        for (const [, el] of now) stop(el)
        const after = rowsAt(now), came = runsOf(after, before), went = runsOf(before, after)
        const inView = (run: Run<K>) => Math.min(run.height, Math.max(0, floor - run.top))
        const swapped = (a: Run<K> | undefined, b: Run<K> | undefined) => !!a && !!b && Math.abs(a.height - b.height) < 1
        /** From and to: how far off its place a row is, and how much of its lower end is cut off. */
        function move(el: HTMLElement, by: readonly [number, number], cut?: readonly [number, number], fade?: readonly [number, number]) {
            const frames: PropertyIndexedKeyframes = {}
            if (by.some(by => Math.abs(by) >= .5)) frames.translate = by.map(by => `0px ${by}px`)
            if (cut) frames.clipPath = cut.map(cut => `inset(0px -100vw ${cut}px 0px)`)
            if (fade) frames.opacity = [...fade]
            const animation = Object.keys(frames).length ? play(el, frames, !grew) : undefined
            if (!animation) return
            if (at) seek(animation, at)
            started.push(animation)
            return animation
        }
        function picture(key: K, top: number) {
            const el = leave(key, top)
            if (el) ghosts.push(el)
            return el
        }

        /** How far the runs above a row open or close, as far as that's in view. */
        const opened: {top: number, by: number}[] = [], closed: typeof opened = []
        const above = (runs: typeof opened, top: number) => runs.reduce((sum, run) => run.top < top + 1 ? sum + run.by : sum, 0)
        for (const [spot, run] of went) {
            const next = came.get(spot)
            if (!swapped(run, next) && !(next && grew)) closed.push({top: run.top, by: held.get(spot) ?? inView(run)})
        }
        for (const [spot, run] of came) {
            const gone = went.get(spot)
            if (swapped(run, gone)) {
                for (const [, {el}] of run.rows) move(el, [0, 0], undefined, [0, 1])
            } else if (grew || !closed.length) {
                const from = held.get(spot) ?? 0, to = inView(run)
                opened.push({top: run.top, by: to - from})
                let animation: Animation | undefined
                for (const [, {el, top, height}] of run.rows) {
                    const end = top + height - run.top
                    animation = move(el, [0, 0], [end - from, end - to]) ?? animation
                }
                if (animation) open.set(spot, {from, to, animation})
            // Something else closed: these come into view from below.
            } else for (const [, {el}] of run.rows) move(el, [above(closed, Infinity), 0])
        }
        for (const [spot, run] of went) {
            const next = came.get(spot)
            if (swapped(run, next)) continue
            const head = spot === undefined ? undefined : after.get(spot), was = spot === undefined ? undefined : before.get(spot)
            // Where it was, though what's above it may move too.
            const rise = head && was ? head.top + head.height - was.top - was.height : 0
            if (next && grew) {
                const by = inView(next)
                for (const [key, {top}] of run.rows) {
                    const el = top < floor ? picture(key, top) : undefined
                    // Pushed out of view, or it's what opened.
                    if (el) move(el, [0, by], undefined, top + by < floor ? [1, 0] : undefined)
                }
                continue
            }
            const from = held.get(spot) ?? inView(run)
            let animation: Animation | undefined
            for (const [key, {top, height}] of run.rows) {
                const el = top < floor ? picture(key, top) : undefined, end = top + height - run.top
                if (el) animation = move(el, [0, rise], [end - from, end]) ?? animation
            }
            if (animation) open.set(spot, {from, to: 0, animation})
        }
        for (const [key, {el, top, height}] of after) {
            const was = before.get(key)
            if (!was) continue
            // Nothing travels further than what's in view opens or closes.
            const from = was.top > floor ? Math.min(was.top - top, above(closed, was.top)) : was.top - top
            const to = top > floor && opened.length ? Math.min(0, was.top + above(opened, top) - top) : 0
            const more = height - was.height
            const old = more < -8 ? picture(key, was.top) : undefined
            if (old) {
                move(old, [0, top - was.top], [0, -more])
                move(el, [from, to], undefined, [0, 0])
            } else move(el, [from, to], more > 8 ? [more, 0] : undefined)
        }
        const mine = ghosts, last = started[0]
        void last?.finished.then(() => { if (ghosts === mine) clear() }, () => {})
        if (!last) clear()
        return last
    }

    return {
        /** The list changed: `before` is what was drawn, `grew` whether there's more of it now, `floor` the bottom of what's in view. */
        move(before: Rows<K>, drawn: Iterable<readonly [K, HTMLElement]>, floor: number, grew: boolean) {
            const held = new Map<K | undefined, number>()
            for (const [spot, {from, to, animation}] of open) {
                const done = along(animation)
                if (done !== undefined) held.set(spot, between(from, to, done))
            }
            if (!moves()) return
            change = {before, grew, held}
            return run(change, drawn, floor, 0)
        },
        /** Everything at its place, to be measured there, until `goOn`; `false` when nothing moves. */
        rest() {
            if (along(started[0]) === undefined) return false
            elapsed = Number(started[0]!.currentTime) || 0
            for (const animation of started) animation.cancel()
            return true
        },
        /** It was drawn again on the way: the same movement goes on. */
        goOn(drawn: Iterable<readonly [K, HTMLElement]>, floor: number) {
            if (!change) return
            const moving = along(started[0])
            return run(change, drawn, floor, moving === undefined ? elapsed : Number(started[0]!.currentTime) || 0)
        },
    }
}
