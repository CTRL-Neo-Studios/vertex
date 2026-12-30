import {computed, shallowReactive} from 'vue'
import type {MenuSection, PaletteGroupDef, PluginCommand, PluginContext} from '#shared/plugin/api'
import {type AddContribution, createRegistry} from '~/utils/registry'

/**
 * App commands: the single source for the native menu and the palette's Commands group.
 *
 * The kernel's menu items are `MENU_LAYOUT`; components register the handlers they can actually perform while mounted
 * (`useCommands`), so an item is only enabled when something handles it. Plugins register whole commands
 * (`registerCommand`, through `ctx.commands`), placed in the kernel's groups after the kernel's items.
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

/** Ordered list of every command the menu knows about. Order defines menu order within a section. */
export const MENU_LAYOUT: {id: string, section: MenuSection, group: number, label: string, accelerator?: string}[] = [
    {id: 'app.settings', section: 'app', group: 0, label: 'app.commands.settings', accelerator: 'CmdOrCtrl+,'},
    {id: 'app.about', section: 'app', group: 0, label: 'app.commands.about'},
    {id: 'app.checkUpdates', section: 'app', group: 0, label: 'app.commands.checkUpdates'},
    {id: 'app.quit', section: 'app', group: 1, label: 'app.commands.quit', accelerator: 'CmdOrCtrl+Q'},

    {id: 'file.newFile', section: 'file', group: 0, label: 'app.commands.newFile', accelerator: 'CmdOrCtrl+N'},
    {id: 'file.newFolder', section: 'file', group: 0, label: 'app.commands.newFolder', accelerator: 'CmdOrCtrl+Shift+N'},
    {id: 'file.newWorkspace', section: 'file', group: 1, label: 'app.commands.newWorkspace'},
    {id: 'file.openFile', section: 'file', group: 1, label: 'app.commands.openFile', accelerator: 'CmdOrCtrl+O'},
    {id: 'file.openFolder', section: 'file', group: 1, label: 'app.commands.openFolder', accelerator: 'CmdOrCtrl+Shift+O'},
    {id: 'file.save', section: 'file', group: 2, label: 'app.commands.save', accelerator: 'CmdOrCtrl+S'},

    {id: 'view.reload', section: 'view', group: 0, label: 'app.commands.reload', accelerator: 'CmdOrCtrl+R'},
    {id: 'view.toggleFullscreen', section: 'view', group: 0, label: 'app.commands.toggleFullscreen', accelerator: 'Ctrl+CmdOrCtrl+F'},
    {id: 'view.toggleLeftPanel', section: 'view', group: 0, label: 'app.commands.toggleLeftPanel', accelerator: 'CmdOrCtrl+\\'},
    {id: 'view.toggleRightPanel', section: 'view', group: 0, label: 'app.commands.toggleRightPanel', accelerator: 'CmdOrCtrl+Shift+\\'},
    {id: 'view.toggleBottomPanel', section: 'view', group: 0, label: 'app.commands.toggleBottomPanel'},
    {id: 'view.stockTheme', section: 'view', group: 0, label: 'app.commands.stockTheme'},
    {id: 'view.closeTab', section: 'view', group: 1, label: 'app.commands.closeTab', accelerator: 'CmdOrCtrl+W'},
    {id: 'view.closeAllTabs', section: 'view', group: 1, label: 'app.commands.closeAllTabs', accelerator: 'CmdOrCtrl+Shift+W'},
    {id: 'view.closeWindow', section: 'view', group: 1, label: 'app.commands.closeWindow', accelerator: 'CmdOrCtrl+Alt+W'},

    {id: 'help.docs', section: 'help', group: 0, label: 'app.commands.docs'},
    {id: 'help.reportIssue', section: 'help', group: 0, label: 'app.commands.reportIssue'},
    {id: 'help.repo', section: 'help', group: 0, label: 'app.commands.repo'},
]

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

export const commandRegistrations = {command: registerCommand, paletteGroup: paletteGroups.register}

export function pluginCommands(id: string, add: AddContribution): PluginContext['commands'] {
    return {
        register: command => add('command', {...command, id: `${id}:${command.id}`, plugin: id}),
        paletteGroup: def => add('paletteGroup', def),
    }
}

/**
 * Resolves the menu: one entry per layout item, enabled only when a handler is registered and allows it; and the
 * registered commands that ask for the menu (default group 100, at the end). Within a group, the kernel's items come
 * first, then registered ones in registration order.
 */
export function resolveMenu(handlers: CommandHandlers, registered: Iterable<RegisteredCommand> = []): MenuEntry[] {
    const kernel = MENU_LAYOUT.map(item => {
        const handler = handlers[item.id]
        return {...item, run: handler?.run, enabled: !!handler && (handler.enabled?.() ?? true)}
    })
    const plugin = [...registered]
        .filter(c => c.menu)
        .map(c => ({id: c.id, section: c.menu!.section, group: c.menu!.group ?? 100, label: c.label, accelerator: c.accelerator, run: c.run, enabled: c.enabled?.() ?? true}))
    // A stable sort by group: `menuSections` splits sections, keeping this order within each.
    return [...kernel, ...plugin].sort((a, b) => a.group - b.group)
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
