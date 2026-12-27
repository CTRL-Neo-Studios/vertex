// Count live subscriptions, not just the last source (Furball's map replaces a duplicate id).
export const feeds = new Set()
export const bindings = {added: 0, removed: 0}
export function observe(entries) {
    return entries.map(entry => entry.manifest.id !== 'furball' ? entry : {
        ...entry,
        async load() {
            const {default: plugin} = await entry.load()
            return {default: {setup(ctx) {
                return plugin.setup({...ctx, provide: api => ctx.provide({...api, source(source) {
                    const remove = api.source(source)
                    feeds.add(source)
                    bindings.added++
                    return () => {
                        remove()
                        feeds.delete(source)
                        bindings.removed++
                    }
                }})})
            }}}
        },
    })
}
