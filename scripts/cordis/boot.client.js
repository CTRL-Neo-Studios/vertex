import {defineNuxtPlugin} from '#app'
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'
import {listen} from '@tauri-apps/api/event'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {brokenPlugins, listWorkspacePlugins, pluginEntries} from '~/utils/plugins/catalog'
import {pluginStates} from '~/utils/plugins/runtime'

const label = getCurrentWebviewWindow().label
const timing = document.documentElement.hasAttribute('data-timing')
const agenda = label === 'plugin:tasks:list:cordis'
const desk = label === 'plugin:furball:desk:cordis'
let deskTitle
let agendaMessages = 0
const report = info => fetch('/trial', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({label, ...info})}).then(r => r.json())
const fail = error => report({error: `${error}\n${error?.stack ?? ''}`})
window.addEventListener('error', event => fail(event.error ?? event.message))
window.addEventListener('unhandledrejection', event => fail(event.reason))

async function until(test, message) {
    const start = performance.now()
    while (!test()) {
        if (performance.now() - start > 5000) throw new Error(`${message}: ${document.body.innerText.slice(0, 300)}`)
        await new Promise(resolve => setTimeout(resolve, 15))
    }
}

const row = (name, message) => [...document.querySelectorAll('[data-plugin-open]')].find(button =>
    button.innerText.includes(name) && button.innerText.includes(message))

async function settings(app) {
    if (timing) {
        await until(() => document.body.innerText.includes('Furball') && document.body.innerText.includes('Tasks'), 'Settings → Plugins')
        await stateClient.pluginsWaitingRestart()
        await report({settings: Math.round(performance.now())})
        return vertexInvoke('window_open', {request: {kind: 'session', uuid: 'cordis', title: 'Cordis'}})
    }
    await until(() => row('Panel', 'Failed: preview update failed') && row('Dependent', 'Waiting in Settings: Panel (preview@1) failed to start')
        && row('Reader', 'Optional integration unavailable in Settings: Panel (preview@1) failed to start') && row('future', 'apiVersion'), 'Settings failure diagnostics')
    if (!globalThis.readerReady || pluginStates().get('reader')?.status !== 'active' || globalThis.dependentLoaded) throw new Error('Settings provider failure leaked or blocked its optional reader')
    if ((await stateClient.pluginsWaitingRestart()).length) throw new Error('stale restart grant')
    const {vault, launch} = await report({settings: Math.round(performance.now()), failed: 'Panel', waiting: 'Dependent', activeReader: 'Reader'})
    if (launch === 'updates') {
        const own = await listWorkspacePlugins(vault)
        if (own.length !== 2 || own.some(p => !p.manifest || !p.listed.hash || p.listed.accepted)) throw new Error('unexpected workspace before trust')
        const files = Object.fromEntries(own.map(({listed}) => [listed.pinPath, listed.hash]))
        await stateClient.setTrust('folders', vault, {trustedAt: new Date().toISOString(), nested: false, files})
        if (!(await listWorkspacePlugins(vault)).every(p => p.listed.accepted)) throw new Error('workspace pins rejected')
        await report({pinned: own.map(p => p.listed.id)})
    }
    await vertexInvoke('window_open', {request: {kind: 'session', uuid: 'cordis', title: 'Cordis'}})
    if (launch === 'untrusted') {
        await until(() => row('Tasks', 'Waits for a restart'), 'Tasks restart badge after switch-off')
        if (!(await stateClient.pluginsWaitingRestart()).includes('tasks')) throw new Error('missing pending Tasks grant')
        await report({done: true, restart: 'Tasks'})
        await stateClient.quit()
    } else if (launch === 'restart') {
        const warning = () => row('Witness', 'Furball provides companion@1 instead of companion@2')
        await until(warning, 'optional service diagnostic')
        await report({diagnostic: warning().innerText})
        const {settingsStores} = await import('~/cordis-trial/r6-settings')
        await settingsStores(app, report, until)
    }
}

