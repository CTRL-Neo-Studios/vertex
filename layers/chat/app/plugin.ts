import {h} from 'vue'
import type {PaletteItem, PanelViewContext, PluginContext, PluginMenuItem, SessionContext, TabProps} from '#shared/plugin/api'
import {definePlugin} from '#shared/plugin/api'
import {bestMatches} from '#shared/plugin/text'
import type {ChatConfig, ChatHit, ChatSummary} from '../shared/types'
import type {ChatApi} from './api'
import {chatSummaryOf, useChats} from './lib/chats'
import {useChatActions} from './lib/actions'
import {chatChangeOf} from './lib/changes'
import {registerTool} from './lib/tools'

let ctx: PluginContext<ChatConfig> | undefined
/**
 * The plugin's context, for its components and lib (they work only while it runs): its config, and other plugins'
 * APIs (its models are AI's; replies draw ```mermaid with mermaid's; `runWorkflow` runs workflows').
 */
export const chatContext = () => ctx!

/** A ref: a reopened chat's tab is drawn before the session starts, and gets its name then. */
const session = shallowRef<SessionContext>()
/** What a chat's tab needs of the session, from `onSession`. */
let tabs: Pick<ReturnType<typeof useChats>, 'liveChat' | 'showInSidePanel'> & Pick<ReturnType<typeof useChatActions>, 'chatActions'> | undefined
/**
 * This window's session, for the components inside chat's views (the views and tabs get it as their `session` prop);
 * `undefined` until it starts and after it ends.
 */
export const chatSession = () => session.value

/** Whether AI is on and chat with it (chat requires AI, so its API is there while chat runs). */
const chatOn = () => !!ctx?.use('ai')?.featureOn('chat')
const chatViewOn = (c: PanelViewContext) => c.isWorkspace && chatOn()

