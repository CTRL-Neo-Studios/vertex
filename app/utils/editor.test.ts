import {computed} from 'vue'
import {expect, it} from 'vitest'
import {editorRegistrations, markdownSyntax} from './editor'

it('keeps shared Markdown syntax in parser order until the last registration leaves', () => {
    const dice = {defineNodes: ['Dice']}
    const table = {defineNodes: ['Table']}
    const extensions = computed(() => [...markdownSyntax.items])
    const first = editorRegistrations.markdownSyntax(dice)
    const removeTable = editorRegistrations.markdownSyntax(table)
    const second = editorRegistrations.markdownSyntax(dice)
    expect(extensions.value).toEqual([dice, table])
    first()
    first()
    expect(extensions.value).toEqual([dice, table])
    second()
    expect(extensions.value).toEqual([table])
    const restore = editorRegistrations.markdownSyntax(dice)
    second()
    expect(extensions.value).toEqual([table, dice])
    restore()
    removeTable()
})
