<script setup lang="ts">
/**
 * What a button that only shows an icon does: its `aria-label`, under the pointer or on keyboard focus. One for the
 * whole window, so plugins' buttons have it too. A `UTooltip` around a button wins: use one to show more, as its keys.
 */
const BUTTON = 'button[aria-label], a[aria-label], [role=button][aria-label]'
/** As long as Nuxt UI's own wait, and at once right after another one. */
const WAIT = 700, NEXT = 300

const target = shallowRef<HTMLElement>()
const text = ref('')
const open = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined, closedAt = 0

function hide() {
    clearTimeout(timer)
    if (open.value) closedAt = Date.now()
    open.value = false
    target.value = undefined
}

function show(event: Event) {
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(BUTTON) : null
    if (el === target.value) return
    hide()
    // A menu or popover that's already open says more than its button's name.
    if (!el || el.matches('[data-grace-area-trigger], [title], [data-state=open]') || el.innerText.trim()) return
    target.value = el
    timer = setTimeout(() => {
        if (!el.isConnected || !el.ariaLabel) return
        text.value = el.ariaLabel
        open.value = true
    }, Date.now() - closedAt < NEXT ? 0 : WAIT)
}

useEventListener(window, 'pointerover', event => { if (event.pointerType === 'mouse') show(event) })
useEventListener(window, 'focusin', event => { if ((event.target as Element).matches(':focus-visible')) show(event) })
useEventListener(document.documentElement, 'pointerleave', hide)
useEventListener(window, ['pointerdown', 'keydown', 'focusout', 'wheel'], hide, {capture: true, passive: true})
onScopeDispose(hide)
</script>

<template>
    <UTooltip :open="open" :text="text" :reference="target" disable-hoverable-content/>
</template>
