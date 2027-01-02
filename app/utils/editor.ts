import type {
    CodeBlockDef, EditorActionDef, EditorExtensionDef, EmbedDef, MarkdownSyntaxDef, NoteMenuItemDef, PluginContext,
} from '#shared/plugin/api'
import {type AddContribution, createList, createRegistry} from '~/utils/registry'

export const codeBlocks = createRegistry<CodeBlockDef>('code block', d => d.language)
export const embeds = createRegistry<EmbedDef>('embed', d => d.id)
export const editorExtensions = createList<EditorExtensionDef>()
export const markdownSyntax = createList<MarkdownSyntaxDef>()
export const slashItems = createRegistry<EditorActionDef>('slash item', d => d.id)
export const toolbarItems = createRegistry<EditorActionDef>('toolbar item', d => d.id)
export const noteMenuItems = createRegistry<NoteMenuItemDef>('note menu item', d => d.id)

export const editorRegistrations = {
    codeBlock: codeBlocks.register,
    embed: embeds.register,
    editorExtension: editorExtensions.register,
    markdownSyntax: markdownSyntax.register,
    slashItem: slashItems.register,
    toolbarItem: toolbarItems.register,
    noteMenuItem: noteMenuItems.register,
}

export function pluginEditor(add: AddContribution): PluginContext['editor'] {
    return {
        extension: (extension, options) => add('editorExtension', {extension, nested: options?.nested}),
        codeBlock: def => add('codeBlock', def),
        embed: def => add('embed', def),
        markdown: syntax => add('markdownSyntax', syntax),
        slashItem: def => add('slashItem', def),
        toolbarItem: def => add('toolbarItem', def),
        noteMenuItem: def => add('noteMenuItem', def),
    }
}
