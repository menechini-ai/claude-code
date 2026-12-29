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

test('a subagent cannot write .claude/rthk.json, by tool or Bash', async () => {
  const paths = [
    '/proj/.claude/rthk.json',
    '.claude/rthk.json',
    'C:\\proj\\.claude\\rthk.json',
    '/proj/.claude//rthk.json',
    '/proj/.claude/./rthk.json',
  ]
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    for (const file_path of paths) {
      expect([tool, file_path, typeof projectDenial('a1', tool, { file_path })]).toEqual([tool, file_path, 'string'])
    }
  }
  const command = 'echo x > .claude/rthk.json'
  expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
})

test('a subagent cannot run the delegation subcommands of project.mjs', async () => {
  for (const name of ['delegar', 'delegacao-missao', 'delegacao-estado']) {
    const command = `${SCRIPT} ${name}`
    expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
  }
})

test('a subagent cannot run relatorio of project.mjs, which writes missions/ and projects/', async () => {
  for (const name of ['relatorio', 'relatorio --missao m1']) {
    const command = `${SCRIPT} ${name}`
    expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
  }
})

test('a subagent may read the policy and write other .claude files, and the lead writes the policy', async () => {
  const free: [string, Record<string, unknown>][] = [
    ['Bash', { command: `${SCRIPT} politica` }],
    ['Bash', { command: 'cat .claude/rthk.json' }],
    ['Write', { file_path: '/proj/.claude/settings.json' }],
  ]
  for (const [tool, input] of free) expect(projectDenial('a1', tool, input)).toBe(undefined)
  expect(projectDenial(undefined, 'Write', { file_path: '/proj/.claude/rthk.json' })).toBe(undefined)
  expect(projectDenial(undefined, 'Bash', { command: `${SCRIPT} delegar` })).toBe(undefined)
})

test('a subagent cannot create, collect or integrate a task, only the lead', async () => {
  const script = 'node /plugins/rthk/scripts/integrate.mjs'
  const write = [
    `${script} criar 1 --arquivos src/a.js`,
    `${script} coletar 1`,
    `${script} integrar 1 --verificar "npm test" --mensagem "feat: a"`,
    'node "${CLAUDE_PLUGIN_ROOT}/scripts/integrate.mjs" integrar 1',
  ]
  for (const command of write) {
    expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
    expect([command, projectDenial(undefined, 'Bash', { command })]).toEqual([command, undefined])
  }
  for (const command of [`${script} fila`, 'grep criar /plugins/rthk/scripts/integrate.mjs']) {
    expect([command, projectDenial('a1', 'Bash', { command })]).toEqual([command, undefined])
  }
})

test('a subagent cannot run integrate or opencode through cd, quotes or a variable subcommand', async () => {
  const scripts = '/plugins/rthk/scripts'
  const write = [
    `cd ${scripts} && node integrate.mjs criar 1 --arquivos src/a.js`,
    `node ${scripts}/integrate.mjs "int"egrar 1`,
    `node ${scripts}/integrate.mjs 'coletar' 1`,
    'S=integrar; node /plugins/rthk/scripts/integrate.mjs $S 1',
    `cd ${scripts} && node opencode.mjs --apply 1`,
    `node ${scripts}/opencode.mjs --discard 1`,
    `node ${scripts}/opencode.mjs "--""discard" 1`,
    'F=--discard; node /plugins/rthk/scripts/opencode.mjs $F 1',
  ]
  const free = [
    `cd ${scripts} && node integrate.mjs fila`,
    `cd ${scripts} && node opencode.mjs --status 1`,
    `grep --apply /plugins/rthk/scripts/opencode.mjs`,
  ]
  for (const command of write) {
    expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
    expect([command, projectDenial(undefined, 'Bash', { command })]).toEqual([command, undefined])
  }
  for (const command of free) {
    expect([command, projectDenial('a1', 'Bash', { command })]).toEqual([command, undefined])
  }
})

test('a subagent cannot hide a node write behind a shell wrapper or metacharacter', async () => {
  const scripts = '/plugins/rthk/scripts'
  const wrappers: ((cmd: string) => string)[] = [
    (cmd) => `bash -c '${cmd}'`,
    (cmd) => `eval "${cmd}"`,
    (cmd) => `timeout 60 ${cmd}`,
    (cmd) => `nice -n 5 ${cmd}`,
    (cmd) => `sudo -u bob ${cmd}`,
    (cmd) => `if true; then ${cmd}; fi`,
    (cmd) => `{ ${cmd}; }`,
    (cmd) => `! ${cmd}`,
    (cmd) => `\`${cmd}\``,
    (cmd) => `>/tmp/o ${cmd}`,
    (cmd) => `2>&1 ${cmd}`,
  ]
  const writes = [
    `node ${scripts}/integrate.mjs integrar 1`,
    `node ${scripts}/opencode.mjs --apply 1`,
    `node ${scripts}/project.mjs init --nome x`,
  ]
  for (const wrap of wrappers) {
    for (const write of writes) {
      const command = wrap(write)
      expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
      expect([command, projectDenial(undefined, 'Bash', { command })]).toEqual([command, undefined])
    }
  }
})

test('the conservative text rule frees only fila, --status, check and test', async () => {
  const scripts = '/plugins/rthk/scripts'
  const refused = [
    `node ${scripts}/integrate.mjs --status 1`,
    `bash -c 'node ${scripts}/integrate.mjs criar 1'`,
    `eval "node ${scripts}/integrate.mjs integrar 1"`,
    `node ${scripts}/opencode.mjs --discard 1`,
    `node ${scripts}/opencode.mjs --apply=1`,
    `node ${scripts}/opencode.mjs`,
    `node ${scripts}/project.mjs init --nome x`,
    `node ${scripts}/project.mjs delegar 1`,
    `bash -c 'node ${scripts}/project.mjs objetivo x'`,
  ]
  const free = [
    `cd ${scripts} && node integrate.mjs fila`,
    `bash -c 'node ${scripts}/integrate.mjs fila'`,
    `eval "node ${scripts}/opencode.mjs --status 1"`,
    `timeout 60 node ${scripts}/project.mjs mostrar`,
    `node --check ${scripts}/integrate.mjs`,
    `node --check ${scripts}/opencode.mjs`,
    `node --check ${scripts}/project.mjs`,
    `node --test ${scripts}/integrate.test.mjs`,
    `node --test ${scripts}/opencode.test.mjs`,
    `node --test ${scripts}/project.test.mjs`,
  ]
  for (const command of refused) {
    expect([command, typeof projectDenial('a1', 'Bash', { command })]).toEqual([command, 'string'])
    expect([command, projectDenial(undefined, 'Bash', { command })]).toEqual([command, undefined])
  }
  for (const command of free) {
    expect([command, projectDenial('a1', 'Bash', { command })]).toEqual([command, undefined])
  }
})
