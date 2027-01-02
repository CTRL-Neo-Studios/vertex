/** The start of a note as plain text, for a preview: no frontmatter, heading of its own name, or Markdown marks. */
export function previewText(markdown: string, title = '', length = 280) {
    const text = markdown
        .replace(/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, '')
        .slice(0, length * 8)
        .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)|%%[\s\S]*?%%|<!--[\s\S]*?-->/g, '')
        .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s*(?:#{1,6}\s+|>\s?(?:\[![^\]]*\][+-]?\s*)?|[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+|```.*$|---+\s*$)/gm, '')
        .replace(/(\*\*|__|==|~~|[*`])(?=\S)(.*?\S)\1/g, '$2')
        .split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    if (text[0] === title) text.shift()
    const joined = text.join(' ')
    return joined.length > length ? `${joined.slice(0, length).trimEnd()}…` : joined
}
