import type {AppSettings, WorkspaceComposition} from "#shared/types/app/settings";
import type {DeepPartial} from "#shared/types/types";
import {PLUGIN_ID, type OverrideLevel, type PluginManifest} from "#shared/plugin/manifest";
import {hiddenViewIds, isPanelViewId} from "#shared/utils/panelLayout";
import {defaultAppSettings} from "#shared/utils/defaults/apps";
import {getAt, isPlainObject, withAt} from "#shared/utils/settings/paths";

/**
 * Global and workspace settings (VS Code's User and Workspace). There's one `AppSettings` type: a workspace's
 * `.vertex/settings.json` is a `DeepPartial<AppSettings>` holding only what it changes, and the allowlist says which
 * settings it may change: the kernel's (`WORKSPACE_OVERRIDABLE`) and each plugin's (its manifest's
 * `config.overridable`). Everything else (trust, updates, sessions, language, workflow limits) stays global.
 */

/** Every dotted path into `T`, objects included: `themeConfig`, `themeConfig.primaryColor`. */
export type SettingPath<T> = {
    [K in keyof T & string]-?: NonNullable<T[K]> extends readonly unknown[]
        ? K
        : NonNullable<T[K]> extends object ? K | `${K}.${SettingPath<NonNullable<T[K]>>}` : K
}[keyof T & string]

/** The type at a path; `unknown` for one the type doesn't know (a plugin's config without `PluginConfigs`). */
export type SettingAt<T, P extends string> = P extends `${infer K}.${infer Rest}`
    ? K extends keyof T ? SettingAt<NonNullable<T[K]>, Rest> : unknown
    : P extends keyof T ? T[P] : unknown

/** A plugin's config paths are typed through `PluginConfigs`; a plugin that doesn't declare its config still has them. */
export type AppSettingPath = SettingPath<AppSettings> | `plugins.config.${string}`

/** Path → who may override it; an entry covers everything under it. */
export type Allowlist = Readonly<Record<string, OverrideLevel>>

/**
 * What a workspace may override of the kernel's settings. `trustedWorkspace` only applies when the workspace's folder
 * is trusted (Settings → Workflows): custom CSS can restyle or hide anything, the trust prompt included, and load remote
 * URLs. Making another setting overridable is one line here.
 */
export const WORKSPACE_OVERRIDABLE = {
    themeConfig: 'workspace',
    viewConfig: 'workspace',
    'advancedThemeConfig.customCss': 'trustedWorkspace',
    'advancedThemeConfig.preset': 'trustedWorkspace',
    'advancedThemeConfig.night': 'trustedWorkspace',
    'advancedThemeConfig.own': 'trustedWorkspace',
    'advancedThemeConfig.inherit': 'trustedWorkspace',
    'advancedThemeConfig.policy': 'trustedWorkspace',
    'advancedThemeConfig.stylesOff': 'trustedWorkspace',
    'advancedThemeConfig.snippets': 'trustedWorkspace',
    'advancedThemeConfig.portableStyles': 'trustedWorkspace',
    'advancedThemeConfig.previous': 'trustedWorkspace',
    'advancedThemeConfig.designs': 'trustedWorkspace',
    fileConfig: 'workspace',
    // Value-aware (`applicableOverrides`): any workspace may turn a plugin off; only a trusted one may turn one on, as
    // that runs its code with the vault.
    'plugins.enabled': 'workspace',
    'plugins.composition': 'workspace',
    // Where the community plugins a workspace uses come from, so another device can install them (Settings → Plugins
    // writes them; Rust's folder watches read the user's own).
    'plugins.sources': 'workspace',
} as const satisfies Partial<Record<AppSettingPath, OverrideLevel>>

/** The kernel's allowlist with each plugin's `config.overridable`, under `plugins.config.<id>`. */
export function settingsAllowlist(manifests: readonly PluginManifest[]): Allowlist {
    const out: Record<string, OverrideLevel> = {...WORKSPACE_OVERRIDABLE}
    for (const manifest of manifests) {
        for (const [path, level] of Object.entries(manifest.config?.overridable ?? {})) out[`plugins.config.${manifest.id}.${path}`] = level
    }
    return out
}

/** How `path` may be overridden, from the entry covering it; `undefined` = global only. */
export function overridableAs(path: string, allowlist: Allowlist): OverrideLevel | undefined {
    const entry = Object.keys(allowlist).find(k => path === k || path.startsWith(`${k}.`))
    return entry ? allowlist[entry] : undefined
}

function merge(base: unknown, over: unknown): unknown {
    if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over
    const out: Record<string, unknown> = {...base}
    for (const [key, value] of Object.entries(over)) out[key] = merge(base[key], value)
    return out
}

/** Whether the workspace overrides `path` (or, for a section, anything in it). */
export function isOverridden(local: DeepPartial<AppSettings>, path: string): boolean {
    const value = getAt(local, path)
    return value !== undefined && !(isPlainObject(value) && Object.keys(value).length === 0)
}

function addSwitches(out: Record<string, boolean>, switches: unknown, trusted: boolean) {
    if (!isPlainObject(switches)) return
    for (const [id, on] of Object.entries(switches)) {
        if ((on === false || (trusted && on === true)) && id.length <= 50 && PLUGIN_ID.test(id)) out[id] = on
    }
}

/** Read only selections, never extra metadata from a workspace file. */
export function workspaceComposition(local: DeepPartial<AppSettings>): WorkspaceComposition {
    const raw = local.plugins?.composition
    const enabled = {}
    addSwitches(enabled, raw?.enabled, true)
    return {enabled, hidden: Array.isArray(raw?.hidden) ? [...new Set(hiddenViewIds(raw.hidden).filter(isPanelViewId))] : []}
}

/** Settings and missing-plugin recovery show requested switches, including ones awaiting trust. */
export function workspaceSwitches(local: DeepPartial<AppSettings>, trusted = true): Record<string, boolean> {
    const enabled = {}
    // Filter each layer first: an untrusted request to turn on must not cancel a workspace's off.
    addSwitches(enabled, local.plugins?.enabled, trusted)
    addSwitches(enabled, local.plugins?.composition?.enabled, trusted)
    return enabled
}

/** The overrides that apply: allowlisted, the trusted-only ones only in a trusted workspace, and plugins turned on only there. */
export function applicableOverrides(local: DeepPartial<AppSettings>, trusted: boolean, allowlist: Allowlist): DeepPartial<AppSettings> {
    let out: DeepPartial<AppSettings> = {}
    for (const [path, level] of Object.entries(allowlist)) {
        if (path === 'plugins.composition' || (level === 'trustedWorkspace' && !trusted)) continue
        if (path === 'plugins.enabled') {
            const enabled = workspaceSwitches(local, trusted)
            if (Object.keys(enabled).length) out = withAt(out, path, enabled)
            continue
        }
        const value = getAt(local, path)
        if (value !== undefined) out = withAt(out, path, value)
    }
    return out
}

/** A window's settings: the global ones with its workspace's applicable overrides on top, sanitized as one. */
export function effectiveSettings(global: AppSettings, local: DeepPartial<AppSettings>, trusted: boolean, allowlist: Allowlist): AppSettings {
    return defaultAppSettings(merge(global, applicableOverrides(local, trusted, allowlist)) as DeepPartial<AppSettings>)
}