async function run(app) {
    if (document.documentElement.hasAttribute('data-composition-trial')) {
        const {compositions} = await import('~/cordis-trial/r9')
        return compositions(app, label, report, until)
    }
    if (document.documentElement.hasAttribute('data-authoring')) {
        const {authoring} = await import('~/cordis-trial/r8')
        return authoring(app, label, report, until)
    }
    if (document.documentElement.hasAttribute('data-upgrade')) {
        const {upgrade} = await import('~/cordis-trial/r7-upgrade')
        return upgrade(app, label, report, until)
    }
    if (!timing && (globalThis.forbiddenEntry || !brokenPlugins().some(p => p.id === 'future' && p.errors.some(error => error.includes('apiVersion'))))) throw new Error('incompatible entry not rejected')
    for (const [id, state] of pluginStates()) {
        if (state.status !== 'failed') continue
        if ((label === 'settings' ? id === 'panel' : id === 'preview') && state.error === 'preview update failed') continue
        throw new Error(`${id}: ${state.error}`)
    }
    if (desk) {
        await until(() => document.querySelector('[data-furball-pet] canvas') && deskTitle === 'Revised', 'Furball desktop and current task')
        await report({r6Desk: deskTitle})
        await getCurrentWebviewWindow().close()
    } else if (agenda) {
        if (pluginStates().size !== 1 || pluginStates().get('tasks')?.status !== 'active' || globalThis.taskLoads?.join() !== 'workspace') throw new Error('own window did not run the workspace Tasks alone')
        await until(() => document.querySelector('[data-tasks-window]')?.innerText.includes('Revised'), 'Tasks window agenda')
        if (agendaMessages !== 1) throw new Error(`expected one fresh agenda, received ${agendaMessages} messages`)
        await report({agenda: 'Revised', source: 'workspace'})
        await getCurrentWebviewWindow().close()
    } else if (label === 'main') {
        const installed = pluginEntries().filter(e => e.source === 'global').map(e => e.manifest.id).sort()
        const expected = timing ? 'furball,stat-block,tasks,witness' : 'dependent,furball,graph,navigator,panel,preview,reader,settings-sample,stat-block,tasks,witness'
        if (installed.join() !== expected) throw new Error(`unexpected catalog: ${installed}`)
        await until(() => document.querySelector('img[alt="vertex icon"]') && document.querySelector('button:enabled'), 'home')
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const {vault, launch} = await report({main: Math.round(performance.now()), installed})
        if (timing || launch === 'untrusted') {
            const note = timing ? 'Note.md' : 'Plain.md'
            await stateClient.upsertSession({uuid: 'cordis', sessionType: 'workspace', rootFileOrFolderAbsolutePath: vault,
                context: {openedFilePaths: [note], lastFocusedFilePath: note}})
        }
        await vertexInvoke('window_open', {request: {kind: 'settings', path: '/settings/plugins'}})
    } else if (label === 'settings') {
        await settings(app)
    } else if (label === 'session-cordis') {
        if (timing) {
            const {exercise} = await import('~/cordis-trial/session')
            await exercise(app, report, until, true)
            await report({done: true})
            return stateClient.quit()
        }
        const {desktop} = await import('~/cordis-trial/r3')
        await desktop(app, report, until)
    } else throw new Error(`unexpected window ${label}`)
}

export default defineNuxtPlugin(async app => {
    if (desk) {
        const off = await listen('vertex://plugin-window-message', ({payload}) => {
            if (payload.kind !== 'message' || payload.message?.type !== 'things') return
            deskTitle = payload.message.things[0]?.title
            off()
        })
    }
    if (agenda) {
        // Close the first real child before the page can mount a listener or announce readiness.
        const {agendaStarts} = await report({agendaStarting: true})
        if (agendaStarts === 1) return getCurrentWebviewWindow().close()
        await listen('vertex://plugin-window-message', ({payload}) => {
            if (payload.message?.type === 'retired') return fail('replayed a request from the closed window')
            if (payload.kind === 'message') agendaMessages++
        })
    }
    app.hook('app:mounted', () => { void run(app).catch(fail) })
})
