import {ref} from 'vue'

/** Whether the palette is open; one per window (a session window shows one session), set by Search and ⌘P. */
export const open = ref(false)

let next = 'all'
/** Opens it on one kind of result. */
export function openOn(tab: string) {
    next = tab
    open.value = true
}
/** The kind it opens on: all of them, unless it was asked for one. */
export function firstTab() {
    const tab = next
    next = 'all'
    return tab
}
