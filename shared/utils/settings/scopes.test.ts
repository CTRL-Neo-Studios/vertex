import {describe, expect, it} from 'vitest'
import type {PluginManifest} from '#shared/plugin/manifest'
import {defaultAppSettings} from '#shared/utils/defaults/apps'
import {withAt} from './paths'
import {effectiveSettings, isOverridden, overridableAs, settingsAllowlist, workspaceComposition, workspaceSwitches, WORKSPACE_OVERRIDABLE} from './scopes'

const global = withAt(defaultAppSettings({deviceId: 'd'}), 'advancedThemeConfig.customCss', 'body { color: red }')
const kernel = WORKSPACE_OVERRIDABLE

describe('effectiveSettings', () => {
    it('lays allowlisted overrides over the global settings and ignores the rest', () => {
        const local = {
            themeConfig: {primaryColor: 'rose'},
            viewConfig: {editorPanel: {slashMenu: false}},
            language: 'zh-CN',
            updateChannel: 'evil',
            trustConfig: {fileTrust: 'path' as const},
        }
        const s = effectiveSettings(global, local, false, kernel)
        expect(s.themeConfig).toEqual({...global.themeConfig, primaryColor: 'rose'})
        expect(s.viewConfig.editorPanel).toEqual({...global.viewConfig.editorPanel, slashMenu: false})
        expect([s.language, s.updateChannel, s.trustConfig.fileTrust, s.deviceId]).toEqual(['system', 'stable', 'content', 'd'])
    })

    it('overrides left navigation without rearranging saved views and rejects invalid grid sizes', () => {
        const panels = {style: 'strip' as const, left: ['chats', 'plugin:missing', 'split', 'files'], hidden: ['search']}
        const saved = defaultAppSettings({viewConfig: {panels}})
        const grid = (columns: number) => effectiveSettings(saved, {viewConfig: {panels: {style: 'buttons', columns}}}, false, kernel).viewConfig.panels
        expect(grid(6)).toMatchObject({...panels, style: 'buttons', navigation: 'grid', columns: 6})
        for (const invalid of [0, 2.5, 7, '4' as never]) expect(grid(invalid).columns).toBe(3)
        const list = effectiveSettings(saved, {viewConfig: {panels: {navigation: 'list'}}}, false, kernel)
        expect(list.viewConfig.panels).toMatchObject({...panels, navigation: 'list'})
        expect(saved.viewConfig.panels).toMatchObject({...panels, navigation: 'grid'})
    })

    it('applies custom CSS only in a trusted workspace', () => {
        const local = {advancedThemeConfig: {customCss: '* { display: none }'}}
        expect(effectiveSettings(global, local, false, kernel).advancedThemeConfig.customCss).toBe('body { color: red }')
        expect(effectiveSettings(global, local, true, kernel).advancedThemeConfig.customCss).toBe('* { display: none }')
    })

    it('ignores workspace packages and only allows restricted styles with trust', () => {
        const rules = [{name: 'Title', css: '[data-part="tab-title"]{font-weight:600}'}]
        const local = {advancedThemeConfig: {themePackages: ['fake'], portableStyles: rules}}
        for (const trusted of [false, true]) {
            const settings = effectiveSettings(global, local, trusted, kernel)
            expect(settings.advancedThemeConfig.themePackages).toBeUndefined()
            expect(settings.advancedThemeConfig.portableStyles).toEqual(trusted ? rules : undefined)
        }
    })

    it('drops values that would break out of the CSS they end up in', () => {
        const s = effectiveSettings(global, {themeConfig: {primaryColor: 'red; } * { x: y', roundedRadius: '0; } *{' as never}}, false, kernel)
        expect([s.themeConfig.primaryColor, s.themeConfig.roundedRadius]).toEqual(['indigo', 0.25])
    })
})

