import {along, moves, play, slideMark, stop} from './motion'

/**
 * Moves whatever comes, goes or changes place inside an element marked `data-flow`, and in every dialog and popover, by
 * itself: what comes is uncovered, what goes stays until it's covered, what stands around them makes room or closes up.
 * What takes the place of something else fades in, from the side `data-flow-from` says (left, right, up, down). Rows with
 * the same `data-flow-id` in two lists travel from one to the other, and one placed by its own style (a virtual list's)
 * glides when that changes. `data-flow="off"` leaves a part out (rows that move themselves, text that streams in). What
 * changes because you type or scroll, or follows the pointer, doesn't move.
 *
 * It works on what's drawn, not on components: a change is seen after the framework made it and before it's painted.
 * What went is put back until its movement ends, so the layout is the bigger one all along and only transforms, clips
 * and opacity change per frame.
 */
const ROOTS = '[data-flow], [role=dialog], .cm-properties'
/** Moves as one piece. */
const WHOLE = 'button, a, p, span, label, h1, h2, h3, h4, h5, h6, input, textarea, select, table, iframe, .cm-editor, [data-flow]'
const MARKS = ['aria-selected', 'aria-current', 'aria-pressed', 'aria-checked', 'data-active']

/** Where an element is in its parent, and on screen. */
interface Spot {x: number, y: number, w: number, h: number, left: number, top: number}
/** How far from its place it's drawn, and how much of its lower end is cut off. */
interface Shift {x: number, y: number, cut: number}
interface Movement {
    animation: Animation
    els: HTMLElement[]
    shifts: Map<HTMLElement, readonly [Shift, Shift]>
    /** How much of what comes or goes shows, from and to. */
    covers: Map<HTMLElement, readonly [number, number]>
    /** Those that fade in, in the place of something else. */
    fades: Set<HTMLElement>
    /** What goes, and how to really take it away. */
    leaving: Map<HTMLElement, () => void>
}
interface State {spots: Map<HTMLElement, Spot>, moving?: Movement}

const HERE: Shift = {x: 0, y: 0, cut: 0}
const SIDES: Record<string, readonly [number, number]> = {left: [-24, 0], right: [24, 0], up: [0, -24], down: [0, 24]}
const states = new WeakMap<Element, State>()
const between = (from: number, to: number, done: number) => from + (to - from) * done
const doneOf = (moving: Movement | undefined) => moving ? along(moving.animation) ?? 1 : 1
const rootOf = (el: Element | null) => {
    const root = el?.closest<HTMLElement>(`.cm-editor, ${ROOTS}`)
    return root && !root.matches('.cm-editor, [data-flow=off]') ? root : undefined
}

function measure(root: HTMLElement) {
    const spots = new Map<HTMLElement, Spot>(), own = root.getBoundingClientRect(), near = 200
    spots.set(root, {x: own.left, y: own.top, w: own.width, h: own.height, left: own.left, top: own.top})
    function walk(parent: HTMLElement, box: DOMRect, scrollLeft: number, scrollTop: number) {
        let below = 0
        for (const el of parent.children) {
            if (!(el instanceof HTMLElement)) continue
            const at = el.getBoundingClientRect()
            if (!at.width && !at.height) {
                if (el.firstElementChild && getComputedStyle(el).display === 'contents') walk(el, box, scrollLeft, scrollTop)
                continue
            }
            spots.set(el, {x: at.left - box.left + scrollLeft, y: at.top - box.top + scrollTop, w: at.width, h: at.height, left: at.left, top: at.top})
            // A long list goes on far below.
            if (at.top > innerHeight + near && ++below > 30) return
            if (at.bottom > -near && at.top < innerHeight + near && !el.matches(WHOLE)) walk(el, at, el.scrollLeft, el.scrollTop)
        }
    }
    walk(root, own, root.scrollLeft, root.scrollTop)
    return spots
}

/** Whether an element has an edge one sees: then it must not be bigger than its content while that moves. */
function hasSurface(style: CSSStyleDeclaration) {
    return style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.boxShadow !== 'none' || parseFloat(style.borderBottomWidth) > 0 || style.overflowY !== 'visible'
}

function scrollerOf(inner: HTMLElement) {
    for (let el = inner.parentElement; el; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
    }
}

