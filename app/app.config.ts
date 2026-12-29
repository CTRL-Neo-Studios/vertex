const label = 'whitespace-normal wrap-anywhere'
const motion = 'motion-reduce:animate-none!'
const choices = {itemLabel: label, itemDescription: label}
const menu = {slots: {
    ...choices,
    content: `max-w-[min(24rem,calc(100vw-1rem),var(--reka-popper-available-width,100vw))] ${motion}`,
    viewport: 'overscroll-contain',
}}

export default defineAppConfig({
    ui: {
        colors: {
            primary: 'indigo',
            neutral: 'zinc'
        },
        contextMenu: menu,
        dropdownMenu: menu,
        commandPalette: {slots: {...choices, label, viewport: 'overscroll-contain'}},
        select: {slots: {...choices, content: `max-w-[calc(100vw-1rem)] ${motion}`}},
        selectMenu: {slots: {...choices, content: `max-w-[calc(100vw-1rem)] ${motion}`}},
        popover: {slots: {content: `max-w-[calc(100vw-1rem)] max-h-(--reka-popover-content-available-height) overflow-auto overscroll-contain ${motion}`}},
        modal: {slots: {
            wrapper: 'min-w-0 pe-8 wrap-anywhere',
            header: 'max-h-[35dvh] overflow-y-auto',
            body: 'overscroll-contain wrap-anywhere',
            footer: 'flex-wrap [&>div]:flex-wrap [&_button]:whitespace-normal',
            content: motion,
            overlay: motion,
        }},
    },
    theme: {
        radius: 0.25,
        blackAsPrimary: false,
        appFont: 'Geist',
        appMonoFont: 'Geist Mono',
        editorFont: 'Geist',
        editorMonoFont: 'Geist Mono',
    },
    versioning: {
        version: '0.1.2-cf2d4438'
    }
})