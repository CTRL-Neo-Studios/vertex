import type {AppThemeConfig, OwnSetting} from '#shared/types/app/settings'
import {authored, clearPresetFields, designPatch, previousAppearance, resolveAppearance, snapshotAppearance, stockDesign, wear, type AppearancePatch, type Design} from '#shared/utils/appearance'
import {themeKeys, themeParts} from '#shared/utils/defaults/themes'
import {officialThemes, themeSides} from '#shared/utils/officialThemes'
import {parsePreset, railPreset, stockPreset, themeSchema, type ThemePreset} from '#shared/utils/themePreset'
import {portableTheme} from '~/utils/portableTheme'
import type {ThemePackage} from '#shared/utils/themePackage'
import {installedThemes} from '~/utils/themeLibrary'
import Share from '~/components/Settings/Theme/Share.vue'
import {stateClient} from '~/utils/stateClient'
import {useAppSettings} from './useAppSettings'
import {useAppTheme} from './useAppTheme'
import {useSettingsScope} from './useSettingsScope'
import {AppearanceConflict, useAppearanceWrite, type AppearanceSnapshot} from './useAppearanceWrite'
import {useThemeRecovery} from './useThemeRecovery'

/** `official`: Vertex's or an installed one's original, so editing it makes a copy. `copy`: its place in `designs`. `side`: see `themeSides`. */
export type ThemeCard = {id: string, name: string, preset: ThemePreset, snippets?: ThemePackage['snippets'], official?: boolean, copy?: number, side?: 'light' | 'dark'}
export type ThemeDraft = {preset: ThemePreset, name: string}

/** What the last change here did, for the line under the themes. */
type ThemeNote = {kind: 'picked' | 'copied', name: string, original?: string, kept: OwnSetting[], cssOff: boolean} | {kind: 'saved', name: string} | {kind: 'back'}

/** Edits left unsaved, by scope and theme: they're still there on coming back to that theme's page. */
const drafts = reactive(new Map<string, ThemeDraft>())
const content = (preset: ThemePreset) => JSON.stringify(themeSchema.parse({...preset, name: undefined}))
const FONTS: OwnSetting[] = ['appFont', 'editorFont', 'appMonoFont', 'editorMonoFont']

