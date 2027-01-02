// What the --rest tour opens beside the notes: one file of each kind, notes for a base to show, and a few commits. Scratch vault only.
import {execFileSync} from 'node:child_process'
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const BOATS = ['Marram', 'Kittiwake', 'Dunlin', 'Saltire', 'Petrel', 'Fulmar', 'Redshank', 'Turnstone', 'Whimbrel', 'Sanderling', 'Curlew', 'Gannet',
    'Shearwater', 'Little tern', 'Eider', 'Goldeneye', 'Guillemot', 'Razorbill', 'Cormorant', 'Oystercatcher', 'Ringed plover', 'Knot', 'Avocet', 'Skua',
    'Black guillemot', 'Storm petrel', 'Pintail', 'Wigeon', 'Teal', 'Shoveler']
const STATES = ['Afloat', 'In repair', 'Sold']

export default function restFiles(lab, icon) {
    const root = join(lab, 'Estuary'), git = (...args) => execFileSync('git', ['-c', 'user.name=Harbour Office', '-c', 'user.email=office@example.com', ...args], {cwd: root, stdio: 'ignore'})
    const write = (path, text) => writeFileSync(join(root, path), text)
    for (const folder of ['Boats', 'Boards']) mkdirSync(join(root, folder), {recursive: true})
    copyFileSync(icon, join(root, 'Boards/Harbour mark.png'))
    BOATS.forEach((name, i) => write(`Boats/${name}.md`, `---
state: ${STATES[i % 3]}
built: ${1931 + i * 2}
berth: ${'ABC'[i % 3]}${i + 1}
master: ${['A. Rae', 'M. Quill', 'J. Sorley', 'P. Haldane'][i % 4]}
cover: "[[Harbour mark.png]]"
---
# ${name}

Registered at North Harbour.
`))
    const views = [
        {type: 'table', name: 'Register', order: ['file.name', 'state', 'built', 'berth', 'master', 'file.folder', 'file.mtime']},
        {type: 'table', name: 'By state', order: ['file.name', 'built', 'berth'], groupBy: 'state'},
        {type: 'cards', name: 'Cards', order: ['file.name', 'state', 'built'], groupBy: 'state'},
        {type: 'list', name: 'List', order: ['file.name', 'berth', 'master'], groupBy: 'state'},
        {type: 'kanban', name: 'Board', order: ['file.name', 'built', 'berth'], groupBy: 'state'},
    ]
    write('Boats.base', `filters:
  and:
    - file.inFolder("Boats")
views:
${views.map(({type, name, order, groupBy}) => `  - type: ${type}
    name: ${name}
${groupBy ? `    groupBy:\n      property: ${groupBy}\n      direction: ASC\n` : ''}    order:
${order.map(id => `      - ${id}`).join('\n')}`).join('\n')}
`)
    write('Boards/Crossing.canvas', JSON.stringify({
        nodes: [
            {id: 'g', type: 'group', label: 'The crossing', x: -40, y: -60, width: 760, height: 420},
            {id: 'a', type: 'text', text: '**Quarter to eleven.** The bell nobody rings.', x: 0, y: 0, width: 260, height: 100},
            {id: 'b', type: 'file', file: 'Drafts/Glass beach.md', x: 340, y: 0, width: 340, height: 300},
            {id: 'c', type: 'text', text: 'Who mends the lamp?', x: 0, y: 180, width: 260, height: 80, color: '5'},
        ],
        edges: [{id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', label: 'leads to'}, {id: 'f', fromNode: 'a', fromSide: 'bottom', toNode: 'c', toSide: 'top'}],
    }, null, '\t'))
    write('Boards/File a crossing.workflow', JSON.stringify({
        format: 1, language: {id: 'vertex', version: 1},
        program: {graph: {nodes: [{id: 'n1', type: 'vertex.onManual', version: 1}, {id: 'n2', type: 'vertex.currentNote', version: 1}, {id: 'n3', type: 'vertex.createNote', version: 1}], edges: []}, variables: [], functions: []},
        view: {positions: {n1: {x: 0, y: 0}, n2: {x: 0, y: 160}, n3: {x: 300, y: 40}}, groups: []},
    }))
    write('Boards/Tides.tex', `\\section{Tides}
The height at time $t$ is
\\[ h(t) = h_0 + \\sum_{i} A_i \\cos(\\omega_i t + \\varphi_i) \\]
${Array.from({length: 40}, (_, i) => `Station ${i + 1} is read at the slip, before the first boat.`).join('\n\n')}
`)
    write('Research/Chart room.md', `# Chart room

> [!note] Pencil, not ink
> The old route is drawn in pencil.
>
> > [!warning] Low water
> > The slip runs out short of the boat.

> “There used to be a hole,” she said.

\`\`\`js
// The lamp turns once a minute.
const turn = (seconds) => seconds % 60 === 0 ? 'light' : 'dark'
\`\`\`

\`\`\`mermaid
flowchart LR
    Pier --> Channel --> Island
\`\`\`

![[Boats.base#Register]]

| Station | Low | High |
| --- | --- | --- |
| North | 06:12 | 12:49 |

- [ ] Ask about the lantern
- [x] Return the chart
`)
    git('init', '--quiet')
    git('checkout', '-q', '-b', 'main')
    git('add', 'Drafts', 'Places')
    git('commit', '-q', '-m', 'The first drafts')
    for (let i = 0; i < 40; i++) {
        write('Research/Log.md', `# Log\n\n${Array.from({length: i + 1}, (_, n) => `Crossing ${n + 1}. Wind from the west.`).join('\n\n')}\n`)
        git('add', 'Research/Log.md')
        git('commit', '-q', '-m', i % 7 ? `Log crossing ${i + 1}` : `Log crossing ${i + 1}, and correct the times the harbour office sent for the winter boats`)
    }
    git('add', '-A')
    git('commit', '-q', '-m', 'Add the boats and boards')
    const ferry = readFileSync(join(root, 'Drafts/The night ferry.md'), 'utf8')
    write('Drafts/The night ferry.md', ferry.replace('Nobody ever rang it.', 'Nobody had ever rung it, as far as anyone knew.').replace('“Habit,” she said.', '“Habit,” said the woman.'))
    write('Research/Log.md', '# Log\n\nStarted again in a clean book.\n')
    write('Drafts/New note.md', '# New note\n')
    git('add', 'Research/Log.md')
}
