import type {AppThemeConfig, MixPolicy, ThemePart} from '#shared/types/app/settings'
import {appearancePatch, clearPresetFields, personalKeys, previousAppearance, replacePart, resolveAppearance, snapshotAppearance, stockDesign, switchSources, type AppearancePatch, type Design} from '#shared/utils/appearance'
import {themeParts} from '#shared/utils/defaults/themes'
import {officialThemes} from '#shared/utils/officialThemes'
import {parsePreset, themeSchema, type ThemePreset} from '#shared/utils/themePreset'
import {portableTheme} from '~/utils/portableTheme'
import type {ThemePackage} from '#shared/utils/themePackage'
import {installedThemes} from '~/utils/themeLibrary'
import Share from '~/components/Settings/Theme/Share.vue'
import {stateClient} from '~/utils/stateClient'
import {useAppSettings} from './useAppSettings'
import {themePreview, useAppTheme} from './useAppTheme'
import {useSettingsScope} from './useSettingsScope'
import {AppearanceConflict, useAppearanceWrite} from './useAppearanceWrite'
import {useThemeRecovery} from './useThemeRecovery'

type Card = {id: string, name: string, preset: ThemePreset, snippets?: ThemePackage['snippets']}

export function useThemeStudio() {
    const {t} = useI18n()
    const toast = useToast()
    const share = useOverlay().create(Share)
    const {config} = useAppSettings()
    const scope = useSettingsScope()
    const {saved} = useAppTheme()
    const {active: recovery} = useThemeRecovery()
    const writer = useAppearanceWrite()
    type Baseline = Awaited<ReturnType<typeof writer.capture>>
    const list = useState('settingsListVisible', () => false)
    const workspace = computed(() => scope.root.value !== null)
    const locked = computed(() => !scope.loaded.value || (workspace.value && !scope.trusted.value))
    const current = computed(() => saved.value!)
    const user = computed(() => resolveAppearance(config.value!))
    const own = computed(() => workspace.value ? scope.local.value : config.value!)
    const snapshot = () => snapshotAppearance(own.value)
    const previous = computed(() => previousAppearance(current.value.options.previous))
    const records = computed(() => config.value?.advancedThemeConfig.themePackages ?? [])
    const library = computed(() => installedThemes(records.value))
    const items = computed<Card[]>(() => {
        const cards = Object.entries(officialThemes).map(([id, preset]) => ({id, name: t(`app.settings.appearance.${id}`), preset: themeSchema.parse(preset)}))
        const copies = current.value.options.designs ?? []
        const installed = library.value.map(({theme}) => ({id: `pkg-${theme.id}`, name: `${theme.design.name} · ${theme.version}`, preset: theme.design, snippets: theme.snippets}))
        return [...cards, ...installed, ...copies.flatMap((source, index) => {
            const {preset, error} = parsePreset(source)
            return !error && preset.name ? [{id: `copy-${index}`, name: preset.name, preset}] : []
        })]
    })
    const active = computed(() => {
        if (current.value.preset === stockDesign.preset) return 'neutral'
        const content = (preset: ThemePreset) => JSON.stringify({...preset, name: undefined})
        const selected = content(current.value.preset)
        return items.value.find(card => content(card.preset) === selected)?.id
    })
    const error = ref(''), busy = ref(false), conflict = ref(false)
    const editing = ref(false), valid = ref(true), name = ref(''), remember = ref(false), stylesOff = ref(false)
    const policy = ref<MixPolicy>('keep'), pins = ref<ThemePart[]>([])
    const draft = shallowRef<Design>()
    const incoming = shallowRef<Card>()
    const includeStyles = ref(false)
    const rules = computed(() => draft.value ? incoming.value?.snippets : current.value.portableStyles)
    const sources = ref<Record<ThemePart, string>>()
    const revision = ref(0)
    let baseline: Baseline | undefined
    let before: AppearancePatch
    let generation = 0

    function cancel() {
        generation++
        baseline = undefined
        draft.value = incoming.value = undefined
        sources.value = undefined
        error.value = ''
        conflict.value = editing.value = busy.value = false
        valid.value = true
    }
    watch([scope.root, scope.trusted, recovery], cancel, {flush: 'sync'})
    watchEffect(() => {
        themePreview.value = draft.value && !list.value && !locked.value && !recovery.value
            ? {...draft.value, stylesOff: stylesOff.value, portableStyles: includeStyles.value ? rules.value : undefined} : null
    })
    onScopeDispose(() => { generation++; themePreview.value = null })

    async function attempt(work: (token: number) => Promise<void>) {
        if (busy.value) return
        const token = generation
        busy.value = true
        error.value = ''
        try {
            await work(token)
        } catch (cause) {
            if (token !== generation) return
            conflict.value = cause instanceof AppearanceConflict
            error.value = conflict.value ? t('app.settings.appearance.concurrent') : String(cause)
        } finally {
            if (token === generation) busy.value = false
        }
    }

    // Immediate controls also compare against the settings the user actually saw, not the last writer's copy.
    const change = (patch: AppearancePatch, captured?: Baseline, copy?: Design) => attempt(async token => {
        if (copy) {
            const source = JSON.stringify(portableTheme(copy, copy.preset.name!))
            patch['advancedThemeConfig.designs'] = [...current.value.options.designs ?? [], source]
            if (!patch['advancedThemeConfig.inherit']) patch['advancedThemeConfig.preset'] = source
        }
        const prior = captured ? before : snapshot()
        const expected = captured ?? await writer.capture()
        if (generation !== token) return
        if (!locked.value) patch['advancedThemeConfig.previous'] = JSON.stringify(prior)
        await writer.save(expected, patch)
        if (generation === token) cancel()
    })

    function select(id: string, duplicate = false) {
        const card = id === 'current' ? {id, name: current.value.preset.name ?? t('app.settings.appearance.current'), preset: current.value.preset, snippets: current.value.portableStyles}
            : items.value.find(item => item.id === id)
        if (!card || locked.value || recovery.value) return
        return attempt(async token => {
            const prior = snapshot()
            const base = await writer.capture()
            if (token !== generation) return
            baseline = base
            before = prior
            incoming.value = card
            includeStyles.value = id === 'current'
            const label = card.preset.name ?? card.name
            name.value = duplicate ? t('app.settings.appearance.copyName', {name: label}).slice(0, 80) : label
            remember.value = !!current.value.options.policy
            editing.value = duplicate
            mix(id === 'current' ? 'choose' : duplicate ? 'author' : current.value.options.policy ?? 'keep')
        })
    }

    function designFor(id: string): Design {
        if (id === 'current') return current.value
        if (id === 'user') return user.value
        const item = items.value.find(card => card.id === id)
        return item ? {preset: item.preset, theme: stockDesign.theme} : stockDesign
    }
    function mix(next: MixPolicy) {
        const card = incoming.value!
        policy.value = next
        stylesOff.value = next === 'author' || !!current.value.options.stylesOff
        pins.value = next === 'author' ? [] : [...current.value.pins]
        sources.value = switchSources(current.value, next, card.id)
        let result = designFor(card.id)
        for (const part of themeParts) {
            if (sources.value[part] !== card.id) result = replacePart(result, designFor(sources.value[part]), part)
        }
        draft.value = result
        revision.value++
        valid.value = true
    }
    function choose(part: ThemePart, source: string) {
        draft.value = replacePart(draft.value!, designFor(source), part)
        sources.value![part] = source
        if (source !== 'current') pins.value = pins.value.filter(item => item !== part)
        revision.value++
        valid.value = true
    }
    function pin(part: ThemePart) {
        pins.value = pins.value.includes(part) ? pins.value.filter(p => p !== part) : [...pins.value, part]
    }
    function edit(preset: ThemePreset) {
        const before = draft.value!.preset
        for (const part of themeParts) {
            const fields = (value: ThemePreset) => value.fields?.filter(field => field.target.startsWith(`${part}.`)) ?? []
            if (JSON.stringify(preset[part]) === JSON.stringify(before[part]) && JSON.stringify(fields(preset)) === JSON.stringify(fields(before))) continue
            sources.value![part] = 'edited'
            if (!pins.value.includes(part)) pin(part)
        }
        draft.value = {...draft.value!, preset}
    }
    function commit() {
        if (!draft.value || !baseline || !valid.value || locked.value || conflict.value) return
        const label = name.value.trim()
        if (!label || label.length > 80) return
        const design = {...draft.value, preset: {...draft.value.preset, name: label}}
        const inherit = themeParts.filter(part => workspace.value && !pins.value.includes(part) &&
            (sources.value![part] === 'user' || (sources.value![part] === 'current' && current.value.inherit.includes(part))))
        const patch = appearancePatch(design, pins.value, inherit)
        patch['advancedThemeConfig.policy'] = remember.value ? policy.value : null
        patch['advancedThemeConfig.stylesOff'] = stylesOff.value
        patch['advancedThemeConfig.portableStyles'] = includeStyles.value ? rules.value ?? null : null
        if (editing.value && items.value.some(card => card.name.toLowerCase() === label.toLowerCase())) {
            error.value = t('app.settings.appearance.nameTaken')
            return
        }
        return change(patch, baseline, editing.value ? design : undefined)
    }
    const exportDesign = (pack = true) => attempt(async token => {
        const design = draft.value ?? current.value
        const label = draft.value ? name.value.trim() : design.preset.name || t('app.settings.appearance.current')
        const exported = portableTheme(design, label)
        const data = pack ? await share.open({
            design: {...exported, name: label},
            snippets: [...rules.value?.map(item => ({...item, enabled: false})) ?? [], ...current.value.options.snippets ?? []],
        }) : exported
        if (token !== generation || !data) return
        if (await stateClient.exportTheme(data, t('app.settings.appearance.export'))) {
            toast.add({title: t('app.settings.appearance.exported'), color: 'success'})
        }
    })

    function update(values: Partial<AppThemeConfig>) {
        const keys = Object.keys(values) as (keyof AppThemeConfig)[]
        const patch: AppearancePatch = {}
        for (const key of keys) patch[`themeConfig.${key}`] = values[key]
        if (!locked.value) {
            const parts = themeParts.filter(part => personalKeys[part].some(key => keys.includes(key)))
            const preset = clearPresetFields(current.value.preset, keys)
            const inherit = current.value.inherit.filter(part => !parts.includes(part))
            Object.assign(patch, appearancePatch({preset, theme: {...current.value.theme, ...values}},
                [...new Set([...current.value.pins, ...parts])], inherit))
        }
        return change(patch)
    }
    function reset(parts: ThemePart[]) {
        if (locked.value) {
            return change(Object.fromEntries(parts.flatMap(part => personalKeys[part].map(key => [`themeConfig.${key}`, null]))))
        }
        let result: Design = current.value
        for (const part of parts) result = replacePart(result, workspace.value ? user.value : stockDesign, part)
        const inherit = workspace.value ? [...new Set([...current.value.inherit, ...parts])] : []
        const patch = appearancePatch(result, current.value.pins.filter(part => !parts.includes(part)), inherit)
        if (parts.length === themeParts.length) {
            for (const key of ['preset', 'pins', 'inherit', 'stylesOff', 'portableStyles'] as const) patch[`advancedThemeConfig.${key}`] = null
        }
        return change(patch)
    }
    function applyPreset(preset: ThemePreset) {
        const value = themeSchema.safeParse(preset)
        if (!value.success || locked.value) return
        return change({'advancedThemeConfig.preset': JSON.stringify(value.data), 'advancedThemeConfig.inherit': null, 'advancedThemeConfig.pins': null, 'advancedThemeConfig.portableStyles': null})
    }
    return {current, items, active, draft, policy, sources, pins, revision, valid, editing, name, stylesOff, remember, library, records, rules, includeStyles,
        locked, workspace, error, busy, conflict, list, previous, select, mix, choose, edit, pin, commit, cancel, change, exportDesign, update, reset, applyPreset}
}
