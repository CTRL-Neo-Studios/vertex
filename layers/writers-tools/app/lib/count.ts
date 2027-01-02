/** A text's words, as the status bar counts them, and the minutes to read them. */
export function countText(text: string) {
    const {getWordCount, getReadingTime} = useDocumentUtils()
    return {words: getWordCount(text), minutes: getReadingTime(text)}
}
