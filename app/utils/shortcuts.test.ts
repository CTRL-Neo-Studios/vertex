import {describe, expect, it} from 'vitest'
import {MENU_LAYOUT} from './commands'
import {canonicalKeys, chooseKeys, keyCaps, keysLabel, keysText, pressedKeys, resolveShortcuts, typesNothing} from './shortcuts'

const event = (keyCode: number, key: string, held: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing', boolean>> = {}) =>
    ({keyCode, key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...held})

describe('one spelling', () => {
    it('reads what plugins and hand-edited settings write', () => {
        expect(canonicalKeys('shift+commandorcontrol+l', true)).toBe('CmdOrCtrl+Shift+L')
        expect(canonicalKeys('Cmd+Option+Up', true)).toBe('CmdOrCtrl+Alt+ArrowUp')
        expect(canonicalKeys('CmdOrCtrl+KeyG', false)).toBe('CmdOrCtrl+G')
        expect(canonicalKeys('CmdOrCtrl+\\', true)).toBe('CmdOrCtrl+\\')
        for (const bad of ['', 'CmdOrCtrl', 'CmdOrCtrl+', 'Hyper+L', 'CmdOrCtrl+Nope']) expect(canonicalKeys(bad, true)).toBeUndefined()
    })

    it('has one Ctrl off macOS, where ⌘ is the system\'s', () => {
        expect(canonicalKeys('Ctrl+K', false)).toBe('CmdOrCtrl+K')
        expect(canonicalKeys('Ctrl+K', true)).toBe('Ctrl+K')
        expect(canonicalKeys('Super+K', false)).toBeUndefined()
    })
})

describe('what was pressed', () => {
    it('follows the layout, not the place of the key, with Option and Shift held', () => {
        expect(pressedKeys(event(87, '∑', {metaKey: true, altKey: true}), true)).toBe('CmdOrCtrl+Alt+W')
        expect(pressedKeys(event(220, '|', {metaKey: true, shiftKey: true}), true)).toBe('CmdOrCtrl+Shift+\\')
        expect(pressedKeys(event(65, 'a', {ctrlKey: true}), false)).toBe('CmdOrCtrl+A')
        // Cyrillic: the letter by its key, as the menu matches it.
        expect(pressedKeys(event(83, 'ы', {metaKey: true}), true)).toBe('CmdOrCtrl+S')
    })

    it('isn\'t another key that shares a code: ü for [ on a German keyboard, & for 7 on a French one', () => {
        expect(pressedKeys(event(219, 'ü', {metaKey: true}), true)).toBeUndefined()
        expect(pressedKeys(event(55, '&', {metaKey: true}), true)).toBeUndefined()
        expect(pressedKeys(event(55, '7', {metaKey: true, shiftKey: true}), true)).toBe('CmdOrCtrl+Shift+7')
    })

    it('is nothing while an input method composes, for AltGr and for the Windows key', () => {
        expect(pressedKeys(event(76, 'l', {metaKey: true, isComposing: true}), true)).toBeUndefined()
        expect(pressedKeys(event(229, 'Process', {ctrlKey: true}), false)).toBeUndefined()
        expect(pressedKeys({...event(76, 'ł', {ctrlKey: true, altKey: true}), getModifierState: name => name === 'AltGraph'}, false)).toBeUndefined()
        expect(pressedKeys(event(76, 'l', {metaKey: true}), false)).toBeUndefined()
    })

    it('needs ⌘, Ctrl or an F key, since commands work while typing', () => {
        expect(['CmdOrCtrl+L', 'Ctrl+Shift+L', 'F5', 'Shift+F5'].every(typesNothing)).toBe(true)
        expect(['L', 'Shift+L', 'Alt+L', 'Enter'].some(typesNothing)).toBe(false)
    })
})

describe('who has which keys', () => {
    const commands = [{id: 'close', accelerator: 'CmdOrCtrl+W'}, {id: 'save', accelerator: 'CmdOrCtrl+S'}, {id: 'graph:open'}, {id: 'chat:new', accelerator: 'CmdOrCtrl+Shift+L'}]
    const keys = (chosen: Record<string, string>, of = commands) => Object.fromEntries([...resolveShortcuts(of, chosen, true)].map(([id, s]) => [id, s.keys]))

    it('gives a user\'s keys to one command; the one that had them gets them back when they\'re free', () => {
        const chosen = chooseKeys({}, 'graph:open', 'CmdOrCtrl+W', undefined, true)
        expect(keys(chosen)).toMatchObject({'graph:open': 'CmdOrCtrl+W', close: undefined})
        expect(resolveShortcuts(commands, chosen, true).get('close')).toEqual({own: 'CmdOrCtrl+W', changed: false, keys: undefined, takenBy: 'graph:open'})
        expect(keys(chooseKeys(chosen, 'graph:open', '', undefined, true))).toMatchObject({'graph:open': undefined, close: 'CmdOrCtrl+W'})
    })

    it('moves keys the user had given to another command, on or not, and keeps no choice of a command\'s own keys', () => {
        expect(chooseKeys({'graph:open': 'cmd+g', 'gone:x': 'CmdOrCtrl+K'}, 'save', 'CmdOrCtrl+G', 'CmdOrCtrl+S', true)).toEqual({'gone:x': 'CmdOrCtrl+K', save: 'CmdOrCtrl+G'})
        expect(chooseKeys({save: 'CmdOrCtrl+G'}, 'save', 'CmdOrCtrl+S', 'CmdOrCtrl+S', true)).toEqual({})
        expect(chooseKeys({}, 'save', '', 'CmdOrCtrl+S', true)).toEqual({save: ''})
    })

    it('keeps a missing plugin\'s keys without holding them, and never gives two commands the same', () => {
        const chosen = {'graph:open': 'CmdOrCtrl+S'}
        expect(keys(chosen, commands.filter(c => c.id !== 'graph:open'))).toMatchObject({save: 'CmdOrCtrl+S'})
        expect(keys(chosen)).toMatchObject({'graph:open': 'CmdOrCtrl+S', save: undefined})
        const twice = resolveShortcuts(commands, {close: 'F5', save: 'F5'}, true)
        expect([twice.get('close')!.keys, twice.get('save')!.keys, twice.get('save')!.takenBy]).toEqual(['F5', undefined, 'close'])
    })

    it('ignores a choice it can\'t read, and takes none as a choice', () => {
        expect(keys({save: 'nonsense', close: ''})).toMatchObject({save: 'CmdOrCtrl+S', close: undefined})
    })

    it('leaves no two of Vertex\'s own commands with the same keys, on any system', () => {
        for (const mac of [true, false]) {
            const own = [...resolveShortcuts(MENU_LAYOUT, {}, mac).values()]
            expect(own.filter(s => s.takenBy)).toEqual([])
            expect(own.filter(s => s.keys)).toHaveLength(MENU_LAYOUT.filter(item => item.accelerator).length)
        }
    })
})

it('writes keys as each system does, and is found however they\'re typed', () => {
    expect(keysLabel('CmdOrCtrl+Shift+L', true)).toBe('⇧⌘L')
    expect(keysLabel('CmdOrCtrl+Shift+L', false)).toBe('Ctrl+Shift+L')
    expect(keyCaps('CmdOrCtrl+Alt+ArrowUp')).toEqual(['meta', 'alt', 'arrowup'])
    const text = keysText('CmdOrCtrl+Shift+L', true).toLowerCase()
    for (const typed of ['⇧⌘l', '⌘⇧l', 'cmd+shift+l', 'cmd shift l']) expect(text).toContain(typed)
})
