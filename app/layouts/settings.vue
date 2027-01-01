<script setup lang="ts">
import type {CommandPaletteItem, NavigationMenuItem} from "@nuxt/ui";
import {emit} from "@tauri-apps/api/event";
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
import {SplitterGroup, SplitterPanel, SplitterResizeHandle} from "reka-ui";
import {Routes} from "#shared/constants/app";
import {fileNameFromPath} from "#shared/utils/fs/filenames";
import {comeIn} from "#shared/plugin/motion";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {SETTINGS_READY_EVENT, SETTINGS_ROUTE_EVENT, SETTINGS_SCOPE_EVENT} from "~/composables/app/useAppSettings";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useSettingsSearch} from "~/composables/app/useSettingsSearch";
import {useScrollFade} from "~/composables/utility/useScrollFade";
import {pluginNavGroups} from "~/utils/settingsNav";
import {platform} from "@tauri-apps/plugin-os";

const {t, locale, loadLocaleMessages} = useI18n()
const $route = useRoute()
const scope = useSettingsScope()
const {appSessions} = useAppSessions()

const {pages: navPages, plugins: navPlugins, groups: allGroups} = useSettingsSearch()

/** Keep the original routes and plugin groups, but put related tasks together. */
const links = computed<NavigationMenuItem[][]>(() => {
    const {core, community} = pluginNavGroups(navPages.value, navPlugins.value, {t, locale: locale.value, base: Routes.settings, path: $route.path})
    return [
        [
            {label: t('app.settings.navigation.personalize'), type: 'label'},
            {label: t('app.settings.nav.theme'), icon: 'i-lucide-palette', to: `${Routes.settings}/theme`, active: $route.path.startsWith(`${Routes.settings}/theme`)},
            {label: t('app.settings.nav.view'), icon: 'i-lucide-layout-grid', to: `${Routes.settings}/view`},
        ],
        [
            {label: t('app.settings.navigation.manage'), type: 'label'},
            {label: t('app.settings.nav.plugins'), icon: 'i-lucide-puzzle', to: `${Routes.settings}/plugins`, active: $route.path === `${Routes.settings}/plugins`},
            {label: t('app.settings.nav.trust'), icon: 'i-lucide-shield-check', to: `${Routes.settings}/trust`},
        ],
        [
            {label: t('app.settings.navigation.application'), type: 'label'},
            {label: t('app.settings.nav.general'), icon: 'i-lucide-settings', to: `${Routes.settings}/general`},
            {label: t('app.settings.nav.shortcuts'), icon: 'i-lucide-keyboard', to: `${Routes.settings}/shortcuts`},
            {label: t('app.settings.nav.about'), icon: 'i-lucide-info', to: Routes.settings, exact: true},
        ],
        ...[{label: t('app.settings.plugins.core'), items: core}, {label: t('app.settings.plugins.community'), items: community}]
            .filter(group => group.items.length)
            .map(group => [{label: group.label, type: 'label' as const}, ...group.items]),
    ]
})

// User, or a workspace this app has opened. Select items need a non-empty value; a root is an absolute path.
const USER = 'user'
const scopes = computed(() => {
    const roots = new Set(appSessions.value.flatMap(s => (s.sessionType === 'workspace' && s.rootFileOrFolderAbsolutePath ? [s.rootFileOrFolderAbsolutePath] : [])))
    if (scope.root.value) roots.add(scope.root.value)
    return [
        {label: t('app.settings.scope.user'), value: USER, icon: 'i-lucide-user'},
        ...[...roots].map(root => ({label: fileNameFromPath(root), value: root, icon: 'i-lucide-folder'})),
    ]
})
const scopeError = ref(false)
async function choose(root: string | null) {
    const next = root === USER ? null : root
    scopeError.value = false
    try {
        await scope.open(next)
    } catch (error) {
        if (scope.root.value === next) scopeError.value = true
        console.error('[settings] could not open scope', error)
    }
}

const narrow = useMediaQuery('(max-width: 767px)')
const settingsListVisible = useState('settingsListVisible', () => false)
const detailOnly = computed(() => narrow.value && !settingsListVisible.value)
const list = useTemplateRef('list')
const nav = useTemplateRef('nav')
const navFade = useScrollFade(nav)
const term = ref('')
const selected = shallowRef<CommandPaletteItem | null>(null)
const searching = computed(() => !!term.value.trim())
const searchInput = () => list.value?.querySelector<HTMLInputElement>('[data-settings-search] input')
const inputProps = computed(() => ({size: 'sm', variant: 'outline', 'aria-label': t('app.settings.search.placeholder')} as const))
const heading = () => document.querySelector<HTMLElement>('[data-settings-heading]')

/** Another page comes in from where its link is, seen from the last one's; a page inside another, from the side. */
const from = ref('down')
watch(() => $route.path, (now, was) => {
    const paths = links.value.flat().flatMap(({to}) => typeof to === 'string' ? [to] : [])
    const at = (path: string) => paths.findLastIndex(to => path === to || (to !== Routes.settings && path.startsWith(`${to}/`)))
    from.value = at(now) !== at(was) ? at(now) < at(was) ? 'up' : 'down' : now.length < was.length ? 'left' : 'right'
})

