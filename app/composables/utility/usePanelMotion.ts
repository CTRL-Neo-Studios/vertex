import type {ComputedRef} from 'vue'
import type {PanelArea} from '#shared/types/app/settings'
import type {PanelAreaState} from '~/composables/active/usePanels'
import {PANEL_AREAS} from '#shared/utils/panelLayout'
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

const panel = (area: PanelArea) => document.querySelector<HTMLElement>(`[data-part="${area}"]`)
const extent = (area: PanelArea, el: HTMLElement | null) => el ? el.getBoundingClientRect()[area === 'bottom' ? 'height' : 'width'] : 0

/** The session stores only intent. Retain an exiting pane, inert, until its last visible frame. */
export function usePanelMotion(areas: ComputedRef<Record<PanelArea, PanelAreaState>>, railWidth: () => number | undefined) {
    const present = reactive({left: false, right: false, bottom: false})
    const reduced = usePreferredReducedMotion()
    const running = new Map<PanelArea, Animation>()
    let page: HTMLElement | null = null
    let generation = 0
    let resize: AbortController | undefined
    let tracking: AbortController | undefined

    function settle() {
        generation++
        tracking?.abort()
        tracking = undefined
        resize?.abort()
        resize = undefined
        for (const animation of running.values()) animation.cancel()
        running.clear()
        page?.style.removeProperty('width')
        page = null
        panel('bottom')?.style.removeProperty('--reveal-height')
        for (const area of PANEL_AREAS) present[area] = areas.value[area].open
    }

    // Nuxt measures the visible edge on press. Hold it there until the first pointer delta gives
    // useResizable a real size, rather than snapping to the stored destination on mouse-down.
    function startResize(side: PanelArea) {
        const animation = running.get(side)
        if (!animation) return settle()
        animation.pause()
        resize = new AbortController()
        for (const event of ['mousemove', 'mouseup', 'touchmove', 'touchend', 'touchcancel']) {
            document.addEventListener(event, settle, {signal: resize.signal})
        }
    }

    onBeforeUnmount(settle)
    useEventListener(window, 'resize', () => { if (running.size) settle() })
    watch(reduced, settle)

    watch([...PANEL_AREAS.map(area => () => areas.value[area].open), railWidth], async (open, previous) => {
        // Read the current edge before cancelling an interrupted animation, never its old destination.
        const changed = PANEL_AREAS.filter((area, i) => open[i] !== previous[i] || running.has(area))
        const from = changed.map(area => extent(area, panel(area)))
        const closing = changed.find(area => !areas.value[area].open && panel(area)?.contains(document.activeElement))
        const stripButton = closing && document.querySelector<HTMLElement>(`[data-panel-list="${closing}"][data-panel-variant="strip"] [aria-pressed=true]`)
        const anchor = readingPosition()
        settle()
        const current = generation
        const motion = getComputedStyle(document.documentElement)
        function durationOf(area: PanelArea) {
            const time = motion.getPropertyValue(areas.value[area].open ? '--vertex-pane-enter' : '--vertex-pane-exit').trim()
            return parseFloat(time) * (time.endsWith('ms') ? 1 : 1000)
        }
        const animate = !!pluginSession() && reduced.value !== 'reduce'
            && changed.some(area => durationOf(area) > 0)
        // One that closes at once doesn't wait for another that opens.
        if (animate) for (const area of changed) if (durationOf(area) > 0) present[area] = true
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
        if (!animate) {
            if (anchor) requestAnimationFrame(finish)
            return
        }
        // All end sizes are now in layout. Clip a fixed-width page inside the moving frame so CodeMirror
        // wraps once, not at each intermediate width. Resizing the frame by hand releases this lock.
        if (changed.some(area => area !== 'bottom')) {
            page = document.querySelector<HTMLElement>('[data-part="page"]')
            if (page) page.style.width = `${page.getBoundingClientRect().width}px`
        }
        const easing = motion.getPropertyValue('--vertex-pane-ease').trim()
        const targets = changed.map(area => extent(area, panel(area)))
        for (const [i, area] of changed.entries()) {
            const el = panel(area)
            const before = from[i]!, after = targets[i]!
            if (!el || Math.abs(before - after) < 1) continue
            const bottom = area === 'bottom'
            if (bottom && !el.style.getPropertyValue('--reveal-height')) el.style.setProperty('--reveal-height', `${Math.max(before, after)}px`)
            const duration = durationOf(area)
            if (!(duration > 0)) continue
            const animation = el.animate({[bottom ? 'maxHeight' : 'width']: [`${before}px`, `${after}px`]}, {duration, easing})
            running.set(area, animation)
        }
        await Promise.allSettled(Array.from(running.values(), a => a.finished))
        finish()
    }, {immediate: true})
    return {present, settle, startResize}
}
