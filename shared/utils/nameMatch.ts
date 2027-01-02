/** A part of a text a query matched, `[from, to)`: what a list draws stronger. */
export type Mark = [from: number, to: number]

/** A score up to this is only the query's letters in order ("frylg" in "Ferry log"), not words or a part of the name. */
export const LOOSE_MATCH = 300

const LETTER = /[\p{L}\p{N}]/u

/** Where a word of `text` starts with `part`; -1 without one. */
function wordAt(text: string, part: string) {
    for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
        if (at === 0 || !LETTER.test(text[at - 1]!)) return at
    }
    return -1
}

/** Where `letters` are the first letters of words of `text`, in order ("nh": North Harbour). */
function initialsAt(text: string, letters: string) {
    const places: number[] = []
    for (let i = 0, at = 0; i < letters.length; i++) {
        while (text[at] !== letters[i]) {
            const space = text.indexOf(' ', at)
            if (space < 0) return
            at = space + 1
        }
        places.push(at)
        const space = text.indexOf(' ', at)
        at = space < 0 ? text.length : space + 1
    }
    return places
}

/** Where `letters` are in `text` in order, as close together as the first such run allows. */
function lettersAt(text: string, letters: string) {
    let at = -1
    for (let i = 0; i < letters.length; i++) {
        at = text.indexOf(letters[i]!, at + 1)
        if (at < 0) return
    }
    const places = [at]
    for (let i = letters.length - 2; i >= 0; i--) places.unshift(at = text.lastIndexOf(letters[i]!, at - 1))
    return places
}

/**
 * How well `query` names a text, for any number of texts: the whole name, its start, starts of its words, a part of it,
 * then the query's letters in order; among equals the shorter name. The function it returns gives 0 for no match, else
 * more for a better one, and adds what matched to `marks`.
 */
export function nameMatcher(query: string): (text: string, marks?: Mark[]) => number {
    const whole = query.trim().toLowerCase().replace(/\s+/g, ' ')
    const words = whole.split(' ')
    const letters = words.join('')
    /** Every word of the query, wherever `find` finds it. */
    const each = (text: string, find: (text: string, word: string) => number) => {
        if (words.length < 2 || words.some(word => find(text, word) < 0)) return
        return words.map((word): Mark => [find(text, word), find(text, word) + word.length]).sort((a, b) => a[0] - b[0])
    }
    const single = (places: number[] | undefined) => places?.map((at): Mark => [at, at + 1])
    return (text, marks) => {
        if (!whole) return 0
        const lower = text.toLowerCase(), length = Math.min(lower.length, 99)
        const hit = (score: number, found: Mark[]) => {
            for (const [from, to] of marks ? found : []) {
                const last = marks!.at(-1)
                if (last && last[1] >= from) last[1] = Math.max(last[1], to)
                else marks!.push([from, to])
            }
            return score
        }
        if (lower === whole) return hit(1000, [[0, lower.length]])
        const start = wordAt(lower, whole)
        if (start >= 0) return hit((start ? 800 : 900) - length, [[start, start + whole.length]])
        const starts = each(lower, wordAt) ?? (letters.length > 1 ? single(initialsAt(lower, letters)) : undefined)
        if (starts) return hit(700 - length, starts)
        const inside = lower.indexOf(whole)
        if (inside >= 0) return hit(600 - length, [[inside, inside + whole.length]])
        const parts = each(lower, (from, word) => from.indexOf(word))
        if (parts) return hit(500 - length, parts)
        const loose = single(lettersAt(lower, letters))
        return loose ? hit(LOOSE_MATCH - Math.min(loose.at(-1)![1] - loose[0]![0], 150) - length, loose) : 0
    }
}

/** What `bestMatches` found: the best first, and how many matched in all. */
export interface BestMatches<T> {
    found: T[]
    total: number
    /** Only by their letters in order: nothing in the list has the query itself. */
    loose: boolean
}

/** The `limit` items whose name (`text`) `query` matches best, equals as they come. Letters in order count only when nothing matches better. */
export function bestMatches<T>(items: Iterable<T>, query: string, text: (item: T) => string, limit: number): BestMatches<T> {
    const score = nameMatcher(query)
    // Sorted as it fills and never longer than `limit`: a vault's 10,000 names make no list of their own.
    const best: { item: T, score: number }[] = []
    let total = 0, loose = true
    for (const item of items) {
        const at = score(text(item))
        if (!at || (!loose && at <= LOOSE_MATCH)) continue
        if (loose && at > LOOSE_MATCH) {
            loose = false
            best.length = total = 0
        }
        total++
        if (best.length === limit && best.at(-1)!.score >= at) continue
        const place = best.findIndex(other => other.score < at)
        best.splice(place < 0 ? best.length : place, 0, {item, score: at})
        if (best.length > limit) best.pop()
    }
    return {found: best.map(({item}) => item), total, loose: loose && total > 0}
}
