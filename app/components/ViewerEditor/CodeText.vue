<script setup lang="ts">
import {StateEffect} from "@codemirror/state";
import type {EditorView} from "@codemirror/view";
import {foldMotion} from "#shared/plugin/editorMotion";
import {getFileExtensionFromPath} from "#shared/utils/fs/filenames";
import {useFoldArrows} from "~/composables/active/editor/useFoldArrows";
import {useThemePreset} from '~/composables/app/useAppTheme'
import {codeTheme} from '~/utils/codeTheme'

const fileName = defineModel<string>('fileName')
const content = defineModel<string>({ default: '' })
const contentSaved = defineModel<boolean>('contentSaved', {default: false})
const $cm = useColorMode()
const preset = useThemePreset()
const foldArrows = useFoldArrows()
const lightTheme = computed(() => codeTheme(preset.value.editor?.code?.light, false))
const darkTheme = computed(() => codeTheme(preset.value.editor?.code?.dark, true))

const props = withDefaults(defineProps<{
    renaming: boolean,
    filePath?: string,
    disabled?: boolean
}>(), {
    renaming: false,
    filePath: '',
    disabled: false,
})

const emit = defineEmits<{
    (e: 'rename', oldValue: string, newValue: string): void
}>()

const code = useTemplateRef<{view?: MaybeRef<EditorView | undefined>}>('code')
watch(() => unref(code.value?.view), view => view?.dispatch({effects: StateEffect.appendConfig.of(foldMotion)}))
</script>

<template>
    <ViewerEditorLayoutWrapper
        scrollMode="vertical"
        v-model:fileName="fileName"
        @onRename="(oldValue: string, newValue: string) => emit('rename', oldValue, newValue)"
        :filePath="props.filePath"
        :renaming="renaming"
    >
        <template #default>
            <CodeEditor
                ref="code"
                :disabled="disabled || renaming"
                :colorMode="$cm.value"
                :fold-gutter="foldArrows"
                :light-theme="lightTheme"
                :dark-theme="darkTheme"
                v-model="content"
                class="w-full"
                :language="getFileExtensionFromPath(props.filePath) === 'unknown' ? undefined : getFileExtensionFromPath(props.filePath)"
                @update:model-value="() => contentSaved = false"
            />
        </template>
    </ViewerEditorLayoutWrapper>
</template>

<style scoped>

</style>