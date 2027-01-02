import {Menu, MenuItem, PredefinedMenuItem, Submenu} from '@tauri-apps/api/menu';
import {
    chosenShortcuts, commandHandlers as handlers, type CommandHandlers, MENU_SECTIONS, type MenuSection, menuSections, onMac, registerCommandHandlers,
    registeredCommands, resolveMenu, shortcuts,
} from "~/utils/commands";
import {pressedKeys} from "~/utils/shortcuts";
import {useAppSettings} from "~/composables/app/useAppSettings";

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

/** The window's side of `shortcuts`: follows the user's choices, answers the keys macOS's menu bar doesn't, and lists commands for Settings. */
export function useShortcuts() {
    const {config} = useAppSettings()
    const {t, locale} = useI18n()
    const known = useKnownCommands()
    watch(() => config.value?.shortcuts, chosen => { chosenShortcuts.value = chosen ?? {} }, {immediate: true})
    // After the page: what has the focus keeps its own keys, as it does before the menu.
    useEventListener(window, 'keydown', event => {
        if (event.defaultPrevented || event.repeat) return
        const mac = onMac(), keys = pressedKeys(event, mac)
        if (!keys) return
        const has = (id: string) => shortcuts.value.get(id)?.keys === keys
        const command = [...registeredCommands.values()].find(c => has(c.id) && !(mac && c.menu))
            ?? (mac ? undefined : Object.entries(handlers.value).find(([id]) => has(id))?.[1])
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

/**
 * macOS's menu bar, built from the commands currently registered via `useCommands`. Rebuilt (debounced) whenever the set
 * of registered commands changes, on focus and on route change. Elsewhere `WindowFrame` has the same menus.
 */
export function useAppWindowMenu() {
    const {t} = useNuxtApp().$i18n

    async function buildMenu() {
        const sections = menuSections(resolveMenu(handlers.value, registeredCommands.values(), shortcuts.value))
        const submenus: Submenu[] = []
        for (const [section, title] of Object.entries(MENU_SECTIONS) as [MenuSection, string][]) {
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
