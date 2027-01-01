<script setup lang="ts">
import {defaultKeymap, standardKeymap} from "@codemirror/commands";
import {searchKeymap} from "@codemirror/search";
import type {KeyBinding} from "@codemirror/view";
import {DESKTOP_COMMAND} from "#shared/constants/app";
import {pluginEnabled} from "#shared/plugin/resolve";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {useKnownCommands} from "~/composables/app/useAppWindowMenu";
import useQuickToasts from "~/composables/utility/useQuickToasts";
import {MENU_LAYOUT, onMac, registeredCommands} from "~/utils/commands";
import {fileTypes} from "~/utils/contributions";
import {pluginEntries} from "~/utils/plugins/catalog";
import {vertexInvoke} from "~/utils/vertexInvoke";
import {canonicalKeys, chooseKeys, keyCaps, keysLabel, keysText, pressedKeys, resolveShortcuts, typesNothing} from "~/utils/shortcuts";

definePageMeta({
    layout: 'settings'
})

/**
 * Settings → Shortcuts: every command with its keys, to change, take away or give back (`AppSettings.shortcuts`, for
 * every workspace); then the keys that can't change, by where they work, so a search finds what a combination does.
 */
const {t} = useI18n()
const {config, load, save} = useAppSettings()
const toasts = useQuickToasts()
const known = useKnownCommands()
const mac = onMac()
onMounted(load)

interface Fixed { keys: string[], label: string, plugin?: string }
/** Keys with one meaning everywhere: no command can have them. */
const ALWAYS: Fixed[] = [
    {keys: ['CmdOrCtrl+Z'], label: 'app.editor.ui.undo'},
    {keys: ['CmdOrCtrl+Shift+Z', ...mac ? [] : ['CmdOrCtrl+Y']], label: 'app.editor.ui.redo'},
    {keys: ['CmdOrCtrl+X'], label: 'app.editor.ui.noteMenu.cut'},
    {keys: ['CmdOrCtrl+C'], label: 'app.editor.ui.noteMenu.copy'},
    {keys: ['CmdOrCtrl+V'], label: 'app.editor.ui.noteMenu.paste'},
    {keys: ['CmdOrCtrl+A'], label: 'app.editor.ui.noteMenu.selectAll'},
    {keys: ['Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+`'], label: 'app.settings.shortcuts.switchTab'},
    {keys: ['CmdOrCtrl+Shift+]'], label: 'app.settings.shortcuts.nextTab'},
    {keys: ['CmdOrCtrl+Shift+['], label: 'app.settings.shortcuts.previousTab'},
]
/** Keys something with the focus answers first; a command with the same ones works everywhere else. */
const PLACES: {place: string, items: Fixed[]}[] = [
    {place: 'app.settings.shortcuts.inNote', items: [
        {keys: ['CmdOrCtrl+B'], label: 'app.editor.labels.bold'},
        {keys: ['CmdOrCtrl+I'], label: 'app.editor.labels.italic'},
        {keys: ['CmdOrCtrl+Shift+X'], label: 'app.editor.labels.strikethrough'},
        {keys: ['CmdOrCtrl+Shift+H'], label: 'app.editor.labels.highlight'},
        {keys: ['CmdOrCtrl+J'], label: 'plugins.ai-assistant.feature.label', plugin: 'ai-assistant'},
    ]},
    {place: 'app.settings.shortcuts.inPalette', items: [{keys: ['CmdOrCtrl+K'], label: 'plugins.palette.actions', plugin: 'palette'}]},
    {place: 'app.settings.shortcuts.inWorkflow', items: [
        {keys: ['CmdOrCtrl+Enter'], label: 'plugins.workflows.workflow.run', plugin: 'workflows'},
        {keys: ['CmdOrCtrl+Shift+Enter'], label: 'plugins.workflows.workflow.dryRun', plugin: 'workflows'},
    ]},
    {place: 'app.settings.shortcuts.inGit', items: [{keys: ['CmdOrCtrl+Enter'], label: 'plugins.git.commit', plugin: 'git'}]},
    {place: 'app.settings.shortcuts.inSettings', items: [{keys: ['CmdOrCtrl+F'], label: 'app.settings.search.placeholder'}]},
]
/** What a text editor does with a combination, without a name for each. */
const editorKeys = (bindings: readonly KeyBinding[]) => new Set(bindings.flatMap(binding => {
    const keys = (mac ? binding.mac : binding.win) ?? binding.key
    return (keys && canonicalKeys(keys.replace('Mod-', 'CmdOrCtrl-').replaceAll('-', '+'), mac)) ?? []
}))
const inText = editorKeys(standardKeymap), inCode = editorKeys([...defaultKeymap, ...searchKeymap])