/**
 * The root's content has changed: `coming` with how much of it shows already (none: `0`; `undefined`: it's in the place
 * of something else), `going` with how to take it away, `travels` from where something came. All of it goes on from where
 * it's drawn now.
 */
function change(root: HTMLElement, state: State, coming: Map<HTMLElement, number | undefined>, going: Map<HTMLElement, () => void>, travels = new Map<HTMLElement, Spot>()) {
    const {spots: old, moving} = state, done = doneOf(moving)
    const leaving = new Map([...moving?.leaving ?? [], ...going]), covers = new Map<HTMLElement, readonly [number, number]>()
    const drawn = (el: HTMLElement) => {
        const at = old.get(el), shift = moving?.shifts.get(el)
        if (!at || !shift) return at
        const [from, to] = shift
        return {...at, x: at.x + between(from.x, to.x, done), y: at.y + between(from.y, to.y, done), h: at.h - between(from.cut, to.cut, done)}
    }
    const fades = new Set(moving?.fades)
    for (const [el, [from, to]] of moving?.covers ?? []) if (el.isConnected) covers.set(el, [between(from, to, done), leaving.has(el) ? 0 : to])
    for (const el of going.keys()) covers.set(el, [covers.get(el)?.[0] ?? 1, 0])
    for (const [el, shown] of coming) {
        covers.set(el, [shown ?? 0, 1])
        if (shown === undefined) fades.add(el)
    }

    // All of it at rest, first as it will be, then with what goes.
    for (const el of moving?.els ?? []) stop(el)
    let after: Map<HTMLElement, Spot> | undefined
    /** Scroll areas that will have less to scroll: the browser scrolls them back by this much. */
    const less = new Map<Element, number>()
    if (leaving.size) {
        const tops = new Map([...leaving.keys()].flatMap(el => {
            const scroller = scrollerOf(el)
            return scroller ? [[scroller, scroller.scrollTop] as const] : []
        }))
        const styles = [...leaving.keys()].map(el => [el, el.style.cssText] as const)
        for (const [el] of styles) el.style.setProperty('display', 'none', 'important')
        after = measure(root)
        for (const [scroller, top] of tops) if (scroller.scrollTop !== top) less.set(scroller, top - scroller.scrollTop)
        for (const [el, style] of styles) el.style.cssText = style
        for (const [scroller, by] of less) scroller.scrollTop += by
    }
    const spots = measure(root), outer = [...less].find(([scroller]) => scroller !== root && scroller.contains(root))?.[1] ?? 0

    const shifts = new Map<HTMLElement, readonly [Shift, Shift]>(), inside = new Set<Element>()
    const far = (y: number) => Math.max(-innerHeight, Math.min(innerHeight, y))
    for (const [el, at] of spots) {
        if (el.parentElement && inside.has(el.parentElement)) {
            inside.add(el)
            continue
        }
        // Not on screen yet, it's drawn as it is now.
        const comes = coming.has(el) || (covers.get(el)?.[0] === 0 && !leaving.has(el)), travelled = travels.get(el)
        if (comes || leaving.has(el) || travelled) inside.add(el)
        const was = travelled || comes ? undefined : drawn(el), then = leaving.has(el) ? undefined : after?.get(el)
        const from = travelled ? {x: travelled.left - at.left, y: travelled.top - at.top, cut: 0}
            : was ? {x: was.x - at.x, y: far(was.y - at.y), cut: Math.max(0, at.h - was.h)} : {...HERE}
        const to = then ? {x: then.x - at.x, y: far(then.y - at.y), cut: Math.max(0, at.h - then.h)} : {...HERE}
        if (el === root) {
            if (!/fixed|absolute/.test(getComputedStyle(el).position)) {
                // Aligned at its other end, it moves as far as it grows. Any other move isn't its content's doing.
                for (const [shift, last] of [[from, was], [to, then]] as const) {
                    if (!last || Math.abs(shift.x) > Math.abs(last.w - at.w) + 1) shift.x = 0
                    if (!last || Math.abs(shift.y) > Math.abs(last.h - at.h) + 1) shift.y = 0
                }
            }
            to.y += outer
        } else if (el.parentElement) to.y += less.get(el.parentElement) ?? 0
        const out = Math.max(at.top + from.y, at.top + to.y) + at.h < 0 || Math.min(at.top + from.y, at.top + to.y) > innerHeight
        if (!out && [from, to].some(({x, y, cut}) => Math.abs(x) >= .5 || Math.abs(y) >= .5 || cut >= .5)) shifts.set(el, [from, to])
    }

    // Uncovering most of a window would be a curtain.
    for (const el of covers.keys()) if ((spots.get(el)?.h ?? 0) > innerHeight * .6) fades.add(el)
    /** What comes or goes together is uncovered by one edge, which what's below it follows. */
    const edges = new Map<HTMLElement, readonly [number, number]>()
    let run: HTMLElement[] = []
    const close = () => {
        const first = run[0] && spots.get(run[0]), last = run.at(-1) && spots.get(run.at(-1)!)
        if (first && last) for (const el of run) edges.set(el, [first.y, last.y + last.h])
        run = []
    }
    for (const el of spots.keys()) {
        const cover = covers.get(el), last = run.at(-1)
        if (!cover || fades.has(el)) continue
        if (last && (last.parentElement !== el.parentElement || covers.get(last)!.join() !== cover.join() || spots.get(last)!.y > spots.get(el)!.y)) close()
        run.push(el)
    }
    close()

    const leaves = leaving.size > 0 && !coming.size && ![...covers.values()].some(([, to]) => to)
    const els: HTMLElement[] = []
    let animation: Animation | undefined
    for (const el of new Set([...shifts.keys(), ...covers.keys()])) {
        const at = spots.get(el)
        if (!at) continue
        const style = getComputedStyle(el), own = style.transform === 'none' ? '' : ` ${style.transform}`, frames: PropertyIndexedKeyframes = {}
        // It stands where it's scrolled to, or its owner puts it there.
        if (style.position === 'sticky') continue
        const shift = shifts.get(el), cover = covers.get(el), edge = edges.get(el)
        const parent = el.parentElement && spots.get(el.parentElement)
        const small = !!cover && !fades.has(el) && !!parent && at.w < parent.w * .7
        const [x, y] = fades.has(el) ? SIDES[el.parentElement?.dataset.flowFrom ?? ''] ?? [0, 0] : [0, 0]
        const move = (at: Shift | undefined, shown: number) => `translate(${(at?.x ?? 0) + x * (1 - shown)}px, ${(at?.y ?? 0) + y * (1 - shown)}px)${small ? ` scale(${between(.85, 1, shown)})` : ''}${own}`
        if (shift || small || x || y) frames.transform = [move(shift?.[0], cover?.[0] ?? 1), move(shift?.[1], cover?.[1] ?? 1)]
        if (cover && (small || !edge)) frames.opacity = [...cover]
        else if (cover && edge) frames.clipPath = cover.map(shown => `inset(-20px -100vw ${at.y + at.h - between(edge[0], edge[1], shown)}px -100vw)`)
        else if (shift && (shift[0].cut || shift[1].cut) && hasSurface(style)) {
            const round = `${style.borderTopLeftRadius} ${style.borderTopRightRadius} ${style.borderBottomRightRadius} ${style.borderBottomLeftRadius}`
            frames.clipPath = shift.map(({cut}) => `inset(0px 0px ${cut}px 0px round ${round})`)
        }
        if (!Object.keys(frames).length) continue
        const started = play(el, frames, leaves)
        started?.effect?.updateTiming({fill: 'forwards'})
        animation ??= started
        els.push(el)
    }
    // A note's lines go along with its properties above them.
    const [{cut: longer}, {cut: shorter}] = shifts.get(root) ?? [HERE, HERE], part = root.closest('.cm-content > *')
    for (let line = longer || shorter ? part?.nextElementSibling : null; line && line.getBoundingClientRect().top < innerHeight + longer; line = line.nextElementSibling) {
        const started = play(line, {translate: [`0px ${-longer}px`, `0px ${-shorter}px`]}, leaves)
        started?.effect?.updateTiming({fill: 'forwards'})
        animation ??= started
        els.push(line as HTMLElement)
    }
    // The editor moves the arrows beside them only a frame later: they wait there.
    if (longer || shorter) for (const mark of part?.closest('.cm-scroller')?.querySelectorAll(':scope > .cm-gutters .cm-gutterElement') ?? []) play(mark, {opacity: [0, 0, 1]}, leaves)
    state.spots = spots
    state.moving = undefined
    if (animation) {
        const movement = state.moving = {animation, els, shifts, covers, fades, leaving}
        animation.finished.then(() => { if (state.moving === movement) settle(root, state) }, () => {})
    } else {
        for (const away of leaving.values()) away()
        if (leaving.size) state.spots = measure(root)
    }
    // None of this is news.
    changes?.takeRecords()
}

