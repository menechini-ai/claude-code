import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { branchOfSpec, lessonsDigest, lessonsFromMission, parseFindings, readLessons, recordLessons, searchLessons } from './lessons.mjs'

const SCRIPT = fileURLToPath(new URL('./checklist.mjs', import.meta.url))
const dirs = []
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-lessons-'))
  dirs.push(d)
  mkdirSync(join(d, '.rethinking', 'plan'), { recursive: true })
  return d
}
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const REVIEW = `# Revisão: x

- Veredito: PASS

## Achados
[IMPORTANTE|alta] guard.mjs:12 — falta teste. Correção: cobrir eval.
[INFO|baixa] README.md:3 — revisar texto.
nenhum

## Não verificado
- nenhum
`

const mission = (over = {}) => ({
  goal: 'missão de teste',
  status: 'done',
  rulings: ['Usei X em vez de Y — evita dependência — custo se errado: baixo'],
  pendencias: [{ acao: 'abrir PR', comando: 'gh pr create --base develop' }],
  notas: [70, 100],
  result: 'ficou pronto',
  ...over,
})

describe('parseFindings e lessonsFromMission', () => {
  test('lê só achados com gravidade e ignora "nenhum"', () => {
    assert.deepEqual(parseFindings(REVIEW), [
      '[IMPORTANTE|alta] guard.mjs:12 — falta teste. Correção: cobrir eval.',
      '[INFO|baixa] README.md:3 — revisar texto.',
    ])
    assert.deepEqual(parseFindings('# x\n\n## Achados\nnenhum\n'), [])
  })
  test('extrai decisão, pendência, achado e nota com missão e branch', () => {
    const list = lessonsFromMission(mission(), { review: REVIEW, branch: 'feature/x', at: '2026-01-01T00:00:00.000Z' })
    assert.deepEqual(list.map((l) => l.tipo), ['decisao', 'pendencia', 'achado', 'achado', 'resultado'])
    assert.equal(list[0].at, '2026-01-01T00:00:00.000Z')
    assert.equal(list[0].branch, 'feature/x')
    assert.equal(list[0].missao, 'missão de teste')
    assert.match(list[1].texto, /abrir PR.*gh pr create/)
    assert.match(list[4].texto, /70 → 100.*ficou pronto/)
  })
  test('missão sem campos opcionais não gera lição vazia', () => {
    assert.deepEqual(lessonsFromMission({ goal: 'g', status: 'done' }), [])
  })
  test('branchOfSpec lê o campo Branch da spec mais nova', () => {
    const d = dir()
    writeFileSync(join(d, '.rethinking', 'plan', 'spec-202601010900.md'), '- Branch: feature/a\n')
    writeFileSync(join(d, '.rethinking', 'plan', 'spec-202601011000.md'), '- Branch: feature/b\n')
    assert.equal(branchOfSpec(join(d, '.rethinking')), 'feature/b')
  })
})

describe('recordLessons e leitura do ledger', () => {
  test('grava, deduplica e ignora missão não fechada', () => {
    const d = dir()
    const rthk = join(d, '.rethinking')
    writeFileSync(join(rthk, 'plan', 'spec-202601010900.md'), '# Spec\n\n- Branch: feature/x\n')
    writeFileSync(join(rthk, 'plan', 'review-202601010900.md'), REVIEW)
    assert.deepEqual(recordLessons(rthk, mission({ status: 'running' })), { added: 0, total: 0 })
    const first = recordLessons(rthk, mission(), { at: '2026-01-01T00:00:00.000Z' })
    assert.equal(first.added, 5)
    assert.equal(first.total, 5)
    const again = recordLessons(rthk, mission(), { at: '2026-01-01T00:00:00.000Z' })
    assert.deepEqual(again, { added: 0, total: 5 })
    const stored = readLessons(rthk)
    assert.equal(stored.length, 5)
    assert.equal(stored[0].branch, 'feature/x')
    assert.equal(readFileSync(join(rthk, 'licoes.jsonl'), 'utf8').trim().split('\n').length, 5)
  })
  test('linha quebrada no ledger é ignorada e o resto continua legível', () => {
    const d = dir()
    const rthk = join(d, '.rethinking')
    writeFileSync(join(rthk, 'licoes.jsonl'), '{"tipo":"decisao","texto":"ok"}\n{quebrado\n{"tipo":"achado","texto":"outro"}\n')
    assert.deepEqual(readLessons(rthk).map((l) => l.texto), ['ok', 'outro'])
  })
  test('busca por termos e digest das mais recentes', () => {
    const all = [
      { tipo: 'decisao', texto: 'usar parser existente' },
      { tipo: 'achado', texto: 'faltou teste de eval' },
      { tipo: 'resultado', texto: 'nota 100' },
      { tipo: 'pendencia', texto: 'abrir PR' },
    ]
    assert.equal(searchLessons(all, 'parser').length, 1)
    assert.equal(searchLessons(all, 'teste eval').length, 1)
    assert.equal(searchLessons(all, 'nada').length, 0)
    assert.equal(searchLessons(all, '  ').length, 4)
    assert.match(lessonsDigest(all, 2), /^\[pendencia\] abrir PR \| \[resultado\] nota 100$/)
  })
})

describe('checklist.mjs --licoes', () => {
  test('lista, filtra e sai 1 quando não há nada', () => {
    const d = dir()
    const rthk = join(d, '.rethinking')
    writeFileSync(
      join(rthk, 'licoes.jsonl'),
      `${JSON.stringify({ tipo: 'decisao', texto: 'usar parser existente', missao: 'm1' })}\n${JSON.stringify({ tipo: 'achado', texto: 'faltou teste' })}\n`,
    )
    const all = spawnSync('node', [SCRIPT, '--licoes'], { cwd: d, encoding: 'utf8' })
    assert.equal(all.status, 0)
    assert.match(all.stdout, /\[decisao\] usar parser existente \(missão: m1\)/)
    const id = /candidata ([0-9a-f]{8})/.exec(all.stdout)[1]
    const vago = spawnSync('node', [SCRIPT, '--validar', id, '--evidencia', 'funcionou'], { cwd: d, encoding: 'utf8' })
    assert.equal(vago.status, 2)
    const ok = spawnSync('node', [SCRIPT, '--validar', id, '--evidencia', 'parser.mjs:10'], { cwd: d, encoding: 'utf8' })
    assert.equal(ok.status, 0)
    assert.match(spawnSync('node', [SCRIPT, '--licoes', 'parser'], { cwd: d, encoding: 'utf8' }).stdout, /validada: parser\.mjs:10/)
    const filt = spawnSync('node', [SCRIPT, '--licoes', 'teste'], { cwd: d, encoding: 'utf8' })
    assert.equal(filt.status, 0)
    assert.match(filt.stdout, /faltou teste/)
    assert.doesNotMatch(filt.stdout, /parser existente/)
    const json = spawnSync('node', [SCRIPT, '--licoes', '--json'], { cwd: d, encoding: 'utf8' })
    assert.equal(JSON.parse(json.stdout).length, 2)
    const none = spawnSync('node', [SCRIPT, '--licoes', 'inexistente'], { cwd: d, encoding: 'utf8' })
    assert.equal(none.status, 1)
    const empty = spawnSync('node', [SCRIPT, '--licoes'], { cwd: dir(), encoding: 'utf8' })
    assert.equal(empty.status, 1)
    assert.match(empty.stdout, /nenhuma lição registrada/)
  })
})
