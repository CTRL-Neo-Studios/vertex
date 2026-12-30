/**
 * A command's keys, as the native menu takes them (`CmdOrCtrl+Shift+L`), in one spelling: what's written, pressed,
 * chosen and shown compares as text. `CmdOrCtrl` is ⌘ on macOS and Ctrl elsewhere, where `Ctrl` is the same key.
 */
const MODIFIERS = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift'] as const
type Modifier = typeof MODIFIERS[number]

const MODIFIER_NAMES: Record<string, Modifier> = {
    cmdorctrl: 'CmdOrCtrl', cmdorcontrol: 'CmdOrCtrl', commandorctrl: 'CmdOrCtrl', commandorcontrol: 'CmdOrCtrl',
    ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift',
}
/** ⌘ alone: the Windows key elsewhere, which is the system's. */
const COMMAND_NAMES = ['cmd', 'command', 'super', 'meta']

/** By `keyCode`: the one field that follows the layout and ignores Option, so ⌥⌘W is W on every keyboard. */
const KEYS: Record<number, string> = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 46: 'Delete',
    186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'",
    ...Object.fromEntries(Array.from({length: 26}, (_, i) => [65 + i, String.fromCharCode(65 + i)])),
    ...Object.fromEntries(Array.from({length: 10}, (_, i) => [48 + i, String(i)])),
    ...Object.fromEntries(Array.from({length: 12}, (_, i) => [112 + i, `F${i + 1}`])),
}
/** With Shift, on the US layout: what the menu's own keys assume. */
const SHIFTED: Record<string, string> = {
    '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
    ';': ':', '=': '+', ',': '<', '-': '_', '.': '>', '/': '?', '`': '~', '[': '{', '\\': '|', ']': '}', "'": '"',
}
const KEY_NAMES = new Map([
    ...Object.values(KEYS).map((key): [string, string] => [key.toLowerCase(), key]),
    ...Object.values(KEYS).filter(key => /^[A-Z]$/.test(key)).map((key): [string, string] => [`key${key.toLowerCase()}`, key]),
    ...Object.values(KEYS).filter(key => /^\d$/.test(key)).map((key): [string, string] => [`digit${key}`, key]),
    ['up', 'ArrowUp'], ['down', 'ArrowDown'], ['left', 'ArrowLeft'], ['right', 'ArrowRight'],
    ['comma', ','], ['period', '.'], ['slash', '/'], ['backslash', '\\'], ['minus', '-'], ['equal', '='], ['semicolon', ';'],
    ['quote', "'"], ['backquote', '`'], ['bracketleft', '['], ['bracketright', ']'],
])

/** `keys` in the one spelling; `undefined` for what isn't a combination on this system. */
export function canonicalKeys(keys: string, mac: boolean): string | undefined {
    const parts = keys.split('+').map(part => part.trim().toLowerCase())
    const key = KEY_NAMES.get(parts.pop()!)
    if (!key) return
    const held = new Set<Modifier>()
    for (const part of parts) {
        const modifier = MODIFIER_NAMES[part] ?? (mac && COMMAND_NAMES.includes(part) ? 'CmdOrCtrl' : undefined)
        if (!modifier) return
        held.add(!mac && modifier === 'Ctrl' ? 'CmdOrCtrl' : modifier)
    }
    return [...MODIFIERS.filter(modifier => held.has(modifier)), key].join('+')
}

type Pressed = Pick<KeyboardEvent, 'key' | 'keyCode' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'> & Partial<Pick<KeyboardEvent, 'getModifierState'>>

/** The keys an event is. `undefined` while an input method composes, for AltGr's characters and for a key the menu can't name. */
export function pressedKeys(event: Pressed, mac: boolean): string | undefined {
    const key = KEYS[event.keyCode]
    if (!key || event.isComposing || event.getModifierState?.('AltGraph') || (!mac && event.metaKey)) return
    // ü sits where [ does on a US keyboard, and has its code: it's not that key. Not told apart with Option held.
    if (/^[^A-Z]$/.test(key) && !event.altKey && event.key !== key && !(event.shiftKey && event.key === SHIFTED[key])) return
    return [
        (mac ? event.metaKey : event.ctrlKey) && 'CmdOrCtrl', mac && event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', key,
    ].filter(Boolean).join('+')
}

