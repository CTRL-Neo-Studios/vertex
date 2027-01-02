import type {ActiveTab} from '#shared/types/active/tabs'

/** The drag data type of a tab dragged from the tab bar. */
export const TAB_DRAG = 'application/x-vertex-tab'
/** The tab being dragged in this window, from just after its drag starts. */
export const draggedTab = shallowRef<ActiveTab>()
