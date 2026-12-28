import {ref} from 'vue'
import {EditorView} from '@codemirror/view'
import {EditorState} from '@codemirror/state'
import {syntaxTree} from '@codemirror/language'
import {stateClient} from '~/utils/stateClient'
import {pluginSession, pluginStates, trialHost} from '~/utils/plugins/runtime'
import {slashItems, codeBlocks} from '~/utils/contributions'
import {bindings, feeds} from './observe'

function check(ok, message) {
    if (!ok) throw new Error(message)
}
async function permissions() {
    check((await stateClient.getSettings()).language === 'en', 'settings unavailable')
    const denied = await stateClient.pluginsWaitingRestart().then(() => '', String)
    check(/not allowed|denied|forbidden/i.test(denied), `session ACL: ${denied}`)
}

export async function exercise(app, report, until) {
    const candidate = null
    const r1 = null
    const host = trialHost()
    const editor = () => pluginSession()?.editor.viewOf(pluginSession().tabs.active())
    const block = () => document.querySelector('[data-stat-block]')?.innerText.includes('Armor Class')
    await until(() => editor() && block(), 'loaded note with localized Stat Block')
    const {simplified} = await report({session: Math.round(performance.now())})
    const {basesApi} = await import('#layers/bases-map/app/plugin')
    const peer = globalThis.r0Witness
    check(peer.bases && peer.bases === basesApi(), 'installed witness and bundled Bases Map disagree')
    check(peer.ref === ref && peer.EditorView === EditorView && peer.EditorState === EditorState, 'module identity')
    await permissions()
    const session = pluginSession()
    const task = session.index.files().find(f => f.relativePath === 'Task.md')
    check(task && pluginStates().get('tasks').status === 'active' && !feeds.size && pluginStates().get('furball').status === 'off', 'Tasks before Furball')
    if (r1) {
        r1.contributions('tasks', true)
        await r1.live(1, until)
    }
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
    if (r1) {
        const state = pluginStates().get('witness')
        check(state?.status === 'active' && state.issues?.[0]?.kind === 'incompatible', 'optional mismatch blocked witness or went undiagnosed')
        await r1.checkAgenda()
    }
    const reapply = () => app.runWithContext(() => host.apply(m => active.includes(m.id)))
    if (simplified || r1) {
        const start = performance.now()
        if (r1) r1.contributions('furball', true)
        for (let i = 1; i <= 20; i++) {
            const previous = feed()
            if (r1) {
                await host.stopPlugin('furball')
                await until(() => !feeds.size && !pluginStates().has('furball'), `withdraw Furball ${i}`)
                check(bindings.added === i && bindings.removed === i, `withdrawal count ${i}`)
                r1.contributions('furball', false)
                await reapply()
                await until(() => title() === 'Revised', `reload Furball ${i}`)
                r1.contributions('furball', true)
            } else await candidate.replace('furball')
            check(feeds.size === 1 && feed() !== previous && bindings.added === i + 1 && bindings.removed === i && title() === 'Revised', `rebind ${i}`)
        }
        await report({bindings, rebindMs: performance.now() - start})
    }

    const view = editor()
    const dice = () => syntaxTree(view.state).toString().includes('DiceRoll')
    const button = view.dom.querySelector('[data-dice-roll="2d6+3"]')
    check(dice() && button, 'inline syntax and widget')
    button.click()
    check(button.title && !button.textContent.includes('2d6'), 'roll')
    const before = view.state.doc.toString()
    slashItems.get('stat-block').run(view)
    const saved = view.state.doc.toString()
    check(saved.length > before.length && saved.split('```statblock').length === 3, 'slash insertion')
    if (candidate || r1) {
        const style = () => document.querySelector('style[data-plugin="stat-block"]')
        check(style(), 'missing stylesheet')
        if (r1) await host.stopPlugin('stat-block')
        else {
            host.detach('stat-block')
            await candidate.settled()
        }
        await until(() => !dice() && !document.querySelector('[data-stat-block]') && !style(), 'editor cleanup')
        check(!codeBlocks.get('statblock') && !slashItems.get('stat-block'), 'stale contributions')
        check(editor() === view && view.state.doc.toString() === saved, 'editor changed on detach')
        await reapply()
        await candidate?.settled()
        await until(() => block() && dice() && style(), 'editor reactivation')
        check(codeBlocks.get('statblock') && slashItems.get('stat-block'), 'missing contributions on reactivation')
        check(editor() === view && view.state.doc.toString() === saved, 'editor changed on reactivation')
        if (candidate) await report({lifecycle: await candidate.lifecycle()})
    }
    if (simplified || r1) {
        const previous = feed()
        const added = bindings.added
        await rename('New session')
        await until(() => title() === 'New session', 'task update after provider reload')
        await app.$router.push('/')
        await until(() => !pluginSession() && !feeds.size, 'session disposal')
        check(bindings.removed === added, 'stale session subscription')
        if (r1) {
            await r1.idle(until)
            r1.contributions('tasks', true)
            r1.contributions('furball', true)
        }
        await app.$router.push('/loading')
        await until(() => pluginSession() && pluginSession() !== session && title() === 'New session', 'session restart')
        check(feeds.size === 1 && feed() !== previous && bindings.added === added + 1 && bindings.removed === added, 'duplicate session source')
        await report({bindings, title: title()})
        if (r1) {
            await r1.live(2, until)
            await host.stopPlugin('tasks')
            await until(() => !feeds.size && !pluginStates().has('tasks'), 'stop Tasks')
            check(bindings.added === bindings.removed, 'unbalanced source registrations')
            await r1.idle(until)
            r1.contributions('tasks', false)
            r1.contributions('furball', true)
            await report({bindings, tasks: 'no feed, commands, file type, CSS, reminder polls or index watcher'})
        }
    }
    await permissions()
    await report({acl: 'settings allowed, restart query denied before and after', editor: candidate || r1 ? 'same view and text after reload' : 'roll and slash'})
}
