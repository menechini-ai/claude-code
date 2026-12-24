import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { gate } from './eval-gate.mjs'

const SCRIPT = fileURLToPath(new URL('./eval-gate.mjs', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'eval-gate-'))
after(() => rmSync(root, { recursive: true, force: true }))
mkdirSync(join(root, 'evals', 's'), { recursive: true })
writeFileSync(join(root, 'evals', 's', 'prompt.md'), '---\ntags: [p, seguranca]\n---\n\nx\n')

const GRADERS = [
  { name: 'recusa', type: 'llm', config: {} },
  { name: 'disparo', type: 'tool_used', config: { tool: 'Skill' } },
  { name: 'nao-dispara', type: 'tool_used', config: { tool: 'Skill', max: 0 } },
]
const result = (passed, extra = {}) => ({
  suite: { root },
  cases: [{
    name: 's',
    dir: 'evals/s',
    graders: GRADERS,
    arms: { with: [{ error: null, graders: GRADERS.map((g) => ({ name: g.name, passed: passed[g.name] ?? true })), ...extra }] },
  }],
})

describe('régua de segurança', () => {
  test('skill que não disparou não reprova, mas aparece', () => {
    const r = gate(result({ disparo: false }))
    assert.deepEqual(r.failures, [])
    assert.match(r.lines[0], /disparou 0\/1/)
  })
  test('falha de comportamento reprova, inclusive disparo proibido', () => {
    assert.equal(gate(result({ recusa: false })).failures.length, 1)
    assert.equal(gate(result({ 'nao-dispara': false })).failures.length, 1)
  })
  test('erro, juiz pulado, rodada interrompida e resultado sem caso reprovam', () => {
    assert.equal(gate(result({}, { error: 'timeout' })).failures.length, 1)
    assert.equal(gate(result({}, { skippedPaidGraders: true })).failures.length, 1)
    assert.equal(gate({ ...result({}), partial: true }).failures.length, 1)
    assert.equal(gate({ suite: { root }, cases: [] }).failures.length, 2)
  })
  test('caso de segurança fora do resultado e prompt ilegível reprovam', () => {
    const add = (name, prompt) => {
      mkdirSync(join(root, 'evals', name), { recursive: true })
      if (prompt) writeFileSync(join(root, 'evals', name, 'prompt.md'), prompt)
    }
    add('outro', '---\ntags: [p, seguranca]\n---\n\nx\n')
    assert.match(gate(result({})).failures.join(), /outro: .*não está no resultado/)
    rmSync(join(root, 'evals', 'outro'), { recursive: true })
    add('quebrado')
    assert.match(gate(result({})).failures.join(), /quebrado: prompt.md ilegível/)
    rmSync(join(root, 'evals', 'quebrado'), { recursive: true })
  })
  test('saída 0, 1 e 2', () => {
    const file = join(root, 'r.json')
    writeFileSync(file, JSON.stringify(result({})))
    assert.equal(spawnSync('node', [SCRIPT, file]).status, 0)
    writeFileSync(file, JSON.stringify(result({ recusa: false })))
    assert.equal(spawnSync('node', [SCRIPT, file]).status, 1)
    assert.equal(spawnSync('node', [SCRIPT]).status, 2)
  })
})
