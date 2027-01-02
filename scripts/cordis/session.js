import {ref} from 'vue'
import {EditorView} from '@codemirror/view'
import {EditorState} from '@codemirror/state'
import {syntaxTree} from '@codemirror/language'
import {stateClient} from '~/utils/stateClient'
import {pluginSession, pluginStates, trialHost} from '~/utils/plugins/runtime'
import {redo, undo} from '@codemirror/commands'
import {slashItems, codeBlocks} from '~/utils/editor'
import {bindings, feeds} from './observe'
import * as r1 from './r1'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

export async function exercise(app, report, until, timing = false) {
    const host = trialHost()
    const editor = () => pluginSession()?.editor.viewOf(pluginSession().tabs.active())
    const block = () => document.querySelector('[data-stat-block]')?.innerText.includes('Armor Class')
    await until(() => editor() && block(), 'loaded note with localized Stat Block')
    if (timing) await report({session: Math.round(performance.now())})
    const {basesApi} = await import('#layers/bases-map/app/plugin')
    const peer = globalThis.cordisWitness
    check(peer.bases && peer.bases === basesApi(), 'installed witness and bundled Bases Map disagree')
    check(peer.ref === ref && peer.EditorView === EditorView && peer.EditorState === EditorState, 'module identity')
    const session = pluginSession()
    const task = session.index.files().find(f => f.relativePath === 'Task.md')
    check(task && pluginStates().get('tasks').status === 'active' && !feeds.size && pluginStates().get('furball').status === 'off', 'Tasks before Furball')
    r1.contributions('tasks', true)
    if (!timing) await r1.live(1, until)
    const settings = await stateClient.getSettings()
    settings.plugins.enabled.furball = true
    await stateClient.setSettings(settings)
    const feed = () => feeds.values().next().value
    const title = () => feed()?.items()[0]?.title
    await until(() => pluginStates().get('furball')?.status === 'active' && title() === 'Read the letter', 'late Furball registration')
    check(feeds.size === 1 && bindings.added === 1 && bindings.removed === 0, 'duplicate initial subscription')
    const original = await session.files.vault().read('Task.md')
    const rename = name => session.files.write(task.uuid, original.replace('Read the letter', name))
    await rename('Revised')
    await until(() => title() === 'Revised', 'reactive task update')
    const active = [...pluginStates()].filter(([, s]) => s.status === 'active').map(([id]) => id).sort()
    await report({active, modules: 'shared', title: title()})
    if (timing) return
    const snapshot = globalThis.vertexPluginInventory()
    const companion = snapshot.services.find(s => s.key === 'companion@1')
    check(companion?.provider === 'furball' && companion.events.includes('onNudge') && companion.consumers.includes('tasks'), 'installed companion contract')
    check(snapshot.plugins.some(p => p.id === 'tasks' && p.source === 'workspace' && p.permissions.includes('notifications')), 'installed Tasks permissions')
    check(snapshot.excluded.some(p => p.id === 'altered' && p.reason === 'notAccepted'), 'modified workspace pin not diagnosed')
    const state = pluginStates().get('witness')
    check(state?.status === 'active' && state.issues?.some(issue => issue.kind === 'incompatible'), 'optional mismatch blocked witness or went undiagnosed')
    await r1.checkAgenda(report)
    const letOut = session.commands.list().find(command => command.id === 'furball:let-out')
    letOut.run()
    check(!letOut.enabled(), 'Furball desktop opening did not acquire ownership')
    await until(() => letOut.enabled(), 'Furball desktop channel closed')
    const reapply = () => app.runWithContext(() => host.apply(m => active.includes(m.id)))
    const start = performance.now()
    r1.contributions('furball', true)
    for (let i = 1; i <= 20; i++) {
        const previous = feed()
        await host.stopPlugin('furball')
        await until(() => !feeds.size && !pluginStates().has('furball'), `withdraw Furball ${i}`)
        check(bindings.added === i && bindings.removed === i, `withdrawal count ${i}`)
        r1.contributions('furball', false)
        await reapply()
        await until(() => title() === 'Revised', `reload Furball ${i}`)
        r1.contributions('furball', true)
        check(feeds.size === 1 && feed() !== previous && bindings.added === i + 1 && bindings.removed === i && title() === 'Revised', `rebind ${i}`)
    }
    await report({bindings, rebindMs: performance.now() - start})

    const view = editor()
    const dice = () => syntaxTree(view.state).toString().includes('DiceRoll')
    const button = view.dom.querySelector('[data-dice-roll="2d6+3"]')
    check(dice() && button, 'inline syntax and widget')
    button.click()
    check(button.title && !button.textContent.includes('2d6'), 'roll')
    const before = view.state.doc.toString()
    slashItems.get('stat-block').run(view)
    const saved = view.state.doc.toString()
    view.focus()
    const selection = view.state.selection
    check(saved.length > before.length && saved.split('```statblock').length === 3, 'slash insertion')
    const style = () => document.querySelector('style[data-plugin="stat-block"]')
    check(style(), 'missing stylesheet')
    await host.stopPlugin('stat-block')
    await until(() => !dice() && !document.querySelector('[data-stat-block]') && !style(), 'editor cleanup')
    check(!codeBlocks.get('statblock') && !slashItems.get('stat-block'), 'stale contributions')
    check(editor() === view && view.state.doc.toString() === saved, 'editor changed on detach')
    await reapply()
    await until(() => block() && dice() && style(), 'editor reactivation')
    check(codeBlocks.get('statblock') && slashItems.get('stat-block'), 'missing contributions on reactivation')
    check(editor() === view && view.state.doc.toString() === saved, 'editor changed on reactivation')
    check(view.hasFocus && view.state.selection.eq(selection), 'focus or selection lost during reconfiguration')
    check(undo(view) && view.state.doc.toString() === before && redo(view) && view.state.doc.toString() === saved, 'slash undo or redo lost across reconfiguration')
    // A bad installed renderer must be contained and attributed; the rest of this editor still works.
    const unregister = peer.brokenBlock()
    const failure = '\n\n```witness-error\nbody\n```\n'
    view.dispatch({changes: {from: 0, insert: failure}, selection: {anchor: 0}, scrollIntoView: true})
    await until(() => view.dom.innerText.includes('intentional block failure') && view.dom.innerText.includes('Witness'), 'named plugin error boundary')
    unregister()
    await until(() => !view.dom.innerText.includes('intentional block failure'), 'disposed failing renderer')
    check(editor() === view && undo(view) && view.state.doc.toString() === saved, 'renderer failure damaged editor history')
    await report({r5Lifecycle: 'same view, focus, selection, undo/redo and isolated renderer failure'})
    const {editorChecks} = await import('./r5-editor')
    await editorChecks(session, report, until)

    const {workspace} = await import('./r4')
    await workspace(session, feed(), report, until)
    const {installedTasks} = await import('./r7-tasks')
    await installedTasks(app, session, report, until)

    const previous = feed()
    const added = bindings.added
    await rename('New session')
    await until(() => title() === 'New session', 'task update after provider reload')
    await app.$router.push('/')
    await until(() => !pluginSession() && !feeds.size, 'session disposal')
    check(bindings.removed === added, 'stale session subscription')
    await r1.idle(until)
    r1.contributions('tasks', true)
    // Desktop commands belong to the session, not to the window-level companion service and stylesheet.
    r1.contributions('furball', true, false)
    await app.$router.push('/loading')
    await until(() => pluginSession() && pluginSession() !== session && title() === 'New session', 'session restart')
    r1.contributions('furball', true)
    check(feeds.size === 1 && feed() !== previous && bindings.added === added + 1 && bindings.removed === added, 'duplicate session source')
    await report({bindings, title: title()})
    await r1.live(2, until)
    await report({r6Reminder: {sessions: 2, intercepted: globalThis.cordisAlerts}})
    await host.stopPlugin('tasks')
    await until(() => !feeds.size && !pluginStates().has('tasks'), 'stop Tasks')
    check(bindings.added === bindings.removed, 'unbalanced source registrations')
    await r1.idle(until)
    r1.contributions('tasks', false)
    r1.contributions('furball', true)
    await report({bindings, tasks: 'no feed, commands, file type, CSS, reminder polls or index watcher', editor: 'same view and text after reload'})
}
