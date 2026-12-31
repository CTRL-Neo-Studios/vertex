// Every view and dialog the other trials don't show: what's still divided by a line, cut at an edge or boxed in a box. Scratch vault only.
import {useOverlay} from '#imports'
import {stateClient} from '~/utils/stateClient'
import {registeredCommands} from '~/utils/commands'
import {chatClient} from '../layers/chat/app/lib/client'
import {chatChangeTabId} from '../layers/chat/app/lib/changes'
import {diffTabId} from '../layers/git/app/lib/diff'
import ChatContext from '../layers/chat/app/components/ContextModal.vue'
import ChatName from '../layers/chat/app/components/NameModal.vue'
import CloneModal from '../layers/git/app/components/CloneModal.vue'
import SignInModal from '../layers/git/app/components/SignInModal.vue'
import AskModal from '../layers/workflows/app/components/AskModal.vue'
import TrustModal from '../layers/workflows/app/components/TrustModal.vue'
import DeleteFiles from '~/components/Modals/DeleteFilesModal.vue'
import FileConflict from '~/components/Modals/FileConflictModal.vue'
import NewFile from '~/components/Modals/NewFileModal.vue'
import PluginInstall from '~/components/Modals/PluginInstallModal.vue'
import UpdateLinks from '~/components/Modals/UpdateLinksModal.vue'
import VaultPick from '~/components/Modals/VaultPickModal.vue'
import {edges, lines} from '~/ux-look'

const BEFORE = 'There was a small brass bell on the pier.\n\nNobody ever rang it.\n', AFTER = 'There was a small brass bell on the pier.\n\nNobody had ever rung it, as far as anyone knew.\n\nThe night boat came anyway.\n'
const chat = {version: 1, id: crypto.randomUUID(), title: 'The bell on the pier', folder: '', created: Date.now(), updated: Date.now(), mode: 'write', messages: [
    {id: 'a', role: 'user', parts: [{type: 'text', text: 'Make it clear that nobody rings the bell.'}], metadata: {createdAt: Date.now(), notes: ['Drafts/The night ferry.md']}},
    {id: 'b', role: 'assistant', parts: [
        {type: 'reasoning', text: 'The bell should stay silent, but known.', state: 'done'},
        {type: 'text', text: 'I changed two notes. The **night boat** still comes when the man takes off his cap.\n\n| Note | Change |\n| --- | --- |\n| The night ferry | The bell |\n| Glass beach | A line |\n\n> He can’t see it from there.'},
    ], metadata: {createdAt: Date.now(), changes: [
        {path: 'Drafts/The night ferry.md', before: BEFORE, after: AFTER, state: 'pending'},
        {path: 'Drafts/Glass beach.md', before: 'One line.\n', after: 'One line.\nAnd another.\n', state: 'applied'},
        {path: 'Drafts/Lantern.md', before: null, after: '# Lantern\n', state: 'pending'},
    ], requests: [{profileId: 'none', modelId: 'harbour-1', startedAt: Date.now() - 4000, finishedAt: Date.now(), finishReason: 'stop', prompt: 'You help with notes.', notes: [{path: 'Drafts/The night ferry.md', chars: 2100}], tools: {loaded: ['readNote', 'editNote'], deferred: ['search']}}]}},
    {id: 'c', role: 'user', parts: [{type: 'text', text: 'And who should mend the lamp?'}]},
    {id: 'd', role: 'assistant', parts: [{type: 'tool-askUser', toolCallId: 't', state: 'input-available', input: {questions: [
        {question: 'Who mends the lamp?', options: [{label: 'The keeper'}, {label: 'The deckhand'}, {label: 'Nobody'}]}, {question: 'Is it still lit at the end?'},
    ]}}]},
]}