const on = (id: string) => pluginEntries().some(e => e.manifest.id === id && pluginEnabled(e.manifest, config.value?.plugins.enabled ?? {}))
const places = computed(() => PLACES.map(({place, items}) => ({place, items: items.filter(item => !item.plugin || on(item.plugin))})).filter(({items}) => items.length))

/** Without the menu's dots. */
const plain = (text: string) => text.replace(/…$/, '')
/** Vertex's menu, what's registered in this window, and what session windows had of the plugins that are on. */
const commands = computed(() => {
    const here = [
        ...MENU_LAYOUT.map(item => ({...item, plugin: 'kernel', text: t(item.label), group: item.section as string})),
        ...[...registeredCommands.values()].map(({id, plugin, label, icon, accelerator}) => ({id, plugin, icon, accelerator, elsewhere: undefined, text: t(label), group: ''})),
    ]
    const ids = new Set(here.map(command => command.id))
    const there = Object.entries(known.value).filter(([id, {plugin}]) => !ids.has(id)
        && (plugin === 'kernel' ? !id.startsWith('file.new.') || fileTypes.items.has(id.slice('file.new.'.length)) : on(plugin)))
        .map(([id, {plugin, label, text, icon, accelerator}]) => ({
            id, plugin, icon, accelerator, elsewhere: undefined, text: t(label) === label ? text : t(label), group: plugin === 'kernel' && id.startsWith('file.') ? 'file' : '',
        }))
    return [...here, ...there].map(command => ({...command, text: plain(command.text), group: command.plugin === 'kernel' ? command.group || 'app' : command.plugin}))
})
const chosen = computed(() => config.value?.shortcuts ?? {})
const resolved = computed(() => resolveShortcuts(commands.value, chosen.value, mac))
const nameOf = (id: string) => commands.value.find(command => command.id === id)?.text ?? plain(known.value[id]?.text ?? id)

// The keys one command has in every app: whether the system gave them, which it does as soon as they're saved.
const everywhere = ref<{keys: string | null, error: string | null}>()
watch(() => chosen.value[DESKTOP_COMMAND], async () => { everywhere.value = await vertexInvoke('desktop_keys') }, {immediate: true})
/** What macOS itself does with these, unless that's turned off there. */
const SYSTEM: Record<string, string> = mac ? {
    'CmdOrCtrl+Space': 'app.settings.shortcuts.spotlight', 'CmdOrCtrl+Alt+Space': 'app.settings.shortcuts.finderSearch',
    'Ctrl+Space': 'app.settings.shortcuts.inputSource', 'Ctrl+Alt+Space': 'app.settings.shortcuts.inputSource',
} : {}
function everywhereNote(keys: string | undefined): Pick<Row, 'note' | 'warning'> {
    if (!keys) return {note: t('app.settings.shortcuts.everywhere')}
    const label = keysLabel(keys, mac), {error} = everywhere.value ?? {}
    if (error) return {note: t(error === 'wayland' ? 'app.settings.shortcuts.wayland' : 'app.settings.shortcuts.refused', {keys: label}), warning: true}
    return SYSTEM[keys] ? {note: t('app.settings.shortcuts.systemKeys', {keys: label, name: t(SYSTEM[keys])}), warning: true}
        : {note: t('app.settings.shortcuts.everywhereOnly', {keys: label})}
}
/** Option and Space type nothing one would miss, and work well in every app; a command in Vertex alone would take them from the text. */
const usable = (id: string, keys: string) => typesNothing(keys) || (id === DESKTOP_COMMAND && /^Alt\+(Shift\+)?Space$/.test(keys))

interface Row {
    id: string
    text: string
    group: string
    icon?: string
    /** What works now. */
    keys?: string
    own?: string
    changed?: boolean
    /** One line about its keys: who has them, or where they do something else. */
    note?: string
    warning?: boolean
    kind: 'command' | 'fixed' | 'kept'
}
const MENU = ['app', 'file', 'edit', 'view', 'help']
const groupName = (group: string) => (group === 'app' ? 'Vertex' : MENU.includes(group) ? t(`app.menu.${group}`) : pluginEntries().find(e => e.manifest.id === group)?.manifest.name ?? group)

/** Where these keys already do something, and keep doing it. */
function elsewhere(keys: string) {
    const named = places.value.flatMap(({place, items}) => items.filter(item => item.keys.includes(keys)).map(item => ({place: t(place), name: t(item.label)})))
    if (named.length) return named.map(({place, name}) => t('app.settings.shortcuts.stays', {place, keys: keysLabel(keys, mac), name})).join(' ')
    const place = inText.has(keys) ? 'app.settings.shortcuts.inNote' : inCode.has(keys) ? 'app.settings.shortcuts.inCode' : undefined
    return place && t('app.settings.shortcuts.keeps', {place: t(place), keys: keysLabel(keys, mac)})
}

