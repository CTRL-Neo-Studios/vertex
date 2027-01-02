/** A line of a note the palette lists: its text without the Markdown, and for a heading its level. */
export interface Passage {
    /** 1-based. */
    line: number
    text: string
    level?: number
}

/** As much as Rust's search keeps of a long line before and after the match. */
const BEFORE = 40, AFTER = 160

/** A line as the palette shows it: `raw` is the whole line, or what Rust's search kept of it. */
export function passageOf(line: number, raw: string): Passage {
    // shortcut: a `# comment` line in a code block reads as a heading, until the search says what a line is in.
    const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(raw)
    const text = (heading?.[2] ?? raw
        // Not from the middle of a word.
        .replace(/^…\S{0,20}\s+/, '…')
        .replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?/, ''))
        .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\*\*|__|~~|==|`/g, '')
        .trim()
    return {line, text, level: heading?.[1]!.length}
}

/** The lines of `text` with `query` in them, in any case. */
export function passagesIn(text: string, query: string): Passage[] {
    const wanted = query.toLowerCase()
    return text.split('\n').flatMap((raw, i) => {
        const at = raw.toLowerCase().indexOf(wanted)
        if (at < 0) return []
        const from = raw.startsWith('#') ? 0 : Math.max(0, at - BEFORE), to = at + AFTER
        return [passageOf(i + 1, `${from ? '…' : ''}${raw.slice(from, to)}${to < raw.length ? '…' : ''}`)]
    })
}

/** The line a passage is on now, the nearest with its text if the note has changed since; `undefined` when it's gone. */
export function lineNow(lines: readonly string[], {line, text}: Passage): number | undefined {
    const wanted = text.replace(/^…|…$/g, '').trim()
    const says = (n: number) => n > 0 && n <= lines.length && passageOf(n, lines[n - 1]!).text.includes(wanted)
    for (let away = 0; away < Math.max(line, lines.length); away++) {
        if (says(line - away)) return line - away
        if (says(line + away)) return line + away
    }
}
