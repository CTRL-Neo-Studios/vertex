// Standalone installed entry using the SDK preset's host imports.
const modules = globalThis.__vertexModules
export default modules['@type32/vertex-plugin'].definePlugin({
    setup(ctx) {
        globalThis.r0Witness = {
            bases: ctx.use('bases'),
            ref: modules.vue.ref,
            EditorView: modules['@codemirror/view'].EditorView,
            EditorState: modules['@codemirror/state'].EditorState,
        }
    },
})
