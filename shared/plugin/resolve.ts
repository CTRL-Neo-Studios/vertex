import {parseRequirement, type PluginManifest, type Requirement} from './manifest'

/** Why a plugin, or one of its optional integrations, isn't running in a window. */
export type OffReason =
    | { kind: 'disabled' }
    | { kind: 'missing', requirement: string }
    | { kind: 'requirementOff', requirement: string, provider?: string }
    | { kind: 'requirementFailed', requirement: string, provider?: string }
    | { kind: 'incompatible', requirement: string, provider: string, provided: string }
    | { kind: 'duplicate', service: string, providers: string[] }
    | { kind: 'cycle', cycle: string[], services?: string[] }

/** `id` is the requested key. `provider` is the installed plugin that owns it in this window. */
export interface Dependency extends Requirement {
    provider: string
}

export interface Resolution {
    order: string[]
    off: Map<string, OffReason>
    issues: Map<string, OffReason[]>
    dependencies: Map<string, Dependency[]>
}

/** Whether the user has the plugin on: their choice, else the manifest's default (on). */
export const pluginEnabled = (manifest: PluginManifest, enabled: Readonly<Record<string, boolean>>): boolean =>
    enabled[manifest.id] ?? manifest.enabledByDefault ?? true

/** The key and its owner both belong in a service diagnostic. For a plugin prerequisite they're the same. */
export function unavailable({id, provider}: Dependency, kind: 'requirementOff' | 'requirementFailed'): OffReason {
    return id === provider ? {kind, requirement: id} : {kind, requirement: id, provider}
}

/** Resolve one window before fetching code. Installed keys include other windows; retained providers still own
 * their slot until restart, even after a switch-off or removal. A conflict never elects a writer by discovery order. */
export function resolvePlugins(
    candidates: readonly PluginManifest[],
    isOn: (manifest: PluginManifest) => boolean,
    installed: ReadonlySet<string>,
    retained: Iterable<PluginManifest> = [],
): Resolution {
    const off = new Map<string, OffReason>()
    const issues = new Map<string, OffReason[]>()
    const dependencies = new Map<string, Dependency[]>()
    const byId = new Map(candidates.map(m => [m.id, m]))
    const disabled = new Set<string>()
    const claims = new Map<string, string[]>()
    function claim({id, provides}: PluginManifest) {
        if (!provides) return
        const name = provides.slice(0, provides.indexOf('@'))
        const providers = claims.get(name)
        if (providers) providers.push(id)
        else claims.set(name, [id])
    }
    for (const m of candidates) {
        if (isOn(m)) claim(m)
        else {
            off.set(m.id, {kind: 'disabled'})
            if (m.provides) disabled.add(m.provides)
        }
    }
    for (const m of retained) if (!byId.has(m.id) || off.has(m.id)) claim(m)
    for (const [service, providers] of claims) {
        if (providers.length < 2) continue
        const reason: OffReason = {kind: 'duplicate', service, providers: providers.sort()}
        for (const id of providers) if (byId.has(id) && !off.has(id)) off.set(id, reason)
    }

    for (const m of candidates) {
        if (off.has(m.id)) continue
        const edges: Dependency[] = []
        dependencies.set(m.id, edges)
        for (const entry of m.requires ?? []) {
            const {id, optional} = parseRequirement(entry)
            const at = id.indexOf('@')
            const name = at < 0 ? id : id.slice(0, at)
            const providers = at < 0 ? undefined : claims.get(name)
            const provider = at < 0 ? id : providers?.[0]
            const source = provider ? byId.get(provider) : undefined
            let reason: OffReason
            if (providers && providers.length > 1) {
                reason = {kind: 'duplicate', service: name, providers}
            } else if (!source || off.get(source.id)?.kind === 'disabled') {
                reason = {kind: installed.has(id) || disabled.has(id) ? 'requirementOff' : 'missing', requirement: id}
            } else if (at >= 0 && source.provides !== id) {
                reason = {kind: 'incompatible', requirement: id, provider: source.id, provided: source.provides!}
            } else {
                edges.push({id, optional, provider: source.id})
                continue
            }
            if (!optional) {
                off.set(m.id, reason)
                break
            }
            if (reason.kind === 'duplicate' || reason.kind === 'incompatible') {
                const warnings = issues.get(m.id) ?? []
                warnings.push(reason)
                issues.set(m.id, warnings)
            }
        }
    }

    // Optional edges are subscriptions, never startup constraints. Only required edges can block or form cycles.
    const order: string[] = []
    const done = new Set<string>()
    const stack = new Map<string, number>()
    const path: Dependency[] = []
    function visit(id: string) {
        if (done.has(id) || off.has(id)) return
        const start = stack.get(id)
        if (start !== undefined) {
            const cycle = [...stack.keys()].slice(start)
            const services = path.slice(start).filter(d => d.id !== d.provider).map(d => d.id)
            const reason: OffReason = services.length ? {kind: 'cycle', cycle, services} : {kind: 'cycle', cycle}
            for (const member of cycle) off.set(member, reason)
            return
        }
        stack.set(id, path.length)
        for (const edge of dependencies.get(id)!) {
            if (edge.optional) continue
            path.push(edge)
            visit(edge.provider)
            path.pop()
            if (off.has(edge.provider)) {
                if (!off.has(id)) off.set(id, unavailable(edge, 'requirementOff'))
                break
            }
        }
        stack.delete(id)
        done.add(id)
        if (!off.has(id)) order.push(id)
    }
    for (const m of candidates) visit(m.id)
    return {order, off, issues, dependencies}
}
