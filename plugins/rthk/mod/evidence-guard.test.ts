import { expect, test } from 'claude-code/testing'

import { evidenceDenial } from './evidence-guard'

const EVIDENCE = '.rethinking/missions/20261003180000/evidence.jsonl'
const PROOF = 'plugins/rthk/scripts/proof.mjs'

test('escrever evidence.jsonl por ferramenta é recusado', async () => {
  const paths = [
    EVIDENCE,
    `/proj/${EVIDENCE}`,
    'C:\\proj\\.rethinking\\missions\\20261003180000\\evidence.jsonl',
    '/proj/.rethinking/missions/./20261003180000//evidence.jsonl',
  ]
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    for (const file_path of paths) {
      expect([tool, file_path, typeof evidenceDenial(tool, { file_path, content: 'x' })]).toEqual([tool, file_path, 'string'])
    }
  }
})

test('escrever evidence.jsonl por Bash é recusado', async () => {
  const writes = [
    `echo '{}' > ${EVIDENCE}`,
    `cat x >> /proj/${EVIDENCE}`,
    `rm /proj/${EVIDENCE}`,
    `cp /tmp/evidence.jsonl /proj/${EVIDENCE}`,
    `tee ${EVIDENCE} < /tmp/x`,
    `sed -i s/a/b/ ${EVIDENCE}`,
  ]
  for (const command of writes) {
    expect([command, typeof evidenceDenial('Bash', { command })]).toEqual([command, 'string'])
  }
})

test('proof.mjs registrar por Bash é recusado em qualquer caminho', async () => {
  const commands = [
    `node ${PROOF} registrar`,
    `node "\${CLAUDE_PLUGIN_ROOT}/scripts/proof.mjs" registrar`,
    'cd plugins/rthk/scripts && node proof.mjs registrar',
    `echo '{"kind":"command"}' | node ${PROOF} registrar`,
    'node C:\\plugins\\rthk\\scripts\\proof.mjs registrar',
    'node --no-warnings /x/scripts/proof.mjs registrar',
    `bash -c 'node ${PROOF} registrar'`,
  ]
  for (const command of commands) {
    expect([command, typeof evidenceDenial('Bash', { command })]).toEqual([command, 'string'])
  }
})

test('proof.mjs conferir por Bash é recusado em qualquer caminho', async () => {
  const commands = [
    `node ${PROOF} conferir`,
    `echo '{"status":"done"}' | node ${PROOF} conferir`,
    'cd plugins/rthk/scripts && node proof.mjs conferir',
  ]
  for (const command of commands) {
    expect([command, typeof evidenceDenial('Bash', { command })]).toEqual([command, 'string'])
  }
})

test('ler evidence.jsonl e os outros subcomandos do proof.mjs passam', async () => {
  const free: [string, Record<string, unknown>][] = [
    ['Read', { file_path: EVIDENCE }],
    ['Bash', { command: `cat ${EVIDENCE}` }],
    ['Bash', { command: `grep -n CA1 ${EVIDENCE}` }],
    ['Bash', { command: `head ${EVIDENCE}` }],
    ['Bash', { command: `node ${PROOF} status` }],
    ['Bash', { command: `node --check ${PROOF}` }],
    ['Bash', { command: `echo "evidence.jsonl"` }],
    ['Write', { file_path: '/proj/src/a.ts', content: 'x' }],
    ['Edit', { file_path: '.rethinking/missions/1/mission.json', old_string: 'a', new_string: 'b' }],
  ]
  for (const [tool, input] of free) {
    expect([tool, evidenceDenial(tool, input)]).toEqual([tool, undefined])
  }
})

const APPROVALS = '.rethinking/approvals.jsonl'
const MISSION = '.rethinking/mission.json'

test('escrever approvals.jsonl por Write ou Edit é recusado', async () => {
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    for (const file_path of [APPROVALS, `/proj/${APPROVALS}`, '/proj/.rethinking/./approvals.jsonl']) {
      expect([tool, file_path, typeof evidenceDenial(tool, { file_path, content: 'x' })]).toEqual([tool, file_path, 'string'])
    }
  }
})

test('gravar approvals.jsonl ou mission.json por Bash é recusado', async () => {
  for (const file of [APPROVALS, MISSION]) {
    for (const command of [`echo '{}' > ${file}`, `cat x >> /proj/${file}`, `tee ${file} < /tmp/x`, `cp /tmp/x ${file}`, `mv /tmp/x ${file}`]) {
      expect([command, typeof evidenceDenial('Bash', { command })]).toEqual([command, 'string'])
    }
  }
})

test('ler os dois arquivos passa, e mission.json por Write ou Edit não é deste guarda', async () => {
  const free: [string, Record<string, unknown>][] = [
    ['Bash', { command: `cat ${APPROVALS}` }],
    ['Bash', { command: `cat ${MISSION}` }],
    ['Write', { file_path: MISSION, content: 'x' }],
    ['Edit', { file_path: `/proj/${MISSION}`, old_string: 'a', new_string: 'b' }],
  ]
  for (const [tool, input] of free) {
    expect([tool, evidenceDenial(tool, input)]).toEqual([tool, undefined])
  }
})

test('.. e ././ no caminho não escapam do guarda', async () => {
  const paths = [
    '/proj/.rethinking/x/../approvals.jsonl',
    '/proj/.rethinking/././approvals.jsonl',
    '/proj/.rethinking/plan/a/../../approvals.jsonl',
    'C:\\proj\\.rethinking\\x\\..\\approvals.jsonl',
    '/proj/.rethinking/missions/1/x/../evidence.jsonl',
    '/proj/.rethinking/x/.././missions/1/evidence.jsonl',
  ]
  for (const file_path of paths) {
    expect([file_path, typeof evidenceDenial('Write', { file_path, content: 'x' })]).toEqual([file_path, 'string'])
  }
  const commands = [
    'echo x > .rethinking/x/../approvals.jsonl',
    'echo x > .rethinking/././approvals.jsonl',
    'echo x > .rethinking/approvals.jsonl; ls a/..',
    'cp /tmp/x .rethinking/x/../mission.json',
    'tee "/proj/.rethinking/missions/1/x/../evidence.jsonl"',
  ]
  for (const command of commands) {
    expect([command, typeof evidenceDenial('Bash', { command })]).toEqual([command, 'string'])
  }
})
