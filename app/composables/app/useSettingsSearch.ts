import {platform} from "@tauri-apps/plugin-os";
import {Routes} from "#shared/constants/app";
import {pluginEnabled} from "#shared/plugin/resolve";
import {settingsIndex} from "#build/settings-index.mjs";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {settingsPages} from "~/utils/contributions";
import {scopeEntries} from "~/utils/plugins/catalog";
import {contributionPlugin} from "~/utils/plugins/runtime";
import {settingsSearchGroups} from "~/utils/settingsSearch";

/** The pages and plugins this window knows, in its scope, and everything Settings search finds in them (`groups`), read only when used. */
export function useSettingsSearch() {
    const {t, te, locale} = useNuxtApp().$i18n
    const scope = useSettingsScope()
    const pages = computed(() => [...settingsPages.items.values()].map(def => ({def, owner: contributionPlugin(def)})))
    const plugins = computed(() => scopeEntries().map(entry => ({entry, on: pluginEnabled(entry.manifest, scope.effective.value?.plugins.enabled ?? {})})))
    const mod = platform() === 'macos' ? '⌘' : 'Ctrl'
    const translate = (key: string, language = locale.value) => te(key, language) ? t(key, {mod}, {locale: language}) : key
    const groups = computed(() => settingsSearchGroups(settingsIndex, {
        t: key => translate(key),
        alias: key => translate(key, locale.value === 'en' ? 'zh-CN' : 'en'),
        pages: pages.value,
        plugins: plugins.value,
        base: Routes.settings,
    }))
    return {pages, plugins, groups}
}
