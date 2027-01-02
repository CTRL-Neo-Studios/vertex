import {emitTo, once} from '@tauri-apps/api/event'
import {stateClient} from '~/utils/stateClient'
import {parsePreset} from '#shared/utils/themePreset'
import {officialThemes} from '#shared/utils/officialThemes'
import settingsFlow from '~/ux-settingsFlow'
import design from '~/ux-design'

const read = () => stateClient.getSettings()
const user = async () => (await read()).advancedThemeConfig
const stored = async () => JSON.stringify(await read())
const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

async function studio(helpers) {
    const {find, all, until, shot, key, frame, pause, report, check, reachable, size, win} = helpers
    const sessions = await stateClient.listSessions()
    const target = sessions.find(s => s.uuid === 'estuary').rootFileOrFolderAbsolutePath
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(target), 'not a disposable settings target')
    const local = async () => await stateClient.getWorkspaceSettings(target)
    const stage = () => find('[data-theme-stage]')
    const shown = name => stage().style.getPropertyValue(name).trim()
    const note = () => find('[data-theme-note]')?.innerText ?? ''
    // Not one on its way out.
    const card = id => find(`[data-theme-card=${id}]:not([inert], [inert] *)`)
    const scope = '[data-settings-scope][role=combobox]'
    const option = (label) => all('[role=option]').find(el => !el.closest('[data-settings-search]') && el.textContent.trim() === label)
    async function focus(selector) {
        await until(() => find(selector), `missing ${selector}`)
        const el = find(selector)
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
    const pick = async (id, name) => {
        await click(`[data-theme-select=${id}]`)
        await until(() => card(id)?.dataset.on === 'true' && note().includes(name), `pick ${id}`)
        // The window fades over to its colours a frame later.
        await pause(100)
    }
    const undo = async name => {
        await click('[data-theme-undo]')
        await until(() => note().includes(`Back to ${name}`), `undo to ${name}`)
        await pause(100)
    }
    const point = (el, type) => el.dispatchEvent(new PointerEvent(type, {pointerType: 'mouse'}))
    const advanced = async () => {
        if (!find('[data-appearance-advanced]').open) await click('[data-appearance-advanced] > summary')
    }
    const toggle = async (selector, on) => {
        if ((find(selector).getAttribute('aria-checked') === 'true') !== on) await click(selector)
        await until(() => (find(selector).getAttribute('aria-checked') === 'true') === on, `${selector} ${on}`)
    }

    await until(() => card('technical') && find(scope) && stage(), 'themes ready')
    await pause(300)
    check(all('[data-theme-card]').length === Object.keys(officialThemes).length && card('neutral').dataset.on === 'true' && !find('[data-appearance-advanced]').open, 'every theme, Vertex on, CSS folded')
    check(all('[data-theme-card]').every(el => el.scrollWidth <= el.clientWidth + 1), 'a theme name is cut')
    await shot('theme-page')
    const initial = await stored()

    // Pointing shows it, and changes nothing.
    point(card('manuscript'), 'pointerenter')
    await until(() => shown('--note-font').includes('Georgia'), 'preview under the pointer')
    await pause(350)
    await shot('theme-pointed')
    point(card('technical'), 'pointerenter')
    await until(() => stage().dataset.side === 'left', 'the next one')
    await pause(350)
    await shot('theme-pointed-technical')
    point(find('[data-theme-picks]'), 'pointerleave')
    await until(() => shown('--note-font').includes('Geist') && !stage().dataset.side, 'yours back')
    check(await stored() === initial && token('--vertex-measure') === '41rem', 'pointing at a theme changed something')

    // An accent and a font of your own stay on a picked theme; its paper, size and layout come with it.
    await click('[data-accent=rose]')
    await until(() => find('[data-accent=rose]').getAttribute('aria-pressed') === 'true', 'accent chosen')
    await click('[data-settings-label="Reading font"] button[aria-haspopup]')
    const font = () => all('[role=option]').find(el => el.textContent.trim() === 'Inter')
    await until(font, 'font list')
    font().click()
    await until(async () => (await read()).themeConfig.editorFont === 'Inter', 'font saved')
    // It gives the focus back, which scrolls there.
    await until(() => !font() && document.activeElement.closest('[data-settings-label="Reading font"]'), 'font list closed')
    await pick('manuscript', 'Manuscript is on, in every window.')
    const kept = await read(), preset = JSON.parse(kept.advancedThemeConfig.preset)
    check(note().includes('Your accent and fonts were kept.'), `line: ${note()}`)
    check(kept.themeConfig.primaryColor === 'rose' && !preset.palette.dark.accent && preset.palette.dark.surface === officialThemes.manuscript.palette.dark.surface
        && !preset.editor.font && token('--vertex-measure') === '36rem' && token('--vertex-editor-font').includes('Inter'), 'accent, font or paper wrong after picking')
    await pause(300)
    await shot('theme-picked')
    await undo('Vertex')
    check(token('--vertex-measure') === '41rem' && (await read()).themeConfig.primaryColor === 'rose' && card('neutral').dataset.on === 'true', 'Undo lost the accent or kept the theme')

    // Exactly as its author made it.
    await toggle('[data-theme-keep]', false)
    await pick('manuscript', 'Manuscript is on')
    const plain = await read()
    check(JSON.parse(plain.advancedThemeConfig.preset).palette.dark.accent === officialThemes.manuscript.palette.dark.accent && plain.themeConfig.primaryColor === 'indigo'
        && plain.themeConfig.editorFont === 'Geist' && token('--vertex-editor-font').includes('Georgia') && !note().includes('kept'), 'author\'s look is not the author\'s')
    await undo('Vertex')
    check((await read()).themeConfig.primaryColor === 'rose' && (await user()).policy === 'author', 'Undo lost the changes')
    await toggle('[data-theme-keep]', true)

    // A flavour shows and goes on by its own day or night, also between the two that share their colours.
    const night = () => document.documentElement.classList.contains('dark')
    const only = id => all('[data-theme-card][data-on=true]').map(el => el.dataset.themeCard).join() === id
    check(!night(), 'the trial starts by day')
    point(card('mocha'), 'pointerenter')
    await until(() => shown('--surface') === '#1e1e2e', 'a night flavour shown by day')
    stage().scrollIntoView({block: 'start', behavior: 'instant'})
    await pause(350)
    await shot('theme-pointed-mocha')
    point(find('[data-theme-picks]'), 'pointerleave')
    await until(() => !night() && shown('--surface') !== '#1e1e2e', 'the day back')
    await pick('mocha', 'Catppuccin Mocha is on')
    await until(night, 'night with Mocha')
    check(only('mocha') && (await read()).themeConfig.primaryColor === 'rose' && token('--vertex-surface') === '#1e1e2e', 'Mocha is not on alone, or lost the accent')
    await pause(400)
    await shot('theme-mocha')
    await undo('Vertex')
    await until(() => !night() && only('neutral'), 'Undo brings the day back')
    await pick('mocha', 'Catppuccin Mocha is on')
    await pick('latte', 'Catppuccin Latte is on')
    await until(() => !night() && only('latte') && token('--vertex-surface') === '#eff1f5', 'day with Latte')
    await pause(400)
    await shot('theme-latte')
    await pick('flexoki', 'Flexoki is on')
    check(!night() && token('--vertex-surface') === '#fffcf0' && token('--code-keyword') === '#66800b', 'Flexoki by day')
    await pause(400)
    await shot('theme-flexoki')
    await pick('neutral', 'Vertex is on')
    check((await read()).themeConfig.colorMode === 'light' && !token('--code-keyword').includes('#66800b'), 'left something of a theme behind')

    // Fonts that come with the app, not with this Mac.
    for (const font of ['IBM Plex Sans', 'IBM Plex Serif', 'IBM Plex Mono', 'Inter Display']) {
        const faces = await document.fonts.load(`italic 700 16px "${font}"`)
        check(faces.length && faces.every(face => face.status === 'loaded' && face.style === 'italic' && face.weight === '700'), `${font} is not bundled`)
    }

    // A theme by day and another by night, both under your own accent and font.
    const single = await read(), surface = () => token('--vertex-surface')
    const mode = label => all('[role=tab]').find(el => el.innerText.trim() === label)
    const press = label => mode(label).dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true, button: 0}))
    const turn = async (label, dark) => {
        press(label)
        await until(() => night() === dark && find(`[data-theme-slot=${dark ? 'dark' : 'light'}]`).getAttribute('aria-pressed') === 'true', `turned to ${label}`)
    }
    const slot = side => find(`[data-theme-slot=${side}]`).innerText
    check(find('[data-theme-sides]').innerText.includes('Vertex, by day and by night'), 'one theme for both')
    await toggle('[data-theme-apart]', true)
    check(slot('light').includes('Vertex') && slot('dark').includes('Vertex') && !card('mocha') && card('latte'), 'two themes, the day\'s first, without the looks for the night')
    await pick('flexoki', 'Flexoki is on by day, in every window. Your accent and fonts were kept.')
    check(surface() === '#fffcf0' && slot('dark').includes('Vertex'), 'the day\'s theme')
    await click('[data-theme-slot=dark]')
    await until(() => card('mocha') && !card('latte') && shown('--surface') !== '#fffcf0', 'the night shown by day')
    await pick('mocha', 'Catppuccin Mocha is on by night')
    check(!night() && surface() === '#fffcf0' && shown('--surface') === '#1e1e2e' && slot('light').includes('Flexoki'), 'the night\'s theme changed the day')
    stage().scrollIntoView({block: 'start', behavior: 'instant'})
    await pause(400)
    await shot('theme-apart')
    await turn('Night', true)
    check(surface() === '#1e1e2e' && token('--code-keyword') === '#cba6f7' && only('mocha'), 'night brings its theme')
    await pause(400)
    await shot('theme-apart-night')
    // Back to each theme's own accent and font, from either side.
    await click('[data-settings-label="Accent"] [data-theme-release]')
    await until(() => token('--vertex-accent') === '#cba6f7', 'the night\'s own accent')
    await click('[data-settings-label="Reading font"] [data-theme-release]')
    await until(() => token('--vertex-editor-font').includes('Geist'), 'the night\'s own font')
    await turn('Day', false)
    await until(() => token('--vertex-accent') === '#24837b' && token('--vertex-editor-font').includes('IBM Plex Sans') && token('--vertex-ui-font').includes('Inter')
        && token('--vertex-editor-mono').includes('IBM Plex Mono') && only('flexoki'), 'the day\'s own accent and fonts')
    await pause(400)
    await shot('theme-apart-day')
    // On System the window's own appearance brings each theme, never a frame of one in the other's light.
    press('System')
    await until(async () => (await read()).themeConfig.colorMode === 'system', 'follow the system')
    await win.setTheme('light')
    await until(() => !night() && surface() === '#fffcf0', 'system by day')
    const frames = new Set()
    let watching = true
    const look = () => { frames.add(`${night()} ${surface()}`); if (watching) requestAnimationFrame(look) }
    look()
    for (const dark of [true, false, true, false]) {
        await win.setTheme(dark ? 'dark' : 'light')
        await until(() => night() === dark && surface() === (dark ? '#1e1e2e' : '#fffcf0'), `system ${dark ? 'by night' : 'by day'}`)
        await pause(100)
    }
    watching = false
    check([...frames].sort().join() === 'false #fffcf0,true #1e1e2e', `mixed frames: ${[...frames]}`)
    await win.setTheme(null)
    await turn('Day', false)
    // Tabs down the side are your change, so they're there on both; Undo takes them off both.
    find('[data-theme-more]').open = true
    await click('[data-theme-layout=rail]')
    const layouts = async () => { const {preset, night} = await user(); return [preset, night.preset].map(source => JSON.parse(source).layout?.navigation.kind).join() }
    await until(async () => await layouts() === 'rail,rail', 'side tabs by day and night')
    await click('[data-theme-more] [data-theme-release]')
    await until(async () => await layouts() !== 'rail,rail' && !stage().dataset.side, 'each theme\'s own tabs')
    find('[data-theme-more]').open = false
    // A workspace follows both, then has a night of its own beside User's day.
    const mine = await stored()
    await choose(scope, 'Estuary')
    await until(() => find('[data-theme-select=technical]:enabled') && slot('light').includes('Flexoki') && slot('dark').includes('Mocha'), 'a workspace follows both')
    await click('[data-theme-slot=dark]')
    await pick('frappe', 'Catppuccin Frappé is on by night, in this workspace.')
    const here = (await local()).advancedThemeConfig
    check(JSON.parse(here.night.preset).palette.dark.surface === '#303446' && JSON.parse(here.preset).palette.light.surface === '#fffcf0' && await stored() === mine, 'the workspace\'s night')
    await undo('Catppuccin Mocha')
    await until(async () => !(await local()).advancedThemeConfig?.preset, 'the workspace follows both again')
    await choose(scope, 'User (all workspaces)')
    await until(() => find('[data-theme-select=technical]:enabled'), 'User again')
    // A copy of the night's theme, renamed: in its place, and nowhere else.
    await click('[data-theme-slot=dark]')
    await click('[data-theme-edit=mocha]')
    await until(() => find('[data-theme-editing]') && shown('--surface') === '#1e1e2e', 'the night\'s theme, by night')
    await click('[data-theme-commit]')
    await until(() => location.pathname === '/settings/theme' && card('copy-0')?.dataset.on === 'true', 'a copy by night')
    check(slot('dark').includes('My Catppuccin Mocha') && slot('light').includes('Flexoki') && surface() === '#fffcf0', 'the copy went on by day')
    await click('[data-theme-edit=copy-0]')
    await click('[data-theme-delete]')
    await click('[data-theme-delete-confirm]')
    await until(() => location.pathname === '/settings/theme' && !card('copy-0') && slot('dark').includes('Vertex'), 'deleted, back to Vertex by night')
    check(slot('light').includes('Flexoki'), 'deleting the night\'s theme changed the day')
    await toggle('[data-theme-apart]', false)
    check(only('neutral') && !(await user()).night, 'one theme again, the one chosen')
    await stateClient.setSettings(single)
    await until(() => only('neutral') && !find('[data-theme-slot]') && !night(), 'as it was')

    // A workspace: a failed write changes nothing; then its own theme, still in User's accent.
    const before = await stored()
    await choose(scope, 'Estuary')
    await until(() => find('[data-theme-select=technical]:enabled') && !find('[data-theme-note]'), 'workspace scope')
    await report({appearanceWritable:false})
    try {
        await click('[data-theme-select=technical]')
        await until(() => find('[data-appearance-error]'), 'failed save says so')
        check(!(await local()).advancedThemeConfig?.preset && card('technical').dataset.on === 'false', 'failed save changed the workspace')
    } finally { await report({appearanceWritable:true}) }
    await pick('technical', 'Technical is on, in this workspace.')
    const own = await local()
    check(JSON.parse(own.advancedThemeConfig.preset).layout.navigation.kind === 'rail' && !own.themeConfig?.primaryColor && await stored() === before, 'workspace copied or changed User')
    await shot('theme-workspace')
    await choose(scope, 'User (all workspaces)')

    // A theme's own page. Its edits wait there until they're saved.
    await click('[data-theme-edit=manuscript]')
    await until(() => find('[data-theme-editing]') && find('[data-theme-back]'), 'theme page')
    check(location.pathname === '/settings/theme/manuscript' && find('[data-settings-heading]').innerText === 'Manuscript' && shown('--accent') === officialThemes.manuscript.palette[document.documentElement.classList.contains('dark') ? 'dark' : 'light'].accent, 'not the theme itself')
    await pause(300)
    await shot('theme-edit')
    const untouched = await stored()
    await design(helpers)
    await enter('input[data-theme-name], [data-theme-name] input', 'Ferry log')
    check(await stored() === untouched && token('--vertex-measure') === '41rem', 'editing changed Vertex before saving')
    await click('[data-theme-back]')
    await until(() => find('[data-theme-edit=manuscript][data-unsaved=true]'), 'unsaved edits marked')
    await click('[data-theme-edit=manuscript]')
    await until(() => find('input[data-theme-name], [data-theme-name] input')?.value === 'Ferry log' && shown('--measure') === '48rem', 'edits still there')
    const competing = await read()
    competing.themeConfig.roundedRadius = .75
    await stateClient.setSettings(competing)
    await click('[data-theme-commit]')
    await until(() => find('[data-appearance-error]')?.innerText.includes('Something else changed'), 'change made elsewhere')
    check((await read()).themeConfig.roundedRadius === .75 && !(await user()).designs, 'overwrote a change made elsewhere')
    await shot('theme-conflict')
    await click('[data-theme-commit]')
    await until(() => location.pathname === '/settings/theme' && note().includes('Ferry log is saved and on. Manuscript is unchanged.'), 'saved on the second press')
    const saved = await read(), copy = parsePreset(saved.advancedThemeConfig.designs.at(-1)), worn = JSON.parse(saved.advancedThemeConfig.preset)
    check(!copy.error && copy.preset.name === 'Ferry log' && copy.preset.editor.measure === 48 && copy.preset.layout.navigation.width === 224 &&
        copy.preset.fields.some(field => field.target === 'motion.ease') && copy.preset.motion.exit === 0 && copy.preset.surfaces.radius === 0 &&
        !saved.advancedThemeConfig.designs.at(-1).includes(target), 'saved copy does not round trip')
    // Edited there: the accent and corners are the copy's now. Not edited: your font stays.
    check(worn.palette.light.accent === '#245256' && worn.surfaces.radius === 0 && !worn.editor.font && saved.themeConfig.editorFont === 'Inter' &&
        !saved.advancedThemeConfig.own.includes('primaryColor') && saved.advancedThemeConfig.own.includes('editorFont'), `own after saving: ${saved.advancedThemeConfig.own}`)
    check(card('copy-0').dataset.on === 'true' && !find('[data-unsaved=true]'), 'the copy is not on, or edits are left')
    await pause(300)
    await shot('theme-copied')

    // Your own theme is changed in place.
    await click('[data-theme-edit=copy-0]')
    await until(() => find('[data-theme-delete]'), 'your own theme')
    await enter('input[data-theme-name], [data-theme-name] input', 'Technical')
    await click('[data-theme-commit]')
    await until(() => find('[data-appearance-error]')?.innerText.includes('already uses'), 'a name in use')
    await enter('input[data-theme-name], [data-theme-name] input', 'Crossings')
    await click('[data-theme-commit]')
    await until(() => note().includes('Crossings is saved.') && card('copy-0').innerText.includes('Crossings'), 'renamed')
    check((await user()).designs.length === 1 && card('copy-0').dataset.on === 'true', 'renaming made a second theme or took it off')

    // One change back to the theme's own, the tabs, then everything.
    await click('[data-settings-label="Reading font"] [data-theme-release]')
    await until(() => token('--vertex-editor-font').includes('Georgia'), 'reading font released')
    find('[data-theme-more]').open = true
    await click('[data-theme-layout=row]')
    await until(async () => (await user()).own.includes('layout') && !stage().dataset.side, 'tabs along the top')
    await pick('technical', 'Technical is on')
    check(!stage().dataset.side && JSON.parse((await user()).preset).layout.navigation.kind === 'row', 'tab choice lost with the theme')
    await click('[data-theme-more] [data-theme-release]')
    await until(() => stage().dataset.side === 'left', 'the theme\'s own tabs')
    await advanced()
    await shot('theme-advanced')
    await click('[data-theme-restore]')
    await until(() => !stage().dataset.side, 'before the last change')
    await click('[data-theme-reset]')
    await until(() => token('--vertex-measure') === '41rem' && card('neutral').dataset.on === 'true', 'reset everything')
    check(!(await user()).preset && (await user()).designs.length === 1 && (await read()).themeConfig.primaryColor === 'indigo', 'reset kept a change or lost a theme')

    await click('[data-theme-edit=copy-0]')
    await click('[data-theme-delete]')
    await click('[data-theme-delete-confirm]')
    await until(() => location.pathname === '/settings/theme' && !card('copy-0'), 'deleted')
    check(!(await user()).designs, 'deleted theme left behind')

    await advanced()
    for (let i = 0; i < 2; i++) {
        await click('[data-add-snippet]')
        await enter(`[data-snippet="${i}"] textarea`, `:root{--ux-snippet:${i + 1}}`)
        await click(`[data-snippet="${i}"] [role=switch]`)
    }
    await click('[data-save-snippets]')
    await until(() => token('--ux-snippet') === '2' && !find('[data-save-snippets]'), 'enabled snippets')
    await click('[data-snippet] [data-down]')
    await click('[data-save-snippets]')
    // While they're being saved, they can't be changed.
    await until(() => token('--ux-snippet') === '1' && !find('[data-save-snippets]') && find('[data-theme-snippets] fieldset:enabled'), 'ordered snippets')
    await click('[data-snippet="1"] [role=switch]')
    await click('[data-save-snippets]')
    await until(() => token('--ux-snippet') === '2' && !find('[data-save-snippets]'), 'disabled snippet')
    await shot('appearance-snippets')
    await toggle('[data-theme-keep]', false)
    await pick('manuscript', 'Your own CSS is off')
    check(token('--ux-snippet') === '' && token('--vertex-measure') === '36rem', 'the author\'s look kept personal CSS')
    await toggle('[data-include-css]', true)
    await until(() => token('--ux-snippet') === '2', 'personal CSS back on')

    // A workspace can go back to following User, and then have its own again for the restart.
    await choose(scope, 'Estuary')
    await until(() => token('--vertex-measure') === '52rem', 'workspace own look')
    await advanced()
    await click('[data-theme-reset]')
    await until(async () => !(await local()).advancedThemeConfig?.preset && token('--vertex-measure') === '36rem', 'follow User')
    await pick('technical', 'Technical is on')
    await size(630, 480)
    stage().scrollIntoView({block:'start'})
    await pause(200)
    await shot('theme-narrow')
    await size(900, 600)
    await report({beginPreview:true, studio:'pointing, picking, kept accent and font, author\'s look, undo, workspace, failure, conflict, editing, copies, reset, snippets'})
    point(card('neutral'), 'pointerenter')
    await click('[data-theme-edit=technical]')
    await until(() => find('[data-theme-editing]'), 'an edit that is never saved')
    await enter('input[data-theme-name], [data-theme-name] input', 'Never saved')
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
        check(token('--vertex-measure') === (local ? '52rem' : '36rem') && token('--vertex-control-height') === (local ? '28px' : '36px') &&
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
        await report({focused:document.activeElement?.outerHTML.slice(0,300), path:location.pathname, alert:find('[role=alert]')?.innerText, line:find('[data-theme-note]')?.innerText})
        await shot(`${phase}-failure`)
        throw cause
    }
    await report({finished:true})
    await stateClient.quit()
}
