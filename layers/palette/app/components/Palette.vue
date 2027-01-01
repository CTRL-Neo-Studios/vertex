<script setup lang="ts">
import type {OverlayProps} from "#shared/plugin/api";
import {open} from "../lib/open";
import {usePalette} from "../lib/usePalette";
import Box from "./Box.vue";

/** The command palette: one field over a workspace's notes, their text, commands, settings and plugins' groups, with plugins' cards above. */
const props = defineProps<OverlayProps>()
const {t} = useI18n()
const finder = usePalette(props.session)
</script>

<template>
    <UModal
        v-model:open="open"
        :title="t('plugins.palette.search')"
        :ui="{
            overlay: 'bg-black/18',
            content: 'top-[min(92px,12dvh)] sm:max-h-none translate-y-0 max-w-[620px] rounded-none bg-transparent shadow-none ring-0 divide-y-0 overflow-visible',
        }"
    >
        <template #content>
            <Box :finder/>
        </template>
    </UModal>
</template>