const rows = computed<Row[]>(() => {
    const order = [...MENU, ...new Set(commands.value.map(command => command.group).filter(group => !MENU.includes(group)))]
    const changeable = commands.value.map((command): Row => {
        const {keys, own, changed, takenBy} = resolved.value.get(command.id)!
        const wanted = chosen.value[command.id] || own
        return {
            id: command.id, text: command.text, group: command.group, icon: command.icon, kind: 'command', keys, own, changed,
            ...takenBy ? {note: t('app.settings.shortcuts.takenBy', {keys: keysLabel(canonicalKeys(wanted!, mac)!, mac), name: nameOf(takenBy)}), warning: true}
                : command.id === DESKTOP_COMMAND ? everywhereNote(keys) : {note: keys && elsewhere(keys)},
        }
    }).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
    const fixed = (place: string, items: Fixed[]) => items.map((item): Row => ({
        id: `${place}:${item.label}`, text: t(item.label), group: place, kind: 'fixed', keys: canonicalKeys(item.keys[0]!, mac),
    }))
    const kept = Object.entries(chosen.value).filter(([id]) => !resolved.value.has(id)).map(([id, keys]): Row => ({
        id, text: nameOf(id), group: 'kept', kind: 'kept', changed: true, keys: canonicalKeys(keys, mac), note: t('app.settings.shortcuts.keptNote'),
    }))
    return [...changeable, ...kept, ...fixed('always', ALWAYS), ...places.value.flatMap(({place, items}) => fixed(place, items))]
})
const heading = ({kind, group}: Row) => (kind === 'kept' ? t('app.settings.shortcuts.kept') : group === 'always' ? t('app.settings.shortcuts.always') : kind === 'fixed' ? t(group) : groupName(group))
const searchable = (row: Row) => `${row.text} ${heading(row)} ${row.keys ? keysText(row.keys, mac) : ''}`
const filters = computed(() => [
    {id: 'all', label: t('app.settings.shortcuts.all')},
    {id: 'changed', label: t('app.settings.shortcuts.changed'), test: (row: Row) => !!row.changed},
    {id: 'none', label: t('app.settings.shortcuts.without'), test: (row: Row) => row.kind === 'command' && !row.keys},
])

/** The command whose new keys are being pressed. */
const recording = ref<string>()
/** What stands in the way of the last keys pressed: a refusal, or another command to take them from. */
const answer = ref<{id: string, refused?: string, keys?: string, from?: string}>()

function start(id: string) {
    answer.value = undefined
    recording.value = recording.value === id ? undefined : id
}
/** Back to the row's button, which the answer's own buttons had the focus of. */
async function settle(id: string) {
    recording.value = undefined
    answer.value = undefined
    await nextTick()
    document.querySelector<HTMLElement>(`[data-shortcut-keys="${CSS.escape(id)}"]`)?.focus()
}
async function assign(id: string, keys: string) {
    void settle(id)
    if (!await save({shortcuts: chooseKeys(chosen.value, id, keys, resolved.value.get(id)?.own, mac)})) toasts.error(t('app.settings.plugins.saveFailed'))
}
async function giveBack(id: string) {
    const {[id]: _, ...rest} = chosen.value
    if (!await save({shortcuts: rest})) toasts.error(t('app.settings.plugins.saveFailed'))
}

// Before anything else in the window, and the menu: the keys pressed here do nothing but this.
useEventListener(window, 'keydown', event => {
    const id = recording.value
    if (!id) return
    if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) return void (recording.value = undefined)
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.repeat || ['Meta', 'Control', 'Alt', 'Shift'].includes(event.key)) return
    if (event.key === 'Escape') return void settle(id)
    const keys = pressedKeys(event, mac)
    const always = keys && ALWAYS.find(item => item.keys.some(k => canonicalKeys(k, mac) === keys))
    const refused = !keys ? t('app.settings.shortcuts.unknownKey')
        : !usable(id, keys) ? t('app.settings.shortcuts.needsModifier', {keys: mac ? '⌘ / ⌃' : 'Ctrl'})
            : always ? t('app.settings.shortcuts.reserved', {keys: keysLabel(keys, mac), name: t(always.label)}) : undefined
    if (refused) return void (answer.value = {id, refused})
    const from = [...resolved.value].find(([other, shortcut]) => other !== id && shortcut.keys === keys)?.[0]
        ?? Object.keys(chosen.value).find(other => other !== id && !resolved.value.has(other) && canonicalKeys(chosen.value[other]!, mac) === keys)
    if (!from) return void assign(id, keys!)
    recording.value = undefined
    answer.value = {id, keys, from}
    void nextTick(() => document.querySelector<HTMLElement>('[data-shortcut-take]')?.focus())
}, {capture: true})
</script>

