import type {ChatChange, VertexChatMessage} from "../../shared/types";
import type {SessionContext} from "#shared/plugin/api";
import {vaultPath} from "#shared/plugin/vault";

/** UTF-8 text as URL-safe base64 without padding. */
const toBase64Url = (text: string) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
/** The text {@link toBase64Url} encoded; throws on input that isn't. */
const fromBase64Url = (text: string) =>
    new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)))

/** Which staged change a diff tab shows: `path` in the changes of `messageId` in `chatId`. */
export interface ChatChangeRef {
    chatId: string
    messageId: string
    path: string
}

const TAB_PREFIX = 'chat-change-'

/**
 * A `chat-change` tab's id (prefixed, as tab ids are unique among all tabs, like git's `diffTabId`): the whole
 * reference, URL-safe, so the page shows it from the route alone and the same change opens the same tab.
 */
export const chatChangeTabId = (ref: ChatChangeRef) => TAB_PREFIX + toBase64Url(JSON.stringify([ref.chatId, ref.messageId, ref.path]))

/** The change a tab id names; `undefined` for any other id. */
export function chatChangeOf(id: string): ChatChangeRef | undefined {
    if (!id.startsWith(TAB_PREFIX)) return undefined
    try {
        const [chatId, messageId, path] = JSON.parse(fromBase64Url(id.slice(TAB_PREFIX.length))) as unknown[]
        return typeof chatId === 'string' && typeof messageId === 'string' && typeof path === 'string' ? {chatId, messageId, path} : undefined
    } catch {
        return undefined
    }
}

/**
 * The path a model gave for a new note, checked: workspace-relative (leading slashes dropped), nothing under a dot
 * folder (the index never shows those), `.md` added unless it's there. Throws a reason the model can act on.
 */
export function newNotePath(path: string): string {
    const relative = vaultPath(path.trim().replace(/^\/+/, ''))
    if (!relative) throw new Error('A new note needs a path, e.g. "Folder/Note.md".')
    if (relative.split('/').some(s => s.startsWith('.'))) throw new Error(`"${relative}" is inside a hidden folder.`)
    return /\.md$/i.test(relative) ? relative : `${relative}.md`
}

/** A review can outlive the session. Check its path and text, then guard the write with the current revision. */
export async function applyReviewedEdit(documents: Pick<SessionContext['documents'], 'read' | 'apply'>, uuid: string, path: string, expected: string, text: string, label: string) {
    try {
        const snapshot = await documents.read(uuid)
        if (snapshot.path.replace(/\\/g, '/') !== path || snapshot.text !== expected) return false
        await documents.apply([{snapshot, text}], label)
        return true
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'conflict') return false
        throw error
    }
}

const OUTCOMES: Record<ChatChange['state'], string> = {
    pending: 'not reviewed yet',
    applied: 'applied by the user',
    discarded: 'discarded by the user',
    conflict: 'not applied: the note changed after you staged it',
    undone: 'applied, then undone',
}

/** What became of the conversation's staged changes (the latest per note), for the model; '' when there were none. */
export function changesSummary(messages: VertexChatMessage[]): string {
    const latest = new Map<string, ChatChange>()
    for (const change of messages.flatMap(m => m.metadata?.changes ?? [])) latest.set(change.path, change)
    if (!latest.size) return ''
    const lines = [...latest.values()].map(c => `- "${c.path}"${c.before === null ? ' (new note)' : ''}: ${OUTCOMES[c.state]}`)
    return `Your earlier staged changes and what became of them:\n${lines.join('\n')}`
}
