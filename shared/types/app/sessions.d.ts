import type {PanelViewId} from "#shared/types/app/settings";

/** What a session window had open, restored when it reopens. Paths are relative to the workspace root, as the index has them. */
export interface AppSessionContext {
    openedFilePaths: string[],
    openedFolderPaths: string[],
    lastFocusedFilePath?: string,
    /** Tabs of registered kinds that opt into persistence. */
    openedTabs: SavedTab[],
    /** Most recently shown first, as positions in the combined strip (file UUIDs change on restart). */
    recentTabIndices?: number[],
    /** Set instead of `lastFocusedFilePath` when the focused tab was one of `openedTabs`. */
    lastFocusedTab?: SavedTab,
    /** The view each panel pane shows: a pane shows the first of its views listed here, else its first view. */
    shownPanelViews?: PanelViewId[],
    /** Whether each side panel is collapsed (the right one is, unless saved open), and the bottom area (to its header). */
    leftPanelCollapsed?: boolean,
    rightPanelCollapsed?: boolean,
    bottomPanelCollapsed?: boolean,
}

/** A tab of a registered kind (`TabKindDef`) as it's saved: its kind and its id within it. */
export interface SavedTab {
    kind: string,
    id: string,
    /** Missing in older sessions and for tabs following all files. */
    index?: number,
}

/** A workspace or single file Vertex has opened: the recents list, and what each window restores. */
export interface AppSession {
    uuid: string,
    sessionType: 'workspace' | 'singlespace',
    rootFileOrFolderAbsolutePath?: string,
    context: AppSessionContext,
    /** Whether its window is open now. Rust keeps it from window events; a quit leaves it set, and the next launch turns it into `reopen`. */
    open: boolean,
    /** Its window was open when Vertex last quit (or crashed): what recovery reopens. Set by Rust at launch. */
    reopen?: boolean,
    /** Unix ms when its window last opened or was closed; recents are newest first. */
    lastOpened: number,
    /** Kept in recents past the cap, and listed first. */
    pinned?: boolean,
}
