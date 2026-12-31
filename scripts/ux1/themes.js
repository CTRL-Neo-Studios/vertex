// Disposable Estuary windows only. Public data in; rendered controls, plugin canvas and disk state out.
import {getAllWindows} from '@tauri-apps/api/window'
import {emitTo, once} from '@tauri-apps/api/event'
import {undo, isolateHistory} from '@codemirror/commands'
import {railPreset, stockPreset} from '#shared/utils/themePreset'
import {stateClient} from '~/utils/stateClient'

const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const blocked = () => getComputedStyle(document.body).display === 'none'
const openSettings = invoke => invoke('plugin:vertex|window_open', {request: {kind: 'settings', path: '/settings/theme'}})
const finished = async () => !(await getAllWindows()).some(w => w.label === 'settings')

export async function themeSettings({find, part, frame, until, shot, win, check, reachable, root, pause}) {
    if (root.dataset.launch === 'recovery') {
        await until(() => reachable(find('[data-restore-theme]')), 'Settings recovery action')
        await shot('safe-theme')
        find('[data-restore-theme]').click()
        await until(blocked, 'CSS restored in Settings')
        await emitTo('main', 'ux-theme-restored')
        await until(() => !blocked() && part('theme-recovery'), 'menu recovered Settings too')
    } else {
        await until(() => find('[data-theme-layout=rail]'), 'layout settings')
        find('[data-theme-more]').open = true
        await frame()
        find('[data-theme-layout=rail]').scrollIntoView({block: 'center'})
        await until(() => reachable(find('[data-theme-layout=rail]')), 'reachable layout settings')
        find('[data-theme-layout=rail]').click()
        await until(() => find('[data-theme-layout=rail]').getAttribute('aria-pressed') === 'true', 'choose rail')
        await pause(200)
        await shot('theme-settings')
        const field = find('textarea[data-theme-json], [data-theme-json] textarea')
        const advanced = field.closest('details')
        if (!advanced.open) advanced.querySelector('summary').click()
        await frame()
        field.scrollIntoView({block: 'center'})
        const before = JSON.stringify(await stateClient.getSettings())
        for (const value of ['{', '{"version":42}', JSON.stringify({version: 1, layout: {navigation: {kind: 'row', items: ['tabs', 'tabs']}}})]) {
            field.value = value
            field.dispatchEvent(new Event('input', {bubbles: true}))
            await frame()
            find('[data-apply-theme]').click()
            await frame()
            check(find('[data-theme-error]')?.textContent.includes('Preset not applied') && JSON.stringify(await stateClient.getSettings()) === before, 'invalid preset changed saved appearance')
        }
        await shot('theme-error')
        field.value = JSON.stringify({...railPreset, surfaces: {sheetRadius: 8}})
        field.dispatchEvent(new Event('input', {bubbles: true}))
        await frame()
        find('[data-apply-theme]').click()
        await until(() => !find('[data-theme-error]') && token('--vertex-sheet-radius') === '8px', 'apply valid preset after correction')
    }
    await win.close()
}

export async function recovery({check, find, until, invoke, commandHandlers, report, reachable}) {
    const before = await stateClient.getSettings()
    const button = () => find('[data-home-action=openFolder]')
    await until(() => reachable(button()), 'cold start bypass')
    check(!('recoverSessions' in before) && before.openLastOpenedWindows === false && before.themeConfig.roundedRadius === 0 &&
        before.advancedThemeConfig.customCss.includes('display:none') && !blocked() && token('--ui-radius') === '0.25rem', 'bypass lost legacy data or hid the app')
    // The webviews render independently. Do not issue recovery until both have observed the restored CSS.
    let restored = false
    await once('ux-theme-restored', () => { restored = true })
    await openSettings(invoke)
    await until(() => restored && blocked(), 'personal CSS hides Settings and Home')
    check(!reachable(button()) && token('--ui-radius') === '0rem' && token('--font-sans').includes('Not installed') && token('--font-sans').includes('Geist'), 'legacy fonts, zero radius or CSS not restored')
    await commandHandlers.value['view.stockTheme'].run()
    await until(() => reachable(button()) && token('--ui-radius') === '0.25rem', 'native stock theme command')
    await until(finished, 'recovery settings closed')
    check(JSON.stringify(await stateClient.getSettings()) === JSON.stringify(before), 'recovery rewrote user settings')
    await report({finished: true, startupBypass: true, menuRecovery: true, settingsUnchanged: true})
    await stateClient.quit()
}