export function useThemeStudio() {
    const {t} = useI18n()
    const toast = useToast()
    const share = useOverlay().create(Share)
    const {config} = useAppSettings()
    const scope = useSettingsScope()
    const {saved} = useAppTheme()
    const {active: recovery} = useThemeRecovery()
    const writer = useAppearanceWrite()
    const workspace = computed(() => scope.root.value !== null)
    const locked = computed(() => !scope.loaded.value || (workspace.value && !scope.trusted.value))
    const current = computed(() => saved.value!)
    const user = computed(() => resolveAppearance(config.value!))
    const local = computed(() => scope.local.value.themeConfig ?? {})
    const previous = computed(() => previousAppearance(current.value.options.previous))
    const records = computed(() => config.value?.advancedThemeConfig.themePackages ?? [])
    const library = computed(() => installedThemes(records.value))

    const themes = computed<ThemeCard[]>(() => [
        ...Object.entries(officialThemes).map(([id, preset]) => ({id, name: t(`app.settings.appearance.${id}`), preset: themeSchema.parse(preset), official: true, side: themeSides[id]})),
        ...library.value.map(({theme}) => ({id: `pkg-${theme.id}`, name: `${theme.design.name} · ${theme.version}`, preset: theme.design, snippets: theme.snippets, official: true})),
        ...(current.value.options.designs ?? []).flatMap((source, copy) => {
            const {preset, error} = parsePreset(source)
            return !error && preset.name ? [{id: `copy-${copy}`, name: preset.name, preset, copy}] : []
        }),
    ])
    const own = computed(() => current.value.own)
    /** Whether changes made by hand stay when a theme is picked. */
    const keeping = computed(() => current.value.options.policy !== 'author')
    /** What stays on a theme picked now. Day or night isn't the theme's to change back. */
    const staying = computed(() => keeping.value ? own.value : own.value.filter(key => key === 'colorMode'))
    const active = computed(() => {
        const now = content(current.value.preset), {name} = current.value.preset
        const same = themes.value.filter(card => content(wear(card.preset, own.value, current.value).preset) === now)
        // Latte and Mocha are the same pair of colours.
        return (same.find(card => card.name === name) ?? same[0])?.id ?? 'current'
    })
    /** The themes to pick from, and an appearance that's none of them (from the JSON editor or an older version). */
    const items = computed<ThemeCard[]>(() => active.value !== 'current' ? themes.value
        : [...themes.value, {id: 'current', name: current.value.preset.name ?? t('app.settings.appearance.current'), preset: current.value.preset, official: true}])
    const systemDark = usePreferredDark()
    function isDark({preset, theme}: Design) {
        const mode = preset.palette?.mode ?? theme.colorMode
        return mode === 'system' ? systemDark.value : mode === 'dark'
    }
    /** A theme with these changes on top. On its own `side`, that's one of your changes too, as if you had pressed Day or Night. */
    function dress(preset: ThemePreset, keys: readonly OwnSetting[], side?: ThemeCard['side']) {
        const design = wear(preset, keys, current.value)
        if (!side || isDark(design) === (side === 'dark')) return {design, keys}
        return {design: {...design, theme: {...design.theme, colorMode: side}}, keys: [...new Set<OwnSetting>([...keys, 'colorMode'])]}
    }
    /** A theme as it would look when picked now. */
    const worn = (card: ThemeCard): Design => card.id === active.value ? current.value : dress(card.preset, staying.value, card.side).design

    const error = ref(''), busy = ref(false)
    const note = useState<ThemeNote | null>('themeNote', () => null)
    let generation = 0
    watch([scope.root, scope.trusted, recovery], () => {
        generation++
        busy.value = false
        error.value = ''
        note.value = null
    }, {flush: 'sync'})
    onScopeDispose(() => { generation++ })

    async function attempt(work: (token: number) => Promise<void>) {
        if (busy.value) return false
        const token = generation
        busy.value = true
        error.value = ''
        try {
            await work(token)
            return token === generation
        } catch (cause) {
            if (token === generation) error.value = cause instanceof AppearanceConflict ? t('app.settings.appearance.concurrent') : String(cause)
            return false
        } finally {
            if (token === generation) busy.value = false
        }
    }

    /** Compares against the settings the user actually saw (`captured`, else now), never the last writer's copy. */
    const change = (patch: AppearancePatch, captured?: AppearanceSnapshot) => {
        const before = snapshotAppearance(workspace.value ? scope.local.value : config.value!)
        return attempt(async token => {
            const expected = captured ?? await writer.capture()
            if (generation !== token) return
            if (!locked.value) patch['advancedThemeConfig.previous'] = JSON.stringify(before)
            await writer.save(expected, patch)
            // Its Undo would now undo this change instead.
            note.value = null
        })
    }
    /** A theme with these changes on top, as settings. */
    function putOn(preset: ThemePreset, own: readonly OwnSetting[], side?: ThemeCard['side']) {
        const {design, keys} = dress(preset, own, side)
        return designPatch(design, keys, workspace.value ? {local: local.value, user: user.value.theme} : undefined)
    }

    async function pick(id: string) {
        const card = items.value.find(item => item.id === id)
        if (!card || id === active.value || locked.value || recovery.value) return
        const kept = staying.value, cssOff = !keeping.value && !current.value.options.stylesOff && !!current.value.personalCss
        const patch = putOn({...card.preset, name: card.name}, kept, card.side)
        patch['advancedThemeConfig.portableStyles'] = null
        if (!keeping.value) patch['advancedThemeConfig.stylesOff'] = true
        if (await change(patch)) note.value = {kind: 'picked', name: card.name, kept, cssOff}
    }
    async function undo() {
        if (previous.value && await change({...previous.value})) note.value = {kind: 'back'}
    }

    /** One of the settings above the themes: from now on it's yours, on every theme. */
    function update(values: Partial<AppThemeConfig>) {
        const keys = Object.keys(values) as (keyof AppThemeConfig)[]
        const patch: AppearancePatch = {}
        for (const key of keys) patch[`themeConfig.${key}`] = values[key]
        // A workspace that follows User's theme only needs the setting itself.
        if (!locked.value && (!workspace.value || current.value.options.preset)) {
            patch['advancedThemeConfig.preset'] = JSON.stringify(clearPresetFields(current.value.preset, keys.filter(key => key !== 'neutralColor')))
            patch['advancedThemeConfig.own'] = [...new Set([...own.value, ...keys])]
        }
        return change(patch)
    }
    function setLayout(rail: boolean) {
        const layout = rail ? railPreset.layout : stockPreset.layout
        const follows = workspace.value && !current.value.options.preset
        return change({
            'advancedThemeConfig.preset': JSON.stringify(follows ? {version: 1, layout} : {...current.value.preset, layout}),
            'advancedThemeConfig.own': [...new Set([...own.value, 'layout'])],
            ...(follows && {'advancedThemeConfig.inherit': themeParts.filter(part => part !== 'layout')}),
        })
    }
    /** Back to the theme's own values; in a workspace that follows User's theme, to User's. */
    function release(keys: readonly OwnSetting[]) {
        if (locked.value || (workspace.value && !current.value.options.preset)) {
            return change(Object.fromEntries(keys.filter(key => key !== 'layout').map(key => [`themeConfig.${key}`, null])))
        }
        const card = themes.value.find(item => item.id === active.value)
        return change(putOn(card ? {...card.preset, name: card.name} : current.value.preset, own.value.filter(key => !keys.includes(key))))
    }
    /** Vertex's own look, without changes; in a workspace, User's. */
    const reset = () => change({
        ...Object.fromEntries(themeKeys.map(key => [`themeConfig.${key}`, workspace.value ? null : stockDesign.theme[key]])),
        ...Object.fromEntries((['preset', 'own', 'inherit', 'stylesOff', 'portableStyles'] as const).map(key => [`advancedThemeConfig.${key}`, null])),
    })
    /** A whole document from the JSON editor. What it sets itself isn't yours anymore. */
    const applyPreset = (preset: ThemePreset) => change({
        'advancedThemeConfig.preset': JSON.stringify(preset), 'advancedThemeConfig.inherit': null, 'advancedThemeConfig.portableStyles': null,
        'advancedThemeConfig.own': own.value.filter(key => authored(preset, key) === undefined),
    })

    const draftKey = (id: string) => `${scope.root.value ?? ''}|${id}`
    const unsaved = (id: string) => drafts.has(draftKey(id))
    /** Saves an edited theme: a copy of an original, else in place. What was edited in it isn't covered by your own change. */
    async function save(card: ThemeCard, draft: ThemeDraft, captured?: AppearanceSnapshot) {
        const name = draft.name.trim()
        if (!name || name.length > 80 || locked.value) return false
        if (themes.value.some(item => item.id !== card.id && item.name.toLowerCase() === name.toLowerCase()) || (card.official && card.name === name)) {
            error.value = t('app.settings.appearance.nameTaken')
            return false
        }
        const preset = themeSchema.parse({...draft.preset, name})
        const designs = [...current.value.options.designs ?? []]
        const edited = (key: OwnSetting) => JSON.stringify(authored(preset, key)) !== JSON.stringify(authored(card.preset, key))
        const kept = own.value.filter(key => !edited(key))
        designs[card.copy ?? designs.length] = JSON.stringify(preset)
        const patch = card.official || card.id === active.value ? putOn(preset, kept, card.id === active.value ? undefined : card.side) : {}
        patch['advancedThemeConfig.designs'] = designs
        if (!await change(patch, captured)) return false
        drafts.delete(draftKey(card.id))
        note.value = card.official ? {kind: 'copied', name, original: card.name, kept, cssOff: false} : {kind: 'saved', name}
        return true
    }
    async function remove(card: ThemeCard) {
        if (card.copy === undefined) return false
        const patch = card.id === active.value ? putOn(stockPreset, own.value) : {}
        const designs = (current.value.options.designs ?? []).filter((_, index) => index !== card.copy)
        patch['advancedThemeConfig.designs'] = designs.length ? designs : null
        if (!await change(patch)) return false
        drafts.clear()
        note.value = null
        return true
    }

    const exportDesign = (pack: boolean, design: Design = current.value, name = current.value.preset.name || t('app.settings.appearance.current'), rules = current.value.portableStyles) => attempt(async token => {
        const exported = portableTheme(design, name)
        const data = pack ? await share.open({
            design: {...exported, name},
            snippets: [...rules?.map(item => ({...item, enabled: false})) ?? [], ...current.value.options.snippets ?? []],
        }) : exported
        if (token !== generation || !data) return
        if (await stateClient.exportTheme(data, t('app.settings.appearance.export'))) {
            toast.add({title: t('app.settings.appearance.exported'), color: 'success'})
        }
    })

    return {current, items, active, own, keeping, worn, isDark, note, previous, records, library, locked, workspace, error, busy, recovery,
        drafts, draftKey, unsaved, capture: writer.capture, FONTS, pick, undo, update, setLayout, release, reset, applyPreset, change, save, remove, exportDesign}
}
