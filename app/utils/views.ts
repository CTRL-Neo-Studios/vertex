import type {OverlayDef, PaneRuleDef, PluginContext, PluginSource, StatusItemDef, TabKindDef, ViewerDef} from '#shared/plugin/api'
import {panelViews, registerPanelView} from '~/utils/panelViews'
import {type AddContribution, createRegistry} from '~/utils/registry'

export const tabKinds = createRegistry<TabKindDef>('tab kind', d => d.kind)
export const fileViewers = createRegistry<ViewerDef>('file viewer', d => d.id)
export const statusItems = createRegistry<StatusItemDef>('status item', d => d.id)
/** Drawn once in each session window (`session.vue`). */
export const overlays = createRegistry<OverlayDef>('overlay', d => d.id)
/** The rest of each pane's action row, instead of its hairline (`PanelPane.vue`); the first registered is drawn. */
export const paneRules = createRegistry<PaneRuleDef>('pane rule', d => d.id)

export const viewRegistrations = {
    panel: registerPanelView,
    overlay: overlays.register,
    paneRule: paneRules.register,
    tabKind: tabKinds.register,
    viewer: fileViewers.register,
    statusItem: statusItems.register,
}

export function pluginViews(source: PluginSource, add: AddContribution): PluginContext['views'] {
    return {
        panel: def => add('panel', def),
        tabKind: def => add('tabKind', def),
        fileViewer: def => add('viewer', def),
        statusItem: def => add('statusItem', def),
        overlay: def => add('overlay', def),
        paneRule: def => {
            if (source !== 'core') throw new Error('ctx.views.paneRule is for Vertex\'s own plugins')
            return add('paneRule', def)
        },
    }
}

/** A panel view open in a tab (`usePanels.openInTab`; the id is the view's): only views with `tab`, reopened after a relaunch. */
tabKinds.register({
    kind: 'view',
    describe(id) {
        const view = panelViews.get(id)
        return view && {label: useNuxtApp().$i18n.t(view.label), icon: view.icon}
    },
    persist: true,
    exists: id => !!panelViews.get(id)?.tab,
    component: () => import('~/components/LayoutComponents/PanelViewTab.vue'),
})
