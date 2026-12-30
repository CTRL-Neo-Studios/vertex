import {Menu, MenuItem, PredefinedMenuItem, Submenu} from '@tauri-apps/api/menu';
import {
    chosenShortcuts, commandHandlers as handlers, type CommandHandlers, type MenuSection, menuSections, onMac, registerCommandHandlers, registeredCommands,
    resolveMenu, shortcuts,
} from "~/utils/commands";
import {pressedKeys} from "~/utils/shortcuts";
import {useAppSettings} from "~/composables/app/useAppSettings";

/**
 * Per-window native menu, built from the commands currently registered via `useCommands`.
 * Rebuilt (debounced) whenever the set of registered commands changes, on focus and on route change.
 */
const SECTION_TITLES: Record<MenuSection, string> = {
    app: 'Vertex',
    file: 'app.menu.file',
    edit: 'app.menu.edit',
    view: 'app.menu.view',
    help: 'app.menu.help',
}

/**
 * Register commands for as long as the calling component is mounted. Later registrations of the same id
 * override earlier ones (e.g. a session layout overrides the app-wide "Open File").
 */
export function useCommands(commands: CommandHandlers) {
    let remove: (() => void) | undefined
    onMounted(() => { remove = registerCommandHandlers(commands) })
    onBeforeUnmount(() => remove?.())
}

/** What session windows last had registered, by command id, for Settings → Shortcuts: its window runs no session. */
export interface KnownCommand { plugin: string, label: string, text: string, icon?: string, accelerator?: string }
export const useKnownCommands = () => useLocalStorage<Record<string, KnownCommand>>('vertex-commands', {})

/** The window's side of `shortcuts`: follows the user's choices, answers the keys of commands the menu doesn't hold, and lists commands for Settings. */
export function useShortcuts() {
    const {config} = useAppSettings()
    const {t, locale} = useI18n()
    const known = useKnownCommands()
    watch(() => config.value?.shortcuts, chosen => { chosenShortcuts.value = chosen ?? {} }, {immediate: true})
    // After the page: what has the focus keeps its own keys, as it does before the menu.
    useEventListener(window, 'keydown', event => {
        if (event.defaultPrevented || event.repeat) return
        const keys = pressedKeys(event, onMac())
        const command = keys && [...registeredCommands.values()].find(c => !c.menu && shortcuts.value.get(c.id)?.keys === keys)
        if (!command || command.enabled?.() === false) return
        event.preventDefault()
        void command.run()
    })
    watchDebounced([() => [...registeredCommands.values()], locale], ([commands]) => {
        const now = Object.fromEntries(commands.map(({id, plugin, label, icon, accelerator}) => [id, {plugin, label, text: t(label), icon, accelerator}]))
        const next = {...known.value, ...now}
        if (JSON.stringify(next) !== JSON.stringify(known.value)) known.value = next
    }, {debounce: 500, immediate: true})
}

export function useAppWindowMenu() {
    const {t} = useNuxtApp().$i18n

    async function buildMenu() {
        const sections = menuSections(resolveMenu(handlers.value, registeredCommands.values(), shortcuts.value))
        const submenus: Submenu[] = []
        for (const section of ['app', 'file', 'edit', 'view', 'help'] as MenuSection[]) {
            const items = await Promise.all((sections.get(section) ?? []).map(entry => entry
                ? MenuItem.new({
                    id: entry.id,
                    text: t(entry.label),
                    accelerator: entry.accelerator,
                    enabled: entry.enabled,
                    action: () => entry.run?.(),
                })
                : PredefinedMenuItem.new({item: 'Separator'})))
            if (section === 'edit') items.push(...await editItems())
            const title = SECTION_TITLES[section]
            submenus.push(await Submenu.new({text: title.startsWith('app.') ? t(title) : title, items}))
        }
        return Menu.new({items: submenus})
    }

    /** Clipboard/undo items are handled natively by the webview; they need no command. */
    async function editItems() {
        return Promise.all([
            PredefinedMenuItem.new({item: 'Undo'}),
            PredefinedMenuItem.new({item: 'Redo'}),
            PredefinedMenuItem.new({item: 'Separator'}),
            PredefinedMenuItem.new({item: 'Cut'}),
            PredefinedMenuItem.new({item: 'Copy'}),
            PredefinedMenuItem.new({item: 'Paste'}),
            PredefinedMenuItem.new({item: 'Separator'}),
            PredefinedMenuItem.new({item: 'SelectAll'}),
        ])
    }

    async function setMenu() {
        const menu = await buildMenu()
        await menu.setAsAppMenu()
    }

    return {setMenu, handlers}
}