<template>
    <SettingsScrollLayout v-if="config" :title="t('app.settings.shortcuts.title')" global-only>
        <SettingsSection
            :title="t('app.settings.shortcuts.commands')"
            :description="t('app.settings.shortcuts.description')"
            :dirty="Object.keys(chosen).length > 0"
            @reset="save({shortcuts: {}})"
        >
            <SettingsList
                :items="rows"
                :text="searchable"
                :group="heading"
                :filters
                :placeholder="t('app.settings.shortcuts.search')"
                :empty="t('app.settings.shortcuts.none')"
            >
                <template #row="{item}">
                    <div class="text-sm text-default wrap-anywhere">{{ item.text }}</div>
                    <div v-if="answer?.id === item.id" role="alert" class="flex flex-wrap items-center gap-2 text-xs/5" :class="answer.refused ? 'text-error' : 'text-default'" data-shortcut-answer>
                        <span>{{ answer.refused ?? t('app.settings.shortcuts.has', {keys: keysLabel(answer.keys!, mac), name: nameOf(answer.from!)}) }}</span>
                        <template v-if="answer.keys">
                            <UButton size="xs" :label="t('app.settings.shortcuts.take')" data-shortcut-take @click="assign(item.id, answer.keys)"/>
                            <UButton size="xs" color="neutral" variant="ghost" :label="t('app.generic.cancel')" @click="settle(item.id)"/>
                        </template>
                    </div>
                    <div v-else-if="item.note" class="text-xs/5 wrap-anywhere" :class="item.warning ? 'text-warning' : 'text-muted'" data-shortcut-note>{{ item.note }}</div>
                </template>
                <template #actions="{item}">
                    <span v-if="item.kind === 'fixed'" class="flex gap-1 px-2.5"><UKbd v-for="cap in keyCaps(item.keys!)" :key="cap" :value="cap" variant="soft" class="bg-accented/60"/></span>
                    <template v-else>
                        <UButton
                            v-if="recording === item.id && item.keys" size="xs" color="neutral" variant="ghost" :label="t('app.settings.shortcuts.clear')"
                            data-shortcut-clear @mousedown.prevent @click="assign(item.id, '')"
                        />
                        <UTooltip v-else-if="item.changed" :text="item.own ? t('app.settings.shortcuts.giveBack', {keys: keysLabel(item.own, mac)}) : t('app.settings.shortcuts.giveBackNone')">
                            <UButton
                                size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" data-shortcut-reset
                                :aria-label="`${item.own ? t('app.settings.shortcuts.giveBack', {keys: keysLabel(item.own, mac)}) : t('app.settings.shortcuts.giveBackNone')}: ${item.text}`"
                                @click="giveBack(item.id)"
                            />
                        </UTooltip>
                        <UButton
                            v-if="item.kind === 'command'"
                            size="sm" color="neutral" class="min-w-20 justify-end"
                            :variant="recording === item.id ? 'outline' : 'ghost'"
                            :class="recording === item.id && 'ring-primary justify-center'"
                            :data-shortcut-keys="item.id"
                            :aria-label="recording === item.id ? t('app.settings.shortcuts.press') : `${t('app.settings.shortcuts.change', {name: item.text})}: ${item.keys ? keysLabel(item.keys, mac) : t('app.settings.shortcuts.noKeys')}`"
                            @click="start(item.id)"
                            @blur="recording = recording === item.id ? undefined : recording"
                        >
                            <span v-if="recording === item.id" aria-live="assertive">{{ t('app.settings.shortcuts.press') }}</span>
                            <span v-else-if="item.keys" class="flex gap-1"><UKbd v-for="cap in keyCaps(item.keys)" :key="cap" :value="cap" variant="soft" class="bg-accented/60"/></span>
                            <span v-else class="text-dimmed">{{ t('app.settings.shortcuts.add') }}</span>
                        </UButton>
                        <span v-else-if="item.keys" class="flex gap-1 px-2.5"><UKbd v-for="cap in keyCaps(item.keys)" :key="cap" :value="cap" variant="soft" class="bg-accented/60"/></span>
                    </template>
                </template>
            </SettingsList>
        </SettingsSection>
    </SettingsScrollLayout>
</template>
