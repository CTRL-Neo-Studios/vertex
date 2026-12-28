import {defineNuxtPlugin} from '#app'
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {pluginEntries} from '~/utils/plugins/catalog'
import {pluginStates} from '~/utils/plugins/runtime'

const label = getCurrentWebviewWindow().label
const report = info => fetch('/r0', {method: 'POST', body: JSON.stringify({label, ...info})}).then(r => r.json())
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

async function run(app) {
    const installed = pluginEntries().filter(e => e.source === 'global').map(e => e.manifest.id).sort()
    if (installed.join() !== 'furball,stat-block,tasks,witness') throw new Error(`unexpected catalog: ${installed}`)
    for (const [id, state] of pluginStates()) if (state.status === 'failed') throw new Error(`${id}: ${state.error}`)
    if (label === 'plugin:tasks:list:r0') {
        await until(() => document.querySelector('[data-tasks-window]')?.innerText.includes('Revised'), 'Tasks window agenda')
        await report({agenda: 'Revised'})
        await getCurrentWebviewWindow().close()
    } else if (label === 'main') {
        await until(() => document.querySelector('img[alt="vertex icon"]') && document.querySelector('button:enabled'), 'home')
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const {vault} = await report({main: Math.round(performance.now()), installed})
        await stateClient.upsertSession({uuid: 'r0', sessionType: 'workspace', rootFileOrFolderAbsolutePath: vault,
            context: {openedFilePaths: ['Note.md'], lastFocusedFilePath: 'Note.md'}})
        await vertexInvoke('window_open', {request: {kind: 'settings', path: '/settings/plugins'}})
    } else if (label === 'settings') {
        await until(() => document.body.innerText.includes('Furball') && document.body.innerText.includes('Tasks'), 'Settings → Plugins')
        await stateClient.pluginsWaitingRestart()
        const {r1} = await report({settings: Math.round(performance.now())})
        await vertexInvoke('window_open', {request: {kind: 'session', uuid: 'r0', title: 'R0'}})
        if (r1) {
            const warning = () => [...document.querySelectorAll('[data-plugin-open]')].find(row =>
                row.innerText.includes('Witness') && row.innerText.includes('Furball provides companion@1 instead of companion@2'))
            await until(warning, 'optional service diagnostic')
            await report({diagnostic: warning().innerText})
        }
    } else {
        const {exercise} = await import('~/r0/session')
        await exercise(app, report, until)
        await report({done: true})
        await stateClient.quit()
    }
}

export default defineNuxtPlugin(app => {
    app.hook('app:mounted', () => { void run(app).catch(fail) })
})
