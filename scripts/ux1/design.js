// Settings shows Manuscript's own page in the disposable trial. Only its preview may change.
export default async function design({find, all, frame, until, check, shot, reachable}) {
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
    const stage = name => find('[data-theme-stage]').style.getPropertyValue(name).trim()
    async function enter(selector, value) {
        const input = await focus(selector)
        input.value = value
        input.dispatchEvent(new Event('input', {bubbles: true}))
        await frame()
        check(input === document.activeElement && input.value === value, `lost focus or input: ${selector}`)
        return input
    }
    async function number(name, value) {
        const input = await enter(`input[data-design-number="${name}"]`, value)
        input.blur()
        await frame()
        check(input.getAttribute('aria-valuenow') === value, `number not applied: ${name}`)
    }
    const swatch = name => `input[data-design-color=${name}]`
    await click('[data-design-tone=light]')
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
    check(stage('--ink') === '#202020' && stage('--accent') === '#245256', 'preview does not follow the colors')
    await shot('design-colors')

    await number('type.size', '1.125')
    await number('editor.measure', '48')
    check(stage('--measure') === '48rem', 'preview does not follow the text')
    await click('[data-design-tone=dark]')
    get('[data-design-code]').open = true
    await frame()
    await enter(swatch('keyword'), '#BBEEDD')
    const fields = '[data-design-section=fields]'
    await click(`${fields} [data-design-target="surfaces.density"] [data-design-choice=regular]`)
    await click('[data-design-author] summary')
    const author = '[data-design-field="motion.ease"]'
    await click(`${author} [role=switch]`)
    await enter(`${author} input:not([type=checkbox]):not([type=hidden])`, '')
    check(!valid(), 'empty shortcut label accepted')
    await enter(`${author} input:not([type=checkbox]):not([type=hidden])`, 'Pane rhythm')
    await click(`${fields} [data-design-target="motion.ease"] [data-design-choice=ease-out]`)
    check(get('[data-design-section=motion] [data-design-choice=ease-out]').getAttribute('aria-pressed') === 'true', 'motion shortcut did not update its setting')
    await number('motion.exit', '0')
    check(get('[data-design-section=surfaces] [data-design-choice=regular]').getAttribute('aria-pressed') === 'true', 'spacing shortcut did not update its setting')
    await number('surfaces.radius', '0')

    await click('[data-design-position=right]')
    check(find('[data-theme-stage]').dataset.side === 'right', 'preview does not follow the tabs')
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
    await click('[data-design-tone=light]')
    check(get(swatch('ink')).value === '#202020' && get(swatch('accent')).value === '#245256', 'palette lost while arranging tabs')
    check(valid() && order('controls').join(',') === moved.controls && order('parts').join(',') === moved.parts &&
        get('[data-design-tools=below]').getAttribute('aria-pressed') === 'true', 'layout was invalid or lost when changing sections')
}