export async function themes({all, part, find, until, editor, check, update, report, win, pluginSession, shot, frame, key, invoke, root, size, press, settled, reachable}) {
    const view = editor(), {tabs} = pluginSession(), witness = find('[data-witness]'), canvas = find('[data-theme-canvas]')
    const pixel = () => Array.from(canvas.getContext('2d').getImageData(0, 0, 1, 1).data).join(',')
    const initial = pixel(), accent = token('--ui-primary')
    const original = view.state.doc, order = JSON.stringify(tabs.list()), note = tabs.active()
    const settings = await stateClient.getSettings()
    const workspace = part('workspace')
    // In a rail its own strip moves the window; in a row, the space over the tabs.
    const grip = () => workspace.hasAttribute('data-rail') ? reachable(find('[data-window-grip]'))
        : !!document.elementFromPoint(active().getBoundingClientRect().left + 20, 3)?.closest('[data-tauri-drag-region=deep]')
    const active = () => find('[data-part=tab] [aria-current=page]')
    const rail = side => workspace.dataset.rail === side && part('tabs')?.dataset.orientation === 'vertical'
    const row = () => !workspace.hasAttribute('data-rail') && part('tabs')?.dataset.orientation === 'horizontal'
    const apply = data => update(settings => { settings.advancedThemeConfig.preset = JSON.stringify(data) })
    async function intact() {
        await until(() => !workspace.hasAttribute('data-moving'), 'panels at rest')
        check(editor() === view && tabs.active() === note && JSON.stringify(tabs.list()) === order, 'theme replaced document or reordered tabs')
        check(find('[data-witness]') === witness && canvas.isConnected && globalThis.ux2Activity.peak === 1, 'theme remounted plugin')
        for (const name of ['tabs', 'tab-list', 'tabs-menu', 'workspace-switcher', 'editor']) {
            check(all(`[data-part=${name}]`).length === 1, `missing or duplicate ${name}`)
        }
        check(grip() && reachable(active()) && reachable(part('tabs-menu')) && reachable(part('workspace-switcher')), 'obstructed grip, tab or menu')
    }
    await size(1440, 900)
    await until(() => row() && reachable(active()), 'stock tabs')
    await intact()
    const at = original.toString().indexOf('watching')
    view.focus()
    view.dispatch({changes: {from: at, insert: 'still '}, userEvent: 'input.type', selection: {anchor: at, head: at + 5},
        annotations: isolateHistory.of('full')})
    const {doc, selection} = view.state
    const dark = {
        ...railPreset,
        palette: {mode: 'dark', dark: {surface: '#17201f', ink: '#f0fbf8', accent: '#52dcb6', warning: '#efbc59'},
            light: {surface: '#fffffa', ink: '#153834', accent: '#137654'}},
        type: {font: 'Inter', size: 1}, surfaces: {radius: 0, sheetRadius: 4, density: 'compact', inset: 6, elevation: 'none'},
        editor: {font: 'Georgia', mono: 'SF Mono', measure: 30, size: 1.125, lineHeight: 1.8, code: {dark: {keyword: '#ecab74'}}},
        motion: {enter: 0, exit: 0, feedback: 0},
    }
    await apply(dark)
    await until(() => rail('left') && reachable(active()) && root.classList.contains('dark') && pixel() === '82,220,182,255', 'dark rail and canvas')
    await intact()
    const tab = active().closest('[data-part=tab]')
    check(tab.dataset.dirty === 'true' && tab.querySelector('[data-part=tab-status]')?.offsetWidth && tab.querySelector('[data-part=tab-parent]')?.textContent === 'Drafts', 'pending two-line tab')
    check(view.state.doc.eq(doc) && view.state.selection.eq(selection) && document.activeElement === view.contentDOM, 'lost selection or focus on rail switch')
    const text = getComputedStyle(view.contentDOM)
    check(text.fontFamily.includes('Georgia') && text.fontSize === '18px' && Math.abs(parseFloat(text.lineHeight) - 32.4) < .2 && view.contentDOM.offsetWidth <= 480, 'editor type, measure or leading')
    check(token('--ui-radius') === '0rem' && token('--vertex-code-keyword') === '#ecab74' && token('--vertex-warning') === '#efbc59' && token('--vertex-elevation') === 'none', 'role mapping')
    await shot('rail-dark')
    await until(() => !find('[data-part=tab][data-dirty=true]'), 'rail autosave')
    check(undo(view) && view.state.doc.eq(original), 'rail discarded undo')
    await frame()
    await until(() => !find('[data-part=tab][data-dirty=true]'), 'rail undo saved')
    press('right')
    await frame()
    check(!part('right'), 'zero duration exit')
    press('right')
    await settled('right', 272)
    active().focus()
    key('ArrowDown')
    await until(() => document.activeElement?.ariaLabel === 'North Harbour.md', 'vertical focus order')
    const move = key => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key, altKey: true, bubbles: true, cancelable: true}))
    move('ArrowUp')
    await until(() => tabs.list()[0].id !== note && document.activeElement?.ariaLabel === 'North Harbour.md', 'rail reorder')
    move('ArrowDown')
    await until(() => JSON.stringify(tabs.list()) === order, 'rail reorder back')
    const target = active(), source = document.activeElement
    const box = target.getBoundingClientRect(), dataTransfer = new DataTransfer()
    const drag = (el, type) => el.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, clientX: box.right - 4, clientY: box.top + 2, dataTransfer,
    }))
    drag(source, 'dragstart')
    drag(target, 'dragover')
    await frame()
    check(/^0px \d/.test(target.closest('[data-part=tab]').style.translate), 'the tab below didn\'t make room downwards')
    drag(target, 'drop')
    drag(source, 'dragend')
    await until(() => tabs.list()[0].id !== note && document.activeElement?.ariaLabel === 'North Harbour.md', 'rail drag')
    move('ArrowDown')
    await until(() => JSON.stringify(tabs.list()) === order, 'restore rail drag order')
    await apply({...dark, palette: {...dark.palette, mode: 'light'}, layout: {...dark.layout, navigation: {...dark.layout.navigation, side: 'right'}}})
    await until(() => rail('right') && pixel() === '19,118,84,255' && reachable(active()), 'light right rail')
    await intact()
    await until(() => !find('.cm-selection-toolbar'), 'toolbar dismissed before rail navigation')
    await shot('rail-light')
    await size(720, 480)
    // Only one full tab fits here. Keep keyboard focus visible, then return to the active document.
    await until(() => row() && document.activeElement.ariaLabel === 'North Harbour.md' && reachable(document.activeElement), 'compact keyboard focus')
    key('Home')
    await until(() => document.activeElement === active() && reachable(active()), 'compact active tab')
    await intact()
    await shot('rail-compact')
    await size(1440, 900)
    await until(() => rail('right') && document.activeElement === active() && reachable(active()), 'rail after resize')
    await size(720, 480)
    await until(() => row() && reachable(active()), 'compact fallback')
    await intact()
    await size(1440, 900)
    await until(() => rail('right') && reachable(active()), 'return to rail')
    await apply(stockPreset)
    await until(() => row() && pixel() === initial && token('--ui-primary') === accent && reachable(active()), 'plugin appearance restored')
    await intact()
    check(!getComputedStyle(view.contentDOM).fontFamily.includes('Georgia') && token('--code-keyword') !== '#ecab74' && token('--vertex-inset') === '9px', 'stale theme values')
    await openSettings(invoke)
    await until(finished, 'verified Theme settings')
    await until(() => rail('left') && reachable(active()) && token('--vertex-sheet-radius') === '8px', 'rail via Settings')
    await intact()
    await shot('rail')
    const saved = await stateClient.getSettings()
    const {previous, preset, own, ...untouched} = saved.advancedThemeConfig
    check(previous && JSON.parse(previous)['advancedThemeConfig.preset'] && JSON.parse(preset).surfaces.sheetRadius === 8 && !own.includes('layout'), 'missing previous appearance, or JSON left as a change by hand')
    check(JSON.stringify({...untouched, preset:settings.advancedThemeConfig.preset}) === JSON.stringify(settings.advancedThemeConfig), 'switch changed other appearance settings')
    await update(next => { next.advancedThemeConfig = settings.advancedThemeConfig })
    await until(() => row() && reachable(active()), 'return to personal theme')
    await intact()
    const after = await stateClient.getSettings()
    check(JSON.stringify(after) === JSON.stringify(settings), 'switch altered personal configuration')
    check(part('left').offsetWidth === 192 && part('right').offsetWidth === 272, 'rail changed sidebar widths')
    const {files, index, session} = pluginSession()
    await files.vault().create('Harbour.js', 'const crossing = 12')
    const script = index.byPath(`${session.rootPath}/Harbour.js`)
    await tabs.open(script.uuid)
    const keyword = () => all('.cm-code-editor .cm-line span').find(el => el.textContent === 'const')
    await until(keyword, 'code editor language')
    const initialColor = getComputedStyle(keyword()).color
    await apply({version: 1, editor: {code: {light: {keyword: '#9142af'}}}})
    await until(() => keyword() && getComputedStyle(keyword()).color === 'rgb(145, 66, 175)', 'code editor token color')
    await update(next => { next.advancedThemeConfig.preset = settings.advancedThemeConfig.preset })
    await until(() => keyword() && getComputedStyle(keyword()).color === initialColor, 'code editor style rollback')
    await tabs.open(note)
    await until(editor, 'return from code view')
    await tabs.close(script.uuid)
    check(JSON.stringify(tabs.list()) === order, 'code view changed saved order')
    await size(1100, 700)
    await win.setFocus()
    await report({themes: 'B, left/right rail, compact, editor, canvas, invalid imports, rollback', initial, accent})
}
