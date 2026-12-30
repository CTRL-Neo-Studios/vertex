import {describe, expect, it} from 'vitest'
import {defaultAppSettings} from './defaults/apps'
import {clearPresetFields, designPatch, previousAppearance, replacePart, resolveAppearance, snapshotAppearance, stockDesign, wear} from './appearance'
import {officialThemes} from './officialThemes'

const preset = JSON.stringify(officialThemes.manuscript)
const user = defaultAppSettings({themeConfig: {roundedRadius: 0}, advancedThemeConfig: {preset, customCss: '.user{}',
    snippets: [{name:'one', css: '.one{}', enabled:true}, {name:'two', css: '.two{}', enabled:false}]}})
const current = resolveAppearance(user)

describe('appearance composition', () => {
    it('keeps an accent, a font and a layout on top of a theme, and leaves it its paper', () => {
        const mine = resolveAppearance(defaultAppSettings({themeConfig: {primaryColor: 'rose', editorFont: 'Inter', neutralColor: 'slate'}}))
        expect(mine.own).toEqual(['primaryColor', 'neutralColor', 'editorFont'])
        const {preset: worn, theme} = wear(officialThemes.manuscript, [...mine.own, 'layout'], {...mine, preset: officialThemes.technical})
        expect(worn.palette?.dark).toEqual({surface: '#25201d', ink: '#f3e7d1', secondary: '#9bccae'})
        expect(worn.editor).toEqual({size: 1.125, measure: 36, lineHeight: 1.85})
        expect(worn.type?.font).toBe('Inter')
        expect(worn.layout?.navigation.kind).toBe('rail')
        expect(theme).toEqual({...stockDesign.theme, primaryColor: 'rose', editorFont: 'Inter', neutralColor: 'slate'})
        expect(wear(officialThemes.manuscript, [], mine)).toEqual({preset: officialThemes.manuscript, theme: stockDesign.theme})
    })
    it('counts only changes in use, and a default chosen by hand as one', () => {
        // The theme's own radius covers the setting's.
        expect(current.own).toEqual([])
        const chosen = defaultAppSettings({advancedThemeConfig: {preset: JSON.stringify(clearPresetFields(officialThemes.manuscript, ['primaryColor'])), own: ['primaryColor']}})
        expect(resolveAppearance(chosen).own).toEqual(['primaryColor'])
        expect(resolveAppearance(chosen, {themeConfig: {editorMonoFont: 'SF Mono'}}).own).toEqual(['primaryColor', 'editorMonoFont'])
    })
    it('writes a workspace only what it changes, and hides User values a theme replaces', () => {
        const parent = {...stockDesign.theme, primaryColor: 'rose'}
        const kept = designPatch(wear(officialThemes.technical, ['primaryColor'], {...stockDesign, theme: parent}), ['primaryColor'], {local: {}, user: parent})
        expect(kept['themeConfig.primaryColor']).toBeNull()
        const plain = designPatch(wear(officialThemes.technical, [], {...stockDesign, theme: parent}), [], {local: {}, user: parent})
        expect(plain['themeConfig.primaryColor']).toBe('indigo')
        expect(plain['themeConfig.appFont']).toBeNull()
    })
    it('has a theme by day and another by night, under the same changes and never by the theme\'s own choice of side', () => {
        const day = clearPresetFields({...officialThemes.manuscript, palette: {...officialThemes.manuscript.palette, mode: 'dark'}}, ['primaryColor'])
        const pair = defaultAppSettings({themeConfig: {primaryColor: 'rose'}, advancedThemeConfig: {preset: JSON.stringify(day), own: ['primaryColor'],
            night: {preset: JSON.stringify(clearPresetFields(officialThemes.technical, ['primaryColor'])), portableStyles: [{name: 'n', css: 'h1{color:red}'}]}}})
        const look = (local?: Parameters<typeof resolveAppearance>[1], trusted = true) => [false, true].map(dark => resolveAppearance(pair, local, trusted, dark))
        const [light, dark] = look()
        expect([light!.preset.editor?.font, dark!.preset.editor?.font]).toEqual(['Georgia', 'Geist Mono'])
        expect([light!.preset.palette?.mode, light!.portableStyles, dark!.portableStyles?.length]).toEqual([undefined, undefined, 1])
        expect([light!.own, dark!.own]).toEqual([['primaryColor'], ['primaryColor']])
        // A workspace follows both, until it has a theme of its own. An untrusted one can't bring any.
        expect(look({themeConfig: {editorMonoFont: 'SF Mono'}}).map(({paired, preset}) => [paired, preset.surfaces?.density])).toEqual([[true, 'roomy'], [true, 'compact']])
        const one = {advancedThemeConfig: {preset: JSON.stringify(officialThemes.flexoki)}}
        expect(look(one).map(({paired, preset}) => [paired, preset.editor?.font])).toEqual([[false, 'IBM Plex Sans'], [false, 'IBM Plex Sans']])
        const two = {advancedThemeConfig: {...one.advancedThemeConfig, night: {preset: JSON.stringify(officialThemes.mocha)}}}
        expect(look(two).map(({preset}) => preset.palette?.dark?.surface)).toEqual(['#100f0f', '#1e1e2e'])
        expect(look(two, false).map(({preset}) => preset.editor?.font)).toEqual(['Georgia', 'Geist Mono'])
    })
    it('combines the selected typography, layout and field metadata without touching the source', () => {
        const mixed = replacePart(current, {...stockDesign,preset:officialThemes.technical},'layout')
        expect(mixed.preset.editor?.font).toBe('Georgia')
        expect(mixed.preset.layout?.navigation.kind).toBe('rail')
        expect(mixed.preset.fields).toEqual(officialThemes.manuscript.fields)
        expect(replacePart(mixed,stockDesign,'surfaces').preset.fields).toBeUndefined()
        expect(current.preset.layout?.navigation.kind).toBe('row')
    })
    it('uses live inheritance, not a copied palette, and layers only trusted enabled snippets in order', () => {
        const source = JSON.stringify({...officialThemes.technical, palette: undefined})
        const local = {advancedThemeConfig: {preset:source, inherit:['palette' as const], snippets:[
            {name:'b',css:'.b{}',enabled:true}, {name:'a',css:'.a{}',enabled:true}]}}
        const resolved = resolveAppearance(user,local,true)
        expect(resolved.preset.palette).toEqual(current.preset.palette)
        expect(resolved.preset.layout?.navigation.kind).toBe('rail')
        expect(resolved.css).toBe('.user{}\n.one{}\n.b{}\n.a{}')
        const changed = defaultAppSettings({advancedThemeConfig: {preset: JSON.stringify(officialThemes.technical)}})
        expect(resolveAppearance(changed,local,true).preset.palette).toEqual(officialThemes.technical.palette)
        expect(resolveAppearance(user,local,false).css).toBe('.user{}\n.one{}')
        expect(resolveAppearance(user,{advancedThemeConfig:{stylesOff:true}},true).css).toBe('')
    })
    it('keeps paused User styles paused when a workspace supplies legacy CSS', () => {
        const paused = {...user, advancedThemeConfig: {...user.advancedThemeConfig, stylesOff: true}}
        expect(resolveAppearance(paused).personalCss).toBe('.user{}\n.one{}')
        const workspace = resolveAppearance(paused, {advancedThemeConfig: {customCss: '.local{}'}}, true)
        expect(workspace.css).toBe('.local{}')
        expect(workspace.preset).toEqual(current.preset)
    })
    it('keeps unrelated fields when a legacy control overrides a preset', () => {
        const value = clearPresetFields(current.preset, ['editorFont','primaryColor'])
        expect(value.editor?.font).toBeUndefined()
        expect(value.editor?.measure).toBe(36)
        expect(value.palette?.light?.accent).toBeUndefined()
        expect(value.palette?.dark?.ink).toBe(current.preset.palette?.dark?.ink)
        expect(current.preset.editor?.font).toBe('Georgia')
    })
    it('restores absence, explicit zero and personal CSS without replaying unrelated or recursive data', () => {
        const saved = snapshotAppearance({themeConfig:{roundedRadius:0},advancedThemeConfig:{customCss:'.old{}',previous:'old'}})
        const restore = previousAppearance(JSON.stringify({...saved, 'plugins.enabled':{},'advancedThemeConfig.previous':'evil'}))
        expect(restore).toEqual(saved)
        expect(restore?.['themeConfig.roundedRadius']).toBe(0)
        expect(restore?.['advancedThemeConfig.customCss']).toBe('.old{}')
        expect(restore?.['advancedThemeConfig.own']).toBeNull()
        const {'advancedThemeConfig.own': _, ...older} = saved
        expect(previousAppearance(JSON.stringify(older))).toEqual(saved)
        expect(previousAppearance('{')).toBeUndefined()
    })
})
