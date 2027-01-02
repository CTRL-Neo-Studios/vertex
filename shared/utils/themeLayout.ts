import {z} from 'zod'

// Closed, fixed-size productions: a theme never supplies markup, styles, events or recursive children.
const control = z.enum(['workspace', 'tabs', 'tabs-menu'])
const controls = z.tuple([control, control, control]).refine(items => new Set(items).size === 3, {
    message: 'Place workspace, tabs and tabs-menu exactly once',
})
const tools = z.strictObject({
    kind: z.literal('row'),
    items: z.union([
        z.tuple([z.literal('workspace'), z.literal('tabs-menu')]),
        z.tuple([z.literal('tabs-menu'), z.literal('workspace')]),
    ]),
})
const navigation = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('row'), items: controls}),
    z.strictObject({
        kind: z.literal('rail'),
        side: z.enum(['left', 'right']),
        width: z.int().min(160).max(280),
        content: z.strictObject({
            kind: z.literal('column'),
            items: z.union([controls, z.tuple([tools, z.literal('tabs')]), z.tuple([z.literal('tabs'), tools])]),
        }),
    }),
])
const part = z.union([
    z.enum(['icon', 'title', 'status', 'close']),
    z.strictObject({kind: z.literal('stack'), items: z.tuple([z.literal('title'), z.literal('parent')])}),
])

export const layoutSchema = z.strictObject({
    navigation,
    tab: z.strictObject({
        kind: z.literal('row'),
        items: z.tuple([part, part, part, part]).refine(items =>
            new Set(items.map(item => typeof item === 'string' ? item : 'title')).size === 4,
        {message: 'Place icon, title, status and close exactly once; a stack replaces title'}),
    }),
}).refine(layout => layout.navigation.kind === 'rail' || layout.tab.items.every(item => typeof item === 'string'), {
    path: ['tab', 'items'], message: 'A two-line title needs a rail',
})

export type ThemeLayout = z.infer<typeof layoutSchema>

export const stockLayout: ThemeLayout = {
    navigation: {kind: 'row', items: ['workspace', 'tabs', 'tabs-menu']},
    tab: {kind: 'row', items: ['icon', 'title', 'status', 'close']},
}

export const railLayout: ThemeLayout = {
    navigation: {
        kind: 'rail', side: 'left', width: 208,
        content: {kind: 'column', items: [{kind: 'row', items: ['workspace', 'tabs-menu']}, 'tabs']},
    },
    tab: {kind: 'row', items: ['status', 'icon', {kind: 'stack', items: ['title', 'parent']}, 'close']},
}