describe('plugins in a workspace', () => {
    const graph: PluginManifest = {
        id: 'graph', name: 'Graph', version: '1', apiVersion: 1,
        config: {overridable: {depth: 'workspace', 'colors.tags': 'trustedWorkspace'}},
    }
    const allowlist = settingsAllowlist([graph])
    const withPlugins = defaultAppSettings({...global, plugins: {enabled: {git: false, ai: true}, config: {graph: {depth: 1, physics: 'slow', colors: {tags: 'red'}}}}})

    it('may turn any plugin off, but on only when trusted', () => {
        const local = {plugins: {enabled: {ai: false, git: true}}}
        expect(effectiveSettings(withPlugins, local, false, allowlist).plugins.enabled).toEqual({git: false, ai: false})
        expect(effectiveSettings(withPlugins, local, true, allowlist).plugins.enabled).toEqual({git: true, ai: false})
    })

    it('layers composition above ordinary switches without erasing an untrusted workspace’s off', () => {
        const base = {enabled: {ai: false, git: true}}
        const composition = {enabled: {ai: true, git: false, absent: true}, hidden: ['files']}
        const local = {plugins: {...base, composition}}
        expect(workspaceSwitches(local)).toEqual(composition.enabled)
        expect(effectiveSettings(withPlugins, local, false, allowlist).plugins.enabled).toEqual({ai: false, git: false})
        expect(effectiveSettings(withPlugins, local, true, allowlist).plugins.enabled).toEqual(composition.enabled)
        expect(local.plugins.enabled).toEqual({ai: false, git: true})
        expect(effectiveSettings(withPlugins, {plugins: base}, true, allowlist).plugins.enabled).toEqual(base.enabled)
        expect(defaultAppSettings(local).plugins.composition).toBeUndefined()
    })

    it('keeps only boolean plugin choices and distinct panel ids from a workspace composition', () => {
        const local = {plugins: {composition: {
            enabled: {'bad.key': true, ['x'.repeat(51)]: true, graph: 'true', 'my-plugin': false},
            hidden: ['files', 'split', 'files', 'my-plugin:view', 'separator', {}, null],
            sources: {graph: 'not a selection'},
        }}} as never
        expect(workspaceComposition(local)).toEqual({enabled: {'my-plugin': false}, hidden: ['files', 'my-plugin:view']})
        expect(effectiveSettings(global, local, true, kernel).plugins.enabled).toEqual({'my-plugin': false})
        expect(workspaceComposition({plugins: {composition: {enabled: [], hidden: 'files'}}} as never)).toEqual({enabled: {}, hidden: []})
        // `links` replaced two views: a composition hides it only if it hid both.
        const hidden = (ids: string[]) => workspaceComposition({plugins: {composition: {enabled: {}, hidden: ids}}}).hidden
        expect(hidden(['forelinks', 'files', 'backlinks'])).toEqual(['links', 'files'])
        expect(hidden(['backlinks', 'files'])).toEqual(['files'])
    })

    it('does not mistake an inherited property for a workspace plugin switch', () => {
        const path = 'plugins.enabled.constructor'
        expect(isOverridden({plugins: {enabled: {}}}, path)).toBe(false)
        expect(isOverridden(withAt({}, path, false), path)).toBe(true)
    })

    it('overrides only the config keys the manifest declares, the trusted-only ones in a trusted workspace', () => {
        const local = {plugins: {config: {graph: {depth: 5, physics: 'fast', colors: {tags: 'blue'}}}}} as never
        expect(effectiveSettings(withPlugins, local, false, allowlist).plugins.config).toEqual({graph: {depth: 5, physics: 'slow', colors: {tags: 'red'}}})
        expect(effectiveSettings(withPlugins, local, true, allowlist).plugins.config).toEqual({graph: {depth: 5, physics: 'slow', colors: {tags: 'blue'}}})
        expect(['plugins.config.graph.depth', 'plugins.config.graph.colors.tags', 'plugins.config.graph.physics', 'plugins.enabled.git']
            .map(p => overridableAs(p, allowlist))).toEqual(['workspace', 'trustedWorkspace', undefined, 'workspace'])
    })

    it('keeps the config and on/off of plugins it doesn\'t know through a save', () => {
        const saved = defaultAppSettings(JSON.parse(JSON.stringify(withPlugins)))
        expect(saved.plugins).toEqual({enabled: {git: false, ai: true}, config: {graph: {depth: 1, physics: 'slow', colors: {tags: 'red'}}}, sources: {}, checkUpdates: false})
    })
})

describe('overrides', () => {
    it('knows what a workspace may override, by entry or anything under it', () => {
        expect(['themeConfig', 'themeConfig.primaryColor', 'viewConfig.editorPanel.slashMenu'].map(p => overridableAs(p, kernel)))
            .toEqual(['workspace', 'workspace', 'workspace'])
        expect(overridableAs('advancedThemeConfig.customCss', kernel)).toBe('trustedWorkspace')
        expect(['advancedThemeConfig', 'language', 'trustConfig.fileTrust', 'themeConfigX', 'plugins.config.graph.depth'].map(p => overridableAs(p, kernel)))
            .toEqual([undefined, undefined, undefined, undefined, undefined])
    })

    it('a section counts as overridden only when something in it is', () => {
        const local = {themeConfig: {primaryColor: 'rose'}, viewConfig: {}}
        expect([isOverridden(local, 'themeConfig'), isOverridden(local, 'themeConfig.primaryColor'),
            isOverridden(local, 'themeConfig.neutralColor'), isOverridden(local, 'viewConfig')]).toEqual([true, true, false, false])
    })
})
