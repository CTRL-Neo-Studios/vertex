import {describe, expect, it} from 'vitest'
import {wordsAsked} from './asked'

describe('wordsAsked', () => {
    it.each([
        ['words', ''], ['Word count', ''], ['字数', ''],
        ['words in night', 'night'], ['words of The night ferry', 'The night ferry'],
        ['字数 夜渡', '夜渡'], ['字数：夜渡', '夜渡'], ['夜渡 字数', '夜渡'], ['夜渡的字数', '夜渡'],
    ])('%s asks for "%s"', (query, name) => expect(wordsAsked(query)).toBe(name))
    it.each(['word', 'words in', 'wordsmith', 'in words', '字', '总字数统计'])('%s asks for nothing', query => expect(wordsAsked(query)).toBeUndefined())
})
