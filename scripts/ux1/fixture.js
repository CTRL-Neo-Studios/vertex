// Installed only in the disposable recording profile, using the SDK's host module like the Cordis trial.
const {definePlugin} = globalThis.__vertexModules['@type32/vertex-plugin']
export default definePlugin({
    setup(ctx) {
        const activity = globalThis.ux2Activity = {mounted: 0, peak: 0, changes: 0}
        ctx.views.panel({
            id: 'ux2', label: 'UX2', icon: 'i-lucide-notebook-tabs', defaultArea: 'hidden',
            mount(el, {session}) {
                activity.peak = Math.max(activity.peak, ++activity.mounted)
                const stop = session.index.onChange(() => { activity.changes++ })
                const button = document.createElement('button')
                button.dataset.witness = ''
                button.textContent = 'Index observer'
                const canvas = document.createElement('canvas')
                canvas.width = 24
                canvas.height = 8
                canvas.dataset.themeCanvas = ''
                const pen = canvas.getContext('2d')
                const stopTheme = globalThis.__vertexModules.vue.watchEffect(() => {
                    pen.fillStyle = ctx.ui.theme.value('--ui-primary')
                    pen.fillRect(0, 0, canvas.width, canvas.height)
                })
                el.append(button, canvas)
                return () => {
                    stopTheme()
                    canvas.remove()
                    stop()
                    button.remove()
                    activity.mounted--
                }
            },
        })
        // Not in the menu: only the window's own listener can answer its keys.
        ctx.onSession(() => ctx.commands.register({
            id: 'count', label: 'Count a press', accelerator: 'CmdOrCtrl+Shift+G', palette: true,
            run: () => { globalThis.uxCounted = (globalThis.uxCounted ?? 0) + 1 },
        }))
        ctx.views.tabKind({
            kind: 'ux3', persist: true,
            describe: id => ({label: id === 'ux3-report' ? 'Voyage' : `${id}: The night ferry and its cargo, harbour records`, icon: 'i-lucide-notebook-tabs'}),
            mount(el, {id}) {
                const report = document.createElement('p')
                report.dataset.report = ''
                report.textContent = id
                el.append(report)
                return () => report.remove()
            },
        })
        ctx.views.fileViewer({
            id: 'ux2', match: ext => ext === 'ux2', loadsText: true,
            mount(el, {session, fileId, modelValue, setText}) {
                // A private draft until Save requests it. Losing this mount loses the draft.
                const field = document.createElement('textarea')
                field.dataset.draft = ''
                field.value = modelValue
                const unregister = session.documents.registerBuffer(fileId, {
                    read: () => field.value,
                    replace(text) {
                        field.value = text
                        setText(text)
                    },
                })
                el.append(field)
                return () => {
                    unregister()
                    field.remove()
                }
            },
        })
    },
})
