// Standalone installed entry using the SDK preset's host imports.
const modules = globalThis.__vertexModules
export default modules['@type32/vertex-plugin'].definePlugin({
    setup(ctx) {
        globalThis.cordisWitness = {
            preview: () => ctx.use('preview@1')?.revision,
            bases: ctx.use('bases'),
            ref: modules.vue.ref,
            EditorView: modules['@codemirror/view'].EditorView,
            EditorState: modules['@codemirror/state'].EditorState,
            brokenBlock: () => ctx.editor.codeBlock({
                language: 'witness-error',
                mount() { throw new Error('intentional block failure') },
            }),
        }
    },
})
