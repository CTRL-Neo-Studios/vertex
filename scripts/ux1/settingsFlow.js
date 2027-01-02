// Synthetic input in the disposable Settings webview only. Switching scopes must not create any overrides.
import {useNuxtApp} from '#app'
import {stateClient} from '~/utils/stateClient'

export default async function settingsFlow({find, all, frame, until, key, check, shot, report, win, reachable, size}) {
    const {$i18n} = useNuxtApp()
    const estuary = (await stateClient.listSessions()).find(session => session.uuid === 'estuary')?.rootFileOrFolderAbsolutePath
    check(win.label === 'settings' && /\/vertex-ux\d+-[^/]+\/Estuary$/.test(estuary) && location.pathname === '/settings/view', 'not the disposable View window')
    const workspaceSettings = async () => JSON.stringify(await stateClient.getWorkspaceSettings(estuary))
    const before = await workspaceSettings()
    const picker = () => find('[data-settings-scope][role=combobox]')
    const input = () => find('[data-settings-search] input')
    const active = () => find('[data-settings-search] [data-highlighted]')
    const back = () => find('[data-settings-back]')
    const nav = () => find('[data-settings-nav]')
    const canvas = () => find('[data-plugin-field=zoomBreakpoint]')
    const en = 'Content zoom threshold', zh = '内容缩放阈值'

    async function scope(name) {
        check(reachable(picker()), `scope hidden before ${name}`)
        picker().focus()
        key('Enter')
        const option = () => all('[role=option]').find(el => !el.closest('[data-settings-search]') && el.textContent.trim() === name)
        await until(option, `scope option ${name}`)
        option().focus()
        key('Enter')
        await until(() => !option() && picker().textContent.includes(name) && !find('[data-panel-id=settings-content][inert]'), `scope ${name}`)
    }
    async function search(text, expected) {
        key('f', true)
        await until(() => document.activeElement === input(), 'keyboard Settings search')
        input().value = text
        input().dispatchEvent(new Event('input', {bubbles: true}))
        await until(() => active()?.textContent.includes(expected) && reachable(active()), `search ${text} → ${expected}`)
        check(reachable(picker()), 'scope displaced by search results')
    }
    async function jump(expected) {
        key('Enter')
        await until(() => canvas()?.dataset.settingsLabel === expected && document.activeElement === canvas() && reachable(canvas()), `Canvas row ${expected}`)
        check(location.pathname === '/settings/plugins/canvas' && canvas().querySelector('[data-settings-info]'), 'wrong plugin or missing Help')
    }

    await until(() => reachable(input()) && reachable(picker()), 'Settings controls mounted')
    await frame()
    await search(zh, en)
    await scope('Estuary')
    check(input().value === zh, 'scope switch discarded the search')
    await search(zh, en)
    await shot('settings-search')
    await jump(en)
    await scope('User (all workspaces)')
    check(canvas()?.dataset.settingsLabel === en && reachable(canvas()), 'lost Canvas row on return to User')

    // Use the runtime locale, not General's release-channel or keychain services. No language change is saved.
    await $i18n.setLocale('zh-CN')
    await until(() => canvas()?.dataset.settingsLabel === zh, 'Chinese plugin label')
    await search(en, zh)
    await jump(zh)
    await search(zh, zh)
    await jump(zh)
    await shot('settings-chinese')
    await $i18n.setLocale('en')
    await until(() => canvas()?.dataset.settingsLabel === en, 'English restored')

    await search('Now Playing', 'Now Playing')
    check(!find('[data-settings-search] a[href*="/plugins/now-playing"]'), 'disabled fields advertised')
    key('Enter')
    const off = () => find('[data-settings-list-row="core:now-playing"]')
    await until(() => off()?.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'false', 'disabled plugin in Plugins')
    await scope('Estuary')
    await search('Check for updates automatically', 'Check for updates automatically')
    key('Enter')
    const locked = () => find('[data-plugins-check-automatically]')
    await until(() => document.activeElement === locked() && locked()?.querySelector('[role=switch]:disabled'), 'global update switch locked')
    check(locked().innerText.includes('Global only'), 'missing reason for locked setting')
    await shot('settings-locked')
    await scope('User (all workspaces)')
    check(locked().querySelector('[role=switch]:enabled'), 'User cannot edit the global switch')

    await size(600, 360)
    await until(() => reachable(back()) && reachable(picker()), 'compact scope and Back')
    back().click()
    await until(() => reachable(input()) && !back(), 'compact list')
    const link = all('[data-settings-nav] a[href]').at(-1)
    link.scrollIntoView({block: 'center'})
    await frame()
    const top = nav().scrollTop
    check(top > 0 && reachable(link), 'compact list did not scroll')
    const path = link.pathname
    link.click()
    await until(() => location.pathname === path && reachable(back()) && !reachable(input()), 'compact detail')
    await shot('settings-detail')
    back().click()
    await until(() => document.activeElement === link && reachable(link), 'Back focus')
    check(Math.abs(nav().scrollTop - top) <= 1, 'Back lost list position')
    await shot('settings-list')
    await search(en, en)
    await jump(en)
    back().click()
    await until(() => document.activeElement === input() && input().value === en && reachable(active()), 'Back to highlighted result')
    key('Escape')
    await until(() => input().value === '' && nav().clientHeight > 0, 'Escape returns to groups')
    await size(900, 600)
    await until(() => !back() && reachable(input()) && reachable(picker()), 'restored Settings size')
    check(await workspaceSettings() === before, 'scope selection changed Estuary overrides')
    await report({settingsFlow: 'English/Chinese Canvas jump, workspace and User, disabled Now Playing, global lock, compact list and search Back', scrollTop: top})
}
