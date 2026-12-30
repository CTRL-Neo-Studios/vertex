import type {MaybeRefOrGetter} from "vue";

/** A virtual list's box: it sets this size itself, while its rows report theirs, so observing it would loop. */
const virtual = (el: HTMLElement) => /(?:inline-size|block-size|width|height):\s*[\d.]+px/.test(el.style.cssText)

/** The sides of a scroll area with more past them, kept true as it scrolls, resizes and its content grows or shrinks. */
export function useScrollEdges(target: MaybeRefOrGetter<HTMLElement | null | undefined>) {
    const edges = reactive({top: false, bottom: false, left: false, right: false})
    const content = shallowRef<HTMLElement[]>([])
    function measure() {
        const el = toValue(target)
        if (!el) return
        edges.top = el.scrollTop > 2
        edges.bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2
        edges.left = el.scrollLeft > 2
        edges.right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    }
    // Growing content doesn't scroll or resize its scroll area, so the content is watched as well. In the next frame:
    // drawing or observing while sizes are being reported would report them again.
    const refresh = useRafFn(() => {
        const next = [...toValue(target)?.children ?? []] as HTMLElement[]
        if (next.length !== content.value.length || next.some((child, i) => child !== content.value[i])) content.value = next
        measure()
    }, {immediate: false, once: true})
    watch(() => toValue(target), () => refresh.resume(), {immediate: true, flush: 'post'})
    useMutationObserver(target, () => refresh.resume(), {childList: true})
    useMutationObserver(content, () => refresh.resume(), {attributeFilter: ['style']})
    useResizeObserver(() => [toValue(target), ...content.value.filter(child => !virtual(child))], () => refresh.resume())
    useEventListener(target, 'scroll', measure, {passive: true})
    return edges
}

/**
 * The classes for a scroll area's fading edges (`scroll-fade` in main.css): each end fades while there's more past
 * it. `axis: 'x'` for a row that scrolls sideways.
 */
export function useScrollFade(target: MaybeRefOrGetter<HTMLElement | null | undefined>, options: { axis?: MaybeRefOrGetter<'x' | 'y'> } = {}) {
    const edges = useScrollEdges(target)
    return computed(() => toValue(options.axis) === 'x'
        ? ['scroll-fade-x', edges.left && 'fade-left', edges.right && 'fade-right']
        : ['scroll-fade', edges.top && 'fade-top', edges.bottom && 'fade-bottom'])
}
