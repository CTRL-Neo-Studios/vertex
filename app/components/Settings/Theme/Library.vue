<script setup lang="ts">
import {packageFonts, parseThemePackage} from '#shared/utils/themePackage'
import {stockPreset} from '#shared/utils/themePreset'
import {useAppearanceWrite, AppearanceConflict, type AppearanceSnapshot} from '~/composables/app/useAppearanceWrite'
import {stateClient} from '~/utils/stateClient'
import {changedParts, libraryAfter, reviewTheme, sourceChanged, type InstalledTheme, type ThemeReview} from '~/utils/themeLibrary'

const props = defineProps<{library: InstalledTheme[], records: string[]}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.library.${key}`)
const writer = useAppearanceWrite()
const open = ref(false), busy = ref(false), confirmed = ref(false)
const link = ref(''), message = ref(''), error = ref('')
const review = shallowRef<ThemeReview>()
const pkg = computed(() => review.value?.release.theme)
const changed = computed(() => review.value && sourceChanged(review.value))
const differences = computed(() => review.value?.current && pkg.value ? changedParts(review.value.current.theme, pkg.value) : [])
const origin = (source: string | null) => source ?? text('file')
let baseline: AppearanceSnapshot | undefined
let disposed = false
onScopeDispose(() => { disposed = true })
function clear() {
    review.value = baseline = undefined
    confirmed.value = false
    error.value = message.value = ''
}
watch(open, clear)
async function run(work: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    error.value = message.value = ''
    try {
        await work()
    } catch (cause) {
        if (cause instanceof AppearanceConflict) {
            clear()
            error.value = text('conflict')
        } else error.value = `${text('failed')} ${cause instanceof Error ? cause.message : String(cause)}`
    } finally {
        busy.value = false
    }
}
function stage(source: string | null, current?: InstalledTheme) {
    return run(async () => {
        baseline = await writer.capture()
        if (disposed || baseline.root) return
        const result = await stateClient.stageTheme(text('fromFile'), source)
        if (!result || disposed) return
        const release = {theme: parseThemePackage(result.text), source: result.source}
        const next = reviewTheme(props.library, release, current?.theme.id)
        if (typeof next === 'string') {
            if (next === 'current') message.value = text(next)
            else error.value = text(next)
        } else review.value = next
    })
}
function local(current: InstalledTheme, action: 'rollback' | 'remove') {
    return run(async () => {
        baseline = await writer.capture()
        if (!disposed && !baseline.root) review.value = {action, current, release: action === 'rollback' ? current.previous! : current}
    })
}
function save() {
    if (!review.value || !baseline || baseline.root || (changed.value && !confirmed.value)) return
    const snapshot = baseline, pending = review.value
    return run(async () => {
        const next = libraryAfter(props.records, pending, confirmed.value)
        await writer.save(snapshot, {'advancedThemeConfig.themePackages': next.length ? next : null})
        clear()
        message.value = text(pending.action === 'remove' ? 'removed' : 'saved')
    })
}
</script>

<template>
    <UModal
        v-model:open="open" :dismissible="!busy" :close="!busy" :title="text('title')" :description="text('description')"
        :ui="{content:'theme-safety max-w-2xl', header:'shrink-0', body:'space-y-4', footer:'shrink-0 justify-end flex-wrap'}"
    >
        <UButton data-theme-library icon="i-lucide-package" size="sm" color="neutral" variant="ghost" :label="text('title')"/>
        <template #body>
            <div v-if="review && pkg" data-package-review class="space-y-3 text-sm wrap-anywhere">
                <h3 class="font-semibold text-base flex items-center gap-2">
                    <span v-if="pkg.assets?.[0]" aria-hidden="true" class="grid grid-cols-8 size-6 shrink-0">
                        <span v-for="(pixel,i) in pkg.assets[0].rows.join('')" :key="i" :class="pixel === '#' && 'bg-current'"/>
                    </span>
                    <bdi>{{ pkg.design.name }}</bdi>
                    <span class="text-muted font-normal">{{ pkg.id }}</span>
                </h3>
                <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                    <dt>{{ text('version') }}</dt>
                    <dd><template v-if="review.current && review.action !== 'remove'">{{ review.current.theme.version }} → </template>{{ pkg.version }}</dd>
                    <dt>{{ text('author') }}</dt>
                    <dd><template v-if="review.current && review.current.theme.author !== pkg.author"><bdi>{{ review.current.theme.author }}</bdi> → </template><bdi>{{ pkg.author }}</bdi></dd>
                    <dt>{{ text('source') }}</dt>
                    <dd data-theme-origin><template v-if="review.current && changed"><bdi>{{ origin(review.current.source) }}</bdi> → </template><bdi>{{ origin(review.release.source) }}</bdi></dd>
                    <dt>{{ text('compatibility') }}</dt><dd>{{ text('compatible') }}</dd>
                    <dt>{{ text('fonts') }}</dt><dd>{{ packageFonts(pkg.design).join(', ') || text('default') }}</dd>
                    <template v-if="review.current && review.action !== 'remove'">
                        <dt>{{ text('changes') }}</dt>
                        <dd data-package-changes>{{ differences.map(key => t(`app.settings.library.parts.${key}`)).join(', ') || text('metadata') }}</dd>
                    </template>
                </dl>
                <template v-if="review.action !== 'remove'">
                    <UCheckbox v-if="changed" v-model="confirmed" data-source-confirm :label="text('confirmSource')"/>
                    <div class="grid sm:grid-cols-2 gap-2" data-package-preview>
                        <SettingsThemeSampleLayout
                            v-for="tone in (['light','dark'] as const)" :key="tone" :layout="pkg.design.layout ?? stockPreset.layout" miniature
                            class="h-32 overflow-hidden rounded-md ring ring-default" :aria-label="t(`app.settings.theme.${tone}`)"
                            :style="{'--ui-bg':pkg.design.palette?.[tone]?.surface ?? (tone === 'dark' ? '#18181b' : '#ffffff'),
                                     '--ui-text-highlighted':pkg.design.palette?.[tone]?.ink ?? (tone === 'dark' ? '#ffffff' : '#18181b'),
                                     '--ui-primary':pkg.design.palette?.[tone]?.accent ?? '#615fff', '--vertex-ground':'var(--ui-bg)'}"
                        >
                            <span :style="{fontFamily:pkg.design.editor?.font, lineHeight:pkg.design.editor?.lineHeight}">{{ t('app.settings.gallery.paragraph') }}</span>
                        </SettingsThemeSampleLayout>
                    </div>
                    <div v-for="(item, index) in pkg.snippets" :key="index" class="space-y-1">
                        <strong>{{ item.name }}</strong>
                        <pre dir="ltr" class="whitespace-pre-wrap rounded p-2 bg-muted text-xs">{{ item.css }}</pre>
                    </div>
                </template>
                <p v-else>{{ text('removeInfo') }}</p>
            </div>
            <template v-else>
                <form class="flex flex-wrap gap-2" @submit.prevent="link.trim() && stage(link.trim())">
                    <UInput v-model="link" class="flex-1 min-w-44" data-theme-url :disabled="busy" :aria-label="text('url')" :placeholder="text('url')" :maxlength="2048"/>
                    <UButton type="submit" data-theme-fetch :disabled="!link.trim() || busy" :label="text('review')"/>
                    <UButton data-theme-file color="neutral" variant="outline" :disabled="busy" :label="text('fromFile')" @click="stage(null)"/>
                </form>
                <p v-if="!library.length" class="text-sm text-muted">{{ text('empty') }}</p>
                <div v-for="item in library" :key="item.theme.id" class="space-y-1.5 border-t border-default pt-3 text-sm" :data-installed-theme="item.theme.id">
                    <p class="wrap-anywhere"><strong><bdi>{{ item.theme.design.name }}</bdi></strong> · {{ item.theme.version }} · <bdi>{{ item.theme.author }}</bdi></p>
                    <p class="text-xs text-muted wrap-anywhere">{{ item.theme.id }} · <bdi>{{ origin(item.source) }}</bdi></p>
                    <div class="flex flex-wrap gap-2">
                        <UButton size="sm" color="neutral" variant="outline" data-theme-check :disabled="busy" :label="text(item.source ? 'check' : 'chooseFile')" @click="stage(item.source, item)"/>
                        <UButton v-if="item.previous" size="sm" color="neutral" variant="outline" data-theme-revert :disabled="busy" :label="text('rollback')" @click="local(item,'rollback')"/>
                        <UButton size="sm" color="neutral" variant="ghost" data-theme-uninstall :disabled="busy" :label="text('remove')" @click="local(item,'remove')"/>
                    </div>
                </div>
            </template>
        </template>
        <template #footer>
            <p v-if="error" role="alert" data-package-error class="flex-1 basis-48 max-h-20 overflow-auto text-sm text-error wrap-anywhere">{{ error }}</p>
            <p v-else-if="message || busy" role="status" class="flex-1 basis-48 text-sm">{{ busy ? text('working') : message }}</p>
            <UButton data-theme-decline color="neutral" variant="outline" :disabled="busy" :label="review ? text('decline') : text('done')" @click="review ? clear() : open = false"/>
            <UButton v-if="review" data-theme-install :loading="busy" :disabled="changed && !confirmed" :label="text(review.action)" @click="save"/>
        </template>
    </UModal>
</template>
