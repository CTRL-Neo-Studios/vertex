import {stateClient} from '~/utils/stateClient'

// All actions run in the dedicated recorder's two profiles. No real system pickers or public releases.
export default async function packages(helpers) {
    const {win,root,find,all,until,check,shot,frame,report,reachable,invoke,key,pause,size} = helpers
    const phase = root.dataset.launch
    const read = () => stateClient.getSettings()
    const settings = async () => (await read()).advancedThemeConfig
    const records = async () => (await settings())?.themePackages ?? []
    const original = async () => JSON.parse((await records())[0]).theme
    const measure = () => getComputedStyle(root).getPropertyValue('--vertex-measure').trim()
    const restart = phase === 'package-restart'
    if (win.label === 'main') {
        await until(() => find('[data-part=home]'), 'package fixture Home')
        return invoke('plugin:vertex|window_open', {request:restart ? {kind:'session',uuid:'harbour',title:'Harbour'} : {kind:'settings', path:'/settings/theme'}})
    }
    if (restart) {
        await until(() => helpers.pluginSession() && find('[data-part=tabs]'), 'offline workspace')
        await pause(350)
        check(win.label === 'session-harbour' && !Object.keys((await stateClient.getTrust()).folders).length, 'workspace gained trust')
        check(!(await records()).length && measure() === '45rem' && (await settings()).designs.length === 1, 'workspace install or local fallback lost')
        check(getComputedStyle(document.body).display !== 'none' && root.classList.contains('dark'), 'untrusted CSS or palette applied')
        await report({requests:0, localFallback:true, untrusted:true, finished:true})
        return stateClient.quit()
    }
    const review = () => find('[data-package-review]')
    const error = () => find('[data-package-error]')
    const control = async selector => {
        await until(() => find(selector), `missing ${selector}`)
        const el = find(selector)
        el.scrollIntoView({block:'center', behavior:'instant'})
        await until(() => reachable(el), `unreachable ${selector}`)
        el.focus({preventScroll:true})
        return el
    }
    const click = async selector => {
        const el = await control(selector)
        el.click()
        await frame()
    }
    async function enter(name, value) {
        const selector = `input[${name}], [${name}] input`
        const input = await control(selector)
        input.value = value
        input.dispatchEvent(new Event('input',{bubbles:true}))
        await frame()
        input.blur()
        await frame()
    }
    const toggle = name => click(`[${name}][role=checkbox], [${name}] [role=checkbox]`)
    async function customize(name, width) {
        await click('[data-theme-duplicate=' + (phase === 'package-author' ? 'manuscript' : 'pkg-coast') + ']')
        await enter('data-theme-name', name)
        const editor = await control('[data-design-section=editor]')
        key('Enter')
        await until(() => editor.getAttribute('aria-selected') === 'true', 'Editor tab')
        await enter('data-design-number=measure', String(width))
        await until(() => measure() === `${width}rem`, 'visually edited measure')
    }
    async function author() {
        await customize('Coast', 47)
        await click('[data-theme-export]')
        await control('input[data-share-name], [data-share-name] input')
        key('Escape')
        await until(() => !find('[data-share-submit]') && reachable(find('[data-theme-export]')), 'cancel export')
        await report({cancelled:true})
        await click('[data-theme-export]')
        await enter('data-share-id','coast')
        await enter('data-share-author','Harbour Press')
        check(all('[data-share-snippet]').length === 1 && !/private title|private css|--private/.test(find('[role=dialog]').innerText), 'unsupported style or label shared')
        await toggle('data-share-snippet="0"')
        await click('[data-share-pixel="0"]')
        await control('input[data-share-name], [data-share-name] input')
        await pause(250)
        await shot('theme-export')
        await click('[data-share-submit]')
        await until(() => !find('[data-share-submit]') && !find('[data-theme-commit]').disabled, 'finished export')
        check(!find('[data-appearance-error]') && !(await settings()).designs, 'export changed original')
    }
    async function reader() {
        check(!(await settings()), 'not a clean recipient profile')
        const installed = () => find('[data-installed-theme=coast]')
        const accept = async version => {
            await click('[data-theme-install]')
            await until(() => !review() && (version ? installed()?.textContent.includes(version) : !installed()), `library ${version ?? 'removed'}`)
        }
        const decline = async () => {
            await click('[data-theme-decline]')
            await until(() => !review(), 'return to library')
        }
        const close = async () => {
            await decline()
            await until(() => !find('[role=dialog]'), 'leave library')
        }
        const stage = async (link) => {
            if (link) await enter('data-theme-url', `${location.origin}/${link}`)
            await click(link ? '[data-theme-fetch]' : '[data-theme-check]')
            await until(() => error() || review(), 'package response')
        }
        await click('[data-theme-library]')
        await click('[data-theme-file]')
        await until(() => review()?.innerText.includes('Local file'), 'review file')
        await decline()
        await report({requests:0})
        await stage('studio/coast/releases/latest')
        check(review()?.innerText.includes('Harbour Press') && review().innerText.includes('Georgia') && review().innerText.includes('Compatible') &&
            all('[data-package-preview] [data-theme-nav]').length === 2 && measure() === '41rem', 'metadata or isolated preview missing')
        await pause(250)
        await shot('theme-review')
        await accept('1.0.0')
        await close()
        await click('[data-theme-select=pkg-coast]')
        await until(() => measure() === '47rem', 'installed card preview')
        const portable = () => document.getElementById('vertex-portable-css').textContent
        check(!portable(), 'portable rules applied without choosing them')
        await toggle('data-package-styles')
        const text = () => find('[data-theme-editor] .cm-content')
        await until(() => portable().includes('[data-part="workspace"]') && text() && getComputedStyle(text()).fontStyle === 'italic', 'scoped style applied to text')
        check(getComputedStyle(find('[data-theme-commit]')).fontStyle === 'normal', 'rule reached Apply')
        await click('[data-theme-commit]')
        await until(() => !find('[data-theme-review]') && portable(), 'applied scoped style')
        await customize('My crossing', 45)
        await click('[data-theme-commit]')
        await until(() => !find('[data-theme-review]') && find('[data-theme-select=copy-0]'), 'applied private edits')
        const local = await settings()
        check((await original()).design.editor.measure === 47, 'editing overwrote original')
        await click('[data-theme-library]')
        await report({requests:1})
        for (const release of ['offline','css','asset','executable','version']) {
            await report({release})
            await stage()
            check(error() && !review() && !find('[data-package-preview]') && (await original()).version === '1.0.0', `unsafe preview: ${release}`)
        }
        await report({release:'second'})
        await stage()
        check(find('[data-package-changes]')?.innerText.includes('Editor'), 'missing change summary')
        await decline()
        check((await original()).version === '1.0.0', 'decline overwrote original')
        await stage()
        await report({interrupt:true})
        await click('[data-theme-install]')
        await until(() => error()?.textContent.includes('interrupted before rename'), 'interrupted save')
        check((await original()).version === '1.0.0' && review(), 'interrupted write lost original or review')
        await report({interrupt:false})
        await accept('1.1.0')
        check((await original()).design.editor.measure === 53 && measure() === '45rem', 'update replaced local edits')
        await click('[data-theme-revert]')
        await accept('1.0.0')
        await size(630,480)
        await report({release:'fork'})
        await stage('other/theme.json')
        check(find('[data-theme-install]')?.disabled && find('[data-theme-origin]').innerText.includes('/studio/coast'), 'changed source not gated')
        await control('[data-source-confirm][role=checkbox], [data-source-confirm] [role=checkbox]')
        find('[data-theme-origin]').scrollIntoView({block:'center'})
        await pause(220)
        await shot('theme-source')
        await toggle('data-source-confirm')
        await accept('2.0.0')
        await click('[data-theme-revert]')
        check(find('[data-theme-install]').disabled, 'rollback switched sources silently')
        await toggle('data-source-confirm')
        await accept('1.0.0')
        await click('[data-theme-uninstall]')
        await accept()
        await close()
        const after = await settings()
        check(!(await records()).length && !find('[data-theme-card=pkg-coast]') && measure() === '45rem' && after.designs[0] === local.designs[0] && after.preset === local.preset && after.previous === local.previous, 'uninstall lost local appearance')
        await report({release:'offline',resetRequests:true, roundTrip:true, rejected:['offline','css','asset','executable','version','interrupted write'], rollback:true})
    }
    try {
        await until(() => find('[data-theme-card=technical]'), 'package gallery')
        if (phase === 'package-author') await author()
        else await reader()
    } catch (cause) {
        await report({problem:String(cause), alert:error()?.innerText, page:document.body.innerText.slice(-500)})
        await shot('package-failure')
        throw cause
    }
    await report({finished:true})
    await stateClient.quit()
}
