import type {PluginContext} from '#shared/plugin/api'
import {definePlugin} from '#shared/plugin/api'
import type {PaletteApi} from './api'
import {calculate} from './lib/calculate'
import {desktop, serveDesktop} from './lib/desktop'
import {open, openOn} from './lib/open'

export interface PaletteConfig {
    /** The widgets turned off: their id, and the name they had, for one that isn't registered in the Settings window. */
    off?: Record<string, string>
}

let ctx: PluginContext<PaletteConfig> | undefined
/** The plugin's context, for its components (they draw only while it runs). */
export const paletteContext = () => ctx!

export default definePlugin<PaletteConfig>({
    setup(context) {
        ctx = context
        const {t, locale} = useNuxtApp().$i18n
        context.provide({openGroup: id => openOn(`group:${id}`)} satisfies PaletteApi)
        // Notes, their text, commands, settings and plugins' groups, on ⌘P.
        context.views.overlay({id: 'palette', when: c => c.isWorkspace, component: () => import('./components/Palette.vue')})
        context.onSession(session => {
            if (!session.session.workspaceSession) return
            context.commands.register({
                id: 'open', label: 'plugins.palette.openCommand', icon: 'i-lucide-search', accelerator: 'CmdOrCtrl+P',
                menu: {section: 'view', group: -1}, run: () => { open.value = !open.value },
            })
            return serveDesktop(session)
        })
        // Every window's menu has it. Keys given to it in Settings work in every app (`DESKTOP_COMMAND`): none until then.
        context.commands.register({
            id: 'desktop', label: 'plugins.palette.desktopCommand', icon: 'i-lucide-layers', palette: true,
            menu: {section: 'view', group: -1}, run: () => desktop('toggle'),
        })
        context.views.panel({
            id: 'search', label: 'plugins.palette.search', icon: 'i-lucide-search', defaultArea: 'left',
            when: c => c.isWorkspace,
            // The shown view's own search, else the palette.
            action: c => {
                if (c.shownSearch) c.shownSearch()
                else open.value = true
            },
            kbds: c => (c.shownSearch ? undefined : context.commands.keys('open')),
        })
        context.settings.page({id: 'palette', label: 'plugins.palette.settings.title', component: () => import('./components/Settings.vue')})
        context.commands.paletteWidget({
            id: 'calculator',
            label: () => t('plugins.palette.calculator.name'),
            description: () => t('plugins.palette.calculator.description'),
            answer(query) {
                const value = calculate(query)
                if (value === undefined) return
                const size = Math.abs(value), plain = size !== 0 && (size >= 1e15 || size < 1e-6)
                return {
                    from: {title: query, note: t('plugins.palette.calculator.question')},
                    to: {
                        title: plain ? String(value) : new Intl.NumberFormat(locale.value, {maximumSignificantDigits: 15}).format(value),
                        note: t('plugins.palette.calculator.answer'),
                    },
                    copy: String(value),
                }
            },
        })
    },
})