/** `probe(at)` instead: something else to do at every view and dialog (silent.js). */
export default async function rest(helpers, probe) {
    const {win, root, find, all, part, until, pause, shot, report, size, check, pluginSession, update, key} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    await until(() => pluginSession() && part('files'), 'workspace')
    const {tabs, index, session, views} = pluginSession(), overlay = useOverlay()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    const problems = [], kept = {}
    const see = async (at, wait = 500) => {
        await pause(wait)
        if (probe) return probe(at)
        const {cuts, bars} = edges(), found = lines()
        await report({audit: at, cuts, bars, lines: found})
        await shot(`rest-${at}`)
        for (const line of Object.keys(found)) (kept[line] ??= []).push(at)
        // A Base's rows go under its own header, which stays.
        const cut = cuts.filter(edge => !(at.startsWith('base') && edge.endsWith(': top')))
        if (cut.length || bars.length) problems.push({at, cut, bars})
    }
    const fileOf = path => index.byPath(`${session.rootPath}/${path}`)
    const open = async path => {
        await until(() => fileOf(path), path)
        await tabs.open(fileOf(path).uuid)
        await until(() => tabs.active() === fileOf(path).uuid, `${path} open`)
    }
    const button = (label, within = document) => [...within.querySelectorAll('button')].find(el => el.innerText.trim().startsWith(label) || el.ariaLabel === label)
    const scroller = el => [el, ...el.querySelectorAll('*')].find(at => at.scrollHeight > at.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(at).overflowY))
    await size(1240, 780)

    // Git: a file's changes, a commit's, the history narrow and wide, and the panel.
    if (views.show('git')) await until(() => find('[data-git-file]'), 'Git panel')
    await tabs.open(diffTabId({top: session.rootPath, path: 'Drafts/The night ferry.md', side: 'worktree'}), 'git-diff')
    await until(() => find('[data-diff-layout]'), 'diff')
    await see('git-diff')
    views.show('gitHistory')
    await until(() => all('[data-commit]').length > 5, 'history')
    all('[data-commit]')[2].click()
    await until(() => find('[data-commit-file]'), 'commit details')
    find('[data-git-history]').scrollTop = 200
    await see('git-history')
    await size(820, 640)
    await see('git-history-narrow')
    await size(1240, 780)
    find('[data-git-commit] button').click()
    views.show('files')

    // Chat: messages, staged changes, a question, one change's own tab, and the side panel.
    await chatClient.write(session.rootPath, 'app', chat)
    await tabs.open(chat.id, 'chat')
    await until(() => document.body.innerText.includes('Who mends the lamp?'), 'chat')
    await see('chat')
    const thread = scroller(part('sheet'))
    if (thread) thread.scrollTop = 0
    await see('chat-top')
    const latest = find('[data-slot=autoScroll]')?.getBoundingClientRect()
    check(probe || latest && document.elementFromPoint(latest.x + latest.width / 2, latest.y + latest.height / 2)?.closest('[data-slot=autoScroll]'), 'jump to latest is behind the prompt')
    await tabs.open(chatChangeTabId({chatId: chat.id, messageId: 'b', path: 'Drafts/The night ferry.md'}), 'chat-change')
    await until(() => find('[data-diff-layout]'), 'chat change')
    await see('chat-change')

    // Bases, each layout, then its menus and the same base in a note.
    await open('Boats.base')
    await until(() => document.body.innerText.includes('Kittiwake'), 'base')
    await see('base-table')
    const page = part('sheet')
    if (scroller(page)) scroller(page).scrollTop = 120
    await see('base-table-scrolled')
    for (const [menu, name] of [['Sort', 'sort'], ['Group', 'group'], ['Filter', 'filter'], ['Properties', 'properties'], ['Register', 'views']]) {
        const el = button(menu, page)
        if (!el) { await report({missing: menu}); continue }
        el.click()
        await until(() => find('[data-reka-popper-content-wrapper]'), `${menu} menu`)
        await see(`base-menu-${name}`, 350)
        key('Escape')
        // The real pointer can rest on something with a tooltip.
        await until(() => !find('[data-reka-popper-content-wrapper]:not(:has([role=tooltip]))'), `${menu} closed`)
    }
    for (const view of ['By state', 'Cards', 'List', 'Board']) {
        ;['Register', 'By state', 'Cards', 'List', 'Board'].map(name => button(name, page)).find(el => el).click()
        const menu = () => find('[data-reka-popper-content-wrapper]:not(:has([role=tooltip]))')
        await until(menu, 'views menu')
        const name = [...menu().querySelectorAll('span')].find(el => el.innerText.trim() === view)
        check(name, `${view} in the views menu`)
        name.click()
        await pause(200)
        key('Escape')
        await until(() => !find('[data-reka-popper-content-wrapper]') && button(view, page), view)
        await see(`base-${view.toLowerCase().replace(' ', '-')}`)
    }

    // Files with a view of their own.
    for (const [path, name, ready] of [['Boards/Crossing.canvas', 'canvas', '.jc-controls'], ['Boards/File a crossing.workflow', 'workflow', '.workflow-viewer button'],
        ['Boards/Harbour mark.png', 'image', '[data-part=sheet] img'], ['Boards/Tides.tex', 'latex', '.math-document']]) {
        await open(path)
        await until(() => find(ready), name)
        await see(name, 1200)
    }
    await open('Research/Chart room.md')
    await until(() => document.body.innerText.includes('Low water') && find('[data-part=editor] svg'), 'note with everything')
    await see('note', 900)
    part('paper').scrollTop = 620
    await see('note-middle', 900)
    part('paper').scrollTop = 1500
    await see('note-end', 900)

    // Navigator, with its folders and tags.
    if (views.show('navigator:navigator') || views.show('navigator')) {
        await size(1240, 780)
        await see('navigator', 900)
        const list = scroller(part('left'))
        if (list) list.scrollTop = 90
        await see('navigator-scrolled')
        find('[data-part=navigator] [data-key="folder:Boats"]').click()
        await until(() => find('[data-part=navigator-list] [data-id]'), 'navigator list')
        await see('navigator-list', 900)
        button('Open in tab', part('left')).click()
        await until(() => part('sheet').querySelector('[data-part=navigator-list] [data-id]'), 'navigator tab')
        await see('navigator-tab', 900)
    } else await report({missing: 'navigator'})
    views.show('files')

    // Dialogs: a plain one, forms, long bodies.
    const dialog = async (name, component, props = {}) => {
        const shown = overlay.create(component, {destroyOnClose: true})
        void shown.open(props)
        await until(() => find('[role=dialog]'), name)
        await see(`dialog-${name}`, 350)
        const body = scroller(find('[role=dialog]'))
        if (body) {
            body.scrollTop = 60
            await see(`dialog-${name}-scrolled`, 250)
        }
        shown.close()
        await until(() => !find('[role=dialog]'), `${name} closed`)
    }
    const ferry = fileOf('Drafts/The night ferry.md')
    await dialog('delete', DeleteFiles, {fileIndexIds: [ferry.uuid, fileOf('Boats.base').uuid]})
    await dialog('new', NewFile, {asFolder: false, asLevel: 'same', fileExt: 'md'})
    await dialog('conflict', FileConflict, {name: 'The night ferry.md', folder: 'Drafts', existing: {modified: Date.now(), size: 2100}, incoming: {modified: Date.now() - 9e6, size: 1800}, remaining: 2})
    await dialog('links', UpdateLinks, {fileName: 'North Harbour', referencingFiles: ['Drafts/The night ferry.md', 'Drafts/Winter light.md'], linkCount: 3, canRemember: true})
    await dialog('pick', VaultPick, {title: 'Choose notes', kind: 'file', multiple: true, sessionId: session.uuid})
    await dialog('install', PluginInstall, {manifest: {id: 'tide-table', name: 'Tide Table', version: '1.2.0', apiVersion: 1, permissions: ['network'], author: 'Harbour Office', description: 'Tides beside your notes.'}, errors: [],
        resolved: {source: 'https://example.com/tide-table', origin: 'https://example.com', version: '1.2.0'}, claimed: null, readme: Array.from({length: 24}, (_, i) => `Line ${i + 1} of what this plugin does.`).join('\n\n'), global: {}, workspace: null})
    await dialog('chat-context', ChatContext, {messages: chat.messages, title: chat.title, focus: 'b'})
    await dialog('chat-name', ChatName, {modalTitle: 'Rename chat', label: 'Name', value: chat.title})
    await dialog('clone', CloneModal)
    await dialog('sign-in', SignInModal, {hosts: [{host: 'example.com', username: 'office'}], saved: []})
    await dialog('ask', AskModal, {name: 'File a crossing', kind: 'choice', question: 'Which boat?', choices: ['Marram', 'Kittiwake', 'Dunlin']})
    await dialog('trust', TrustModal, {name: 'File a crossing', file: `${session.rootPath}/Boards/File a crossing.workflow`, root: session.rootPath,
        capabilities: [{id: 'fs', mutates: true, label: 'Change files', description: 'Create, rename, move, copy, trash and edit notes.'}, {id: 'index', mutates: false, label: 'Read the vault', description: 'Find notes and files.'}],
        plan: {dry: true, result: {status: 'done'}, ops: [{kind: 'move', why: 'rename', from: 'Drafts/Glass beach.md', to: 'Drafts/Beach.md'}, {kind: 'write', why: 'text', path: 'Research/Log.md', before: 'One\n', after: 'Two\n'}]}})
    registeredCommands.get('plugins.compose')?.run()
    if (find('[role=dialog]') || await until(() => find('[role=dialog]'), 'composition').then(() => true, () => false)) {
        await see('dialog-compose')
        key('Escape')
        await until(() => !find('[role=dialog]'), 'composition closed')
    } else await report({missing: 'composition'})

    // Menus: a file's, and a searchable list.
    const row = find('[data-part=files] [role=treeitem] [data-id]') ?? find('[data-part=files] [role=treeitem]')
    const box = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: box.left + 30, clientY: box.top + 8}))
    await until(() => find('[role=menu]'), 'file menu')
    await see('menu-file', 300)
    key('Escape')
    await until(() => !find('[role=menu]'), 'file menu closed')

    if (probe) return
    // By day: the ones with most drawn in them.
    await update(settings => { settings.themeConfig.colorMode = 'light' })
    await until(() => !root.classList.contains('dark'), 'day')
    for (const [name, go] of [['chat', () => tabs.open(chat.id, 'chat')], ['base', () => open('Boats.base')], ['note', () => open('Research/Chart room.md')], ['workflow', () => open('Boards/File a crossing.workflow')]]) {
        await go()
        await see(`day-${name}`, 1200)
    }
    views.show('gitHistory')
    all('[data-commit]')[1]?.click()
    await see('day-git-history')
    await report({kept})
    check(!problems.length, JSON.stringify(problems))
    await report({finished: true})
    await stateClient.quit()
}
