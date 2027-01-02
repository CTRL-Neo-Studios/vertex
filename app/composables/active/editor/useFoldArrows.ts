import {useSettingsScope} from "~/composables/app/useSettingsScope";

/** When fold arrows show (Settings → View), as the editors' `fold-gutter` takes it. */
export function useFoldArrows() {
    const {effective} = useSettingsScope()
    return computed(() => {
        const show = effective.value?.viewConfig.editorPanel.foldArrows ?? 'always'
        return show !== 'never' && show
    })
}
