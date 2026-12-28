import { expect, test } from 'claude-code/testing'

import { projectDenial } from './project-guard'

const FILE = '/proj/.rethinking/projects/current.json'
const SCRIPT = 'node /plugins/rthk/scripts/project.mjs'

const refused: [string, Record<string, unknown>][] = [
  ['Edit', { file_path: FILE }],
  ['Write', { file_path: '.rethinking/projects/p-20261228-ab12/events.jsonl' }],
  ['Write', { file_path: 'C:\\proj\\.rethinking\\projects\\current.json' }],
  ['MultiEdit', { file_path: FILE }],
  ['NotebookEdit', { notebook_path: '/proj/.rethinking/projects/notas.ipynb' }],
  ['Bash', { command: 'echo x > .rethinking/projects/current.json' }],
  ['Bash', { command: `${SCRIPT} init --nome x` }],
  ['Bash', { command: `${SCRIPT} objetivo "entregar" --pronto "testes passam"` }],
]

const allowed: [string, Record<string, unknown>][] = [
  ['Bash', { command: `${SCRIPT} mostrar` }],
  ['Bash', { command: 'cat .rethinking/projects/current.json' }],
  ['Write', { file_path: '/proj/README.md' }],
]

test('a subagent cannot write the project, by tool, Bash or project.mjs', async () => {
  for (const [tool, input] of refused) expect(typeof projectDenial('a1', tool, input)).toBe('string')
})

test('a subagent may still read the project and write elsewhere', async () => {
  for (const [tool, input] of allowed) expect(projectDenial('a1', tool, input)).toBe(undefined)
})

test('only the script run by node counts, with either slash', async () => {
  const read = [
    'node "/x/scripts/project.mjs" mostrar',
    'node --check /x/scripts/project.mjs',
    'grep "node" /x/scripts/project.mjs',
  ]
  const write = [
    'node "/x/scripts/project.mjs" mostrar && node "/x/scripts/project.mjs" objetivo x',
    'rm -rf .rethinking/projects',
    'node C:\\x\\scripts\\project.mjs objetivo a',
    'node --no-warnings "C:\\Program Files\\x\\scripts\\project.mjs" foco o1',
  ]
  for (const command of read) expect(projectDenial('a1', 'Bash', { command })).toBe(undefined)
  for (const command of write) expect(typeof projectDenial('a1', 'Bash', { command })).toBe('string')
})

test('only writing subcommands are refused, or a bare run of the plugin script', async () => {
  const writers = ['init', 'objetivo', 'objetivo-estado', 'foco', 'risco', 'risco-estado', 'decisao', 'entrega']
  const write = [
    ...writers.map((name) => `node scripts/project.mjs ${name}`),
    SCRIPT,
    'node "${CLAUDE_PLUGIN_ROOT}/scripts/project.mjs"',
    `${SCRIPT} "$CMD"`,
    'node /plugins/rthk/scripts//project.mjs objetivo a',
    'node /plugins/rthk/scripts/./project.mjs',
    'echo x > .rethinking/./projects/current.json',
    'echo x > .rethinking//projects/current.json',
  ]
  const read = ['node scripts/project.mjs build', 'node scripts/project.mjs', `${SCRIPT} mostrar`]
  for (const command of write) expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
  for (const command of read) expect([command, projectDenial('a1', 'Bash', { command })]).toEqual([command, undefined])
  for (const file_path of ['/proj/.rethinking/./projects/current.json', '/proj/.rethinking//projects/current.json']) {
    expect(typeof projectDenial('a1', 'Write', { file_path })).toBe('string')
  }
})

test('the lead is never refused', async () => {
  for (const [tool, input] of [...refused, ...allowed]) expect(projectDenial(undefined, tool, input)).toBe(undefined)
})
