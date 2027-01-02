import {describe, expect, it} from "vitest";
import type {ChatChange, VertexChatMessage} from "../../shared/types";
import {applyReviewedEdit, changesSummary, chatChangeOf, chatChangeTabId, newNotePath} from "./changes";

describe('newNotePath', () => {
    it('keeps workspace-relative note paths, adding .md where missing', () => {
        expect(newNotePath('Lore/Places/Inn.md')).toBe('Lore/Places/Inn.md')
        expect(newNotePath('/Lore/Chapter 1.5')).toBe('Lore/Chapter 1.5.md')
    })

    it('refuses paths outside the workspace, under dot folders or empty', () => {
        for (const bad of ['../x.md', 'C:/x.md', '~/x.md', 'a\\b.md', '.vertex/x.md', 'Lore/.hidden/x.md', '', '   ']) {
            expect(() => newNotePath(bad), bad).toThrow()
        }
    })
})

describe('applyReviewedEdit', () => {
    const snapshot = {uuid: 'id', path: 'A.md', text: 'draft', revision: '1', source: 'editor'} as const
    const read = async () => snapshot

    it('leaves a changed or moved note alone, including when rewinding', async () => {
        const documents = {read, apply: async () => { throw new Error('unexpected write') }}
        expect(await applyReviewedEdit(documents, 'id', 'A.md', 'old', 'new', 'Apply')).toBe(false)
        expect(await applyReviewedEdit(documents, 'id', 'B.md', 'draft', 'old', 'Rewind')).toBe(false)
        const removed = async () => { throw Object.assign(new Error('removed'), {code: 'conflict'}) }
        expect(await applyReviewedEdit({...documents, read: removed}, 'id', 'A.md', 'draft', 'old', 'Rewind')).toBe(false)
    })

    it('reports a race after review as a conflict, but does not hide write failures', async () => {
        const documents = {read, apply: async () => { throw Object.assign(new Error('changed'), {code: 'conflict'}) }}
        expect(await applyReviewedEdit(documents, 'id', 'A.md', 'draft', 'new', 'Apply')).toBe(false)
        documents.apply = async () => { throw Object.assign(new Error('disk full'), {code: 'write'}) }
        await expect(applyReviewedEdit(documents, 'id', 'A.md', 'draft', 'old', 'Rewind')).rejects.toThrow('disk full')
    })
})

describe('changesSummary', () => {
    const reply = (...changes: Partial<ChatChange>[]) => ({
        id: 'a', role: 'assistant', parts: [],
        metadata: {changes: changes.map(c => ({path: 'A.md', before: 'x', after: 'y', state: 'pending', ...c}))},
    }) as VertexChatMessage

    it('lists each note once, with its latest outcome', () => {
        const summary = changesSummary([reply({state: 'discarded'}, {path: 'New.md', before: null, state: 'applied'}), reply({state: 'conflict'})])
        expect(summary.split('\n').slice(1)).toEqual([
            '- "A.md": not applied: the note changed after you staged it',
            '- "New.md" (new note): applied by the user',
        ])
        expect(changesSummary([])).toBe('')
    })
})

describe('chatChangeTabId', () => {
    it('round-trips any note path through a URL-safe id of its own prefix', () => {
        const ref = {chatId: '8e2f8deb-66a4', messageId: 'msg-1', path: '笔记/第一章 [草稿]?#.md'}
        const id = chatChangeTabId(ref)
        expect(id).toMatch(/^chat-change-[A-Za-z0-9_-]+$/)
        expect(chatChangeOf(id)).toEqual(ref)
    })

    it('reads other ids as no change', () => {
        expect(chatChangeOf('diff-eyJ4Ijp9')).toBeUndefined()
        expect(chatChangeOf('chat-change-not*json')).toBeUndefined()
        expect(chatChangeOf(`chat-change-${btoa('[1,2,3]')}`)).toBeUndefined()
    })
})