export default definePlugin<ChatConfig>({
    setup(context) {
        ctx = context
        context.use('ai')?.registerFeature({id: 'chat', label: 'plugins.chat.feature.label', description: 'plugins.chat.feature.description', info: 'plugins.chat.feature.info'})
        context.provide({chatsInWorkspace: () => context.config.value.storage === 'workspace', registerTool} satisfies ChatApi)
        // Tool feedback (`toolFeedback`), kept on this computer for the user to review.
        context.settings.page({id: 'chat', label: 'plugins.chat.settings.nav', component: () => import('./components/Settings.vue')})
        context.views.panel({
            id: 'chats', label: 'plugins.chat.chats', icon: 'i-lucide-messages-square', defaultArea: 'left',
            when: chatViewOn,
            // Search beside the Chats view searches chats, in the palette (whose button it is).
            search: () => context.use('palette')?.openGroup('chats'),
            component: () => import('./components/ListPanel.vue'),
        })
        context.views.panel({
            id: 'chat', label: 'plugins.chat.chat', icon: 'i-lucide-message-square', defaultArea: 'right',
            when: chatViewOn,
            component: () => import('./components/SidePanelView.vue'),
        })
        const {t} = useNuxtApp().$i18n
        // A chat in a tab (the id is the chat's), reopened after a relaunch.
        context.views.tabKind({
            kind: 'chat',
            describe(id) {
                return {label: (session.value && chatSummaryOf(session.value, id)?.title) || t('plugins.chat.untitled'), icon: 'i-lucide-message-square'}
            },
            persist: true,
            menu(id) {
                const chat = session.value && chatSummaryOf(session.value, id)
                return chat && tabs ? tabs.chatActions(chat, 'tab') as PluginMenuItem[][] : []
            },
            async preview(id) {
                const last = (await tabs?.liveChat(id))?.messages.at(-1)
                return last?.parts.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
            },
            panel: {view: 'chat', show: id => tabs?.showInSidePanel(id)},
            // ChatView takes the chat as `chatId`, as the Chat view draws it too.
            component: async () => {
                const {default: ChatView} = await import('./components/View.vue')
                return (props: TabProps) => h(ChatView, {chatId: props.id})
            },
        })
        // A Write-mode change's diff (`useChats.openChange`; the id is `chatChangeTabId`'s).
        context.views.tabKind({
            kind: 'chat-change',
            describe(id) {
                const change = chatChangeOf(id)
                return change && {label: t('plugins.chat.changes.tabTitle', {name: change.path.slice(change.path.lastIndexOf('/') + 1)}), icon: 'i-lucide-sparkles'}
            },
            component: () => import('./components/ChangeView.vue'),
        })
        context.onSession((s) => {
            session.value = s
            onScopeDispose(() => {
                if (session.value === s) session.value = tabs = undefined
            })
            if (!s.session.workspaceSession) return
            const {root, index, refresh, search, syncExternal, askInChat, liveChat, showInSidePanel, openInTab} = useChats(s)
            // A chat's tab takes its name from the index, which only the Chats view used to read.
            watch(() => !index.value && s.tabs.list().some(tab => tab.kind === 'chat'), needed => { if (needed) void refresh() }, {immediate: true})
            // Chats synced in from elsewhere (the index ignores `.vertex/`): one refresh per burst.
            const changed = new Set<string>()
            const flush = useDebounceFn(() => {
                const paths = [...changed]
                changed.clear()
                return syncExternal(paths)
            }, 500)
            s.watch('.vertex/chats/', (paths) => {
                for (const path of paths) changed.add(path)
                void flush()
            })
            // File → New Chat: opens it in a tab; a locked vault or a failure shows as a toast (useChatActions.run).
            const {run, chatTitle, newChat, chatActions} = useChatActions(s)
            tabs = {liveChat, showInSidePanel, chatActions}
            // The palette's Chats: the last ones, or those whose title or messages have the query.
            const chatItem = (chat: ChatSummary): PaletteItem => ({
                id: chat.id, label: chatTitle(chat), icon: 'i-lucide-message-square', meta: chat.folder, verb: t('plugins.chat.open'),
                onSelect: () => run(() => openInTab(chat.id)),
                actions: () => chatActions(chat) as PluginMenuItem[][],
            })
            watchEffect(onCleanup => {
                if (!chatOn()) return
                onCleanup(context.commands.paletteGroup({
                    id: 'chats', label: () => t('plugins.chat.chats'), tab: true, order: 60,
                    items() {
                        // Read the first time it's looked at, not with every window.
                        if (!index.value) void refresh()
                        return [...index.value?.chats ?? []].sort((a, b) => b.updated - a.updated).slice(0, 50).map(chatItem)
                    },
                    async search(query, {limit}) {
                        if (!index.value) await refresh()
                        const chats = index.value?.chats ?? [], byId = new Map(chats.map(chat => [chat.id, chat]))
                        const {found, loose} = bestMatches(chats, query, chatTitle, limit)
                        const titles = loose ? [] : found.map(chatItem)
                        // A locked store has titles neither: `refresh` left the index empty.
                        const hits: ChatHit[] = query.length > 1 && chats.length ? await search(query) : []
                        return [...titles, ...hits.flatMap(({id, snippet}) => {
                            const chat = byId.get(id)
                            return chat ? [{...chatItem(chat), id: `message:${id}`, label: snippet, icon: 'i-lucide-text-search', meta: chatTitle(chat)}] : []
                        })].slice(0, limit)
                    },
                }))
            })
            context.commands.register({
                id: 'new',
                label: 'plugins.chat.commandNewChat',
                icon: 'i-lucide-message-square-plus',
                palette: true,
                accelerator: 'CmdOrCtrl+Shift+L',
                menu: {section: 'file', group: 0},
                enabled: chatOn,
                run: () => newChat(),
            })
            // Ask in chat in the note's right-click menu: the selection, quoted with the note, into the chat's prompt.
            context.editor.noteMenuItem({
                id: 'ask-in-chat',
                items: ({host, selection}) => (root.value && chatOn() ? [{
                    label: t('plugins.chat.askInChat'), icon: 'i-lucide-message-square-quote', disabled: !selection,
                    onSelect: () => askInChat(selection, host.notePath),
                }] : []),
            })
        })
    },
})
