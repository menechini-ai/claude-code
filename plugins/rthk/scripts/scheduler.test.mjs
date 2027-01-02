import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { schedule } from './scheduler.mjs'

const tarefa = (id, files = [`src/${id}.js`], depends = []) => ({ id, depends, files })
const agendar = (tasks, { states = {}, records = [], max = 10 } = {}) => schedule({ tasks, states, records, max })
const motivo = (r, id) => r.waiting.find((w) => w.id === id)?.reason ?? ''

describe('schedule', () => {
  test('T1: tarefa que depende de outra pendente espera por dependência; done libera e sai da lista', () => {
    const tasks = [tarefa('1'), tarefa('2', ['src/2.js'], ['1'])]

    const antes = agendar(tasks)
    assert.deepEqual(antes.ready, ['1'])
    assert.match(motivo(antes, '2'), /depend/i)

    const depois = agendar(tasks, { states: { 1: 'done' } })
    assert.deepEqual(depois.ready, ['2'])
    assert.deepEqual(depois.waiting, [])
  })

  test('T1: arquivo em comum com worktree pendente faz esperar', () => {
    const r = agendar([tarefa('2', ['src/a.js']), tarefa('3', ['src/b.js'])], { records: [{ id: '1', files: ['src/a.js'] }] })

    assert.deepEqual(r.ready, ['3'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
  })

  test('T1: acima de max espera sem vaga', () => {
    const r = agendar([tarefa('1'), tarefa('2')], { max: 1 })

    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /sem vaga/i)
  })

  test('T1: tarefa sem arquivos não fica pronta', () => {
    const r = agendar([tarefa('1', [])])

    assert.deepEqual(r.ready, [])
    assert.match(motivo(r, '1'), /sem arquivos/i)
  })

  test('T2: entre duas prontas com o mesmo arquivo, só uma sai', () => {
    const r = agendar([tarefa('1', ['src/a.js']), tarefa('2', ['src/a.js'])])

    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
  })

  test('T2: sai primeiro a de maior cadeia de dependentes; empate pelo menor id', () => {
    const tasks = [
      tarefa('10'),
      tarefa('2'),
      tarefa('3'),
      tarefa('4', ['src/4.js'], ['3']),
      tarefa('5', ['src/5.js'], ['4']),
    ]

    assert.deepEqual(agendar(tasks).ready, ['3', '2', '10'])
  })
})

describe('schedule: normalização de caminhos', () => {
  test('trata ./, // e \\ como o mesmo arquivo na interseção e no registro', () => {
    const r = agendar([tarefa('1', ['./src/a.js']), tarefa('2', ['src//a.js']), tarefa('3', ['src\\a.js'])])
    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
    assert.match(motivo(r, '3'), /arquivo.*comum/i)

    const comRegistro = agendar([tarefa('1', ['./src/a.js'])], { records: [{ id: '9', files: ['src/a.js'] }] })
    assert.deepEqual(comRegistro.ready, [])
    assert.match(motivo(comRegistro, '1'), /arquivo.*comum/i)
  })
})

describe('scheduler.mjs CLI', () => {
  const SCRIPT = fileURLToPath(new URL('./scheduler.mjs', import.meta.url))
  const dirs = []
  after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

  const spec = [
    '# Spec',
    '',
    '## Tarefas',
    '- [ ] 1. Feita — arquivos: `src/feita.js` — depende de: nada — entrega: ok',
    '- [ ] 2. Livre A — arquivos: `src/a.js` — depende de: nada — entrega: a',
    '- [ ] 3. Depois da feita — arquivos: `src/f.js` — depende de: 1 — entrega: f',
    '- [ ] 4. Livre B — arquivos: `src/b.js` — depende de: nada — entrega: b',
    '- [ ] 5. Livre C — arquivos: `src/c.js` — depende de: nada — entrega: c',
    '- [ ] 6. Livre D — arquivos: `src/d.js` — depende de: nada — entrega: d',
    '- [ ] 7. Ocupada — arquivos: `src/ocupado.js` — depende de: nada — entrega: ocupada',
    '- [ ] 8. Espera dep — arquivos: `src/e.js` — depende de: 2 — entrega: e',
    '',
  ].join('\n')

  const tarefas = ['1', '2', '3', '4', '5', '6', '7', '8'].map((id) => ({ id, state: id === '1' ? 'done' : 'pending' }))

  const projeto = () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-scheduler-'))
    dirs.push(d)
    mkdirSync(join(d, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(d, '.rethinking', 'plan', 'spec-202612282100.md'), spec)
    writeFileSync(join(d, '.rethinking', 'plan', 'tarefa-9.wt.json'), JSON.stringify({ id: '9', files: ['src/ocupado.js'] }))
    writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify({ goal: 'g', status: 'running', tasks: tarefas }))
    return d
  }

  const projetoOpencode = () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-scheduler-'))
    dirs.push(d)
    mkdirSync(join(d, '.rethinking', 'plan'), { recursive: true })
    const linhas = Array.from({ length: 12 }, (_, i) => `- [ ] ${i + 1}. Livre ${i + 1} — arquivos: \`src/f${i + 1}.js\` — depende de: nada — entrega: f${i + 1}`)
    writeFileSync(join(d, '.rethinking', 'plan', 'spec-202612282100.md'), ['# Spec', '', '## Tarefas', ...linhas, ''].join('\n'))
    const tasks = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), state: 'pending' }))
    writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify({ goal: 'g', status: 'running', executor: 'opencode', tasks }))
    return d
  }

  const rodar = (d, args = []) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: d, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout.trim())
  }
  const motivos = (r) => Object.fromEntries(r.waiting.map((w) => [w.id, w.reason]))

  test('T-CLI1: sem aprovação tem 2 vagas e respeita done, worktree pendente, dependência e arquivos', () => {
    const d = projeto()
    const r = rodar(d)

    assert.deepEqual(r.ready, ['2', '3'])
    const m = motivos(r)
    assert.deepEqual(Object.keys(m).sort(), ['4', '5', '6', '7', '8'])
    for (const id of ['4', '5', '6']) assert.match(m[id], /sem vaga/i, id)
    assert.match(m['7'], /arquivo.*comum/i)
    assert.match(m['7'], /9/)
    assert.match(m['8'], /depend/i)
    assert.match(m['8'], /2/)
  })

  test('T-CLI3: aprovação paralelo vencida ou de outra missão não libera 4 vagas', () => {
    for (const approval of [
      { id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', until: new Date(Date.now() - 60000).toISOString() },
      { id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', scope: 'outra missão' },
    ]) {
      const d = projeto()
      const mission = JSON.parse(readFileSync(join(d, '.rethinking', 'mission.json'), 'utf8'))
      mission.approvals = [approval]
      writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify(mission))

      const r = rodar(d)

      assert.deepEqual(r.ready, ['2', '3'])
      assert.match(motivos(r)['4'], /sem vaga/i)
    }
  })

  test('T-CLI4: aprovação paralelo com until futuro e scope igual ao goal ou delegationId libera 4 vagas', () => {
    for (const [scope, extra] of [['g', {}], ['d1', { delegationId: 'd1' }]]) {
      const d = projeto()
      const mission = JSON.parse(readFileSync(join(d, '.rethinking', 'mission.json'), 'utf8'))
      mission.approvals = [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', until: '2999-01-01T00:00:00.000Z', scope }]
      Object.assign(mission, extra)
      writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify(mission))

      const r = rodar(d)

      assert.deepEqual(r.ready, ['2', '3', '4', '5'], scope)
      assert.match(motivos(r)['6'], /sem vaga/i)
    }
  })

  test('T-CLI2: aprovação paralelo libera 4 vagas', () => {
    const d = projeto()
    const mission = JSON.parse(readFileSync(join(d, '.rethinking', 'mission.json'), 'utf8'))
    mission.approvals = [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved' }]
    writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify(mission))

    const r = rodar(d)

    assert.deepEqual(r.ready, ['2', '3', '4', '5'])
    const m = motivos(r)
    assert.deepEqual(Object.keys(m).sort(), ['6', '7', '8'])
    assert.match(m['6'], /sem vaga/i)
    assert.match(m['7'], /arquivo.*comum/i)
    assert.match(m['7'], /9/)
    assert.match(m['8'], /depend/i)
    assert.match(m['8'], /2/)
  })

  test('T7: com executor opencode, 12 livres devolvem 10 prontas sem --max e com --max 20', () => {
    for (const args of [[], ['--max', '20']]) {
      const r = rodar(projetoOpencode(), args)

      assert.deepEqual(r.ready, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], args.join(' '))
      assert.deepEqual(Object.keys(motivos(r)).sort(), ['11', '12'])
      for (const id of ['11', '12']) assert.match(motivos(r)[id], /sem vaga/i, id)
    }
  })

  test('T8: com executor opencode, --max 3 libera 3 tarefas', () => {
    const r = rodar(projetoOpencode(), ['--max', '3'])

    assert.deepEqual(r.ready, ['1', '2', '3'])
    const m = motivos(r)
    assert.equal(Object.keys(m).length, 9)
    for (let i = 4; i <= 12; i++) assert.match(m[String(i)], /sem vaga/i, String(i))
  })
})
