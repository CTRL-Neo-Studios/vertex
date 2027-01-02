import {describe, expect, it} from 'vitest'
import {layoutSchema, railLayout, stockLayout} from './themeLayout'

const rail = (items: unknown[], width = 160) => ({
    kind: 'rail', side: 'right', width, content: {kind: 'column', items},
})
const tools = {kind: 'row', items: ['tabs-menu', 'workspace']}
const stack = {kind: 'stack', items: ['title', 'parent']}

describe('theme layouts', () => {
    it('round-trips the shipped layouts, custom control orders and both rail bounds', () => {
        const tab = {kind: 'row', items: ['close', stack, 'icon', 'status']}
        for (const value of [stockLayout, railLayout, {navigation: rail(['tabs', tools]), tab},
            {navigation: rail(['tabs-menu', 'tabs', 'workspace'], 280), tab}]) {
            expect(layoutSchema.parse(value)).toEqual(value)
        }
    })

    it.each([
        {kind: 'row', items: ['workspace', 'tabs']},
        {kind: 'row', items: ['tabs', 'tabs-menu', 'tabs']},
        {kind: 'row', items: ['workspace', 'tabs', 'grip']},
        {kind: 'row', items: ['workspace', 'tabs', 'tabs-menu'], style: {display: 'none'}},
        rail(['tabs', 'workspace', 'workspace']),
        rail([tools, 'workspace']),
        rail([{kind: 'row', items: ['workspace', 'tabs']}, 'tabs-menu']),
        rail([{kind: 'row', items: [tools]}, 'tabs']),
        rail([tools, 'tabs'], 159), rail([tools, 'tabs'], 281), rail([tools, 'tabs'], 200.5),
    ])('rejects missing, duplicated or unsafe navigation: %j', navigation => {
        expect(layoutSchema.safeParse({...stockLayout, navigation}).success).toBe(false)
    })

    it.each([
        {items: ['title', 'icon', 'close']},
        {items: ['icon', 'status', stack, 'title']},
        {items: ['icon', 'status', 'parent', 'close']},
        {items: ['icon', 'status', {...stack, items: ['parent', 'title']}, 'close']},
        {items: ['icon', 'status', {...stack, html: '<button>'}, 'close']},
        {items: ['icon', 'title', 'status', 'close', 'close']},
    ])('rejects invalid tab parts: %j', ({items}) => {
        expect(layoutSchema.safeParse({...railLayout, tab: {kind: 'row', items}}).success).toBe(false)
    })

    it('keeps two-line titles out of the caption and reports the affected setting', () => {
        const result = layoutSchema.safeParse({...stockLayout, tab: railLayout.tab})
        expect(result.error?.issues[0]?.path).toEqual(['tab', 'items'])
    })
})