/** Keep the same list, including the palette's query and highlighted result, behind a narrow detail. */
let origin: {link: HTMLAnchorElement, viewport: HTMLElement, top: number} | undefined
watch(narrow, compact => {
    settingsListVisible.value = compact && (searching.value || !!list.value?.contains(document.activeElement))
    if (!compact) origin = undefined
})
watch(term, () => { selected.value = null })
function openLink(event: MouseEvent) {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (!narrow.value) {
        term.value = ''
        return
    }
    const viewport = link.closest<HTMLElement>('[data-slot="viewport"]') ?? nav.value!
    origin = {link, viewport, top: viewport.scrollTop}
    settingsListVisible.value = false
    nextTick(() => heading()?.focus({preventScroll: true}))
}

// One slides over the other.
watch(settingsListVisible, shown => {
    const el = narrow.value && (shown ? list.value : document.getElementById('settings-content'))
    if (el) comeIn(el, shown ? -1 : 1)
}, {flush: 'post'})

async function showList(search = false) {
    settingsListVisible.value = narrow.value
    await nextTick()
    if (search) return searchInput()?.focus()
    const row = origin?.link.isConnected ? origin.link : nav.value?.querySelector<HTMLElement>('a[aria-current="page"]')
    const target = searching.value ? searchInput() : row ?? searchInput()
    target?.focus({preventScroll: true})
    if (origin?.viewport.isConnected) origin.viewport.scrollTop = origin.top
    row?.scrollIntoView({block: 'nearest'})
}

defineShortcuts({meta_f: {usingInput: true, handler: () => showList(true)}})
watch(() => $route.path, () => {
    if (detailOnly.value) heading()?.focus({preventScroll: true})
}, {flush: 'post'})

const unlisten: (() => void)[] = []
onBeforeUnmount(() => {
    settingsListVisible.value = false
    unlisten.forEach(stop => stop())
})
onMounted(async () => {
    // Nuxt loads locales on demand. Search should also know the language not currently on screen.
    void loadLocaleMessages(locale.value === 'en' ? 'zh-CN' : 'en')
    await choose(typeof $route.query.scope === 'string' ? $route.query.scope : null)
    // Settings opened again from another window: switch to that window's scope, and to the page it asked for.
    const window = getCurrentWebviewWindow()
    unlisten.push(await window.listen<string | null>(SETTINGS_SCOPE_EVENT, e => choose(e.payload)))
    unlisten.push(await window.listen<string>(SETTINGS_ROUTE_EVENT, e => {
        settingsListVisible.value = false
        term.value = ''
        origin = undefined
        void navigateTo(e.payload)
    }))
    void emit(SETTINGS_READY_EVENT)
})

const mac = platform() === 'macos'
const searchGroups = computed(() => searching.value ? allGroups.value : [])

/** Wait for lazy plugin content, but never let an abandoned search redirect a later navigation. */
watch(() => $route.fullPath, async (_, __, onCleanup) => {
    const {find, in: within, field} = $route.query
    if (typeof find !== 'string') return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    await nextTick()
    const selector = (attr: string, text: string) => `[${attr}="${CSS.escape(text)}"]`
    let target: HTMLElement | null = null
    for (let tries = 0; tries < 40 && !cancelled && !target; tries++) {
        if (typeof field === 'string') {
            target = document.querySelector(selector('data-plugin-field', field))
        } else if (typeof within === 'string') {
            target = document.querySelector(`${selector('data-settings-title', within)} ${selector('data-settings-label', find)}`)
        } else {
            target = document.querySelector(`${selector('data-settings-title', find)}, ${selector('data-settings-label', find)}`)
        }
        if (!target) await new Promise(r => setTimeout(r, 75))
    }
    if (cancelled) return
    void navigateTo({path: $route.path, query: {...$route.query, find: undefined, in: undefined, field: undefined}}, {replace: true})
    if (!target || settingsListVisible.value) return
    for (let parent = target.closest('details:not([open])'); parent; parent = parent.parentElement?.closest('details:not([open])') ?? null) {
        parent.setAttribute('open', '')
    }
    target.focus({preventScroll: true})
    target.scrollIntoView({block: 'center'})
    const mark = target.classList
    mark.add('ring-2', 'ring-primary')
    setTimeout(() => mark.remove('ring-2', 'ring-primary'), 1600)
}, {immediate: true})
</script>

