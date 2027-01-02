<script setup lang="ts">
import {play} from "#shared/plugin/motion";
import Box from "../components/Box.vue";
import {desktop} from "../lib/desktop";
import {useDesktop} from "../lib/useDesktop";

/**
 * The palette over other apps: all there is in its see-through window (the kernel's `desktop.rs`), which the kernel shows
 * and hides. No plugin runs here.
 */
const {t} = useI18n()
const {finder, start} = useDesktop()
const page = useTemplateRef('page')
/** A new box each time, without the menu that was open or the place it was scrolled to. */
const visit = ref(0)
const hide = () => desktop('hide')

document.documentElement.style.background = document.body.style.background = 'transparent'
onMounted(() => start(shown => {
    if (!shown) return void visit.value++
    page.value?.querySelector('input')?.focus()
    if (page.value) play(page.value, {opacity: [0, 1], scale: [.97, 1]})
}))

// The menu bar is another app's, or a workspace's: what's pressed here isn't for it, but for the field's own keys.
useEventListener(window, 'keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('[role=menu]')) void hide()
    if ((event.metaKey || event.ctrlKey) && !/^[acvxz]$/i.test(event.key) && !event.altKey) event.preventDefault()
})
</script>

<template>
    <div ref="page" role="dialog" :aria-label="t('plugins.palette.desktopCommand')" class="flex h-screen justify-center pt-10" @mousedown.self="hide">
        <Box :key="visit" :finder class="h-fit w-[620px]"/>
    </div>
</template>
