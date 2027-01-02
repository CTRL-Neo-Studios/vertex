import {defineComponent, h} from 'vue'
import type {SessionContext, StatusItemProps} from '#shared/plugin/api'
import {definePlugin} from '#shared/plugin/api'
import {isPlainTextFile} from '#shared/plugin/files'
import {bestMatches} from '#shared/plugin/text'
import {wordsAsked} from './lib/asked'

const Counter = () => import('./components/Counter.vue')
/** The counter with lines only, for code and LaTeX. */
async function LineCounter() {
    const {default: counter} = await Counter()
    return defineComponent((props: Pick<StatusItemProps, 'text'>) => () => h(counter, {text: props.text, words: false, paragraphs: false}), {props: ['text']})
}

export default definePlugin({
    setup(ctx) {
        // About the open note, which a Bases file doesn't have.
        ctx.views.panel({
            id: 'writersTools', label: 'plugins.writers-tools.title', icon: 'i-lucide-pencil', defaultArea: 'right',
            when: c => c.activeViewer !== 'bases', scroll: true,
            component: () => import('./components/Panel.vue'),
        })
        // The editor's status bar: words, lines and paragraphs of prose; lines of code.
        ctx.views.statusItem({id: 'writers-tools:wordCount', viewers: ['markdown', 'yaml'], component: Counter})
        ctx.views.statusItem({id: 'writers-tools:lineCount', viewers: ['code', 'latex'], component: LineCounter})
        // In the palette: "words" for the open note, "words in <name>" for another.
        const {t, locale} = useNuxtApp().$i18n
        let session: SessionContext | undefined
        ctx.onSession(opened => {
            session = opened
            onScopeDispose(() => { session = undefined })
        })
        const nameOf = (file: {fileName: string}) => file.fileName.replace(/\.\w+$/, '')
        ctx.commands.paletteWidget({
            id: 'words',
            label: () => t('plugins.writers-tools.title'),
            description: () => t('plugins.writers-tools.askWords'),
            async answer(query) {
                const name = wordsAsked(query)
                if (name === undefined || !session) return
                const {index, tabs, documents} = session, shown = tabs.active()
                const named = name ? bestMatches(index.files().filter(file => isPlainTextFile(file.fileExt)), name, nameOf, 1) : undefined
                const file = named ? named.found[0] : index.byUuid(shown ?? '')
                if (!file || named?.loose || !isPlainTextFile(file.fileExt)) return
                const [{countText}, {text}] = await Promise.all([import('./lib/count'), documents.read(file.uuid)])
                const {words, minutes} = countText(text)
                return {
                    from: {title: nameOf(file), note: t('plugins.writers-tools.note')},
                    to: {
                        title: t('plugins.writers-tools.count', {count: words.toLocaleString(locale.value)}, words),
                        note: t('plugins.writers-tools.reading', {count: minutes}),
                    },
                    copy: String(words),
                    ...(file.uuid !== shown && {run: () => tabs.open(file.uuid), verb: t('plugins.writers-tools.open')}),
                }
            },
        })
    },
})
