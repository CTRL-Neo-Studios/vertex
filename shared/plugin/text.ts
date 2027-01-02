/** Line diffs as `TextDiff` draws them (`~/plugin/ui`): `lineDiff(before, after)` and its `diffCounts`. */
export {diffCounts, lineDiff, type DiffItem} from '#shared/utils/textDiff'
/** Names against a query, as the palette ranks them: `bestMatches(items, query, name, limit)`, and `nameMatcher` for one name's score and marks. */
export {bestMatches, LOOSE_MATCH, nameMatcher, type BestMatches, type Mark} from '#shared/utils/nameMatch'
