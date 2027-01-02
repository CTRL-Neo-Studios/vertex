// Disposable session only. Real Files menu and SDK picker; no file or settings writes.
export default async function overlays({find, all, part, frame, until, key, strike, check, shot, report, pluginSession, invoke, reachable}) {
    const focus = document.activeElement, width = innerWidth
    const files = pluginSession().files
    const tree = part('left').querySelector('[role=tree]')
    const selected = tree.querySelector('[aria-selected=true]')
    const row = selected ?? [...tree.querySelectorAll('[role=treeitem]')].find(el => el.innerText.includes('Drafts'))
    const outline = part('right').querySelector('[data-panel-slot][aria-pressed=true]')
    const menu = () => find('[role=menu]')
    const dialog = () => find('[role=dialog][data-state=open]')
    const ready = el => reachable(el) && !el.getAnimations().length
    const restored = target => until(() => !menu() && !dialog() && document.activeElement === target, `restore ${target.outerHTML.slice(0, 100)}`)
    const input = (el, value) => {
        el.value = value
        el.dispatchEvent(new Event('input', {bubbles: true}))
    }
    function fits(el) {
        const rect = el.getBoundingClientRect()
        check(rect.width && rect.height && rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
            `outside ${innerWidth} × ${innerHeight}: ${JSON.stringify(rect)}`)
        check(el.scrollWidth <= el.clientWidth + 1, `horizontal overflow: ${el.innerText.slice(0, 80)}`)
        return rect
    }
    function dismissOutside() {
        const rect = outline.getBoundingClientRect()
        const clientX = rect.left + rect.width / 2, clientY = rect.top + rect.height / 2
        for (const type of ['pointerdown', 'pointerup', 'click']) {
            const hit = document.elementFromPoint(clientX, clientY)
            check(hit && !outline.contains(hit) && !hit.closest('[role=menu], [role=dialog]'), `click-through or covered test point: ${type}`)
            hit.dispatchEvent(new PointerEvent(type, {pointerType: 'mouse', clientX, clientY, bubbles: true, cancelable: true}))
        }
    }
    async function menus(zoom) {
        for (const clientX of [2, innerWidth - 2]) {
            for (const clientY of [2, innerHeight - 2]) {
                row.dispatchEvent(new MouseEvent('contextmenu', {clientX, clientY, button: 2, bubbles: true, cancelable: true}))
                await until(() => ready(menu()), 'Files context menu')
                const rect = fits(menu())
                check(Math.max(rect.left - clientX, clientX - rect.right, rect.top - clientY, clientY - rect.bottom) < 16, 'menu detached from invocation')
                const trigger = menu().querySelector('[aria-haspopup=menu]:not([data-disabled])')
                check(reachable(trigger), 'unreachable submenu')
                trigger.click()
                await until(() => all('[role=menu]').length === 2 && ready(all('[role=menu]')[1]), 'pointer submenu')
                fits(all('[role=menu]')[1])
                if (zoom && clientX > 2 && clientY > 2) await shot('menu-edge')
                key('Escape')
                await until(() => all('[role=menu]').length === 1 && document.activeElement === trigger, 'Escape back to parent menu')
                key('Escape')
                await restored(row)
            }
        }
        row.focus()
        row.dispatchEvent(new KeyboardEvent('keydown', {key: 'F10', shiftKey: true, bubbles: true, cancelable: true}))
        await until(() => ready(menu()) && menu().contains(document.activeElement), 'keyboard menu')
        const box = row.getBoundingClientRect(), rect = fits(menu())
        check(rect.left <= box.right + 8 && rect.right >= box.left - 8 && rect.top <= box.bottom + 8 && rect.bottom >= box.top - 8, 'keyboard menu detached from row')
        const trigger = menu().querySelector('[aria-haspopup=menu]:not([data-disabled])')
        for (let i = 0; i < 5 && trigger !== document.activeElement; i++) {
            key('ArrowDown')
            await frame()
        }
        check(document.activeElement === trigger, 'keyboard submenu trigger')
        key('ArrowRight')
        await until(() => all('[role=menu]')[1]?.contains(document.activeElement), 'keyboard submenu')
        key('ArrowLeft')
        await until(() => all('[role=menu]').length === 1 && document.activeElement === trigger, 'Back to parent menu')
        dismissOutside()
        await restored(row)
    }
    try {
        check(reachable(row) && reachable(outline), 'Files and Outline targets')
        await menus(false)
        await invoke('page_zoom', {factor: 1.25})
        await until(() => Math.abs(innerWidth - width / 1.25) <= 1, 'overlay zoom')
        await menus(true)
        await strike('cmd+p')
        await until(() => dialog()?.querySelector('input'), 'palette visible')
        const palette = dialog().querySelector('input')
        check(document.activeElement === palette && palette.getAttribute('aria-label') && !palette.value, 'palette not ready on first frame')
        input(palette, 'Harbour')
        await until(() => all('[role=option]').some(el => el.innerText.includes('North Harbour')), 'palette received input')
        const title = '选择要附加到当前笔记的工作区文件（仅限此文件夹及其子文件夹中的 Markdown 文档） — ' + 'Donaudampfschifffahrtsgesellschaft'.repeat(3)
        const choose = () => files.pick({title, kind: 'file', multiple: true, extensions: 'md'})
        const cancelled = choose()
        await until(() => part('vault-picker')?.querySelector('input'), 'nested picker visible')
        const field = part('vault-picker').querySelector('input'), picker = field.closest('[role=dialog]')
        check(document.activeElement === field && field.getAttribute('aria-label'), 'picker not ready on first frame')
        input(field, 'The night ferry')
        key('ArrowDown')
        await until(() => document.activeElement.matches('[role=treeitem]') && document.activeElement.innerText.includes('The night ferry'), 'fresh filtered result')
        key('Enter')
        await until(() => document.activeElement.getAttribute('aria-selected') === 'true' && ready(picker), 'keyboard selection')
        fits(picker)
        fits(picker.querySelector('[data-slot=title]'))
        await shot('picker-zoom')
        key('Escape')
        await until(() => !picker.isConnected && document.activeElement === palette, 'restore parent palette')
        check(await cancelled === undefined && palette.value === 'Harbour', 'nested Escape changed parent or returned a choice')
        key('Escape')
        await restored(row)
        const dismissed = choose()
        await until(() => ready(dialog()), 'pointer picker')
        dismissOutside()
        await restored(row)
        check(await dismissed === undefined && reachable(outline), 'outside click reached workspace or submitted picker')
        await report({overlays: {pointerCorners: 8, keyboardMenus: 2, nestedEscape: true, zoom: innerWidth, picker: 'first frame, filtered, selected, cancelled'}})
    } finally {
        await invoke('page_zoom', {factor: 1})
        await until(() => Math.abs(innerWidth - width) <= 1, 'restore overlay zoom')
        if (!selected && document.activeElement === row) key('Escape')
        focus.focus({preventScroll: true})
    }
}
