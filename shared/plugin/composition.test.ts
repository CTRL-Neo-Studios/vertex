import {describe, expect, it} from 'vitest'
import type {PluginManifest} from './manifest'
import {workspaceChoices} from './composition'

const plugin = (id: string, fields: Partial<PluginManifest> = {}): PluginManifest => ({id, name: id, version: '1', apiVersion: 1, ...fields})
const first = plugin('first', {provides: 'reader@1'})
const second = plugin('second', {provides: 'reader@1'})
const wrong = plugin('wrong', {provides: 'reader@2'})
const client = plugin('client', {requires: ['reader@1']})
const catalog = [first, second, wrong, client, plugin('files'), plugin('palette'), plugin('home', {windows: ['main']})]
const base = {second: false, wrong: false}
const defaults = {enabled: {}, hidden: []}

describe('workspace composition preview', () => {
    it('replaces a provider by service name, changes neither the current selection nor another workspace', () => {
        const studio = workspaceChoices(catalog, base, true)
        const guest = workspaceChoices(catalog, base, false)
        const current = {enabled: {}, hidden: ['toc']}
        const draft = studio.select(current, second, true)
        expect(draft).toEqual({enabled: {first: false, second: true}, hidden: ['toc']})
        expect(studio.resolve(draft).off.has('client')).toBe(false)
        expect(studio.resolve(current).on(first)).toBe(true)
        expect(guest.resolve(current).on(second)).toBe(false)
        expect(studio.select(draft, first, true)).toEqual(current)
        expect(studio.resolve(defaults).on(first)).toBe(true)
    })

    it('rejects unavailable or conflicting required providers without inventing a replacement', () => {
        const {resolve, select} = workspaceChoices(catalog, base, true)
        expect(resolve(select(defaults, first, false)).off.get('client')).toMatchObject({kind: 'requirementOff', requirement: 'reader@1'})
        expect(resolve(select(defaults, wrong, true)).off.get('client')).toMatchObject({kind: 'incompatible', provided: 'reader@2'})
        expect(resolve({enabled: {second: true}, hidden: []}).off.get('client')).toMatchObject({kind: 'duplicate'})
        const missing = workspaceChoices([client], base, true).resolve({enabled: {first: true}, hidden: []})
        expect(missing.missing).toEqual(['first'])
        expect(missing.off.get('client')).toEqual({kind: 'missing', requirement: 'reader@1'})
    })

    it('keeps optional mismatches non-blocking and required cycles visible', () => {
        const {resolve} = workspaceChoices([wrong, plugin('optional', {requires: ['reader@1?']}),
            plugin('a', {requires: ['b']}), plugin('b', {requires: ['a']})], {}, true)
        const result = resolve(defaults)
        expect(result.off.has('optional')).toBe(false)
        expect(result.issues.get('optional')).toMatchObject([{kind: 'incompatible'}])
        expect(result.off.get('b')).toMatchObject({kind: 'cycle'})
    })

    it('keeps Minimal session-only, and never enables a disabled plugin on behalf of an untrusted workspace', () => {
        const {resolve, minimal, select} = workspaceChoices(catalog, {...base, files: false}, false)
        expect(minimal().enabled).toEqual({files: false, palette: true, first: false, second: false, wrong: false, client: false})
        expect(select(defaults, second, true)).toEqual(defaults)
        expect(resolve({enabled: {second: true}, hidden: []}).on(second)).toBe(false)
        expect(resolve(select(defaults, first, false)).on(first)).toBe(false)
        expect(resolve(defaults).on(first)).toBe(true)
    })
})
