import {describe, expect, it} from 'vitest'
import type {PluginManifest} from '#shared/plugin/manifest'
import type {SettingsPageDef} from '#shared/plugin/api'
import {findSettings, settingsSearchGroups} from './settingsSearch'

const manifest = (id: string, extra: Partial<PluginManifest> = {}): PluginManifest => ({id, name: id.toUpperCase(), version: '1', apiVersion: 1, ...extra})
const schema = {config: {schema: [{key: 'x', type: 'switch' as const, label: 'x.label', default: true}]}}
const entry = (page: string, label: string, kernel: boolean) => ({page, title: `${page}.title`, label, kernel})

describe('settingsSearchGroups', () => {
    const search = (on: boolean, registered: boolean) => settingsSearchGroups(
        [entry('/settings/theme', 'theme.font', true), entry('/settings/chat', 'chat.mode', false)],
        {
            t: key => `«${key}»`,
            alias: key => key,
            pages: registered ? [{def: {id: 'chat', label: 'chat.nav'} as SettingsPageDef, owner: 'chat'}] : [],
            plugins: [{entry: {manifest: manifest('chat', schema), source: 'core'}, on}],
            base: '/settings',
        },
    )
    const labels = (groups: ReturnType<typeof search>) => groups.flatMap(g => g.items.map(i => `${g.id} ${i.label}`))

    it("lists a plugin's page and fields while it's on, and its row on Plugins always", () => {
        expect(labels(search(true, true))).toEqual([
            '/settings/theme «theme.font»',
            '/settings/chat «chat.mode»',
            '/settings/chat «chat.nav»',
            '/settings/chat «x.label»',
            '/settings/plugins «CHAT»',
        ])
        expect(labels(search(false, false))).toEqual(['/settings/theme «theme.font»', '/settings/plugins «CHAT»'])
        expect(labels(search(false, true))).toEqual(['/settings/theme «theme.font»', '/settings/plugins «CHAT»'])
    })

    it('opens a row at its text in its section, and matches it by its page too', () => {
        const field = search(true, true).find(g => g.id === '/settings/chat')!.items.find(i => i.label === '«x.label»')!
        expect(field.to).toEqual({path: '/settings/chat', query: {find: '«x.label»', in: '«app.settings.plugins.settings»', field: 'x'}})
        expect(field.also).toContain('/settings/chat.title')
    })

    it('finds a label first, then what only its page or the other language says, and every page without a query', () => {
        const groups = search(true, true)
        const found = (query: string) => findSettings(groups, query, 10).map(item => item.label)
        expect(found('chat.mode')).toEqual(['«chat.mode»'])
        // Its own label, then the row on Plugins and the page's other rows, which only the page's title matches.
        expect(found('chat')[0]).toBe('«CHAT»')
        expect(found('theme.title')).toEqual(['«theme.font»'])
        expect(found('zzz')).toEqual([])
        expect(findSettings(groups, ' ', 10)).toEqual([expect.objectContaining({label: '«chat.nav»', page: '«/settings/chat.title»', to: '/settings/chat'})])
        expect(findSettings(groups, 'chat', 1)).toHaveLength(1)
        // Each with its page's icon.
        expect([...findSettings(groups, 'theme.font', 10), ...findSettings(groups, 'chat.mode', 10)].map(item => item.icon)).toEqual(['i-lucide-palette', 'i-lucide-puzzle'])
    })

    it('keeps same-label fields separate and searchable by name or description in either language', () => {
        const dual = manifest('board', {config: {schema: ['x', 'y'].map(key => ({
            key, type: 'switch', label: 'snap', description: `${key}.description`, default: false,
        }))}})
        const en = (key: string) => key === 'snap' ? 'Snap to grid' : `English ${key}`
        const zh = (key: string) => key === 'snap' ? '对齐网格' : `中文 ${key}`
        for (const [t, alias] of [[en, zh], [zh, en]] as const) {
            const [group] = settingsSearchGroups([], {t, alias, pages: [], plugins: [{entry: {manifest: dual, source: 'core'}, on: true}], base: '/settings'})
            expect(group!.items.map(item => item.to)).toEqual(['x', 'y'].map(field => ({
                path: '/settings/plugins/board', query: {field, find: t('snap'), in: t('app.settings.plugins.settings')},
            })))
            expect(group!.items[1]!.also).toEqual(expect.arrayContaining([alias('snap'), alias('y.description'), t('y.description')]))
        }
    })
})
