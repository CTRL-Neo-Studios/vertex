// Tabs, path, side buttons and chats: names, menus, previews, tooltips, shortcuts and docking. Synthetic input, scratch vault only.
import {chatClient} from '../layers/chat/app/lib/client'
import {commandHandlers} from '~/utils/commands'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

export default async function controls({find, all, part, until, pause, check, report, shot, reachable, key, size, pluginSession}) {
    const {tabs, session, index, views} = pluginSession(), root = session.rootPath
    const menu = () => find('[role=menu]')
    const labels = () => [...menu().querySelectorAll('[role=menuitem]')].map(item => item.innerText.split('\n')[0].trim())
    const rightClick = el => {
        const box = el.getBoundingClientRect()
        return el.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2}))
    }
    const closeMenu = async () => {
        key('Escape')
        await until(() => !menu(), 'menu closed')
    }
    const hover = async el => {
        const box = el.getBoundingClientRect(), at = {bubbles: true, pointerType: 'mouse', clientX: box.left + 12, clientY: box.top + 8}
        el.dispatchEvent(new PointerEvent('pointermove', at))
        await until(() => find('[role=tooltip]') ?? find('[data-part=tab-preview]'), 'tooltip')
    }
    const leave = async el => {
        el.dispatchEvent(new PointerEvent('pointerleave', {pointerType: 'mouse'}))
        el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerType: 'mouse', button: 2}))
        await until(() => !find('[data-part=tab-preview]'), 'tooltip closed')
    }
    const button = name => find(`[data-part=tab] > button:first-child[aria-label="${name}"]`)
    const reach = async (name, end) => {
        part('tab-list').scrollLeft = end ? part('tab-list').scrollWidth : 0
        await until(() => button(name), `${name} on screen`)
        await pause(150)
        return button(name)
    }

    // The side shortcuts, as the menu runs them.
    for (const [side, name] of [['left', 'Left'], ['right', 'Right']]) {
        const {run, enabled} = commandHandlers.value[`view.toggle${name}Panel`], open = !!part(side)
        check(enabled(), `${side} shortcut enabled`)
        run()
        await until(() => !!part(side) !== open, `${side} toggled`)
        await pause(300)
        run()
        await until(() => !!part(side) === open, `${side} back`)
        await pause(300)
    }

    // A chat's tab has the chat's name without the Chats view ever having been open.
    const chat = {version: 1, id: crypto.randomUUID(), title: 'Who rang the bell?', folder: '', created: Date.now(), updated: Date.now(), mode: 'read', messages: [
        {id: 'a', role: 'user', parts: [{type: 'text', text: 'Who rang the bell on the pier?'}]},
        {id: 'b', role: 'assistant', parts: [{type: 'text', text: 'Nobody ever did. The **night boat** came when the man at the far end took off his cap.'}]},
    ]}
    await chatClient.write(root, 'app', chat)
    await tabs.open(chat.id, 'chat')
    await until(() => button(chat.title), 'chat tab named after its chat')
    await hover(button(chat.title))
    await until(() => find('[data-part=tab-preview]')?.innerText.includes('night boat came'), 'chat preview')
    await pause(250)
    await shot('controls-chat-preview')
    await leave(button(chat.title))

    // A note's preview, and its tab's and path's menus.
    const note = index.byPath(`${root}/Drafts/The night ferry.md`)
    await tabs.open(note.uuid)
    await until(() => button('The night ferry.md')?.getAttribute('aria-current') === 'page', 'note tab')
    await pause(400)
    await hover(button('The night ferry.md'))
    await until(() => find('[data-part=tab-preview]')?.innerText.includes('small brass bell'), 'note preview')
    const preview = find('[data-part=tab-preview]').innerText
    check(!/[#*]|^---/.test(preview), `Markdown in the preview: ${preview}`)
    await pause(250)
    // Short names are whole: only a tab at its widest cuts its name.
    const cut = all('[data-part=tab-title]').filter(el => el.scrollWidth > el.clientWidth + 1 && el.closest('[data-part=tab]').offsetWidth < 250)
    check(!cut.length, `cut names: ${cut.map(el => el.innerText)}`)
    await shot('controls-preview')
    await leave(button('The night ferry.md'))
    rightClick(button('The night ferry.md'))
    await until(menu, 'tab menu')
    const tabMenu = labels()
    check(['Close Tab', 'Close Other Tabs', 'Close Tabs After This One', 'Close All Tabs', 'Copy relative path', 'Rename'].every(label => tabMenu.includes(label))
        && !tabMenu.some(label => /^New |Open in new tab|Paste/i.test(label)), `tab menu: ${tabMenu}`)
    await shot('controls-tab-menu')
    await closeMenu()
    rightClick(await reach(chat.title, true))
    await until(menu, 'chat tab menu')
    check(labels().includes('Show in side panel') || labels().some(label => /side panel/i.test(label)), `chat menu: ${labels()}`)
    await closeMenu()
    const crumbs = [...find('[data-part=breadcrumbs]').querySelectorAll('li')].filter(el => el.innerText.trim() && el.innerText.trim() !== '/')
    for (const [crumb, wanted] of [[crumbs[0], 'folder'], [crumbs.at(-1), 'file']]) {
        rightClick(crumb.querySelector('span') ?? crumb)
        await until(menu, `${wanted} path menu`)
        check(labels().includes('Copy full path'), `${wanted} path menu: ${labels()}`)
        await closeMenu()
    }
    check(!rightClick(find('[data-part=tools]')) && !rightClick(part('workspace')), 'the browser\'s own menu would open')
    check(rightClick(find('[data-part=editor] .cm-content')) !== undefined, 'note menu')
    await pause(100)
    if (menu()) await closeMenu()

    // Close the others: only this one stays, and it stays shown.
    const before = tabs.list().length

    // Drag the chat to the right side: it leaves the tabs and shows there, and the window opens the side if it's shut.
    if (part('right')) find('[data-panel-toggle=right]').click()
    await until(() => !part('right'), 'right side shut')
    const source = await reach(chat.title, true), transfer = new DataTransfer()
    const send = (el, type) => {
        const box = el.getBoundingClientRect()
        return el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.left + box.width / 2, clientY: box.top + 80}))
    }
    send(source, 'dragstart')
    await until(() => find('[data-tab-dock=right]'), 'dock areas')
    send(find('[data-tab-dock=right]'), 'dragover')
    await until(() => find('[data-tab-dock=right]').dataset.over === 'true', 'dock marked')
    await shot('controls-dock')
    send(find('[data-tab-dock=right]'), 'drop')
    await until(() => part('right')?.innerText.includes('Nobody ever did') && !tabs.list().some(tab => tab.id === chat.id), 'chat in the right side')
    check(!find('[data-tab-dock]') && tabs.list().length === before - 1, 'dock areas left behind')
    await pause(400)
    await shot('controls-docked')
    // A note can't be docked: no areas.
    send(await reach('The night ferry.md'), 'dragstart')
    await wait(150)
    check(!find('[data-tab-dock]'), 'dock areas for a note')
    send(button('The night ferry.md'), 'dragend')

    // Links: one panel, both ways.
    check(views.show('links'), 'Links panel')
    await until(() => part('right')?.innerText.match(/Links from this note/), 'both groups')
    await pause(300)
    await shot('controls-links')

    // Every icon button says what it does under the pointer: its own tooltip, or its name in the shared one.
    const silent = all('button').filter(el => el.checkVisibility({opacityProperty: true}) && !el.innerText.trim() && !el.closest('.cm-editor')
        && !el.hasAttribute('data-grace-area-trigger') && !el.ariaLabel)
    const reading = find('[data-part=reading]')
    // Again and again: the real pointer, if it rests on this window, points at something else in between.
    await until(() => {
        reading.dispatchEvent(new PointerEvent('pointerover', {bubbles: true, pointerType: 'mouse'}))
        return find('[role=tooltip]')?.innerText.includes(reading.ariaLabel)
    }, 'shared tooltip')
    await pause(250)
    await shot('controls-tooltip')
    reading.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerType: 'mouse', button: 2}))
    await until(() => !find('[role=tooltip]'), 'shared tooltip closed')
    await report({controls: 'chat name, previews, menus, docking, shortcuts', silent: silent.map(el => el.ariaLabel || el.outerHTML.slice(0, 160))})
    check(!silent.length, `buttons without a tooltip: ${silent.map(el => el.ariaLabel || el.dataset.part)}`)

    // The bottom panel lies on the sidebars' tone, under a page that ends above it. Shut, the page takes all of it.
    if (part('bottom')) {
        const tone = el => getComputedStyle(el).backgroundColor, none = 'rgba(0, 0, 0, 0)'
        const still = () => until(() => !part('workspace').hasAttribute('data-moving'), 'panels at rest')
        const ground = () => getComputedStyle(part('workspace'), '::before').opacity === '1'
        await still()
        const desk = part('desk').querySelector(':scope > [data-slot=body]'), radius = () => getComputedStyle(part('sheet')).borderBottomLeftRadius
        check(tone(desk) === none && tone(part('bottom')) === none && tone(part('sheet')) !== none && ground()
            && radius() !== '0px', `bottom panel: ${tone(desk)} ${tone(part('bottom'))} ${tone(part('sheet'))} ${radius()}`)
        for (const side of ['left', 'right']) if (part(side)) find(`[data-panel-toggle=${side}]`).click()
        await until(() => !part('left') && !part('right'), 'both sides shut')
        await pause(300)
        await shot('controls-bottom-alone')
        check(ground(), 'no ground under the bottom panel')
        find('[data-bottom-close]').click()
        await until(() => !part('bottom'), 'bottom shut')
        await pause(300)
        check(tone(part('workspace')) === tone(desk) && !ground() && radius() === '0px', `page with everything shut: ${tone(part('workspace'))} ${tone(desk)} ${radius()}`)
        find('[data-bottom-toggle]').click()
        for (const side of ['left', 'right']) find(`[data-panel-toggle=${side}]`).click()
        await until(() => part('left') && part('right') && part('bottom'), 'panels back')
        await pause(300)
    }

    // Git's buttons stay inside their panel at its narrowest.
    if (views.show('git')) {
        await until(() => find('[data-git-commit-box]'), 'commit box')
        await size(720, 600)
        await pause(400)
        const box = find('[data-git-commit-box]').getBoundingClientRect()
        const out = [...find('[data-git-commit-box]').querySelectorAll('button, textarea')].filter(el => el.getBoundingClientRect().right > box.right + .5)
        await shot('controls-git')
        check(!out.length, `outside the panel: ${out.map(el => el.innerText)}`)
        await size(1100, 700)
        views.show('files')
        await until(() => part('files'), 'Files again')
    }
    check(reachable(find('[data-panel-toggle=left]')), 'left toggle')
}