<template>
    <div class="w-full h-screen max-h-screen overflow-hidden">
        <!-- The sidebar's width is kept (`localStorage`) for every Settings window. -->
        <SplitterGroup direction="horizontal" auto-save-id="vertex-settings-sidebar" :class="narrow && 'flex-col!'">
            <SplitterPanel
                id="settings-sidebar" :order="0" :default-size="25" :min-size="15" :max-size="45"
                class="flex flex-col bg-(--vertex-ground) px-3"
                :class="narrow ? (detailOnly ? 'flex-none!' : 'flex-1!') : 'min-w-48'"
                data-tauri-drag-region
            >
                <div
                    class="flex shrink-0 items-center gap-2 pb-2"
                    :class="narrow ? ['pt-2 pe-(--window-end)', mac ? 'ps-20' : 'ps-8'] : 'flex-wrap'"
                    data-tauri-drag-region
                >
                    <UButton
                        v-if="detailOnly"
                        data-settings-back
                        icon="i-lucide-chevron-left"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        :label="t('app.settings.navigation.back')"
                        @click="showList()"
                    />
                    <!-- Beside the window's buttons, not under an empty strip. -->
                    <div class="flex gap-1.5 items-center text-xs font-medium text-toned" :class="!narrow && ['w-full', mac ? 'h-11 ps-17' : 'h-12 ps-8']" data-tauri-drag-region>
                        <span v-if="!detailOnly" data-tauri-drag-region>{{ t('app.settings.scope.label') }}</span>
                        <SettingsInfo :text="t('app.settings.scope.help')" :subject="t('app.settings.scope.label')"/>
                    </div>
                    <div v-if="narrow" class="min-w-14 flex-1 self-stretch" data-tauri-drag-region/>
                    <USelect
                        data-settings-scope
                        :class="narrow ? 'w-56 min-w-0' : 'w-full'"
                        size="sm"
                        :items="scopes"
                        :model-value="scope.root.value ?? USER"
                        :aria-label="t('app.settings.scope.label')"
                        :title="scope.root.value ?? t('app.settings.scope.user')"
                        :icon="scope.root.value ? 'i-lucide-folder' : 'i-lucide-user'"
                        @update:model-value="choose($event as string)"
                    />
                </div>
                <UAlert
                    v-if="scopeError && !scope.loaded.value"
                    color="error"
                    variant="soft"
                    :title="t('app.settings.navigation.unavailable')"
                    :actions="[{label: t('app.settings.navigation.retry'), onClick: () => choose(scope.root.value)}]"
                />
                <div ref="list" v-show="!detailOnly" class="flex min-h-0 flex-1 flex-col gap-2 pt-1" @click="openLink">
                    <UCommandPalette
                        v-model:search-term="term"
                        :model-value="detailOnly ? null : selected"
                        by="id"
                        selection-behavior="replace"
                        :groups="searchGroups"
                        :autofocus="false"
                        :placeholder="t('app.settings.search.placeholder')"
                        :fuse="{fuseOptions: {keys: ['label', 'suffix', 'also'], ignoreLocation: true, threshold: 0.2}, resultLimit: 50, matchAllWhenSearchEmpty: false}"
                        :input="inputProps"
                        :ui="{
                            root: 'bg-transparent divide-y-0 gap-2',
                            input: 'shrink-0 [&>input]:h-8',
                            content: searching ? 'min-h-0' : 'hidden',
                            group: 'p-0 py-1',
                            item: 'px-1.5',
                            itemLabel: 'whitespace-normal wrap-anywhere',
                            itemLabelSuffix: 'block text-xs text-muted',
                        }"
                        data-settings-search
                        @update:model-value="selected = $event"
                        @keydown.esc="term = ''"
                    >
                        <template #empty>
                            <p class="py-3 text-xs text-muted text-center">{{ t('app.settings.search.noResults') }}</p>
                        </template>
                    </UCommandPalette>
                    <div ref="nav" v-show="!searching" :class="['panel-scroll [--panel-gutter:-10px] flex-1 min-h-0 overflow-y-auto pb-8', navFade]" data-settings-nav data-marks>
                        <UNavigationMenu
                            :items="links"
                            :aria-label="t('app.settings.title')"
                            :ui="{label: 'text-muted font-medium', linkLabel: 'whitespace-normal wrap-anywhere', link: 'py-2 rounded-md sliding-mark', separator: 'bg-transparent'}"
                            orientation="vertical"
                            tooltip
                            popover
                        />
                    </div>
                </div>
            </SplitterPanel>
            <SplitterResizeHandle
                v-show="!narrow"
                :disabled="narrow"
                :aria-label="t('app.settings.navigation.resize')"
                class="relative shrink-0 w-0 before:absolute before:inset-y-0 before:-left-px before:w-0.5 before:transition-colors data-[state=hover]:before:bg-primary data-[state=drag]:before:bg-primary after:absolute after:inset-y-0 after:-left-0.5 after:w-2 cursor-ew-resize"
            />

            <SplitterPanel
                id="settings-content" v-show="!settingsListVisible" :order="1" :min-size="40"
                class="min-h-0 min-w-0" :class="narrow && 'flex-1! [--window-end:0px]'"
                data-flow :data-flow-from="from"
                :inert="!scope.loaded.value"
            >
                <slot/>
            </SplitterPanel>
        </SplitterGroup>
    </div>
</template>
