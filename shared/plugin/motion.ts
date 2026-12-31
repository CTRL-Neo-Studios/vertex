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

/** Whether anything moves: a theme can be without it. */
export const moves = () => theme().enter > 0

const id = 'vertex-moving'

/** Puts an element where it's going, at once. */
export function stop(el: Element) {
    for (const animation of el.getAnimations()) if (animation.id === id) animation.cancel()
}

/**
 * An animation's clock starts when it's made, but drawing what comes with it (a menu, a page laid out again) can take
 * 50 ms and more: half of a short movement, and its fast half, would be over in the first picture there is. In that
 * picture it starts again.
 */
function fromTheStart(animation: Animation) {
    const {currentTime, playState, effect} = animation, start = effect?.getTiming().delay ?? 0
    if (playState === 'running' && typeof currentTime === 'number' && currentTime > start) animation.currentTime = start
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
export function play(el: Element, frames: PropertyIndexedKeyframes, leaves = false) {
    stop(el)
    const {enter, exit, easing} = theme(), duration = leaves ? exit : enter
    if (!(duration > 0)) return
    const animation = el.animate(frames, {duration, easing, id})
    requestAnimationFrame(() => fromTheStart(animation))
    return animation
}

/** Where `play` is taking an element that slides: the `translate` it goes from and to. */
export function pathOf(el: Element) {
    const animation = el.getAnimations().find(animation => animation.id === id)
    const path = (animation?.effect as KeyframeEffect | undefined)?.getKeyframes().flatMap(({translate}) => typeof translate === 'string' ? [translate] : [])
    return path?.length ? path : undefined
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
/** Rows by name, where they are drawn, also halfway through a movement. */
export type Rows<K> = Map<K, Place>
export function rowsAt<K>(drawn: Iterable<readonly [K, HTMLElement]>): Rows<K> {
    return new Map([...drawn].map(([key, el]) => {
        const {top, height} = el.getBoundingClientRect()
        return [key, {el, top, height}]
    }))
}

export interface Opening<K> {
    /** What opens. More of its rows coming in later join the movement that's under way. */
    spot: K
    /** The rows drawn before (`rowsAt`), and those drawn now. */
    before: Rows<K>
    drawn: Iterable<readonly [K, HTMLElement]>
    /** Where the content that opens starts on screen, and how high it was and is. */
    edge: number
    height: readonly [number, number]
    /** The bottom of what's in view: nothing travels further than that. */
    floor: number
}

/**
 * Opens part of a list whose rows are already at their new places: what's below slides there, and the part itself is
 * uncovered by it. Only rows on screen move, so a long list costs as much as a short one. Closing is at once: `stop` its rows.
 * Gives one of the movements, all of which end together.
 */
export function createUnfold<K>() {
    let last: {spot: K, from: number, to: number, animation?: Animation} | undefined
    return function unfold({spot, before, drawn, edge, height, floor}: Opening<K>) {
        const inView = (height: number) => Math.min(height, Math.max(0, floor - edge))
        const done = last?.spot === spot ? along(last.animation) : undefined
        const from = done === undefined ? inView(height[0]) : last!.from + (last!.to - last!.from) * done, to = inView(height[1])
        last = undefined
        const now = [...drawn]
        for (const [, el] of now) stop(el)
        if (!moves() || from >= to) return
        let animation: Animation | undefined
        for (const [key, {el, top, height: own}] of rowsAt(now)) {
            const was = before.get(key)
            if (top < edge - 1) continue
            // Cut off where the rows below are, all along.
            if (top < edge + height[1] - 1) animation = play(el, {clipPath: [from, to].map(end => `inset(0px -100vw ${top + own - edge - end}px 0px)`)})
            else if (was && was.top < floor) animation = play(el, {translate: [`0px ${was.top - top}px`, `0px ${top > floor ? was.top + to - from - top : 0}px`]})
        }
        last = {spot, from, to, animation}
        return animation
    }
}
