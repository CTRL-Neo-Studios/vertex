import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const note = `---
status: Draft
tags: [coast, fieldwork]
---
# The night ferry

There was a small brass bell on the pier. Nobody ever rang it. The night boat came when the man at the far end of the breakwater took off his cap.

At a quarter to eleven we were still waiting. I had counted the red stitches in the cuff of his sleeve twice, and the woman beside me had peeled an orange in one unbroken strip.

## The crossing

“You can put that away,” she said, meaning the timetable. “He can’t see it from there.”

It was the first sensible thing anyone had said to me since I arrived in [[North Harbour]]. I folded the sheet along its softest crease. Across the channel the windows of the boatsheds were turning blue, one after the other, as the last of the light left the water.

The man took off his cap. Out beyond him something large and dark rearranged itself against the hill.

## Soundings

We sat on a bench just inside the open stern. A little rain was getting in, enough to print the grain of the wood on the back of my coat. The engine stopped twice on the way out of the harbour. Each time the woman lifted her feet clear of the deck.

I asked her why.

“Habit,” she said. “There used to be a hole.”

The old route is drawn in pencil on the folded chart in [[Tide tables]]. There is a thumbprint in the shallows where the ink was still wet.

## The lantern room

Halfway across, a light came on in the tower. The keeper had taken the glass out of the seaward window to mend the putty, and we could see him clearly. He was sitting on a box with a plate on his knees.

The woman passed me half the orange. We ate it in silence, watching a man we had never met finish his supper.

## Low water

On the island the slip ran out short of the boat. The crew brought two planks forward and laid them over the gap. Nobody hurried. The passengers ahead of us went across in single file, holding their parcels high.

My suitcase was the last thing off. When I turned to thank the deckhand he had already pulled the nearer plank in after me.

## Return passage

I kept the timetable. In the morning, at the kitchen table, I turned it over to draw the view from the window. The pier was a short black line. I put a cross where the bell would be, though from this distance I could barely make out the roof of the shelter.

On the mainland a man in a dark coat was walking out along the breakwater.
`

export function notebook(lab, large) {
    const root = join(lab, 'Estuary')
    const write = (name, text) => writeFileSync(join(root, name + '.md'), text)
    for (const folder of ['Drafts', 'Places', 'Research']) mkdirSync(join(root, folder), {recursive: true})
    write('Drafts/The night ferry', note)
    write('Drafts/Glass beach', '# Glass beach\n\nOn the beach below the glassworks we found the neck of a green bottle, its threads worn smooth. The children had been collecting them all summer.\n')
    write('Drafts/Winter light', '# Winter light\n\nThe clocks in the waiting room were all set to different times. A small card below each one gave the name of a boat.\n')
    write('Places/North Harbour', '# North Harbour\n\nThe post office opens with the first boat. The upper road is dry at high tide.\n\n## Pier\n\nA dark green shelter, an iron bench and a brass bell. See [[The night ferry]].\n')
    write('Places/South Island', '# South Island\n\nSix houses face the sea. Two have lights in their upper windows.\n')
    write('Research/Tide tables', '# Tide tables\n\n| Station | Low | High |\n| --- | --- | --- |\n| North | 06:12 | 12:49 |\n| South | 06:34 | 13:03 |\n')
    write('Research/Interview', '# Interview\n\nAsk the keeper about the light, the putty and the last winter before the bridge.\n')
    write('Field notes', '# Field notes\n\n- [ ] Check the crossing time\n- [ ] Return the chart to the office\n- [x] Walk the pier at low tide\n')
    write('Reading list', '# Reading list\n\n1. The port log, winter volume\n2. The keeper’s letters\n3. Weather returns\n')
    if (large) {
        mkdirSync(join(root, 'Archive'))
        for (let i = 0; i < 9991; i++) write(`Archive/Log ${i}`, `# Log ${i}\n\n${i < 1000 ? '[[The night ferry]]' : 'Slack water.'}\n`)
    }
    const single = join(lab, 'The night ferry.md')
    writeFileSync(single, note)
    const openedFilePaths = ['/Drafts/The night ferry.md', '/Places/North Harbour.md', '/Research/Tide tables.md']
    return [
        {uuid: 'estuary', sessionType: 'workspace', rootFileOrFolderAbsolutePath: root, context: {
            openedFilePaths, openedFolderPaths: ['/Drafts', '/Places', '/Research'], lastFocusedFilePath: openedFilePaths[0],
            shownPanelViews: ['files', 'toc'], leftPanelCollapsed: false, rightPanelCollapsed: true,
        }},
        {uuid: 'ferry', sessionType: 'singlespace', rootFileOrFolderAbsolutePath: single, context: {}},
    ]
}
