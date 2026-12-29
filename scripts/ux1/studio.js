import {emitTo, once} from '@tauri-apps/api/event'
import {stateClient} from '~/utils/stateClient'
import {parsePreset} from '#shared/utils/themePreset'
import {officialThemes} from '#shared/utils/officialThemes'
import settingsFlow from '~/ux-settingsFlow'
import gallery from '~/ux-gallery'
import design from '~/ux-design'

const read = () => stateClient.getSettings()
const user = async () => (await read()).advancedThemeConfig
const stored = async () => JSON.stringify(await read())
const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

async function studio(helpers) {
    const {find, all, until, shot, key, frame, pause, report, check, reachable, size} = helpers
    const sessions = await stateClient.listSessions()
    const target = sessions.find(s => s.uuid === 'estuary').rootFileOrFolderAbsolutePath
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(target), 'not a disposable settings target')
    const local = async () => (await stateClient.getWorkspaceSettings(target)).advancedThemeConfig
    const review = () => find('[data-theme-review]')
    const commit = () => find('[data-theme-commit]')
    const scope = '[data-settings-scope][role=combobox]'
    const option = (label) => all('[role=option]').find(el => !el.closest('[data-settings-search]') && el.textContent.trim() === label)
    async function focus(selector) {
        const el = find(selector)
        check(el, `missing ${selector}`)
        el.scrollIntoView({block:'center', behavior:'instant'})
        await until(() => reachable(el), `reach ${selector}`)
        el.focus({preventScroll:true})
        return el
    }
    async function click(selector) {
        const el = await focus(selector)
        el.click()
        await frame()
    }
    async function choose(selector, label) {
        const el = await focus(selector)
        key('Enter')
        await until(() => option(label), `option ${label}`)
        option(label).focus()
        key('Enter')
        await until(() => !option(label) && el.textContent.includes(label), `choose ${label}`)
        await frame()
    }
    async function enter(selector, text) {
        const field = await focus(selector)
        field.value = text
        field.dispatchEvent(new Event('input', {bubbles:true}))
        await frame()
    }
    const preview = async id => {
        await click(`[data-theme-select=${id}]`)
        await until(() => review() && commit(), `preview ${id}`)
    }
    const policy = label => choose('[data-theme-policy]', label)
    const accept = async () => {
        await click('[data-theme-commit]')
        await until(() => !review(), 'apply draft')
    }
    const back = async () => {
        await click('[data-theme-cancel]')
        await until(() => !review() && !find('[data-theme-preview]'), 'cancel preview')
    }
    await until(() => find('[data-theme-card=technical]') && find(scope), 'gallery ready')
    await until(() => all('[data-theme-card]').length === 3 && all('[data-theme-card]').every(card => card.offsetWidth >= 160 && card.scrollWidth <= card.clientWidth + 1), 'gallery card widths')
    await pause(200)
    await shot('appearance-gallery')
    const initial = await stored()
    check(!find('[data-appearance-advanced]').open && all('[data-theme-card]').length === 3, 'CSS required on first use')
    if (!find('[data-theme-replay=manuscript]').disabled) await click('[data-theme-replay=manuscript]')
    await preview('manuscript')
    await policy('Use the author’s look')
    await gallery(helpers)
    check(await stored() === initial && token('--vertex-measure') === '36rem', 'preview committed or not displayed')
    await back()
    check(await stored() === initial && token('--vertex-measure') === '41rem', 'Cancel did not restore the appearance')
    await preview('manuscript')
    await choose(scope,'Estuary')
    await until(() => !review() && !find('[data-theme-preview]') && !find('[data-theme-select=technical]').closest('fieldset').disabled, 'workspace cancelled preview')
    check(await stored() === initial && !await local(), 'scope switch saved preview')
    await preview('technical')
    await policy('Use the author’s look')
    await report({appearanceWritable:false})
    try {
        await click('[data-theme-commit]')
        await until(() => find('[data-appearance-error]') && !commit().disabled, 'failed save keeps draft')
        check(!await local(), 'failed save changed workspace')
    } finally { await report({appearanceWritable:true}) }
    await accept()
    await until(async () => (await local())?.preset, 'saved workspace')
    check(JSON.parse((await local()).preset).layout.navigation.kind === 'rail' && await stored() === initial, 'workspace save touched User')
    await choose(scope,'User (all workspaces)')
    await preview('technical')
    const competing = await read()
    competing.themeConfig.roundedRadius = .75
    await stateClient.setSettings(competing)
    await click('[data-theme-commit]')
    await until(() => find('[data-appearance-error]')?.innerText.includes('changed elsewhere'), 'concurrent setting warning')
    check((await read()).themeConfig.roundedRadius === .75 && review() && !commit().matches(':enabled'), 'silent concurrent overwrite')
    await shot('appearance-conflict')
    await back()
    await preview('technical')
    await policy('Choose parts')
    for (const [part, label] of [['type','Manuscript'],['editor','Manuscript'],['layout','Technical'],['palette','Vertex']]) {
        await choose(`[data-mix-part=${part}] [role=combobox]`, label)
    }
    await click('[data-mix-part=palette] button[aria-pressed=false]')
    await click('[data-remember-policy] [role=checkbox], [data-remember-policy][role=checkbox]')
    await shot('appearance-mix')
    await accept()
    const mixed = await user(), value = JSON.parse(mixed.preset)
    check(value.editor.font === 'Georgia' && value.type.font === 'Inter' && value.layout.navigation.kind === 'rail' &&
        mixed.pins.includes('palette') && mixed.policy === 'choose', 'mixed preset or default pin not saved')
    await preview('manuscript')
    check(find('[data-theme-policy]').textContent.includes('Choose parts'), 'remembered policy lost')
    await policy('Keep my changes')
    check(find('[data-mix-part=palette]').textContent.includes('My settings') && token('--vertex-measure') === '36rem', 'keep policy ignored default pin')
    await accept()
    check((await user()).policy === 'keep' && !JSON.parse((await user()).preset).palette, 'pinned default was replaced')
    await click('[data-theme-restore]')
    await until(async () => (await user()).preset === mixed.preset, 'restore previous mix')
    await click('[data-theme-duplicate=manuscript]')
    await until(() => find('[data-theme-design]'), 'duplicate editor')
    await enter('input[data-theme-name], [data-theme-name] input', 'Ferry log')
    await design(helpers)
    await accept()
    const library = (await user()).designs
    const copy = parsePreset(library.at(-1))
    check(!copy.error && copy.preset.name === 'Ferry log' && copy.preset.editor.measure === 48 && copy.preset.layout.navigation.width === 224 &&
        copy.preset.fields.some(field => field.target === 'motion.ease') && copy.preset.motion.exit === 0 && copy.preset.surfaces.radius === 0 &&
        !library.at(-1).includes(target) && !library.at(-1).includes('customCss'), 'saved copy does not round trip')
    await until(() => find('[data-theme-select=copy-0]')?.getAttribute('aria-pressed') === 'true', 'saved copy selected')
    await click('[data-reset-part]')
    const motion = () => all('[role=menuitem]').find(el => el.textContent.trim() === 'Motion')
    await until(() => reachable(motion()), 'reset just Motion')
    motion().click()
    await until(() => token('--vertex-pane-exit') === '165ms' && token('--vertex-measure') === '48rem', 'reset preserved editor')
    await click('[data-theme-reset]')
    await until(() => token('--vertex-measure') === '41rem', 'reset User appearance')
    await preview('copy-0')
    await until(() => token('--vertex-measure') === '48rem' && token('--vertex-pane-exit') === '0ms', 'preview saved copy')
    await back()
    await click('[data-appearance-advanced] > summary')
    for (let i = 0; i < 2; i++) {
        await click('[data-add-snippet]')
        await enter(`[data-snippet="${i}"] textarea`, `:root{--ux-snippet:${i + 1}}`)
        await click(`[data-snippet="${i}"] [role=switch]`)
    }
    await click('[data-save-snippets]')
    await until(() => token('--ux-snippet') === '2' && !find('[data-save-snippets]'), 'enabled snippets')
    await click('[data-snippet] [data-down]')
    await click('[data-save-snippets]')
    await until(() => token('--ux-snippet') === '1' && !find('[data-save-snippets]'), 'ordered snippets')
    await click('[data-snippet="1"] [role=switch]')
    await click('[data-save-snippets]')
    await until(() => token('--ux-snippet') === '2' && !find('[data-save-snippets]'), 'disabled snippet')
    await shot('appearance-snippets')
    await preview('manuscript')
    await policy('Use the author’s look')
    await accept()
    await until(() => token('--ux-snippet') === '' && token('--vertex-measure') === '36rem', 'author suppresses personal CSS')
    await preview('technical')
    await click('[data-include-css] [role=checkbox], [data-include-css][role=checkbox]')
    await until(() => token('--ux-snippet') === '2', 'preview previously paused styles')
    await back()
    check(!token('--ux-snippet'), 'Cancel left personal styles on')
    await choose(scope, 'Estuary')
    await until(() => token('--vertex-measure') === '52rem', 'workspace own look')
    await preview('manuscript')
    await policy('Choose parts')
    await choose('[data-mix-part=editor] [role=combobox]', 'Follow User')
    await accept()
    await until(async () => (await local()).inherit.includes('editor') && token('--vertex-measure') === '36rem', 'inherit User editor')
    check(JSON.parse((await local()).preset).layout.navigation.kind === 'rail', 'section inheritance lost rail')
    await size(630, 480)
    find('[data-theme-card=neutral]').scrollIntoView({block:'start'})
    await pause(150)
    await shot('appearance-narrow')
    await report({beginPreview:true, studio:'policies, pin, cancel, conflict, failure, restore, duplicate, snippets and inheritance', exportName:copy.preset.name})
    await preview('neutral')
    await policy('Use the author’s look')
    await until(() => token('--vertex-measure') === '41rem' && token('--vertex-control-height') === '32px', 'unapplied preview')
    await report({finished:true, abandonPreview:true})
}

