import {railLayout} from './themeLayout'
import {stockPreset, type ThemePreset} from './themePreset'

export const officialThemes: Record<'neutral' | 'manuscript' | 'technical', ThemePreset> = {
    neutral: stockPreset,
    manuscript: {
        version: 1,
        palette: {
            light: {surface: '#fffbf1', ink: '#382f26', accent: '#974527', secondary: '#426151'},
            dark: {surface: '#25201d', ink: '#f3e7d1', accent: '#ffb487', secondary: '#9bccae'},
        },
        type: {font: 'Inter', size: 1.025},
        editor: {font: 'Georgia', size: 1.125, measure: 36, lineHeight: 1.85},
        surfaces: {density: 'roomy', radius: .375, inset: 16, sheetRadius: 16, elevation: 'soft'},
        layout: {
            navigation: {kind: 'row', items: ['tabs', 'workspace', 'tabs-menu']},
            tab: {kind: 'row', items: ['title', 'status', 'icon', 'close']},
        },
        motion: {feedback: 140, enter: 260, exit: 200, ease: 'ease-in-out'},
        fields: [{label: 'Reading space', target: 'surfaces.density', choices: ['regular', 'roomy']}],
    },
    technical: {
        version: 1,
        palette: {
            light: {surface: '#f5f9fc', ink: '#152c40', accent: '#006b78', secondary: '#3651a2'},
            dark: {surface: '#111c28', ink: '#e2efff', accent: '#5edaca', secondary: '#acbfff'},
        },
        type: {font: 'Inter Display', mono: 'Geist Mono', size: .95},
        editor: {
            font: 'Geist Mono', mono: 'Geist Mono', size: .95, measure: 52, lineHeight: 1.5,
            code: {light: {keyword: '#3651a2', string: '#006b78'}, dark: {keyword: '#acbfff', string: '#5edaca'}},
        },
        surfaces: {density: 'compact', radius: .125, inset: 4, sheetRadius: 4, elevation: 'none'},
        layout: railLayout,
        motion: {feedback: 80, enter: 140, exit: 100, ease: 'ease-out'},
    },
}
