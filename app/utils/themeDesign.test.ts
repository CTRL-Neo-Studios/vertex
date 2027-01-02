import {describe, expect, it} from 'vitest'
import {railLayout, stockLayout} from '#shared/utils/themeLayout'
import {designLayout, layoutControls} from './themeDesign'

describe('visual layout editing', () => {
    it('round trips grouped controls and preserves a custom order when ungrouping or switching to the top', () => {
        const state = layoutControls(railLayout)
        expect(designLayout(state)).toEqual(railLayout)
        const custom = designLayout({...state, position: 'right', width: 280, tools: 'below',
            controls: ['tabs-menu', 'workspace', 'tabs'], parts: ['close', 'status', 'title', 'icon']})
        const changed = layoutControls(custom)
        expect(changed).toMatchObject({position: 'right', width: 280, tools: 'below', parent: true, controls: ['tabs', 'tabs-menu', 'workspace']})
        expect(designLayout(changed)).toEqual(custom)
        expect(designLayout({...changed, tools: 'separate'}).navigation).toMatchObject({content: {items: changed.controls}})
        expect(designLayout({...changed, position: 'row'})).toEqual({
            navigation: {kind: 'row', items: changed.controls}, tab: {kind: 'row', items: ['close', 'status', 'title', 'icon']},
        })
    })

    it('switches top tabs to a simple rail without forcing a toolbar or parent labels', () => {
        const state = layoutControls(stockLayout)
        const rail = designLayout({...state, position: 'left'})
        expect(rail).toMatchObject({navigation: {kind: 'rail', content: {items: ['workspace', 'tabs', 'tabs-menu']}}, tab: stockLayout.tab})
        expect(designLayout({...layoutControls(rail), position: 'row'})).toEqual(stockLayout)
    })
})
