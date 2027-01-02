import type {ComputedRef} from 'vue'
import type {PanelArea} from '#shared/types/app/settings'
import type {PanelAreaState} from '~/composables/active/usePanels'
import {PANEL_AREAS} from '#shared/utils/panelLayout'
import {moves, play, stop} from '#shared/plugin/motion'
import {pluginSession} from '~/utils/plugins/runtime'

// Keep the caret's visual line, or a line near the top if the reader has scrolled away from it.
function readingPosition() {
    const session = pluginSession()
    const id = session?.tabs.active()
    const view = id && session?.editor.viewOf(id)
    const paper = view && view.dom.closest<HTMLElement>('[data-part="paper"]')
    if (!view || !paper) return
    const box = paper.getBoundingClientRect()
    const head = view.state.selection.main.head
    const caret = view.coordsAtPos(head)
    const pos = caret && caret.top >= box.top + 40 && caret.bottom <= box.bottom ? head
        : view.posAtCoords({x: box.left + box.width / 2, y: box.top + 60})
    if (pos == null) return
    const top = view.coordsAtPos(pos)?.top
    if (top === undefined) return
    const {doc, selection} = view.state
    return () => {
        if (!view.dom.isConnected || view.state.doc !== doc || !view.state.selection.eq(selection)) return
        const y = view.coordsAtPos(pos)?.top
        if (y !== undefined && Math.abs(y - top) >= 1) paper.scrollTop += y - top
    }
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
/** What carries others along: the panels, the page, and tabs in a rail. */
const CARRIERS = '[data-part=left], [data-part=right], [data-part=page], [data-part=bottom], [data-part=tabs][data-orientation=vertical]'
/** What stands at its own place in one of those, or in the tab bar. */
const FOLLOWERS = '[data-part=workspace-switcher], [data-part=tabs-menu], [data-part=tab-list], [data-part=tools] > *, [data-part=side-status], [data-part=bottom-row] > *'

/** Where all of it is drawn, also halfway through a movement, carriers before what they carry. */
function places() {
    const found = new Map<string | Element, {el: HTMLElement, box: DOMRect}>()
    for (const el of document.querySelectorAll<HTMLElement>(`${CARRIERS}, ${FOLLOWERS}`)) {
        const name = el.dataset.part
        // The page goes by its text, which may be centred in it, and the tab bar by its tabs.
        const inner = name === 'page' ? el.querySelector('[data-part=paper] .cm-content') : name === 'tab-list' ? el.firstElementChild : null
        const box = (inner ?? el).getBoundingClientRect()
        // By name what can be drawn anew elsewhere: a panel, the switcher.
        if (box.width) found.set(name && (name === 'workspace-switcher' || el.matches(CARRIERS)) ? name : el, {el, box})
    }
    return found
}

/** The writing surface's edges: `back`'s while it moves. */
function surface() {
    const back = part('back')
    if (back?.offsetParent) return back.getBoundingClientRect()
    return (part('bottom') ? part('sheet') : part('desk')?.querySelector(':scope > [data-slot=body]'))?.getBoundingClientRect()
}

/**
 * Slides the sides and the bottom panel in and out. The page gets its last size first and then only moves, by transforms
 * the screen's own process draws: nothing is laid out along the way. Pressed again halfway, all of it turns around from
 * where it is. The session stores only what's open; a closing panel stays, inert, until it's out of sight.
 */
export function usePanelMotion(areas: ComputedRef<Record<PanelArea, PanelAreaState>>, railWidth: () => number | undefined) {
    const present = reactive({left: false, right: false, bottom: false})
    const moving = new Set<HTMLElement>()
    let generation = 0
    let tracking: AbortController | undefined

    function settle() {
        generation++
        tracking?.abort()
        tracking = undefined
        for (const el of moving) {
            stop(el)
            el.style.removeProperty('--side-width')
            el.style.removeProperty('--reveal-height')
        }
        moving.clear()
        part('workspace')?.removeAttribute('data-moving')
        for (const area of PANEL_AREAS) present[area] = areas.value[area].open
    }

    onBeforeUnmount(settle)
    useEventListener(window, 'resize', () => { if (moving.size) settle() })

    watch([...PANEL_AREAS.map(area => () => areas.value[area].open), railWidth], async (open, previous) => {
        const changed = PANEL_AREAS.filter((area, i) => open[i] !== previous[i] || present[area] !== areas.value[area].open)
        const animate = !!pluginSession() && moves()
        const before = animate ? places() : undefined, sheet = animate ? surface() : undefined
        const bottom = animate ? part('bottom')?.getBoundingClientRect() : undefined
        const closing = changed.find(area => !areas.value[area].open && part(area)?.contains(document.activeElement))
        const stripButton = closing && document.querySelector<HTMLElement>(`[data-panel-list="${closing}"][data-panel-variant="strip"] [aria-pressed=true]`)
        const anchor = readingPosition()
        settle()
        const current = generation
        if (animate) for (const area of changed) present[area] = true
        await nextTick()
        if (current !== generation) return
        if (closing) {
            const control = stripButton?.isConnected ? stripButton : document.querySelector<HTMLElement>(`[data-panel-toggle="${closing}"]:enabled`)
            control?.focus({preventScroll: true})
        }
        anchor?.()
        // CodeMirror's own height corrections can change scrollTop during reflow. Only user input
        // (or another layout change) should cancel the final visual-line correction.
        if (anchor) {
            tracking = new AbortController()
            for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
                document.addEventListener(type, () => tracking?.abort(), {capture: true, passive: true, signal: tracking.signal})
            }
        }
        const finish = () => {
            if (current !== generation) return
            const correct = tracking && !tracking.signal.aborted
            settle()
            if (correct) anchor?.()
        }
        if (!before) {
            if (anchor) requestAnimationFrame(finish)
            return
        }

        const leaves = !changed.some(area => areas.value[area].open)
        // Each one's own promise, taken now: a movement that's replaced or cancelled gets a new one, which never ends.
        const running: Promise<Animation>[] = []
        function move(el: HTMLElement, from: string, to = 'none', by = 'transform') {
            const animation = play(el, {[by]: [from, to]}, leaves)
            if (animation) running.push(animation.finished)
            moving.add(el)
        }
        // A side that closes keeps its width: the room for it depends on what's open.
        for (const side of ['left', 'right'] as const) {
            const was = before.get(side)
            if (!was || areas.value[side].open) continue
            was.el.style.setProperty('--side-width', `${was.box.width}px`)
            moving.add(was.el)
        }
        // Read all of it before anything is written: from here on the layout is the last one.
        const after = places(), edges = surface(), back = part('back'), body = part('page')?.getBoundingClientRect()
        const panel = part('bottom')
        const height = (areas.value.bottom.open ? panel?.getBoundingClientRect() : bottom)?.height ?? 0
        const shifts = new Map<Element, number>()
        for (const [name, {el, box}] of after) {
            const was = before.get(name)?.box
            const carried = shifts.get(el.parentElement?.closest(CARRIERS) ?? el) ?? 0
            const shift = was ? was.left - box.left : name === 'left' ? -box.width : name === 'right' ? box.width : carried
            shifts.set(el, shift)
            if (Math.abs(shift - carried) >= .5) move(el, `translateX(${shift - carried}px)`)
        }
        part('workspace')!.dataset.moving = changed.join(' ')
        if (back && body && edges && sheet) {
            back.style.bottom = `${body.bottom - edges.bottom}px`
            move(back, `translate(${sheet.left - edges.left}px, ${sheet.top - edges.top}px) scale(${sheet.width / edges.width}, ${sheet.height / edges.height})`)
            // The page is cut off where its surface ends, all along.
            const page = part('page')!, by = shifts.get(page) ?? 0
            const cut = (box: DOMRect, by: number) => `inset(0px ${body.right + by - box.right}px ${panel ? 0 : body.bottom - box.bottom}px ${box.left - body.left - by}px round var(--vertex-sheet-radius))`
            move(page.firstElementChild as HTMLElement, cut(sheet, by), cut(edges, 0), 'clipPath')
        }
        if (panel && body && changed.includes('bottom')) {
            panel.style.setProperty('--reveal-height', `${height}px`)
            const from = bottom ? bottom.top - (body.bottom - height) : height
            const across = (shifts.get(panel) ?? 0) - (shifts.get(part('page')!) ?? 0)
            move(panel, `translate(${across}px, ${from}px)`, `translate(0px, ${areas.value.bottom.open ? 0 : height}px)`)
        }
        await Promise.allSettled(running)
        finish()
    }, {immediate: true})
    return {present, settle}
}
