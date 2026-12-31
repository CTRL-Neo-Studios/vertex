/** What the command palette offers other plugins (`ctx.use('palette')`). */
export interface PaletteApi {
    /** Opens it on one plugin group's results (`ctx.commands.paletteGroup`, one with `tab`). */
    openGroup(id: string): void
}

declare module '#shared/plugin/api' {
    interface PluginApis {
        palette: PaletteApi
    }
}