/** Everything where it's going, at once. */
function settle(root: HTMLElement, state: State) {
    const {moving} = state
    state.moving = undefined
    if (!moving) return
    for (const away of moving.leaving.values()) away()
    for (const el of moving.els) stop(el)
    changes?.takeRecords()
    if (root.isConnected) state.spots = measure(root)
}

const elementFrom = (node: Node | null, to: 'nextSibling' | 'previousSibling') => {
    while (node && !(node instanceof HTMLElement)) node = node[to]
    return node ?? undefined
}
/** What stands now where a record's nodes were. */
function inPlaceOf({target, previousSibling, nextSibling}: MutationRecord) {
    if (previousSibling?.parentNode === target) return elementFrom(previousSibling.nextSibling, 'nextSibling')
    if (nextSibling?.parentNode === target) return elementFrom(nextSibling.previousSibling, 'previousSibling')
    return elementFrom(target.firstChild, 'nextSibling')
}

/** Its own, or that of the only thing in it that has one (a row that a library wraps). */
function idOf(el: HTMLElement) {
    const inner = el.matches('[role]') ? el.querySelectorAll<HTMLElement>('[data-flow-id]') : []
    return el.dataset.flowId ?? (inner.length === 1 ? inner[0]!.dataset.flowId : undefined)
}

