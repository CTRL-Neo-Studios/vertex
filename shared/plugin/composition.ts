import type {WorkspaceComposition} from '#shared/types/app/settings'
import {workspaceSwitches} from '#shared/utils/settings/scopes'
import {pluginWindows, type PluginManifest} from './manifest'
import {pluginEnabled, resolvePlugins} from './resolve'

/** The base already includes the workspace's ordinary, trust-filtered overrides. Never load a plugin to preview it. */
export function workspaceChoices(manifests: readonly PluginManifest[], base: Record<string, boolean>, trusted: boolean) {
    const candidates = manifests.filter(m => pluginWindows(m).includes('session'))
    const installed = new Set(manifests.flatMap(m => m.provides ? [m.id, m.provides] : [m.id]))
    const canEnable = (m: PluginManifest) => trusted || pluginEnabled(m, base)

    function resolve(composition: WorkspaceComposition) {
        const switches = {...base, ...workspaceSwitches({plugins: {composition}}, trusted)}
        const on = (m: PluginManifest) => pluginEnabled(m, switches)
        const {off, issues} = resolvePlugins(candidates, on, installed)
        const missing = Object.keys(composition.enabled).filter(id => composition.enabled[id] && !candidates.some(m => m.id === id))
        return {on, off, issues, missing}
    }

    /** Minimal applies to the installed set, not future plugins or other windows. */
    function minimal(): WorkspaceComposition {
        const enabled = Object.fromEntries(candidates.map(m => [m.id, (m.id === 'files' || m.id === 'palette') && canEnable(m)]))
        return {enabled, hidden: []}
    }

    function select(draft: WorkspaceComposition, plugin: PluginManifest, on: boolean): WorkspaceComposition {
        if (on && !canEnable(plugin)) return draft
        const enabled = {...draft.enabled}
        function set(m: PluginManifest, value: boolean) {
            if (value === pluginEnabled(m, base)) Reflect.deleteProperty(enabled, m.id)
            else enabled[m.id] = value
        }
        // One provider per service name, including other majors. Don't silently turn on its prerequisites.
        if (on && plugin.provides) {
            const name = plugin.provides.split('@')[0]
            for (const other of candidates) if (other !== plugin && other.provides?.split('@')[0] === name) set(other, false)
        }
        set(plugin, on)
        return {...draft, enabled}
    }
    return {candidates, canEnable, resolve, minimal, select}
}