/** A command's keys work while typing, so they need ⌘ or Ctrl, or an F key. */
export const typesNothing = (keys: string) => /(^|\+)(CmdOrCtrl|Ctrl)\+/.test(keys) || /(^|\+)F\d+$/.test(keys)

/** `keys` as `UKbd` and `UTooltip` take them. */
export const keyCaps = (keys: string): string[] => keys.split('+').map(key => key === 'CmdOrCtrl' ? 'meta' : key.toLowerCase())

const NAMES = {CmdOrCtrl: 'Ctrl', Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift'} as const
const SYMBOLS = {CmdOrCtrl: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧'} as const
const split = (keys: string) => {
    const parts = keys.split('+')
    return {held: parts.slice(0, -1) as Modifier[], key: parts.at(-1)!}
}

/** `keys` in a sentence, as the system writes them: ⇧⌘L on macOS, Ctrl+Shift+L elsewhere. */
export function keysLabel(keys: string, mac: boolean): string {
    const {held, key} = split(keys)
    if (!mac) return [...held.map(modifier => NAMES[modifier]), key].join('+')
    return (['Ctrl', 'Alt', 'Shift', 'CmdOrCtrl'] as const).filter(modifier => held.includes(modifier)).map(modifier => SYMBOLS[modifier]).join('') + key
}

/** The ways someone types a combination to look for it: ⇧⌘L, ⌘⇧L, cmd+shift+l, cmd shift l. */
export function keysText(keys: string, mac: boolean): string {
    const {held, key} = split(keys)
    const named = [...held.map(modifier => mac ? {CmdOrCtrl: 'cmd', Ctrl: 'ctrl', Alt: 'option', Shift: 'shift'}[modifier] : NAMES[modifier]), key]
    return [keysLabel(keys, mac), ...mac ? [held.map(modifier => SYMBOLS[modifier]).join('') + key] : [], named.join('+'), named.join(' ')].join(' ')
}

/** What a command says about its keys: its own (`accelerator`), and other ones off macOS (`elsewhere`). */
export interface ShortcutSource {
    id: string
    accelerator?: string
    elsewhere?: string
}

export interface Shortcut {
    /** What works now. */
    keys?: string
    /** The command's own. */
    own?: string
    /** Changed by the user, to other keys or to none. */
    changed: boolean
    /** The command that has the keys this one would have. */
    takenBy?: string
}

/**
 * Each command's keys: the user's choice (`''`: none), else the command's own. No two have the same. A choice wins over
 * a command's own keys, then the earlier command does; the other says who has them, and gets them back when they're free.
 */
export function resolveShortcuts(commands: Iterable<ShortcutSource>, chosen: Readonly<Record<string, string>>, mac: boolean): Map<string, Shortcut> {
    const found = new Map<string, Shortcut & {wants?: string}>()
    for (const {id, accelerator, elsewhere} of commands) {
        const text = mac ? accelerator : elsewhere ?? accelerator
        const own = text && canonicalKeys(text, mac)
        const choice = Object.hasOwn(chosen, id) ? chosen[id]! && canonicalKeys(chosen[id]!, mac) : undefined
        const wants = choice ?? own
        found.set(id, {own: own || undefined, changed: choice !== undefined && choice !== (own ?? ''), wants: wants || undefined})
    }
    const holders = new Map<string, string>()
    for (const picked of [true, false]) {
        for (const [id, shortcut] of found) {
            if (shortcut.changed !== picked || !shortcut.wants) continue
            const holder = holders.get(shortcut.wants)
            if (holder) shortcut.takenBy = holder
            else {
                holders.set(shortcut.wants, id)
                shortcut.keys = shortcut.wants
            }
        }
    }
    return new Map([...found].map(([id, {own, changed, keys, takenBy}]) => [id, {own, changed, keys, takenBy}]))
}

/** The choices after giving `id` these keys (`''`: none): the user's choice of them elsewhere ends, and choosing a command's own is no choice. */
export function chooseKeys(chosen: Readonly<Record<string, string>>, id: string, keys: string, own: string | undefined, mac: boolean): Record<string, string> {
    const next = Object.fromEntries(Object.entries(chosen).filter(([other, value]) => other !== id && !(keys && canonicalKeys(value, mac) === keys)))
    return keys === (own ?? '') ? next : {...next, [id]: keys}
}
