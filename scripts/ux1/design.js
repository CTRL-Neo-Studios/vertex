// Settings has opened a duplicate of the manuscript preset in the disposable trial.
export default async function design({find, all, frame, until, key, check, shot, reachable}) {
    const root = '[data-theme-design]'
    const get = selector => find(`${root} ${selector}`)
    const valid = () => find(root).dataset.designValid === 'true'
    async function focus(selector) {
        const control = get(selector)
        check(control, `missing design control: ${selector}`)
        control.scrollIntoView({block: 'center', behavior: 'instant'})
        await until(() => reachable(control), `reach ${selector}`)
        control.focus()
        return control
    }
    async function click(selector) {
        const control = await focus(selector)
        control.click()
        await frame()
    }
    async function section(name) {
        const tab = await focus(`[data-design-section=${name}]`)
        key('Enter')
        await until(() => tab.getAttribute('aria-selected') === 'true' && document.getElementById(tab.getAttribute('aria-controls')), `edit ${name}`)
        await frame()
    }
    async function enter(selector, value) {
        const input = await focus(selector)
        input.value = value
        input.dispatchEvent(new Event('input', {bubbles: true}))
        await frame()
        check(input === document.activeElement && input.value === value, `lost focus or input: ${selector}`)
        return input
    }
    async function number(name, value) {
        const input = await enter(`input[data-design-number=${name}]`, value)
        input.blur()
        await frame()
        check(input.getAttribute('aria-valuenow') === value, `number not applied: ${name}`)
    }
    const swatch = name => `input[data-design-color=${name}]`
    await section('palette')
    await enter(swatch('surface'), '#FFFF')
    check(!valid() && find('[data-theme-commit]').disabled && find('[data-theme-export]').disabled, 'partial color can be saved')
    await click('[data-design-tone=dark]')
    await click('[data-design-tone=light]')
    check(!valid() && get(swatch('surface')).value === '#FFFF', 'incomplete color lost on mode switch')
    await enter(swatch('surface'), '#FFFFFF')
    await enter(swatch('ink'), '#EEEEEE')
    check(!valid() && get('[data-design-contrast=ink]'), 'unsafe text contrast accepted')
    await enter(swatch('ink'), '#202020')
    await enter(swatch('accent'), '#EEEEEE')
    check(valid() && get('[data-design-contrast=accent]'), 'accent warning blocked the preset')
    await enter(swatch('accent'), '#245256')
    await shot('design-colors')

    await section('type')
    await number('size', '1.125')
    await section('editor')
    await number('measure', '48')
    await click('[data-design-tone=dark]')
    await enter(swatch('keyword'), '#BBEEDD')
    await section('fields')
    await click('[data-design-target="surfaces.density"] [data-design-choice=regular]')
    await click('[data-design-author] summary')
    const author = '[data-design-field="motion.ease"]'
    await click(`${author} [role=switch]`)
    await enter(`${author} input:not([type=checkbox]):not([type=hidden])`, '')
    check(!valid(), 'empty shortcut label accepted')
    await enter(`${author} input:not([type=checkbox]):not([type=hidden])`, 'Pane rhythm')
    await click('[data-design-target="motion.ease"] [data-design-choice=linear]')
    await section('motion')
    check(get('[data-design-choice=linear]').getAttribute('aria-pressed') === 'true', 'motion shortcut did not update its setting')
    await number('exit', '0')
    await section('surfaces')
    check(get('[data-design-choice=regular]').getAttribute('aria-pressed') === 'true', 'spacing shortcut did not update its setting')
    await number('radius', '0')

    await section('layout')
    await click('[data-design-position=right]')
    await click('[data-design-tools=below]')
    const parent = '[data-design-parent] [role=switch]'
    if (get(parent).getAttribute('aria-checked') !== 'true') await click(parent)
    await number('width', '224')
    const order = group => all(`${root} [data-design-order=${group}] [data-design-item]`).map(item => item.dataset.designItem)
    const moved = {}
    for (const group of ['controls', 'parts']) {
        const [first, second, ...rest] = order(group)
        await click(`[data-design-item="${first}"] [data-design-step="1"]`)
        moved[group] = [second, first, ...rest].join(',')
        check(order(group).join(',') === moved[group] && document.activeElement.closest('[data-design-item]')?.dataset.designItem === first,
            `${group} did not reorder with focus`)
    }
    await shot('design-layout')
    await section('palette')
    await click('[data-design-tone=light]')
    check(get(swatch('ink')).value === '#202020' && get(swatch('accent')).value === '#245256', 'palette lost while arranging tabs')
    await section('layout')
    check(valid() && order('controls').join(',') === moved.controls && order('parts').join(',') === moved.parts &&
        get('[data-design-tools=below]').getAttribute('aria-pressed') === 'true', 'layout was invalid or lost when changing sections')
}
