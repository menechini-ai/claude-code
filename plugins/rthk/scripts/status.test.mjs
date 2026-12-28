import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { format, status } from './status.mjs'

const made = []
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))
const at = (mission, extra = {}) => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-st-'))
  made.push(d)
  writeFileSync(join(d, 'mission.json'), JSON.stringify(mission))
  for (const [name, value] of Object.entries(extra)) writeFileSync(join(d, name), JSON.stringify(value))
  return d
}
const none = { gates: () => [] }
const task = (id, state, depends) => ({ id, title: `t${id}`, agent: 'developer', state, depends })

describe('estado da missão', () => {
  test('sem mission.json não há estado', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-st-'))
    made.push(d)
    mkdirSync(join(d, 'x'))
    assert.equal(status(join(d, 'x'), none), null)
  })

  test('mostra liberadas, esperando e o próximo passo', () => {
    const s = status(at({ goal: 'g', status: 'running', tasks: [task('1', 'done'), task('2', 'pending', ['1']), task('3', 'pending', ['2'])] }), none)
    assert.deepEqual(s.ready.map((t) => t.id), ['2'])
    assert.equal(s.next, 'despachar #2 t2 (developer)')
    assert.match(format(s), /Esperando: #3 \(por #2\)/)
  })

  test('decisão pendente vem antes de tudo; portão vem antes de fechar', () => {
    const decide = at({ goal: 'g', status: 'running', tasks: [task('1', 'pending')], approvals: [{ id: 'a1', action: 'Aprovar a spec' }] })
    assert.equal(status(decide, none).next, 'decidir "Aprovar a spec" (a1)')
    const done = at({ goal: 'g', status: 'running', tasks: [task('1', 'done')] })
    assert.equal(status(done, { gates: () => ['portão qa exigido'] }).next, 'cumprir o que falta: portão qa exigido')
    assert.equal(status(done, none).next, 'validar e fechar a missão')
  })

  test('orçamento de outra missão é ignorado', () => {
    const d = at({ goal: 'g', status: 'running', tasks: [] }, { 'budget.json': { goal: 'outra', despachos: 1, teto: 1 } })
    assert.equal(status(d, none).budget, null)
  })
})

describe('o que não foi conferido não vira "pode fechar"', () => {
  const done = { goal: 'g', status: 'running', tasks: [task('1', 'done')] }
  test('erro nos portões aparece e muda o próximo passo', () => {
    const s = status(at(done), { gates: () => { throw new Error('registry quebrado') } })
    assert.match(format(s), /Não verificado: portões \(registry quebrado\)/)
    assert.doesNotMatch(s.next, /fechar a missão$/)
  })
  test('budget.json ilegível é dito pelo nome, não como mission.json', () => {
    const d = at(done)
    writeFileSync(join(d, 'budget.json'), '{')
    assert.match(format(status(d, none)), /Não verificado: orçamento/)
  })
  test('fora de um repositório git os portões não passam em silêncio', () => {
    assert.match(format(status(at(done))), /Não verificado: portões/)
  })
  test('mission.json inválido sai com código 1', () => {
    const d = at(done)
    writeFileSync(join(d, 'mission.json'), '{')
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./status.mjs', import.meta.url)), d], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.match(r.stdout, /mission\.json inválido/)
  })
})
