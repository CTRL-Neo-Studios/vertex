<script setup lang="ts">
/**
 * Windows and Linux: what macOS gives a window itself. Its buttons in the top right corner, and in the top left one ☰
 * with the commands macOS has in its menu bar. They lie over the page, which leaves them room (`--window-top`,
 * `--window-start`, `--window-end`) and is what one drags the window by. Tauri resizes it by its edges.
 */
import type {DropdownMenuItem} from '@nuxt/ui'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {platform} from '@tauri-apps/plugin-os'
import {commandHandlers, keysOf, MENU_SECTIONS, menuSections, registeredCommands, resolveMenu, shortcuts} from '~/utils/commands'

defineProps<{menu: boolean}>()
const {t} = useI18n()
const window = getCurrentWindow()
const linux = platform() === 'linux'
document.documentElement.dataset.windowFrame = ''

const maximized = ref(false), resizable = ref(true)
const read = useDebounceFn(async () => { maximized.value = await window.isMaximized() }, 50)
let unlisten: (() => void) | undefined
onMounted(async () => {
    void read()
    resizable.value = await window.isResizable()
    unlisten = await window.onResized(read)
})
onBeforeUnmount(() => unlisten?.())

const open = ref(false)
/** The menu isn't a place to stay: after it the keyboard is where it was, unless what was chosen took it. */
let before: Element | null = null
watch(open, now => { if (now) before = document.activeElement }, {flush: 'sync'})
function back(event: Event) {
    event.preventDefault()
    const now = document.activeElement
    if (before instanceof HTMLElement && (now === document.body || (event.target instanceof Node && event.target.contains(now)))) before.focus({preventScroll: true})
}
/** As they are when the menu opens: what's enabled depends on more than what a page tracks. */
const items = computed<DropdownMenuItem[]>(() => {
    if (!open.value) return []
    const sections = menuSections(resolveMenu(commandHandlers.value, registeredCommands.values(), shortcuts.value))
    return Object.entries(MENU_SECTIONS).flatMap(([section, title]) => {
        const groups: DropdownMenuItem[][] = [[]]
        for (const entry of sections.get(section as keyof typeof MENU_SECTIONS) ?? []) {
            if (entry) groups.at(-1)!.push({label: t(entry.label), kbds: keysOf(entry.id), disabled: !entry.enabled, onSelect: () => void entry.run?.()})
            else groups.push([])
        }
        return groups[0]!.length ? [{label: title.startsWith('app.') ? t(title) : title, children: groups}] : []
    })
})
const button = 'pointer-events-auto h-full w-11.5 justify-center rounded-none text-toned'
</script>

<template>
    <!-- Linux draws nothing around a window without the system's frame. -->
    <div v-if="linux && !maximized" class="pointer-events-none fixed inset-0 z-50 border border-accented"/>
    <!-- The keys show in a narrow window too. -->
    <UDropdownMenu v-if="menu" v-model:open="open" :items="items" size="sm" :content="{align: 'start', onCloseAutoFocus: back}" :ui="{itemTrailingKbds: 'inline-flex'}">
        <UButton
            data-part="window-menu" icon="i-lucide-menu" size="sm" color="neutral" variant="ghost" :aria-label="t('app.window.menu')"
            class="fixed left-1.5 top-[calc((var(--window-top)-2rem)/2)] z-50 size-8 justify-center text-toned" @mousedown.prevent
        />
    </UDropdownMenu>
    <div data-part="window-buttons" class="pointer-events-none fixed right-0 top-0 z-50 flex h-(--window-top)">
        <UButton data-window-button="minimize" icon="i-lucide-minus" size="sm" color="neutral" variant="ghost" :aria-label="t('app.window.minimize')" :class="button" @click="window.minimize()"/>
        <UButton
            v-if="resizable" data-window-button="maximize" :icon="maximized ? 'i-lucide-copy' : 'i-lucide-square'" size="sm" color="neutral" variant="ghost"
            :aria-label="t(maximized ? 'app.window.restore' : 'app.window.maximize')" :class="button" :ui="{leadingIcon: maximized ? 'size-3.5 -scale-x-100' : 'size-3.5'}"
            @click="window.toggleMaximize()"
        />
        <UButton data-window-button="close" icon="i-lucide-x" size="sm" color="neutral" variant="ghost" :aria-label="t('app.window.close')" :class="[button, 'hover:bg-error hover:text-inverted active:bg-error/80']" @click="window.close()"/>
    </div>
</template>

<style>
:root[data-window-frame] {
    --window-top: 3rem;
    --window-start: 2.625rem;
    --window-end: 8.625rem;
}
</style>
