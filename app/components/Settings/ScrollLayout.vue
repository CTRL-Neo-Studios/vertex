<script lang="ts">
import type {InjectionKey, ShallowRef} from "vue";
import type {SettingsScrollLayoutProps} from "#shared/plugin/components";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useScrollEdges} from "~/composables/utility/useScrollFade";

/** What an outer layout gives one inside it: where its header slots go (`id`), and the title it shows instead. */
const SCROLL_LAYOUT_HOST: InjectionKey<{ id: string, title: ShallowRef<{ owner: symbol, text: string | undefined } | undefined> }> = Symbol('settings-scroll-layout')
</script>

<script setup lang="ts">
/**
 * A settings page: a sticky header (the title, `header-leading`, `header-trailing`) over the scrolling content. Inside
 * another one (a plugin's page, which Settings lays out: its schema, then what the plugin registered), it draws its
 * content only: its title replaces the host's while it's shown, its header slots go into the host's header. A
 * `globalOnly` page is read-only while the Settings window edits a workspace: none of its settings can be overridden
 * there. Published to plugins.
 */
const props = defineProps<SettingsScrollLayoutProps>()
const {t} = useI18n()
const scope = useSettingsScope()
const locked = computed(() => props.globalOnly && scope.root.value !== null)

const host = inject(SCROLL_LAYOUT_HOST, null)
const id = useId()
const nestedTitle = shallowRef<{ owner: symbol, text: string | undefined }>()
if (host) {
    const owner = Symbol('title')
    watchEffect(() => (host.title.value = {owner, text: props.title}))
    onBeforeUnmount(() => {
        if (host.title.value?.owner === owner) host.title.value = undefined
    })
} else {
    provide(SCROLL_LAYOUT_HOST, {id, title: nestedTitle})
}
const shownTitle = computed(() => nestedTitle.value?.text ?? props.title ?? t('app.settings.title'))
const area = useTemplateRef<{ $el: HTMLElement }>('area')
const edges = useScrollEdges(() => area.value?.$el)
/** Fields a page doesn't style itself are filled, not outlined: they sit on a card. */
const FIELDS = {select: {variant: 'soft'}, selectMenu: {variant: 'soft'}, inputMenu: {variant: 'soft'}, inputNumber: {variant: 'soft'}} as const
/** Nuxt UI's soft fill all but vanishes on a card at night. */
const fill = {base: 'bg-accented/50 hover:bg-accented/80 focus:bg-accented/80 disabled:bg-accented/40'}
const FILLS = {select: fill, selectMenu: fill, inputMenu: fill, inputNumber: fill}
</script>

<template>
    <template v-if="host">
        <Teleport defer :to="`[data-settings-header='${host.id}-leading']`"><slot name="header-leading"/></Teleport>
        <Teleport defer :to="`[data-settings-header='${host.id}-trailing']`"><slot name="header-trailing"/></Teleport>
        <UAlert
            v-if="locked"
            class="mb-4"
            color="neutral"
            variant="soft"
            icon="i-lucide-globe"
            :title="$t('app.settings.scope.globalOnlyPage')"
            :actions="[{label: $t('app.settings.scope.editUser'), color: 'neutral', variant: 'outline', onClick: () => scope.open(null)}]"
        />
        <fieldset class="min-w-0" :disabled="locked" :class="locked && 'opacity-60'">
            <slot/>
        </fieldset>
    </template>
    <div v-else class="flex h-full min-h-0 flex-col bg-default">
        <!-- Its actions end before the window's own buttons, if those reach over the page's column. -->
        <header class="mx-auto flex w-full max-w-3xl shrink-0 flex-wrap items-center justify-between gap-2 ps-6 pe-[max(1.5rem,calc(var(--window-end,0px)+0.5rem-max(0px,(100%-48rem)/2)))] py-3" data-tauri-drag-region>
            <div class="flex items-center gap-1 min-w-0" data-tauri-drag-region>
                <span class="contents" :data-settings-header="`${id}-leading`"/>
                <slot name="header-leading"/>
                <h1 class="font-semibold text-highlighted select-none truncate focus:outline-none" tabindex="-1" data-settings-heading>{{ shownTitle }}</h1>
            </div>
            <div class="flex items-center flex-wrap gap-2 min-h-8" data-flow>
                <span class="contents" :data-settings-header="`${id}-trailing`"/>
                <slot name="header-trailing"/>
            </div>
        </header>

        <div class="relative min-h-0 flex-1">
        <UScrollArea ref="area" class="size-full" orientation="vertical">
            <div class="mx-auto w-full min-w-0 max-w-3xl px-5 pt-1 pb-16" data-flow>
                <UAlert
                    v-if="locked"
                    class="mb-4"
                    color="neutral"
                    variant="soft"
                    icon="i-lucide-globe"
                    :title="$t('app.settings.scope.globalOnlyPage')"
                    :actions="[{label: $t('app.settings.scope.editUser'), color: 'neutral', variant: 'outline', onClick: () => scope.open(null)}]"
                />
                <fieldset class="min-w-0" :disabled="locked" :class="locked && 'opacity-60'">
                    <UTheme :props="FIELDS" :ui="FILLS"><slot/></UTheme>
                </fieldset>
            </div>
        </UScrollArea>
        <ScrollEdges :edges/>
        </div>
    </div>
</template>
