/**
 * Whose words a palette query asks for: a note's name ("words in night", "夜渡 字数"), `''` for the open one ("words",
 * "字数"); `undefined` when it asks for something else.
 */
export function wordsAsked(query: string): string | undefined {
    const [asked, name, before, after] = /^(?:(?:words|word count)(?:\s+(?:in|of)\s+(.+))?|(?:(.+?)(?:\s*的\s*|\s+))?字数(?:[\s：:]+(.+))?)$/i.exec(query) ?? []
    return asked === undefined ? undefined : name ?? before ?? after ?? ''
}
