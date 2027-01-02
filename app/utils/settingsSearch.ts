import type {RouteLocationRaw} from 'vue-router'
import type {SettingsIndexEntry} from '../../modules/lib/settingsIndex'
import {bestMatches} from '#shared/utils/nameMatch'
import {activeSettingsPages, pluginSettingsRoute, PLUGIN_ICON, type NavPage, type NavPlugin} from '~/utils/settingsNav'

/** A Settings search result: a page, a section or a row, with its texts in the UI's language and in English. */
export interface SettingsSearchItem {
    id: string
    label: string
    suffix?: string
    /** Individual aliases keep an exact translated label as strong a match as a visible one. */
    also: string[]
    icon?: string
    to: RouteLocationRaw
}

export interface SettingsSearchGroup {
    id: string
    label: string
    /** The page's, as in the nav. */
    icon?: string
    items: SettingsSearchItem[]
}

/** The kernel's pages' icons, by path below the Settings route. */
const PAGE_ICONS: Record<string, string> = {
    '': 'i-lucide-info', general: 'i-lucide-settings', theme: 'i-lucide-palette', view: 'i-lucide-layout-grid',
    plugins: PLUGIN_ICON, trust: 'i-lucide-shield-check', shortcuts: 'i-lucide-keyboard',
}

/**
 * What `ctx.settings.search` finds in `groups`: labels that match, then what only its section, its description, its page or
 * the other language has. Each page for an empty query.
 */
export function findSettings(groups: readonly SettingsSearchGroup[], query: string, limit: number): (SettingsSearchItem & {page: string})[] {
    const items = groups.flatMap(group => group.items.map(item => ({...item, icon: item.icon ?? group.icon, page: group.label})))
    const text = query.trim().toLowerCase()
    // Only a page's own result is a plain path; the rest are places on one.
    if (!text) return items.filter(item => typeof item.to === 'string').slice(0, limit)
    const named = bestMatches(items, text, item => item.label, limit)
    // A sentence has almost any letters in order.
    const labels = named.loose ? [] : named.found
    const about = items.filter(item => !labels.includes(item) && [item.suffix, ...item.also].some(also => also?.toLowerCase().includes(text)))
    return [...labels, ...about].slice(0, limit)
}

/**
 * Everything Settings search finds (Settings Plan, U7), grouped by page: the generated index (Vertex's pages, and the
 * core plugins' pages while their plugin registers them), each registered page and sub-entry, the schema fields of
 * the plugins on in the scope being edited, and every plugin by name (its row on Plugins: `?q=`). A result opens its
 * page with `find` (its row's or section's text) and `in` (its section's), which the Settings layout scrolls to.
 * `t` and `alias` translate a key in the UI and alternate languages (plain text stays itself).
 */
export function settingsSearchGroups(index: readonly SettingsIndexEntry[], input: {
    t: (key: string) => string
    alias: (key: string) => string
    pages: readonly NavPage[]
    plugins: readonly NavPlugin[]
    base: string
}): SettingsSearchGroup[] {
    const {t, alias, plugins, base} = input
    const pages = activeSettingsPages(input.pages, plugins)
    const groups = new Map<string, SettingsSearchGroup>()
    const titles = new Map<string, string>()
    const byId = new Map(plugins.map(p => [p.entry.manifest.id, p.entry.manifest]))
    const icons = new Map(pages.flatMap(({def, owner}): [string, string][] => [
        [`${base}/${def.id}`, def.icon ?? byId.get(owner ?? '')?.icon ?? PLUGIN_ICON],
        ...(def.children ?? []).map((child): [string, string] => [`${base}/${def.id}/${child.path}`, child.icon]),
    ]))
    for (const [id, {icon}] of byId) icons.set(`${base}/plugins/${id}`, icon ?? PLUGIN_ICON)
    /** `title`: the page's, as a key: shown over its group and matched, so a plugin's name finds its settings. */
    const add = (page: string, title: string, item: { label: string, section?: string, description?: string, info?: string, field?: string, icon?: string, to?: RouteLocationRaw }) => {
        if (!titles.has(page)) titles.set(page, title)
        const group = groups.get(page) ?? groups.set(page, {id: page, label: t(title), icon: icons.get(page) ?? PAGE_ICONS[page.slice(base.length + 1)], items: []}).get(page)!
        const label = t(item.label)
        const section = item.section && t(item.section)
        const id = `${page}|${section ?? ''}|${label}|${item.field ?? ''}`
        if (group.items.some(i => i.id === id)) return
        const also = [item.label, item.section, item.description, item.info, titles.get(page)].filter((key): key is string => !!key).map(alias)
        if (item.description && section) also.push(t(item.description))
        if (item.info) also.push(t(item.info))
        also.push(group.label)
        group.items.push({
            id,
            label,
            suffix: section || (item.description && t(item.description)),
            also,
            icon: item.icon,
            to: item.to ?? {path: page, query: {find: label, ...(section && {in: section}), ...(item.field && {field: item.field})}},
        })
    }

    const registered = new Set(pages.map(p => p.def.id))
    for (const entry of index) {
        // A plugin's page is there while its plugin registers it: one that's off isn't found by its settings.
        if (!entry.kernel && !registered.has(entry.page.slice(base.length + 1).split('/')[0]!)) continue
        add(entry.page, entry.title, entry.pageLink ? {...entry, to: entry.page} : entry)
    }
    for (const {def} of pages) {
        const page = `${base}/${def.id}`
        add(page, def.label, {label: def.label, icon: icons.get(page), to: page})
        for (const child of def.children ?? []) add(`${page}/${child.path}`, child.label, {label: child.label, icon: child.icon, to: `${page}/${child.path}`})
    }
    for (const {entry: {manifest}, on} of plugins) {
        const fields = manifest.config?.schema ?? []
        const page = on && fields.length ? pluginSettingsRoute(manifest.id, pages, manifest, base) : undefined
        if (!page) continue
        for (const field of fields) {
            add(page, titles.get(page) ?? manifest.name, {label: field.label, section: 'app.settings.plugins.settings', description: field.description, info: field.info, field: field.key})
        }
    }
    for (const {entry: {manifest}} of plugins) {
        add(`${base}/plugins`, 'app.settings.plugins.title', {
            label: manifest.name,
            description: manifest.description,
            icon: manifest.icon ?? PLUGIN_ICON,
            to: {path: `${base}/plugins`, query: {q: manifest.name}},
        })
    }
    return [...groups.values()]
}