export default async function runStudio(helpers) {
    const {root,win,invoke,until,find,check,report,shot} = helpers
    const phase = root.dataset.launch
    if (win.label === 'main') {
        await until(() => find('[data-part=home]'), 'home for settings')
        if (phase === 'settings-restart') {
            for (const uuid of ['estuary','harbour']) {
                const done = Promise.withResolvers()
                await once(`ux5-${uuid}`, done.resolve)
                await invoke('plugin:vertex|window_open',{request:{kind:'session',uuid,title:uuid}})
                await done.promise
            }
            await report({finished:true, scopesRestored:true})
            return stateClient.quit()
        }
        return invoke('plugin:vertex|window_open', {request:{kind:'settings',path:phase === 'settings-flow' ? '/settings/view' : '/settings/theme'}})
    }
    if (phase === 'settings-restart') {
        const workspace = () => find('[data-part=workspace]')
        await until(() => workspace() && helpers.pluginSession() && find('[data-part=tabs]'), 'restored workspace appearance')
        await helpers.size(1280, 800)
        await helpers.pause(300)
        const local = win.label === 'session-estuary'
        await report({scope:win.label, measure:token('--vertex-measure'), controls:token('--vertex-control-height'), rail:workspace().dataset.rail})
        check(token('--vertex-measure') === '36rem' && token('--vertex-control-height') === (local ? '28px' : '36px') &&
            (local ? !!workspace().dataset.rail : !workspace().dataset.rail) && getComputedStyle(document.body).display !== 'none', `different appearance in ${win.label}`)
        check(JSON.parse((await user()).preset).palette.light.ink === officialThemes.manuscript.palette.light.ink, 'User preset lost')
        if (!local) check(document.documentElement.classList.contains('dark') && token('--ui-radius') === '0rem', 'untrusted legacy overrides lost')
        await shot(local ? 'applied-estuary' : 'applied-harbour')
        await emitTo('main', `ux5-${local ? 'estuary' : 'harbour'}`)
        return
    }
    try {
        if (phase === 'settings-flow') await settingsFlow(helpers)
        else return await studio(helpers)
    } catch (cause) {
        await report({focused:document.activeElement?.outerHTML.slice(0,300), path:location.pathname, alert:find('[role=alert]')?.innerText})
        await shot(`${phase}-failure`)
        throw cause
    }
    await report({finished:true})
    await stateClient.quit()
}
