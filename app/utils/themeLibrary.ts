import {newerThemeVersion, parseThemePackage, type ThemePackage} from '#shared/utils/themePackage'
import {themeParts} from '#shared/utils/defaults/themes'

/** The host records the requested source, never a location claimed inside the document. */
export type ThemeRelease = {source: string | null, theme: ThemePackage}
export type InstalledTheme = ThemeRelease & {previous?: ThemeRelease, index: number}
export type LibraryAction = 'install' | 'update' | 'rollback' | 'remove'
export type ThemeReview = {action: LibraryAction, release: ThemeRelease, current?: InstalledTheme}

function readRelease(raw: {source: unknown, theme: unknown}): ThemeRelease {
    if (raw.source !== null && (typeof raw.source !== 'string' || raw.source.length > 2048 || !/^https?:\/\//.test(raw.source))) {
        throw new Error('Invalid theme source')
    }
    return {source: raw.source, theme: parseThemePackage(JSON.stringify(raw.theme))}
}

// Validate again on reading local settings. Keep invalid or newer records untouched on unrelated saves.
export function installedThemes(records: readonly string[]): InstalledTheme[] {
    const library: InstalledTheme[] = []
    for (const [index, record] of records.entries()) {
        try {
            const raw = JSON.parse(record)
            const release = readRelease(raw)
            if (library.some(item => item.theme.id === release.theme.id)) continue
            const item: InstalledTheme = {...release, index}
            library.push(item)
            if (raw.previous) {
                const previous = readRelease(raw.previous)
                if (previous.theme.id === release.theme.id) item.previous = previous
            }
        } catch { /* A bad backup must not hide a good original or prevent local fallback. */ }
    }
    return library
}

export function reviewTheme(library: InstalledTheme[], release: ThemeRelease, expectedId?: string): ThemeReview | 'current' | 'older' | 'mismatch' | 'reused' {
    const {theme, source} = release
    if (expectedId && theme.id !== expectedId) return 'mismatch'
    const current = library.find(item => item.theme.id === theme.id)
    if (!current) return {action: 'install', release}
    if (newerThemeVersion(current.theme.version, theme.version)) return 'older'
    if (current.theme.version === theme.version) {
        if (JSON.stringify(current.theme) !== JSON.stringify(theme)) return 'reused'
        if (current.source === source) return 'current'
    }
    return {action: 'update', release, current}
}

export function sourceChanged({current, release, action}: ThemeReview) {
    return !!current && action !== 'remove' && (current.source !== release.source || !release.source || current.theme.author !== release.theme.author)
}

export function changedParts(from: ThemePackage, to: ThemePackage) {
    return [
        ...[...themeParts, 'fields' as const, 'name' as const].filter(part => JSON.stringify(from.design[part]) !== JSON.stringify(to.design[part])),
        ...(['author', 'snippets', 'assets'] as const).filter(key => JSON.stringify(from[key]) !== JSON.stringify(to[key])),
    ]
}

/** The atomic appearance writer replaces only this library. Applying a design always makes a separate local copy. */
export function libraryAfter(records: readonly string[], review: ThemeReview, confirmed: boolean) {
    if (sourceChanged(review) && !confirmed) throw new Error('Confirm the new source first')
    const {action, current, release} = review
    const next = records.slice()
    if (action === 'remove') next.splice(current!.index, 1)
    else {
        const previous = action === 'update' && current ? {theme: current.theme, source: current.source} : undefined
        next[current?.index ?? next.length] = JSON.stringify({source: release.source, theme: release.theme, previous})
    }
    return next
}
