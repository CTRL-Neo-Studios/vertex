import {invoke} from '@tauri-apps/api/core'
import {readTextFile} from '@tauri-apps/plugin-fs'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {pluginEntries, workspacePlugins} from '~/utils/plugins/catalog'
import {pluginSession, pluginStates} from '~/utils/plugins/runtime'
import {exercise} from './session'

function check(ok, message) {
    if (!ok) throw new Error(message)
}
const state = id => pluginStates().get(id)
const editor = () => pluginSession()?.editor.viewOf(pluginSession().tabs.active())
const denied = /not allowed|denied|forbidden/i
async function refused(request, reason, message) {
    const error = await request.then(() => '', String)
    check(reason.test(error), `${message}: ${error || 'unexpected success'}`)
}

async function permissions(outside, tasks) {
    check((await stateClient.getSettings()).language === 'en', 'settings unavailable')
    await refused(stateClient.pluginsWaitingRestart(), denied, 'session restart query')
    // Go through IPC even if the browser cached permission. Never request or send a notification.
    const status = invoke('plugin:notification|is_permission_granted')
    if (tasks) await status
    else await refused(status, denied, 'Tasks off but notification command granted')
    await refused(readTextFile(outside), denied, 'Tauri read outside workspace')
    await refused(vertexInvoke('read_text_files_batch', {paths: [outside]}), /outside what this window may reach/, 'kernel read outside workspace')
}

async function sources(vault, trusted) {
    const own = workspacePlugins()
    const tasks = own.find(p => p.listed.id === 'tasks')?.listed
    const altered = own.find(p => p.listed.id === 'altered')?.listed
    check(tasks?.accepted === trusted && altered?.accepted === false && !globalThis.forbiddenEntry, 'wrong workspace eligibility')
    if (trusted) {
        const pin = (await stateClient.getTrust()).folders[vault].files[altered.pinPath]
        check(pin && pin !== altered.hash, 'modified fixture lacks the old trusted pin')
    }
    for (const {listed} of own) {
        if (!listed.accepted) await refused(vertexInvoke('plugin_read', {id: listed.id, workspace: true}), /changed since it was accepted/, `${listed.id} workspace read`)
    }
    const selected = pluginEntries().filter(e => e.manifest.id === 'tasks')
    check(selected.length === 1 && selected[0].source === (trusted ? 'workspace' : 'global'), 'wrong Tasks entry')
}

function service(revision) {
    check(state('witness')?.status === 'active', 'optional consumer did not start')
    if (revision === 3) {
        check(state('preview')?.status === 'failed' && state('preview').error === 'preview update failed', 'broken provider did not fail')
        check(state('dependent')?.status === 'waiting' && state('dependent').reason.requirement === 'preview@1' && !globalThis.dependentLoaded, 'blocked dependent evaluated')
        check(globalThis.cordisWitness.preview() === undefined, 'failed provider leaked an API')
    } else {
        check(state('preview')?.status === 'active' && state('dependent')?.status === 'active', 'provider or dependent not active')
        check(globalThis.cordisWitness.preview() === revision && globalThis.dependentRevision === revision, 'wrong provider revision')
    }
}

const initial = 'Ordinary note\n'
const edited = initial + 'Edited during development reload\n'
const recovered = edited + 'Edited during failed update\n'
async function update(app, report, until, revision) {
    const view = editor()
    const before = revision === 1 ? initial : edited
    const after = revision === 1 ? edited : recovered
    globalThis.beforeTrialUpdate = id => {
        if (id !== 'preview') return
        delete globalThis.beforeTrialUpdate
        view.dispatch({changes: {from: view.state.doc.length, insert: after.slice(before.length)}})
    }
    await report({update: revision + 1})
    if (revision === 1) return // The real reload resumes in the next webview.
    const retry = () => [...document.querySelectorAll('button')].find(button => button.innerText.trim() === app.$i18n.t('app.plugins.retryReload'))
    await until(() => document.body.innerText.includes(app.$i18n.t('app.plugins.reloadBlocked')) && retry(), 'reload postponed on a read-only note')
    check(editor() === view && view.state.doc.toString() === after, 'edit lost on failed write')
    check(await pluginSession().files.vault().read('Plain.md') === before, 'read-only note changed')
    await report({retry: true, retained: after})
    retry().click()
}

export async function desktop(app, report, until) {
    const {vault, outside, launch, revision} = await report({session: Math.round(performance.now())})
    const expected = revision === 1 ? initial : revision === 2 ? edited : recovered
    await until(() => editor()?.state.doc.toString() === expected, `restore Plain.md at revision ${revision}`)
    check(await pluginSession().files.vault().read('Plain.md') === expected, 'restored note differs from disk')
    service(revision)
    await sources(vault, launch !== 'untrusted')
    const settings = await stateClient.getSettings()
    if (launch === 'updates' && revision === 1) {
        check(state('tasks')?.status === 'off' && !globalThis.taskLoads, 'disabled workspace copy evaluated')
        await permissions(outside, false)
        await until(() => document.body.innerText.includes(app.$i18n.t('app.plugins.workspaceChanged', {count: 1})), 'changed workspace plugin warning')
        settings.plugins.enabled.tasks = true
        await stateClient.setSettings(settings)
        await until(() => state('tasks')?.status === 'active', 'enable workspace Tasks')
    }
    const source = launch === 'untrusted' ? 'global' : 'workspace'
    check(state('tasks')?.status === 'active' && globalThis.taskLoads?.join() === source, `expected only ${source} Tasks`)
    await permissions(outside, true)
    await report({revision, source, note: expected, provider: state('preview').status, dependent: state('dependent').status, outside: 'denied'})
    if (launch === 'untrusted') {
        settings.plugins.enabled.tasks = false
        await stateClient.setSettings(settings) // Settings checks the restart badge and quits.
        return
    }
    if (launch === 'updates' && revision < 3) return update(app, report, until, revision)
    const {navigatorChecks} = await import('./r5-navigator')
    await navigatorChecks(pluginSession(), report, until, launch === 'restart')
    if (launch === 'restart') {
        const {persistence} = await import('./r6')
        await persistence(report, until)
        const session = pluginSession()
        await session.tabs.open(session.index.files().find(f => f.relativePath === 'Note.md').uuid)
        await exercise(app, report, until)
        await permissions(outside, true)
    }
    await report({done: true})
    await stateClient.quit()
}
