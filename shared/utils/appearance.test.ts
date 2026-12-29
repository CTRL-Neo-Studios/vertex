import {describe, expect, it} from 'vitest'
import {defaultAppSettings} from './defaults/apps'
import {appearancePatch, clearPresetFields, previousAppearance, replacePart, resolveAppearance, snapshotAppearance, stockDesign, switchSources} from './appearance'
import {officialThemes} from './officialThemes'
import {stockPreset} from './themePreset'

const preset = JSON.stringify(officialThemes.manuscript)
const user = defaultAppSettings({themeConfig: {roundedRadius: 0}, advancedThemeConfig: {preset, customCss: '.user{}',
    pins: ['palette'], snippets: [{name:'one', css: '.one{}', enabled:true}, {name:'two', css: '.two{}', enabled:false}]}})
const current = resolveAppearance(user)

describe('appearance composition', () => {
    it('preserves explicit default pins, not unselected authors or fallback values', () => {
        const base = defaultAppSettings({advancedThemeConfig:{preset:JSON.stringify(stockPreset)}})
        const source = () => switchSources(resolveAppearance(base), 'keep', 'technical')
        expect(source().palette).toBe('technical')
        base.advancedThemeConfig.pins = ['palette']
        expect(source().palette).toBe('current')
        expect(switchSources(current,'keep','technical')).toMatchObject({palette:'current', editor:'technical'})
        expect(switchSources(current,'author','technical').palette).toBe('technical')
        expect(switchSources(current,'choose','technical').editor).toBe('current')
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
        const patch = appearancePatch({...stockDesign,preset:officialThemes.technical}, [], ['palette'])
        expect(patch['themeConfig.primaryColor']).toBeNull()
        const source = String(patch['advancedThemeConfig.preset'])
        expect(JSON.parse(source)).not.toHaveProperty('palette')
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
        expect(restore?.['advancedThemeConfig.pins']).toBeNull()
        expect(previousAppearance('{')).toBeUndefined()
    })
})
