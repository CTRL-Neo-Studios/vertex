import {railLayout} from './themeLayout'
import {stockPreset, type ThemePreset} from './themePreset'

// https://catppuccin.com/palette, with the roles its style guide gives them. Mauve is the accent most of its ports start with.
const latte = {
    base: '#eff1f5', mantle: '#e6e9ef', text: '#4c4f69', overlay: '#7c7f93', mauve: '#8839ef', blue: '#1e66f5',
    sky: '#04a5e5', teal: '#179299', green: '#40a02b', yellow: '#df8e1d', peach: '#fe640b', red: '#d20f39',
}
const frappe: typeof latte = {
    base: '#303446', mantle: '#292c3c', text: '#c6d0f5', overlay: '#949cbb', mauve: '#ca9ee6', blue: '#8caaee',
    sky: '#99d1db', teal: '#81c8be', green: '#a6d189', yellow: '#e5c890', peach: '#ef9f76', red: '#e78284',
}
const macchiato: typeof latte = {
    base: '#24273a', mantle: '#1e2030', text: '#cad3f5', overlay: '#939ab7', mauve: '#c6a0f6', blue: '#8aadf4',
    sky: '#91d7e3', teal: '#8bd5ca', green: '#a6da95', yellow: '#eed49f', peach: '#f5a97f', red: '#ed8796',
}
const mocha: typeof latte = {
    base: '#1e1e2e', mantle: '#181825', text: '#cdd6f4', overlay: '#9399b2', mauve: '#cba6f7', blue: '#89b4fa',
    sky: '#89dceb', teal: '#94e2d5', green: '#a6e3a1', yellow: '#f9e2af', peach: '#fab387', red: '#f38ba8',
}
/** Colours only: shape, type and spacing stay Vertex's. By day every flavour is Latte, the only light one. */
function catppuccin(night: typeof latte): ThemePreset {
    const palette = (c: typeof latte) => ({
        surface: c.base, ink: c.text, accent: c.mauve, secondary: c.blue, success: c.green, info: c.teal, warning: c.yellow, error: c.red,
    })
    const code = (c: typeof latte) => ({
        background: c.mantle, normal: c.text, comment: c.overlay, keyword: c.mauve, string: c.green, function: c.blue, important: c.red,
        operator: c.sky, property: c.text, punctuation: c.overlay, tag: c.blue, value: c.peach,
    })
    return {version: 1, palette: {light: palette(latte), dark: palette(night)}, editor: {code: {light: code(latte), dark: code(night)}}}
}

export const officialThemes: Record<'neutral' | 'manuscript' | 'technical' | 'flexoki' | 'latte' | 'frappe' | 'macchiato' | 'mocha', ThemePreset> = {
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
    // https://stephango.com/flexoki, by its table of mappings: 600 on paper, 400 on black.
    flexoki: {
        version: 1,
        palette: {
            light: {
                surface: '#fffcf0', ink: '#100f0f', accent: '#24837b', secondary: '#205ea6',
                success: '#66800b', info: '#205ea6', warning: '#bc5215', error: '#af3029',
            },
            dark: {
                surface: '#100f0f', ink: '#cecdc3', accent: '#3aa99f', secondary: '#4385be',
                success: '#879a39', info: '#4385be', warning: '#da702c', error: '#d14d41',
            },
        },
        type: {font: 'Inter', mono: 'IBM Plex Mono'},
        editor: {
            font: 'IBM Plex Sans', mono: 'IBM Plex Mono',
            code: {
                light: {
                    background: '#f2f0e5', normal: '#100f0f', comment: '#b7b5ac', keyword: '#66800b', string: '#24837b', function: '#bc5215',
                    important: '#af3029', operator: '#6f6e69', property: '#205ea6', punctuation: '#6f6e69', tag: '#205ea6', value: '#5e409d',
                },
                dark: {
                    background: '#1c1b1a', normal: '#cecdc3', comment: '#575653', keyword: '#879a39', string: '#3aa99f', function: '#da702c',
                    important: '#d14d41', operator: '#878580', property: '#4385be', punctuation: '#878580', tag: '#4385be', value: '#8b7ec8',
                },
            },
        },
    },
    // By night, Latte is Mocha: Catppuccin's original.
    latte: catppuccin(mocha),
    frappe: catppuccin(frappe),
    macchiato: catppuccin(macchiato),
    mocha: catppuccin(mocha),
}

/** Themes named after their day or night look: picking one also turns the app to it. */
export const themeSides: Record<string, 'light' | 'dark' | undefined> = {latte: 'light', frappe: 'dark', macchiato: 'dark', mocha: 'dark'}
