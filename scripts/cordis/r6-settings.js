import {chatContext} from '#layers/chat/app/plugin'
import {recordFeedback} from '#layers/chat/app/lib/feedback'

export async function settingsStores(app, report, until) {
    await app.$router.push('/settings/settings-sample')
    const add = () => document.querySelector('[data-sample-add]')
    const failed = () => document.body.innerText.includes('settings-sample.json')
    await until(() => add() && failed(), 'unreadable milestone document reported')
    await report({repairSample: true})
    add().click()
    const shown = note => [...document.querySelectorAll('input')].some(input => input.value === note)
    await until(() => !failed() && shown('Recovered milestone') && shown('Halfway'), 'saved milestone after repair without replacing recovered data')

    const store = chatContext().data.global
    const addReport = at => recordFeedback(store, {at, chatId: 'scratch', model: 'local', kind: 'missing', summary: `Trial ${at}`, details: 'Scratch feedback'})
    await Promise.all([addReport(1), addReport(2)])
    await app.$router.push('/settings/chat')
    const row = id => [...document.querySelectorAll('summary')].find(element => element.textContent.includes(`Trial ${id}`))
    await until(() => row(1) && row(2), 'concurrent feedback in Settings')
    row(1).click()
    const label = app.$i18n.t('plugins.chat.settings.feedback.remove')
    const remove = [...row(1).parentElement.querySelectorAll('button')].find(button => button.innerText.trim() === label)
    remove.click()
    await until(() => !row(1) && row(2), 'only the selected feedback removed')
    await report({r6Settings: 'milestones recovered, concurrent reports retained, one removed'})
}
