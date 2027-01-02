import {baseNameOf} from '#shared/plugin/vault'

/** What a step can stop with, thrown in English by the effects, the nodes and the vault, and the text that says it. */
const WORDS: [RegExp, string][] = [
    [/^"(.*)" doesn't exist$/, 'gone'],
    [/^"(.*)" already exists\.?$/, 'taken'],
    [/^"(.*)" is not a valid file name$/, 'fileName'],
    [/^"(.*)" (?:is a folder|isn't a file)$/, 'isFolder'],
    [/^"(.*)" is not a markdown note$/, 'notNote'],
    [/^"(.*)" is not a folder$/, 'notFolder'],
    [/^Can't (?:move|copy) "(.*)" into itself$/, 'inside'],
    [/^"(.*)" is (?:not a plain vault path|inside \.vertex)$/, 'outside'],
    [/^(?:The note's frontmatter is|Can't write .* as YAML)/, 'properties'],
    [/^Find needs a name or pattern$/, 'findWhat'],
    [/^Trashing was declined$/, 'trash'],
    [/^There are no choices$/, 'noChoices'],
    [/^Can't divide by zero$/, 'zero'],
    [/^Can't read '(.*)' as a date$/, 'date'],
    [/^Index .* is out of range \(empty\)$/, 'empty'],
    [/^Index (.*) is out of range/, 'index'],
    [/^it was edited since the run$/, 'edited'],
    [/^an earlier step on this file was skipped$/, 'before'],
]

/** The text for an error's message and the name in it; `undefined` for one that isn't known, which stays as it is. */
export function problemOf(message: string): { key: string, name: string } | undefined {
    for (const [pattern, key] of WORDS) {
        const found = pattern.exec(message)
        if (!found) continue
        const name = found[1] ?? ''
        // A file goes by its name; one that can't be is said as it was given.
        return {key, name: key === 'fileName' || key === 'outside' ? name : baseNameOf(name)}
    }
}
