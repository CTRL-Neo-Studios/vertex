import {describe, expect, it} from 'vitest'
import type {PluginManifest} from './manifest'
import {pluginEnabled, resolvePlugins} from './resolve'

const plugin = (id: string, requires: string[] = [], extra: Partial<PluginManifest> = {}): PluginManifest =>
    ({id, name: id, version: '1.0.0', apiVersion: 1, requires, ...extra})
const resolve = (plugins: PluginManifest[], off: string[] = [], installed: string[] = []) =>
    resolvePlugins(plugins, m => !off.includes(m.id), new Set([...plugins.map(p => p.id), ...installed]))

describe('resolvePlugins', () => {
    it('orders each plugin after what it requires, keeping the given order otherwise', () => {
        const {order, off} = resolve([plugin('chat', ['ai']), plugin('git', ['ai?']), plugin('ai'), plugin('canvas')])
        expect(order).toEqual(['ai', 'chat', 'git', 'canvas'])
        expect(off.size).toBe(0)
    })

    it('turns off a plugin whose requirement is missing, and what requires it', () => {
        const {order, off} = resolve([plugin('chat', ['ai']), plugin('assistant', ['chat']), plugin('canvas')])
        expect(order).toEqual(['canvas'])
        expect(off.get('chat')).toEqual({kind: 'missing', requirement: 'ai'})
        expect(off.get('assistant')).toEqual({kind: 'requirementOff', requirement: 'chat'})
    })

    it('tells a requirement that is turned off, or made for other windows, from a missing one', () => {
        const {off} = resolve([plugin('ai'), plugin('chat', ['ai']), plugin('palette', ['main-only'])], ['ai'], ['main-only'])
        expect(off.get('ai')).toEqual({kind: 'disabled'})
        expect(off.get('chat')).toEqual({kind: 'requirementOff', requirement: 'ai'})
        expect(off.get('palette')).toEqual({kind: 'requirementOff', requirement: 'main-only'})
    })

    it('turns off every plugin of a cycle, and what requires them', () => {
        const {order, off} = resolve([plugin('a', ['b']), plugin('b', ['c']), plugin('c', ['a']), plugin('d', ['a']), plugin('e')])
        expect(order).toEqual(['e'])
        for (const id of ['a', 'b', 'c']) expect(off.get(id)).toEqual({kind: 'cycle', cycle: ['a', 'b', 'c']})
        expect(off.get('d')).toEqual({kind: 'requirementOff', requirement: 'a'})
    })

    it('ignores an optional requirement that is off, and breaks cycles through optional ones', () => {
        const {order, off} = resolve([plugin('git', ['ai?']), plugin('ai'), plugin('x', ['y?']), plugin('y', ['x?'])], ['ai'])
        expect(new Set(order)).toEqual(new Set(['git', 'y', 'x']))
        expect(off.has('git')).toBe(false)
    })

    it('never lets an optional return edge invert a chain of prerequisites', () => {
        const a = plugin('a', ['b?']), b = plugin('b', ['c']), c = plugin('c', ['a'])
        for (const entries of [[a, b, c], [b, a, c], [c, b, a]]) {
            expect(resolve(entries).order).toEqual(['a', 'c', 'b'])
        }
    })

    it('names the service keys as well as the plugins in a required cycle', () => {
        const {order, off} = resolve([
            plugin('a', ['draw@1'], {provides: 'render@2'}),
            plugin('b', ['render@2'], {provides: 'draw@1'}),
            plugin('c', ['render@2']),
        ])
        expect(order).toEqual([])
        for (const id of ['a', 'b']) expect(off.get(id)).toEqual({
            kind: 'cycle', cycle: ['a', 'b'], services: ['draw@1', 'render@2'],
        })
        expect(off.get('c')).toEqual({kind: 'requirementOff', requirement: 'render@2', provider: 'a'})
    })

    it('distinguishes missing, disabled, incompatible and ambiguous services before loading', () => {
        const consumer = plugin('consumer', ['renderer@1'])
        const optional = plugin('optional', ['renderer@1?'])
        const one = plugin('one', [], {provides: 'renderer@1'})
        const two = plugin('two', [], {provides: 'renderer@2'})
        expect(resolve([consumer, plugin('renderer')]).off.get('consumer')).toEqual({kind: 'missing', requirement: 'renderer@1'})
        expect(resolve([consumer, one], ['one']).off.get('consumer')).toEqual({kind: 'requirementOff', requirement: 'renderer@1'})
        const mismatch = resolve([consumer, optional, two])
        const reason = {kind: 'incompatible', requirement: 'renderer@1', provided: 'renderer@2', provider: 'two'}
        expect(mismatch.off.get('consumer')).toEqual(reason)
        expect(mismatch.issues.get('optional')).toEqual([reason])
        const conflict = resolve([consumer, optional, two, one])
        const duplicate = {kind: 'duplicate', service: 'renderer', providers: ['one', 'two']}
        expect(conflict.order).toEqual(['optional'])
        for (const id of ['one', 'two', 'consumer']) expect(conflict.off.get(id)).toEqual(duplicate)
        expect(conflict.issues.get('optional')).toEqual([duplicate])
        expect(resolve([consumer, one, two], ['two']).order).toEqual(['one', 'consumer'])
    })
})

describe('pluginEnabled', () => {
    it('follows the user, then the manifest, then on', () => {
        expect(pluginEnabled(plugin('a'), {})).toBe(true)
        expect(pluginEnabled(plugin('a', [], {enabledByDefault: false}), {})).toBe(false)
        expect(pluginEnabled(plugin('a', [], {enabledByDefault: false}), {a: true})).toBe(true)
        expect(pluginEnabled(plugin('a'), {a: false})).toBe(false)
    })
})
