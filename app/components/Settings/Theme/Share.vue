<script setup lang="ts">
import type {CssSnippet} from '#shared/types/app/settings'
import {themeParts} from '#shared/utils/defaults/themes'
import {packageFonts, parseThemePackage, portableCss, type ThemePackage} from '#shared/utils/themePackage'
import type {ThemePreset} from '#shared/utils/themePreset'

const props = defineProps<{design: ThemePreset & {name: string}, snippets: CssSnippet[]}>()
const emit = defineEmits<{close: [result: ThemePackage | undefined]}>()
const {t} = useI18n()
const text = (key: string) => t(`app.settings.share.${key}`)
const formId = useId()
const name = ref(props.design.name)
const id = ref('')
const author = ref('')
const version = ref('1.0.0')
const invalid = ref(false)
const fonts = packageFonts(props.design)
const parts = themeParts.filter(part => props.design[part])

// Review exactly the portable source being shared, never local names, enablement or generated workspace CSS.
const choices = ref(props.snippets.flatMap(({css}) => {
    try {
        portableCss(css)
        return [{css, included: false}]
    } catch {
        return []
    }
}))
const selected = computed(() => choices.value.filter(item => item.included))

const pixels = ref(Array<string>(64).fill('.'))
const hasBadge = computed(() => pixels.value.includes('#'))
const grid = useTemplateRef<HTMLDivElement>('grid')
const cursor = ref(0)
function focusPixel(index: number) {
    grid.value?.querySelector<HTMLButtonElement>(`[data-share-pixel="${(index + 64) % 64}"]`)?.focus()
}

function submit() {
    const snippets = selected.value.map(({css}, index) => ({name: `Style ${index + 1}`, css}))
    const data = {
        format: 'vertex-theme', packageVersion: 1, themeApi: 1,
        id: id.value.trim(), author: author.value.trim(), version: version.value.trim(),
        design: {...props.design, name: name.value.trim()},
        ...(snippets.length && {snippets}),
        ...(hasBadge.value && {assets: [{name: 'badge', rows: pixels.value.join('').match(/.{8}/g)!}]}),
    } satisfies ThemePackage
    let result: ThemePackage
    try {
        result = parseThemePackage(JSON.stringify(data))
    } catch {
        invalid.value = true
        return
    }
    emit('close', result)
}
</script>

<template>
    <UModal :ui="{content:'theme-safety', header:'shrink-0', footer:'shrink-0'}" :title="t('app.settings.appearance.export')" :description="text('description')" :close="{onClick: () => emit('close', undefined)}">
        <template #body>
            <form :id="formId" class="space-y-4 text-sm" autocomplete="off" @submit.prevent="submit" @input="invalid = false">
                <div class="grid gap-3 sm:grid-cols-2">
                    <UFormField :label="t('app.settings.appearance.name')" required>
                        <UInput v-model="name" data-share-name class="w-full" required :maxlength="80"/>
                    </UFormField>
                    <UFormField :label="text('author')" required>
                        <UInput v-model="author" data-share-author class="w-full" required :maxlength="80"/>
                    </UFormField>
                    <UFormField :label="text('id')" :help="text('idHint')" required>
                        <UInput v-model="id" data-share-id class="w-full" required :maxlength="64" placeholder="my-theme" spellcheck="false"/>
                    </UFormField>
                    <UFormField :label="text('version')" :help="text('versionHint')" required>
                        <UInput v-model="version" data-share-version class="w-full" required :maxlength="29" placeholder="1.0.0" spellcheck="false"/>
                    </UFormField>
                </div>
                <div class="space-y-1 rounded-lg bg-elevated p-3 wrap-anywhere">
                    <p class="font-medium">{{ text('compatibility') }}</p>
                    <p>{{ parts.map(part => t(`app.settings.appearance.${part}`)).join(' · ') }}</p>
                    <p v-if="design.fields?.length">{{ t('app.settings.design.fields') }}: {{ design.fields.map(field => field.label).join(' · ') }}</p>
                    <p class="text-muted">{{ fonts.length ? t('app.settings.share.fonts', {names: fonts.join(' · ')}) : text('noFonts') }}</p>
                </div>
                <fieldset class="min-w-0 space-y-2">
                    <legend class="font-medium">{{ t('app.settings.share.snippets', {count: selected.length}) }}</legend>
                    <p v-if="choices.length" class="text-muted">{{ text('review') }}</p>
                    <p v-if="!snippets.length" class="text-muted">{{ text('empty') }}</p>
                    <p v-if="choices.length < snippets.length" class="text-muted">{{ t('app.settings.share.excluded', {count: snippets.length - choices.length}) }}</p>
                    <div v-for="(item, index) in choices" :key="index" class="space-y-1">
                        <UCheckbox v-model="item.included" :data-share-snippet="index" :disabled="!item.included && selected.length >= 8" :label="t('app.settings.appearance.snippet', {n: index + 1})" :aria-describedby="`${formId}-css-${index}`"/>
                        <pre :id="`${formId}-css-${index}`" class="ms-6 rounded-md bg-elevated p-2 text-xs whitespace-pre-wrap wrap-anywhere">{{ item.css }}</pre>
                    </div>
                </fieldset>
                <div class="flex flex-wrap items-center gap-4 border-t border-default pt-4">
                    <div class="min-w-32 flex-1 space-y-1">
                        <p class="font-medium">{{ text('badge') }}</p>
                        <p class="text-muted">{{ text('draw') }}</p>
                        <UButton size="xs" color="neutral" variant="outline" :disabled="!hasBadge" :label="text('clear')" @click="pixels.fill('.')"/>
                    </div>
                    <div ref="grid" role="group" :aria-label="text('badge')" class="grid grid-cols-8 gap-px">
                        <button
                            v-for="(pixel, index) in pixels" :key="index" type="button" :data-share-pixel="index"
                            class="size-6 rounded-xs ring-1 ring-inset ring-default hover:ring-primary focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary"
                            :class="pixel === '#' ? 'bg-inverted' : 'bg-elevated'" :aria-pressed="pixel === '#'"
                            :aria-label="t('app.settings.share.pixel', {row: Math.floor(index / 8) + 1, column: index % 8 + 1})"
                            :tabindex="cursor === index ? 0 : -1" @focus="cursor = index"
                            @keydown.left.prevent="focusPixel(index - 1)" @keydown.right.prevent="focusPixel(index + 1)"
                            @keydown.up.prevent="focusPixel(index - 8)" @keydown.down.prevent="focusPixel(index + 8)"
                            @click="pixels[index] = pixel === '#' ? '.' : '#'"
                        />
                    </div>
                </div>
            </form>
        </template>
        <template #footer>
            <div class="flex w-full flex-wrap items-center justify-end gap-2">
                <p v-if="invalid" role="alert" class="w-full text-sm text-error">{{ text('invalid') }}</p>
                <UButton size="sm" color="neutral" variant="outline" :label="t('app.generic.cancel')" @click="emit('close', undefined)"/>
                <UButton size="sm" data-share-submit type="submit" :form="formId" :label="t('app.settings.appearance.export')"/>
            </div>
        </template>
    </UModal>
</template>
