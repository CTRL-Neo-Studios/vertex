import {computed, shallowReactive, shallowRef} from 'vue'
import {platform} from '@tauri-apps/plugin-os'
import type {MenuSection, PaletteGroupDef, PluginCommand, PluginContext, RegisteredPaletteWidget} from '#shared/plugin/api'
import {type AddContribution, createRegistry} from '~/utils/registry'
import {keyCaps, resolveShortcuts, type Shortcut} from '~/utils/shortcuts'

/**
 * App commands: the single source for the menu (macOS's menu bar, ☰ elsewhere) and the palette's Commands group.
 *
 * The kernel's menu items are `MENU_LAYOUT`; components register the handlers they can actually perform while mounted
 * (`useCommands`), so an item is only enabled when something handles it. Plugins register whole commands
 * (`registerCommand`, through `ctx.commands`), placed in the kernel's groups after the kernel's items.
 *
 * `accelerator` is what a command comes with; what works is `shortcuts`, with the user's choices (Settings → Shortcuts).
 * One thing answers each command's keys, so none runs twice: macOS's menu bar for what's in it, `useShortcuts` for the rest.
 */
export type {MenuSection}

export interface Command {
    id: string
    /** i18n key for the label. */
    label: string
    section: MenuSection
    /** Items with the same group are kept together; a separator is drawn between groups. */
    group: number
    accelerator?: string
    run: () => unknown
    /** Shown greyed out when false (evaluated at menu build time). */
    enabled?: () => boolean
}

/**
 * Ordered list of every command the menu knows about. Order defines menu order within a section; `icon` is the palette's;
 * `elsewhere` its keys off macOS, where they differ.
 */
export const MENU_LAYOUT: {id: string, section: MenuSection, group: number, label: string, icon?: string, accelerator?: string, elsewhere?: string}[] = [
    {id: 'app.settings', section: 'app', group: 0, label: 'app.commands.settings', icon: 'i-lucide-settings', accelerator: 'CmdOrCtrl+,'},
    {id: 'app.about', section: 'app', group: 0, label: 'app.commands.about', icon: 'i-lucide-info'},
    {id: 'app.checkUpdates', section: 'app', group: 0, label: 'app.commands.checkUpdates', icon: 'i-lucide-download'},
    {id: 'app.quit', section: 'app', group: 1, label: 'app.commands.quit', icon: 'i-lucide-power', accelerator: 'CmdOrCtrl+Q'},

    {id: 'file.newFile', section: 'file', group: 0, label: 'app.commands.newFile', icon: 'i-lucide-file-plus-2', accelerator: 'CmdOrCtrl+N'},
    {id: 'file.newNote', section: 'file', group: 0, label: 'app.commands.newNote', icon: 'i-lucide-file-plus'},
    {id: 'file.newFolder', section: 'file', group: 0, label: 'app.commands.newFolder', icon: 'i-lucide-folder-plus', accelerator: 'CmdOrCtrl+Shift+N'},
    {id: 'file.newWorkspace', section: 'file', group: 1, label: 'app.commands.newWorkspace', icon: 'i-lucide-folder-plus'},
    {id: 'file.openFile', section: 'file', group: 1, label: 'app.commands.openFile', icon: 'i-lucide-file', accelerator: 'CmdOrCtrl+O'},
    {id: 'file.openFolder', section: 'file', group: 1, label: 'app.commands.openFolder', icon: 'i-lucide-folder-open', accelerator: 'CmdOrCtrl+Shift+O'},
    {id: 'file.save', section: 'file', group: 2, label: 'app.commands.save', icon: 'i-lucide-save', accelerator: 'CmdOrCtrl+S'},

    {id: 'view.reload', section: 'view', group: 0, label: 'app.commands.reload', icon: 'i-lucide-rotate-cw', accelerator: 'CmdOrCtrl+R'},
    {id: 'view.toggleFullscreen', section: 'view', group: 0, label: 'app.commands.toggleFullscreen', icon: 'i-lucide-maximize', accelerator: 'Ctrl+CmdOrCtrl+F', elsewhere: 'F11'},
    {id: 'view.toggleLeftPanel', section: 'view', group: 0, label: 'app.commands.toggleLeftPanel', icon: 'i-lucide-panel-left', accelerator: 'CmdOrCtrl+\\'},
    {id: 'view.toggleRightPanel', section: 'view', group: 0, label: 'app.commands.toggleRightPanel', icon: 'i-lucide-panel-right', accelerator: 'CmdOrCtrl+Shift+\\'},
    {id: 'view.toggleBottomPanel', section: 'view', group: 0, label: 'app.commands.toggleBottomPanel', icon: 'i-lucide-panel-bottom'},
    {id: 'view.stockTheme', section: 'view', group: 0, label: 'app.commands.stockTheme', icon: 'i-lucide-paint-bucket'},
    {id: 'view.closeTab', section: 'view', group: 1, label: 'app.commands.closeTab', icon: 'i-lucide-x', accelerator: 'CmdOrCtrl+W'},
    {id: 'view.closeAllTabs', section: 'view', group: 1, label: 'app.commands.closeAllTabs', icon: 'i-lucide-copy-x', accelerator: 'CmdOrCtrl+Shift+W'},
    {id: 'view.closeWindow', section: 'view', group: 1, label: 'app.commands.closeWindow', icon: 'i-lucide-square-x', accelerator: 'CmdOrCtrl+Alt+W'},

    {id: 'help.docs', section: 'help', group: 0, label: 'app.commands.docs', icon: 'i-lucide-book-open'},
    {id: 'help.reportIssue', section: 'help', group: 0, label: 'app.commands.reportIssue', icon: 'i-lucide-bug'},
    {id: 'help.repo', section: 'help', group: 0, label: 'app.commands.repo', icon: 'i-lucide-square-arrow-out-up-right'},
]

