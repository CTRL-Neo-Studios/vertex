import {expect, it} from 'vitest'
import {officialThemes} from './officialThemes'
import {parsePreset} from './themePreset'

it.each(Object.entries(officialThemes))('%s survives export and import as a public preset without falling back', (_, preset) => {
    expect(parsePreset(JSON.stringify(preset))).toEqual({preset})
})