const hides = (style: string | null) => !!style && /display:\s*none/.test(style)
const placeIn = (style: string | null) => style?.match(/(?<![\w-])(?:transform|top|left|right|bottom):[^;]+/g)?.join() ?? ''

/** Set by what's typed into a field, until something else is done: results that change with every letter don't move. */
let typing = false
/** The pointer is dragging: what it places is where it should be. */
let held = false
/** Where and when something was last scrolled: a virtual list then draws other rows. */
let scrolled: {area: Element | undefined, at: number} = {area: undefined, at: 0}

/** Whether what changes in a root isn't something that moves: letters, scrolling, or the whole of it is coming in. */
function still(root: HTMLElement) {
    const {area, at} = scrolled
    return typing || !moves() || !root.checkVisibility()
        || (performance.now() - at < 100 && !!area && (area.contains(root) || root.contains(area)))
        || (!states.get(root)?.moving?.els.includes(root) && root.getAnimations().some(({id}) => id === 'vertex-moving'))
}

function follow(root: HTMLElement, records: MutationRecord[]) {
    const state = states.get(root)
    // Never seen, it can't have been anywhere.
    if (!state?.spots.get(root)?.h) return void (state && requestAnimationFrame(() => { if (root.isConnected && !state.moving) state.spots = measure(root) }))
    // What's moving already goes on.
    if (still(root) || (held && records.every(({attributeName}) => attributeName === 'style'))) return void requestAnimationFrame(() => { if (root.isConnected && !state.moving) state.spots = measure(root) })
    const {spots: old, moving} = state, coming = new Map<HTMLElement, number | undefined>(), going = new Map<HTMLElement, () => void>(), travels = new Map<HTMLElement, Spot>()
    /** Inside a button or a text, which isn't looked into: it only fades in. */
    const within = new Set<HTMLElement>()
    // What's still being drawn for the first time (a list that finds out how much fits) isn't changing.
    const unseen = moving && doneOf(moving) === 0 ? [...moving.covers].flatMap(([el, [from]]) => from === 0 ? [el] : []) : []
    if (unseen.length) records = records.filter(({target}) => !unseen.some(el => el.contains(target)))
    for (const record of records) {
        if (record.type === 'attributes') {
            const el = record.target as HTMLElement
            if (record.attributeName === 'open') {
                if ((el as HTMLDetailsElement).open) for (const child of el.children) if (child instanceof HTMLElement && child.tagName !== 'SUMMARY' && !old.has(child)) coming.set(child, 0)
            } else if (!old.has(el)) coming.set(el, 0)
            continue
        }
        for (const node of record.addedNodes) {
            if (!(node instanceof HTMLElement) || !node.isConnected || old.has(node) || moving?.leaving.has(node) || rootOf(node.parentElement) !== root) continue
            const whole = node.parentElement?.closest<HTMLElement>(WHOLE)
            if (whole && whole !== root && root.contains(whole)) within.add(node)
            else coming.set(node, 0)
        }
    }
    for (const el of [...coming.keys()]) if ([...coming.keys()].some(other => other !== el && other.contains(el))) coming.delete(el)
    // The same thing again, while it was still leaving, takes over from there.
    for (const el of coming.keys()) for (const last of [el.previousElementSibling, el.nextElementSibling]) {
        if (!(last instanceof HTMLElement) || !moving?.leaving.has(last)) continue
        const cover = moving.covers.get(last), same = last.tagName === el.tagName && last.className === el.className
        coming.set(el, same && cover ? between(cover[0], cover[1], doneOf(moving)) : undefined)
        moving.leaving.delete(last)
        last.remove()
    }
    const byId = new Map([...coming.keys()].flatMap(el => {
        const id = idOf(el)
        return id === undefined ? [] : [[id, el] as const]
    }))
    // Several in the place of several others (another week, another list) only fade in, and those go at once.
    const swapped = new Set<Node>()
    const went = records.flatMap(({target, removedNodes}) => [...removedNodes].flatMap(node => {
        const at = node instanceof HTMLElement && !node.isConnected ? old.get(node) : undefined
        return at ? [{target, at}] : []
    }))
    for (const parent of new Set(went.map(({target}) => target))) {
        const came = [...coming.keys()].filter(el => el.parentElement === parent), gone = went.filter(({target}) => target === parent)
        if (came.length < 2 || gone.length < 2) continue
        const boxes = came.map(el => el.getBoundingClientRect())
        if (!gone.some(({at}) => boxes.some(box => box.left < at.left + at.w - 1 && box.right > at.left + 1 && box.top < at.top + at.h - 1 && box.bottom > at.top + 1))) continue
        swapped.add(parent)
        for (const el of came) coming.set(el, undefined)
    }
    // Undone from the last to the first, each finds the neighbours it had.
    for (const record of records.toReversed()) for (const node of [...record.removedNodes].reverse()) {
        const at = node instanceof HTMLElement && !node.isConnected ? old.get(node) : undefined
        // What a library folds or fades away itself is done with that when it goes.
        if (!at || !(node instanceof HTMLElement) || !record.target.isConnected || node.getAttribute('style')?.includes('--reka-') || node.querySelector('iframe')) continue
        const id = idOf(node), again = id === undefined ? undefined : byId.get(id)
        if (again) {
            travels.set(again, at)
            coming.delete(again)
            continue
        }
        if (swapped.has(record.target)) continue
        const instead = inPlaceOf(record)
        if (instead && coming.has(instead)) {
            coming.set(instead, undefined)
            continue
        }
        if (at.top > innerHeight || at.top + at.h < 0) continue
        const {target, previousSibling, nextSibling} = record
        target.insertBefore(node, nextSibling?.parentNode === target ? nextSibling : previousSibling?.parentNode === target ? previousSibling.nextSibling : null)
        node.inert = true
        going.set(node, () => node.remove())
    }
    for (const el of within) play(el, {opacity: [0, 1]})
    change(root, state, coming, going, travels)
}

