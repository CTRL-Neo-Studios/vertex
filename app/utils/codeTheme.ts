import {catppuccinLatte, catppuccinMocha} from '@catppuccin/codemirror'
import {HighlightStyle, syntaxHighlighting} from '@codemirror/language'
import {EditorView} from '@codemirror/view'
import {tags} from '@lezer/highlight'
import type {ThemePreset} from '#shared/utils/themePreset'

type CodePalette = NonNullable<NonNullable<ThemePreset['editor']>['code']>['light']
const tokens = {
    comment: tags.comment, keyword: tags.keyword, string: tags.string, function: tags.function(tags.variableName),
    important: tags.strong, operator: tags.operator, property: tags.propertyName, punctuation: tags.punctuation,
    tag: tags.tagName, value: [tags.number, tags.bool, tags.null],
}

/** Leave all unspecified token classes and the editor chrome to the existing CodeMirror theme. */
export function codeTheme(colors: CodePalette, dark: boolean) {
    if (!colors) return
    const styles = Object.entries(tokens).flatMap(([key, tag]) => colors[key as keyof typeof tokens]
        ? [{tag, color: `var(--code-${key}) !important`}] : [])
    return [
        dark ? catppuccinMocha : catppuccinLatte,
        EditorView.theme({'&': {
            ...(colors.normal && {color: 'var(--code-normal) !important'}),
            ...(colors.background && {backgroundColor: 'var(--code-background) !important'}),
        }}),
        syntaxHighlighting(HighlightStyle.define(styles)),
    ]
}