/** The menu's sections in order, with their titles. */
export const MENU_SECTIONS: Record<MenuSection, string> = {
    app: 'Vertex',
    file: 'app.menu.file',
    edit: 'app.menu.edit',
    view: 'app.menu.view',
    help: 'app.menu.help',
}

export type CommandHandlers = Record<string, Pick<Command, 'run' | 'enabled'>>

// Only live components participate: an older override can unmount before the one hiding it.
const mounted = shallowReactive(new Map<symbol, CommandHandlers>())
export const commandHandlers = computed<CommandHandlers>(() => Object.assign({}, ...mounted.values()))

export function registerCommandHandlers(handlers: CommandHandlers) {
    const key = Symbol()
    mounted.set(key, handlers)
    return () => void mounted.delete(key)
}

export type MenuLayoutItem = (typeof MENU_LAYOUT)[number]

/** A layout item after handlers are applied; `run` is absent when nothing handles the command. */
export interface MenuEntry extends MenuLayoutItem {
    run?: () => unknown
    enabled: boolean
}

/** A plugin's command, its id `<plugin>:<id>`. */
export interface RegisteredCommand extends PluginCommand {
    plugin: string
}

const commands = createRegistry<RegisteredCommand>('command', d => d.id)
export const registeredCommands = commands.items
export const registerCommand = commands.register
export const paletteGroups = createRegistry<PaletteGroupDef>('palette group', d => d.id)
const paletteWidgets = createRegistry<RegisteredPaletteWidget>('palette widget', d => d.id)

/** The user's keys by command (`AppSettings.shortcuts`), kept in step by `useShortcuts`. */
export const chosenShortcuts = shallowRef<Readonly<Record<string, string>>>({})
export const onMac = () => platform() === 'macos'
/** Every command's keys in this window. */
export const shortcuts = computed(() => resolveShortcuts([...MENU_LAYOUT, ...registeredCommands.values()], chosenShortcuts.value, onMac()))
/** A command's keys for a tooltip or a menu item (`kbds`): none when it has none, so a hint never names keys that do nothing. */
export const keysOf = (id: string) => {
    const keys = shortcuts.value.get(id)?.keys
    return keys ? keyCaps(keys) : undefined
}

export const commandRegistrations = {command: registerCommand, paletteGroup: paletteGroups.register, paletteWidget: paletteWidgets.register}

export function pluginCommands({id, name}: {id: string, name: string}, add: AddContribution): PluginContext['commands'] {
    return {
        register: command => add('command', {...command, id: `${id}:${command.id}`, plugin: id}),
        keys: command => keysOf(registeredCommands.has(`${id}:${command}`) ? `${id}:${command}` : command),
        paletteGroup: def => add('paletteGroup', def),
        paletteWidget: def => add('paletteWidget', {...def, id: `${id}:${def.id}`, plugin: id, pluginName: name}),
        paletteWidgets: () => [...paletteWidgets.items.values()],
    }
}

type Keys = ReadonlyMap<string, Shortcut>
/** With `keys`, what works now; without, what the command comes with. */
const withKeys = <T extends {id: string, accelerator?: string}>(command: T, keys?: Keys): T => (keys ? {...command, accelerator: keys.get(command.id)?.keys} : command)

/** Every command a palette can run (`session.commands.list`): the menu's own with a handler now, then the registered ones. */
export function listCommands(handlers: CommandHandlers, registered: Iterable<RegisteredCommand>, keys?: Keys): RegisteredCommand[] {
    const kernel = MENU_LAYOUT.flatMap(({id, label, icon, accelerator}) => {
        const handler = handlers[id]
        return handler ? [{id, plugin: 'kernel', label, icon, accelerator, palette: true, ...handler}] : []
    })
    return [...kernel, ...registered].map(command => withKeys(command, keys))
}

/**
 * Resolves the menu: one entry per layout item, enabled only when a handler is registered and allows it; and the
 * registered commands that ask for the menu (default group 100, at the end). Within a group, the kernel's items come
 * first, then registered ones in registration order.
 */
export function resolveMenu(handlers: CommandHandlers, registered: Iterable<RegisteredCommand> = [], keys?: Keys): MenuEntry[] {
    const kernel = MENU_LAYOUT.map(item => {
        const handler = handlers[item.id]
        return {...item, run: handler?.run, enabled: !!handler && (handler.enabled?.() ?? true)}
    })
    const plugin = [...registered]
        .filter(c => c.menu)
        .map(c => ({id: c.id, section: c.menu!.section, group: c.menu!.group ?? 100, label: c.label, accelerator: c.accelerator, run: c.run, enabled: c.enabled?.() ?? true}))
    // A stable sort by group: `menuSections` splits sections, keeping this order within each.
    return [...kernel, ...plugin].map(entry => withKeys(entry, keys)).sort((a, b) => a.group - b.group)
}

/** Groups resolved entries into sections; `null` marks a separator between groups. */
export function menuSections(entries: MenuEntry[]): Map<MenuSection, (MenuEntry | null)[]> {
    const sections = new Map<MenuSection, (MenuEntry | null)[]>()
    for (const entry of entries) {
        const list = sections.get(entry.section) ?? []
        const last = list.at(-1)
        if (last && last.group !== entry.group) list.push(null)
        list.push(entry)
        sections.set(entry.section, list)
    }
    return sections
}
