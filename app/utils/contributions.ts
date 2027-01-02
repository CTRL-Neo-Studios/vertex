import type {FileMenuItemDef, FileTypeDef, HomeActionDef, LinkExtractorDef, PluginWindowDef, SettingsPageDef} from '#shared/plugin/api'
import {createRegistry} from '~/utils/registry'

export const fileTypes = createRegistry<FileTypeDef>('file type', d => d.id)
export const fileMenuItems = createRegistry<FileMenuItemDef>('file menu item', d => d.id)
export const homeActions = createRegistry<HomeActionDef>('home action', d => d.id)
/** What each plugin's own windows draw, by `<plugin>:<id>`: found by the window's page (`pages/plugin-window`). */
export const pluginWindowDefs = createRegistry<PluginWindowDef & { plugin: string }>('plugin window', d => `${d.plugin}:${d.id}`)
export const linkExtractors = createRegistry<LinkExtractorDef>('link extractor', d => d.id)

const settingsPageRegistry = createRegistry<SettingsPageDef>('settings page', d => d.id)
/** The kernel's own settings pages (file routes, which win over a registered page's): their ids are refused. */
const KERNEL_SETTINGS_PAGES = ['general', 'theme', 'view', 'trust', 'plugins', 'shortcuts']
export const settingsPages = {
    ...settingsPageRegistry,
    register(def: SettingsPageDef) {
        if (KERNEL_SETTINGS_PAGES.includes(def.id)) throw new Error(`settings page "${def.id}" is the kernel's`)
        return settingsPageRegistry.register(def)
    },
}
