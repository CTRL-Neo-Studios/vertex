// Count live subscriptions, not just the last source (Furball's map replaces a duplicate id).
export const feeds = new Set()
export const bindings = {added: 0, removed: 0}
function furball(ctx) {
    return {...ctx, provide: (api, options) => ctx.provide({...api, source(source) {
        const remove = api.source(source)
        feeds.add(source)
        bindings.added++
        return () => {
            remove()
            feeds.delete(source)
            bindings.removed++
        }
    }}, options)}
}

export function observe(entries, tasks) {
    return entries.map(entry => {
        const id = entry.manifest.id
        const instrument = id === 'furball' ? furball : id === 'tasks' ? tasks : undefined
        if (!instrument) return entry
        return {...entry, async load(signal) {
            const module = await entry.load(signal)
            const plugin = module.default
            return {...module, default: {...plugin, setup: ctx => plugin.setup(instrument(ctx))}}
        }}
    })
}
