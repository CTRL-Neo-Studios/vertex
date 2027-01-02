import {shallowReactive} from 'vue'
import type {ContributionPoints} from '#shared/plugin/api'

/** The host attaches the domain's removal to the calling plugin and scope. */
export type AddContribution = <P extends keyof ContributionPoints>(point: P, def: ContributionPoints[P]) => () => void

/**
 * A reactive list of contributions by id (panel views, tab kinds, viewers…): what reads it re-renders when something is
 * added or removed. A second definition with an id already in it is an error; a removal only removes its own.
 */
export function createRegistry<T>(what: string, idOf: (def: T) => string) {
    const items = shallowReactive(new Map<string, T>())
    return {
        items: items as ReadonlyMap<string, T>,
        get: (id: string | undefined) => (id === undefined ? undefined : items.get(id)),
        register(def: T): () => void {
            const id = idOf(def)
            if (items.has(id)) throw new Error(`${what} "${id}" is already registered`)
            items.set(id, def)
            let active = true
            return () => {
                if (!active) return
                active = false
                items.delete(id)
            }
        },
    }
}

export type Registry<T> = ReturnType<typeof createRegistry<T>>

/** A reactive list of contributions without ids (editor extensions, Markdown syntax), in registration order. */
export function createList<T>() {
    // A shared parser must run only once, but remain installed until its last owner leaves.
    const items = shallowReactive(new Set<T>())
    const counts = new Map<T, number>()
    return {
        items: items as ReadonlySet<T>,
        register(def: T): () => void {
            const previous = counts.get(def) ?? 0
            counts.set(def, previous + 1)
            if (!previous) items.add(def)
            let active = true
            return () => {
                if (!active) return
                active = false
                const count = counts.get(def)!
                if (count === 1) {
                    counts.delete(def)
                    items.delete(def)
                } else counts.set(def, count - 1)
            }
        },
    }
}