/** Where everything is now, for the next change to start from. */
function look() {
    for (const root of document.querySelectorAll<HTMLElement>(ROOTS)) {
        const state = states.get(root)
        if (state && !state.moving && root.checkVisibility()) state.spots = measure(root)
    }
}

let changes: MutationObserver | undefined

/** Once per window. */
export function startFlow() {
    const sizes = new ResizeObserver(entries => {
        for (const {target} of entries) {
            const root = target as HTMLElement, state = states.get(root)
            if (!root.isConnected) sizes.unobserve(root)
            else if (state && !state.moving) state.spots = measure(root)
        }
    })
    function welcome(node: Element) {
        for (const root of [...node.matches(ROOTS) ? [node] : [], ...node.querySelectorAll(ROOTS)]) {
            if (states.has(root) || (root as HTMLElement).dataset.flow === 'off') continue
            states.set(root, {spots: new Map()})
            sizes.observe(root)
        }
    }
    changes = new MutationObserver(records => {
        const news = new Map<HTMLElement, MutationRecord[]>(), roots = new Map<Node, HTMLElement | undefined>()
        const off: HTMLElement[] = [], on: HTMLElement[] = []
        for (const record of records) {
            const {target, attributeName, addedNodes, removedNodes} = record, el = target as HTMLElement
            if (attributeName && MARKS.includes(attributeName)) {
                if (el.classList.contains('sliding-mark')) ((el.getAttribute(attributeName) ?? 'false') === 'false' ? off : on).push(el)
                continue
            }
            if (attributeName === 'style') {
                const now = el.getAttribute('style'), glides = el.dataset.flowId !== undefined && placeIn(record.oldValue) !== placeIn(now)
                if (hides(record.oldValue) === hides(now) && !glides) continue
            }
            let elements = !!attributeName
            for (const node of addedNodes) if (node instanceof HTMLElement) {
                elements = true
                welcome(node)
            }
            if (!elements && ![...removedNodes].some(node => node instanceof HTMLElement)) continue
            if (!roots.has(target)) roots.set(target, rootOf(el))
            const root = roots.get(target)
            if (root) news.set(root, [...news.get(root) ?? [], record])
        }
        if (!typing) for (const el of on) {
            const group = el.closest('[data-marks]')
            const last = group && off.find(other => other !== el && other.closest('[data-marks]') === group)
            if (last) slideMark(last, el)
        }
        for (const [root, list] of news) if (root.isConnected) follow(root, list)
    })
    changes.observe(document.body, {childList: true, subtree: true, attributeFilter: ['style', 'hidden', 'open', ...MARKS], attributeOldValue: true})
    welcome(document.body)

    // Not a switch's or a checkbox's.
    document.addEventListener('input', ({target}) => {
        if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input:not([type=checkbox], [type=radio]), textarea'))) typing = true
    }, {capture: true, passive: true})
    document.addEventListener('scroll', ({target}) => { scrolled = {area: target instanceof Element ? target : undefined, at: performance.now()} }, {capture: true, passive: true})
    document.addEventListener('pointerdown', () => {
        typing = false
        look()
    }, {capture: true, passive: true})
    document.addEventListener('pointermove', ({buttons}) => { held = buttons > 0 }, {capture: true, passive: true})
    for (const type of ['pointerup', 'pointercancel', 'dragstart']) document.addEventListener(type, () => { held = false }, {capture: true, passive: true})
    document.addEventListener('keydown', ({key, target}) => {
        const writes = target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea'))
        // A letter; what deletes one says so with an `input` event.
        if (writes && key.length === 1) return
        typing = false
        if (!writes || ['Enter', 'Escape'].includes(key)) look()
    }, {capture: true, passive: true})
    // The browser would close a `details` at once.
    document.addEventListener('click', event => {
        const target = (event.target as Element).closest('summary, a, button, input'), summary = target?.tagName === 'SUMMARY' ? target : undefined
        const details = summary?.parentElement as HTMLDetailsElement | undefined
        const root = details?.open && !event.defaultPrevented ? rootOf(details) : undefined, state = root && states.get(root)
        if (!root || !state?.spots.size || !moves()) return
        event.preventDefault()
        const parts = [...details!.children].filter(child => child instanceof HTMLElement && child !== summary && state.spots.has(child)) as HTMLElement[], {moving} = state
        if (!parts.length) {
            details!.open = false
            return
        }
        const closing = moving && parts.some(part => moving.leaving.has(part))
        if (!closing) return change(root, state, new Map(), new Map(parts.map(part => [part, () => { details!.open = false }])))
        for (const part of parts) moving.leaving.delete(part)
        change(root, state, new Map(parts.map(part => [part, between(...moving.covers.get(part) ?? [1, 1] as const, doneOf(moving))])), new Map())
    })
}
