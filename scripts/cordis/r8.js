import {registeredCommands} from '~/utils/commands'
import {pluginSession} from '~/utils/plugins/runtime'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'

const reader = 'greeting-reader'
const key = 'greeting@1'
const plugin = (snapshot, id) => snapshot.plugins.find(p => p.id === id)
function check(ok, message) {
    if (!ok) throw new Error(message)
}

function inspect(snapshot, step) {
    check(snapshot.schema === 1 && snapshot.window === 'session', 'wrong inventory window or schema')
    check(!JSON.stringify(snapshot).includes('private-r8-'), 'private content in inventory')
    const consumer = plugin(snapshot, reader)
    check(consumer?.source === 'global' && consumer.requires.join() === key && !consumer.permissions.length, 'wrong installed reader')
    const services = snapshot.services.filter(s => s.key === key)
    const providers = snapshot.plugins.filter(p => p.provides === key && p.status !== 'off')
    const id = `greeting-${step}`
    if (step === 'missing') check(!providers.length, 'unexpected provider')
    else check(providers.length === 1 && providers[0].id === id && providers[0].source === 'global', 'wrong provider selected')
    if (step === 'missing' || step === 'broken') {
        const failed = step === 'broken'
        check(!services.length && !globalThis.authorResult, 'unavailable API published')
        check(consumer.status === 'waiting' && consumer.reason?.requirement === key
            && consumer.reason.kind === (failed ? 'requirementFailed' : 'missing'), 'wrong reader diagnostic')
        if (failed) check(providers[0].status === 'failed' && providers[0].reason?.kind === 'failed'
            && consumer.reason.provider === id, 'failure owner missing')
        return
    }
    check(providers[0].status === 'active' && consumer.status === 'active'
        && consumer.lifetimes.some(l => l.kind === 'service' && l.service === key && !l.stopping), 'no active service binding')
    check(services.length === 1 && services[0].provider === id && services[0].consumers.join() === reader
        && services[0].events.join() === 'onGreeting', 'wrong live service inventory')
    const expected = `${step === 'hello' ? 'Hello' : 'Howdy'}, private-r8-name`
    const result = globalThis.authorResult
    check(result?.reply === expected && result.events.length === 1 && result.events[0] === expected, 'wrong method or event result')
}

export async function authoring(app, label, report, until) {
    const {vault, launch} = await report({authoring: label})
    const step = launch.slice('author-'.length)
    if (label === 'main') {
        if (step === 'missing') await stateClient.upsertSession({uuid: 'author', sessionType: 'workspace',
            rootFileOrFolderAbsolutePath: `${vault}/Authoring`, context: {openedFilePaths: ['Example.md'], lastFocusedFilePath: 'Example.md'}})
        return vertexInvoke('window_open', {request: {kind: 'session', uuid: 'author', title: 'Authoring'}})
    }
    check(label === 'session-author', `unexpected authoring window ${label}`)
    await until(() => pluginSession() && registeredCommands.has('plugins.inspect'), 'session inventory command')
    const inventory = globalThis.vertexPluginInventory
    inspect(inventory(), step)
    if (step === 'broken') {
        const title = app.$i18n.t('app.plugins.failed', {name: 'greeting-broken'})
        await until(() => document.body.innerText.includes(title), 'failed owner in the startup toast')
    }
    if (step === 'hello') {
        await until(() => pluginSession().editor.viewOf(pluginSession().tabs.active()), 'example note')
        await app.callHook('dashboard:search:toggle')
        const item = () => [...document.querySelectorAll('[role="option"]')].find(el => el.innerText.includes('Inspect plugin runtime'))
        await until(item, 'inventory command in the palette')
        item().click()
    } else registeredCommands.get('plugins.inspect').run()
    const panel = () => document.querySelector('[data-plugin-inventory]')
    await until(() => panel()?.offsetWidth && panel().offsetHeight && panel().textContent, 'visible inventory JSON')
    const displayed = () => JSON.parse(panel().textContent)
    inspect(displayed(), step)
    if (step === 'missing') {
        const settings = await stateClient.getSettings()
        settings.plugins.enabled[reader] = false
        await stateClient.setSettings(settings)
        await until(() => plugin(inventory(), reader).status === 'off', 'waiting reader switched off')
        document.querySelector('[data-inventory-refresh]').click()
        await until(() => plugin(displayed(), reader).status === 'off', 'refreshed inventory')
    }
    const status = plugin(displayed(), reader).status
    const {clientWidth: width, clientHeight: height} = panel()
    check(width > 0 && height > 0, 'empty inventory area')
    if (step === 'hello') {
        const copy = document.querySelector('[data-inventory-copy]')
        let copied
        globalThis.trialCopy = text => { copied = text }
        copy.click()
        await until(() => document.body.innerText.includes(app.$i18n.t('app.pluginInventory.copied')), 'inventory copy feedback')
        check(copied === panel().textContent, 'copied JSON not the displayed snapshot')
        globalThis.trialCopy = () => { throw new Error('denied') }
        copy.click()
        await until(() => document.body.innerText.includes(app.$i18n.t('app.pluginInventory.copyFailed')), 'clipboard denial feedback')
        delete globalThis.trialCopy
    }
    panel().focus()
    panel().dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', bubbles: true, cancelable: true}))
    await until(() => !panel(), 'inventory dismissed with Escape')
    await report({done: true, authoring: step, reader: status, inventory: {width, height}})
    await stateClient.quit()
}
