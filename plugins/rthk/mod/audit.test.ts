import { expect, test } from 'claude-code/testing'

import { auditVerdict, mergeDenial } from './audit'

const SHA = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const MERGE = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/merge-develop.mjs" 7'
const FILE = JSON.stringify({ verdict: 'PASS', headSha: SHA })
const PASS = { [SHA]: 'PASS' }

test('auditVerdict lê o veredito da primeira linha e o SHA de 40 hex', async () => {
  expect(auditVerdict(`PASS\nSHA: ${SHA}\n[IMPORTANTE|alta] a.ts:1 — nada`)).toEqual({ verdict: 'PASS', sha: SHA })
  expect(auditVerdict(`FAIL\nSHA: ${SHA}\n[CRITICO|alta] a.ts:1 — quebrou`)).toEqual({ verdict: 'FAIL', sha: SHA })
  expect(auditVerdict('PASS\nsem sha')).toBe(undefined)
  expect(auditVerdict(`resultado: PASS\nSHA: ${SHA}`)).toBe(undefined)
  expect(auditVerdict(`PASSOU\nSHA: ${SHA}`)).toBe(undefined)
  expect(auditVerdict(`PASS\nSHA: ${'a'.repeat(39)}`)).toBe(undefined)
  expect(auditVerdict('')).toBe(undefined)
})

test('outros comandos não passam pela regra do merge', async () => {
  const commands = [
    'git status',
    'gh pr view 7',
    'cat plugins/rthk/scripts/merge-develop.mjs',
    'node --check plugins/rthk/scripts/merge-develop.mjs',
    'node plugins/rthk/scripts/merge-develop.test.mjs 7',
  ]
  for (const command of commands) {
    expect([command, mergeDenial(command, FILE, PASS)]).toEqual([command, undefined])
  }
})

test('com PASS visto para o headSha, o merge passa em qualquer caminho', async () => {
  const commands = [
    'node plugins/rthk/scripts/merge-develop.mjs 7',
    'node "/plugins/rthk/scripts/merge-develop.mjs" 7',
    MERGE,
    'node C:\\plugins\\rthk\\scripts\\merge-develop.mjs 7',
    'node "${CLAUDE_PLUGIN_ROOT}"/scripts/merge-develop.mjs 7',
    "node 'plugins/rthk/scripts/merge-develop.mjs' 7",
  ]
  for (const command of commands) {
    expect([command, mergeDenial(command, FILE, PASS)]).toEqual([command, undefined])
  }
})

test('sem PASS visto para o headSha, o merge é recusado', async () => {
  const withoutPass: Record<string, string>[] = [{}, { [SHA]: 'FAIL' }, { [OTHER]: 'PASS' }]
  for (const audits of withoutPass) {
    expect(typeof mergeDenial(MERGE, FILE, audits)).toBe('string')
  }
  expect(typeof mergeDenial(MERGE, JSON.stringify({ verdict: 'PASS', headSha: OTHER }), PASS)).toBe('string')
})

test('se a conferência falhar ou faltar número, o mod recusa o merge', async () => {
  expect(typeof mergeDenial(MERGE, '', PASS)).toBe('string')
  expect(typeof mergeDenial(MERGE, '{', PASS)).toBe('string')
  expect(typeof mergeDenial(MERGE, null, PASS)).toBe('string')
  expect(typeof mergeDenial(MERGE, JSON.stringify({ verdict: 'PASS' }), PASS)).toBe('string')
  expect(typeof mergeDenial('node plugins/rthk/scripts/merge-develop.mjs', FILE, PASS)).toBe('string')
  expect(typeof mergeDenial('node plugins/rthk/scripts/merge-develop.mjs abc', FILE, PASS)).toBe('string')
})


test('fora da forma única, executar o merge é recusado mesmo com PASS', async () => {
  const commands = [
    'cd plugins/rthk/scripts && node merge-develop.mjs 7',
    'node plugins/rthk/scripts/merge-develop.mjs 7 && echo ok',
    'node plugins/rthk/scripts/merge-develop.mjs 7; echo x',
    'node plugins/rthk/scripts/merge-develop.mjs 7 | cat',
    'node --no-warnings plugins/rthk/scripts/merge-develop.mjs 7',
    '/usr/bin/node plugins/rthk/scripts/merge-develop.mjs 7',
    '(node plugins/rthk/scripts/merge-develop.mjs 7)',
    'bash -c \'node plugins/rthk/scripts/merge-develop.mjs 7\'',
    `node plugins/rthk/scripts/merge-develop.mjs 7 extra`,
    `node plugins/rthk/scripts/merge-develop.mjs`,
  ]
  for (const command of commands) {
    expect([command, typeof mergeDenial(command, FILE, PASS)]).toEqual([command, 'string'])
  }
})

test('ler o arquivo do merge não é executar e nunca é recusado', async () => {
  const commands = [
    'cat plugins/rthk/scripts/merge-develop.mjs',
    'grep "node plugins/rthk/scripts/merge-develop.mjs 7" plugins/rthk/scripts/merge-develop.mjs',
    'git log -- plugins/rthk/scripts/merge-develop.mjs',
    'echo "node plugins/rthk/scripts/merge-develop.mjs 7"',
  ]
  for (const command of commands) {
    expect([command, mergeDenial(command, null, {})]).toEqual([command, undefined])
  }
})

test('D7 falha fechado para formas indiretas de citar o merge', async () => {
  const commands = [
    'timeout 600 node s/merge-develop.mjs 5',
    'if true; then node s/merge-develop.mjs 5; fi',
    '{ node s/merge-develop.mjs 5; }',
    '! node s/merge-develop.mjs 5',
    'echo 5 | xargs node s/merge-develop.mjs',
    'node --import tsx s/merge-develop.mjs 5',
    'node -r ./x s/merge-develop.mjs 5',
    's/merge-develop.mjs 5',
    'merge-"develop".mjs',
    'F=merge-develop.mjs; node s/$F 5',
  ]
  for (const command of commands) {
    expect([command, typeof mergeDenial(command, FILE, PASS)]).toEqual([command, 'string'])
  }
})

test('leituras conhecidas do merge continuam passando', async () => {
  const commands = [
    'cat plugins/rthk/scripts/merge-develop.mjs',
    'grep x plugins/rthk/scripts/merge-develop.mjs',
    'rg merge-develop.mjs',
    'ls -l plugins/rthk/scripts/merge-develop.mjs',
    'head -n 5 plugins/rthk/scripts/merge-develop.mjs',
    'tail -n 5 plugins/rthk/scripts/merge-develop.mjs',
    'wc -l plugins/rthk/scripts/merge-develop.mjs',
    'git diff -- plugins/rthk/scripts/merge-develop.mjs',
    'node --check plugins/rthk/scripts/merge-develop.mjs',
  ]
  for (const command of commands) {
    expect([command, mergeDenial(command, null, {})]).toEqual([command, undefined])
  }
})
