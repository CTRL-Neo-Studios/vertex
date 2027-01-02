import {layoutSchema, type ThemeLayout} from '#shared/utils/themeLayout'

type Control = 'workspace' | 'tabs' | 'tabs-menu'
type Part = 'icon' | 'title' | 'status' | 'close'

export interface DesignLayout {
    position: 'row' | 'left' | 'right'
    width: number
    tools: 'separate' | 'above' | 'below'
    controls: Control[]
    parts: Part[]
    parent: boolean
}

// Keep the full reading order, even when the two buttons share one row.
export function layoutControls({navigation, tab}: ThemeLayout): DesignLayout {
    const rail = navigation.kind === 'rail'
    const items = rail ? navigation.content.items : navigation.items
    return {
        position: rail ? navigation.side : 'row',
        width: rail ? navigation.width : 208,
        tools: items.length === 3 ? 'separate' : items[0] === 'tabs' ? 'below' : 'above',
        controls: items.flatMap(item => typeof item === 'string' ? item : item.items),
        parts: tab.items.map(item => typeof item === 'string' ? item : 'title'),
        parent: tab.items.some(item => typeof item !== 'string'),
    }
}

export function designLayout({position, width, tools, controls, parts, parent}: DesignLayout): ThemeLayout {
    const buttons = {kind: 'row', items: controls.filter(item => item !== 'tabs')}
    const items = tools === 'separate' ? controls : tools === 'above' ? [buttons, 'tabs'] : ['tabs', buttons]
    return layoutSchema.parse({
        navigation: position === 'row' ? {kind: 'row', items: controls}
            : {kind: 'rail', side: position, width, content: {kind: 'column', items}},
        tab: {kind: 'row', items: parts.map(part => parent && position !== 'row' && part === 'title'
            ? {kind: 'stack', items: ['title', 'parent']} : part)},
    })
}
