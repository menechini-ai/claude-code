import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { sha256Text, snapshot } from './evidence.mjs'
import { parseProofs, proofProblems, proofRows } from './proof.mjs'

const SCRIPT = fileURLToPath(new URL('./proof.mjs', import.meta.url))
const PROJECT = fileURLToPath(new URL('./project.mjs', import.meta.url))
const GOAL = 'missão com prova'
const STAMP = '20260101090000'
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const specDe = ({ cas, provas }) => [
  '# Spec: x',
  '',
  '- Status: confirmada pelo usuário',
  '',
  '## Critérios de aceitação',
  ...cas.map((id) => `- ${id} (C1): algo`),
  '',
  '## Provas',
  ...provas,
  '',
].join('\n')

const git = (root, ...args) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

const repo = ({ cas = ['CA1'], provas = ['- CA1 [unidade]: `node --test a.test.mjs`'], currentGoal = GOAL } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-proof-'))
  dirs.push(root)
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  mkdirSync(join(root, '.rethinking', 'missions', STAMP), { recursive: true })
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'app.js'), 'um\n')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base')
  const dir = join(root, '.rethinking')
  writeFileSync(join(dir, 'mission.json'), JSON.stringify({ goal: GOAL, status: 'running', tasks: [] }))
  writeFileSync(join(dir, 'missions', 'current.json'), JSON.stringify({ id: STAMP, goal: currentGoal, status: 'running', tasks: {}, decided: [] }))
  writeFileSync(join(dir, 'plan', `spec-${STAMP}.md`), specDe({ cas, provas }))
  const r = spawnSync(process.execPath, [PROJECT, 'init', '--nome', 'x'], { cwd: root, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return { root, dir }
}

const cli = (ctx, args, input) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ctx.root, input, encoding: 'utf8' })
const registrar = (ctx, payload) => cli(ctx, ['registrar'], JSON.stringify(payload))
const status = (ctx) => cli(ctx, ['status'])
const conferir = (ctx, mission) => cli(ctx, ['conferir'], JSON.stringify(mission))
const evidenceFile = (ctx) => join(ctx.dir, 'missions', STAMP, 'evidence.jsonl')

const evidencia = (ctx) => {
  if (!existsSync(evidenceFile(ctx))) return []
  return readFileSync(evidenceFile(ctx), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l) => {
      try {
        return [JSON.parse(l)]
      } catch {
        return []
      }
    })
}

const porCa = (resultado) => {
  const lista = Array.isArray(resultado) ? resultado : Object.entries(resultado).map(([id, valor]) => ({ id, ...valor }))
  return Object.fromEntries(lista.map((p) => [p.id ?? p.ca ?? p.criterio, p]))
}

const linhaDe = (saida, id) => saida.split('\n').find((l) => new RegExp(`\\b${id}\\b`).test(l)) ?? ''

const mission = (approvals = []) => ({ goal: GOAL, status: 'done', tasks: [], approvals })

describe('proof.mjs: provas declaradas e comando', () => {
  test('CA1: parseProofs lê tipo e comandos entre crases, revisão e motivo de não verificado', () => {
    const texto = specDe({
      cas: ['CA1', 'CA2', 'CA3', 'CA4'],
      provas: [
        '- CA1 [unidade]: `node --test x.test.mjs` e `npm test`',
        '- CA2 [revisao]: revisão',
        '- CA3 [navegador]: não verificado: sem navegador',
        '- CA4 [integracao]: `npm run integracao`',
      ],
    })

    const p = porCa(parseProofs(texto))

    assert.equal(p.CA1.tipo, 'unidade')
    assert.deepEqual(p.CA1.comandos, ['node --test x.test.mjs', 'npm test'])
    assert.equal(p.CA2.tipo, 'revisao')
    assert.equal((p.CA2.comandos ?? []).length, 0)
    assert.equal(p.CA3.tipo, 'navegador')
    assert.equal(p.CA3.naoVerificado ?? p.CA3.motivoNaoVerificado ?? p.CA3.motivo, 'sem navegador')
    assert.equal(p.CA4.tipo, 'integracao')
    assert.deepEqual(p.CA4.comandos, ['npm run integracao'])
  })

  test('CA2: comando igual ao declarado grava uma linha por CA com resultado, snapshot, quando e origem', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test a.test.mjs`'],
    })
    const snap = snapshot(ctx.dir).tree

    const r = registrar(ctx, { kind: 'command', command: '  node   --test   a.test.mjs ', ok: true, origin: 'lead' })

    assert.equal(r.status, 0, r.stderr)
    const linhas = evidencia(ctx)
    assert.equal(linhas.length, 2, 'uma linha por CA')
    assert.deepEqual(linhas.map((l) => l.criterio).sort(), ['CA1', 'CA2'])
    for (const l of linhas) {
      assert.equal(l.tipo, 'unidade')
      assert.equal(String(l.comando).replace(/\s+/g, ' ').trim(), 'node --test a.test.mjs')
      assert.equal(l.resultado, 'ok')
      assert.equal(l.snapshot, snap)
      assert.equal(l.origem, 'lead')
      assert.equal(typeof l.quando, 'string')
      assert.ok(!Number.isNaN(Date.parse(l.quando)))
      assert.ok(typeof l.chave === 'string' && l.chave.length > 0)
    }

    const antes = readFileSync(evidenceFile(ctx), 'utf8')
    registrar(ctx, { kind: 'command', command: 'node --test outra.test.mjs', ok: true, origin: 'lead' })
    assert.equal(readFileSync(evidenceFile(ctx), 'utf8'), antes, 'comando diferente não grava nada')
    registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs && echo ok', ok: true, origin: 'lead' })
    assert.equal(readFileSync(evidenceFile(ctx), 'utf8'), antes, 'argumento ou pipe extra não casa')

    const falha = registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: false, origin: 'lead' })
    assert.equal(falha.status, 0, falha.stderr)
    const novas = evidencia(ctx).slice(2)
    assert.equal(novas.length, 2)
    assert.ok(novas.every((l) => l.resultado === 'falhou'), 'resultado falhou é gravado')
  })

  test('CA4: status mostra cada CA como provado, falhou, vencida, sem evidência, não verificado ou sem prova declarada', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2', 'CA3', 'CA4', 'CA5', 'CA6'],
      provas: [
        '- CA1 [unidade]: `node --test a.test.mjs`',
        '- CA2 [unidade]: `node --test b.test.mjs`',
        '- CA3 [unidade]: `node --test c.test.mjs`',
        '- CA4 [unidade]: `node --test d.test.mjs`',
        '- CA5 [navegador]: não verificado: sem navegador',
      ],
    })

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test c.test.mjs', ok: true, origin: 'lead' }).status, 0)
    writeFileSync(join(ctx.root, 'app.js'), 'dois\n')
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: false, origin: 'lead' }).status, 0)

    const r = status(ctx)

    assert.equal(r.status, 1, 'falta prova')
    assert.match(linhaDe(r.stdout, 'CA1'), /provado/)
    assert.match(linhaDe(r.stdout, 'CA2'), /falhou/)
    assert.match(linhaDe(r.stdout, 'CA3'), /vencida/)
    assert.match(linhaDe(r.stdout, 'CA4'), /sem evidência/)
    assert.match(linhaDe(r.stdout, 'CA5'), /não verificado/)
    assert.match(linhaDe(r.stdout, 'CA6'), /sem prova declarada/)
    assert.match(r.stdout, /node --test d\.test\.mjs/, 'mostra o comando pendente')
  })

  test('CA4: status sai 0 quando todo CA declarado está provado', () => {
    const ctx = repo({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)

    const r = status(ctx)

    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(linhaDe(r.stdout, 'CA1'), /provado/)
  })

  test('CA5: linha cortada em evidence.jsonl é ignorada e as outras seguem valendo', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test a.test.mjs`'],
    })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const linhas = readFileSync(evidenceFile(ctx), 'utf8').trimEnd().split('\n')
    const porCriterio = Object.fromEntries(linhas.map((l) => [JSON.parse(l).criterio, l]))
    writeFileSync(evidenceFile(ctx), `${porCriterio.CA1}\n{"criterio":"CA2","tipo":\n${porCriterio.CA2}\n`)

    const r = status(ctx)

    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(linhaDe(r.stdout, 'CA1'), /provado/)
    assert.match(linhaDe(r.stdout, 'CA2'), /provado/)
  })

  test('CA5: evidência terminando em JSON cortado sem quebra de linha ainda aceita novo registro', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test b.test.mjs`'],
    })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const linhaCa1 = readFileSync(evidenceFile(ctx), 'utf8').trimEnd()
    writeFileSync(evidenceFile(ctx), `${linhaCa1}\n{"criterio":"CA2","tipo":`)

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: true, origin: 'lead' }).status, 0)

    const r = status(ctx)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(linhaDe(r.stdout, 'CA1'), /provado/)
    assert.match(linhaDe(r.stdout, 'CA2'), /provado/)
  })

  test('CA6: com a missão atual de outro goal, proof.mjs não lê nem grava evidência', () => {
    const ctx = repo({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const antes = readFileSync(evidenceFile(ctx), 'utf8')
    writeFileSync(
      join(ctx.dir, 'missions', 'current.json'),
      JSON.stringify({ id: STAMP, goal: 'outro objetivo', status: 'running', tasks: {}, decided: [] }),
    )

    registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' })

    assert.equal(readFileSync(evidenceFile(ctx), 'utf8'), antes, 'não grava evidência de outra missão')
    const r = status(ctx)
    assert.notEqual(r.status, 0)
    assert.doesNotMatch(linhaDe(r.stdout, 'CA1'), /provado/, 'não lê evidência de outra missão')
    assert.match(linhaDe(r.stdout, 'CA1'), /sem evidência/)
  })
})

describe('proof.mjs: revisão, dispensa e segurança', () => {
  test('CA3: resposta do reviewer grava ok em sim e falhou em não ou não verificado', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2', 'CA3', 'CA4'],
      provas: [
        '- CA1 [revisao]: revisão',
        '- CA2 [revisao]: revisão',
        '- CA3 [revisao]: revisão',
        '- CA4 [unidade]: `node --test x.test.mjs`',
      ],
    })
    const answer = [
      '# Revisão: x',
      '',
      '- Veredito: FAIL-IMPL',
      '',
      '## Critérios de aceitação',
      '| CA | Atendido | Evidência |',
      '| --- | --- | --- |',
      '| CA1 | sim | a.test.mjs:3 |',
      '| CA2 | não | b.test.mjs:4 |',
      '| CA3 | não verificado | sem tempo |',
      '| CA4 | sim | c.test.mjs:5 |',
      '',
    ].join('\n')

    const r = registrar(ctx, { kind: 'review', answer })

    assert.equal(r.status, 0, r.stderr)
    const linhas = evidencia(ctx)
    const porCriterio = Object.fromEntries(linhas.map((l) => [l.criterio, l]))
    assert.deepEqual(Object.keys(porCriterio).sort(), ['CA1', 'CA2', 'CA3'], 'só os CA de revisão')
    assert.equal(porCriterio.CA1.resultado, 'ok')
    assert.equal(porCriterio.CA2.resultado, 'falhou')
    assert.equal(porCriterio.CA3.resultado, 'falhou')
    for (const l of linhas) {
      assert.equal(l.tipo, 'revisao')
      assert.equal(l.snapshot, snapshot(ctx.dir).tree)
      assert.equal(typeof l.quando, 'string')
      assert.ok(!Number.isNaN(Date.parse(l.quando)))
      assert.ok(l.chave)
    }
  })

  test('CA11: só a aprovação dispensa-evidencia-CA<n>, válida, libera aquele CA', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test b.test.mjs`'],
    })
    const dispensar = (over = {}) => ({
      id: 'dispensa-evidencia-CA1',
      action: 'Dispensar a evidência do CA1',
      decision: 'approved',
      ...over,
    })
    const problemas = (approvals) => proofProblems(ctx.dir, mission(approvals)).join(' | ')

    const sem = problemas([])
    assert.match(sem, /CA1/)
    assert.match(sem, /CA2/)

    const com = problemas([dispensar()])
    assert.doesNotMatch(com, /CA1/, 'a dispensa libera o CA1')
    assert.match(com, /CA2/, 'os outros CAs seguem cobrados')

    for (const [caso, approvals] of [
      ['vencida', [dispensar({ until: '2000-01-01T00:00:00.000Z' })]],
      ['outro CA', [dispensar({ id: 'dispensa-evidencia-CA2' })]],
      ['sem decisão', [dispensar({ decision: undefined })]],
      ['recusada', [dispensar({ decision: 'rejected' })]],
      ['id parecido', [dispensar({ id: 'dispensa-CA1' })]],
    ]) {
      assert.match(problemas(approvals), /CA1/, caso)
    }
  })

  test('CA11/CA14: dispensa com until futuro e scope igual ao goal ou delegationId libera o CA', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test b.test.mjs`'],
    })
    const dispensar = (over = {}) => ({
      id: 'dispensa-evidencia-CA1',
      action: 'Dispensar a evidência do CA1',
      decision: 'approved',
      until: '2999-01-01T00:00:00.000Z',
      ...over,
    })
    const problemas = (approvals, extra = {}) => proofProblems(ctx.dir, { ...mission(approvals), ...extra }).join(' | ')

    const porGoal = problemas([dispensar({ scope: GOAL })])
    assert.doesNotMatch(porGoal, /CA1/)
    assert.match(porGoal, /CA2/)

    const porDelegacao = problemas([dispensar({ scope: 'd1' })], { delegationId: 'd1' })
    assert.doesNotMatch(porDelegacao, /CA1/)
    assert.match(porDelegacao, /CA2/)

    assert.match(problemas([dispensar({ scope: 'outra-missao' })]), /CA1/)
  })

  test('CA11: conferir lista só os CA não provados e não dispensados, e sai 0 com a dispensa válida', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test b.test.mjs`'],
    })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const dispensar = (over = {}) => ({
      id: 'dispensa-evidencia-CA1',
      action: 'Dispensar a evidência do CA1',
      decision: 'approved',
      ...over,
    })

    const sem = conferir(ctx, mission())
    assert.equal(sem.status, 1)
    assert.match(sem.stdout, /\bCA1\b/)
    assert.doesNotMatch(sem.stdout, /\bCA2\b/)

    const com = conferir(ctx, mission([dispensar()]))
    assert.equal(com.status, 0, com.stdout + com.stderr)

    const vencida = conferir(ctx, mission([dispensar({ until: '2000-01-01T00:00:00.000Z' })]))
    assert.equal(vencida.status, 1)
    assert.match(vencida.stdout, /\bCA1\b/)
  })

  test('CA6: com CA dispensado, conferir passa mas não marca a spec como fechada', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs`', '- CA2 [unidade]: `node --test b.test.mjs`'],
    })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const dispensa = {
      id: 'dispensa-evidencia-CA1',
      action: 'Dispensar a evidência do CA1',
      decision: 'approved',
    }

    const r = conferir(ctx, mission([dispensa]))

    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(
      evidencia(ctx).some((l) => l.tipo === 'spec-fechada'),
      false,
      'CA dispensado não prova a spec inteira',
    )
  })

  test('CA17: achado grave do security cria risco open no projeto e repetir o mesmo texto não duplica', () => {
    const ctx = repo()
    const answer = [
      '[CRITICO|alta] app.js:1 — segredo vazado. Correção: remover do repositório.',
      '[IMPORTANTE|media] app.js:2 — entrada sem validação. Correção: validar.',
      '[INFO|alta] app.js:3 — estilo. Correção: nada.',
      '[CRITICO|baixa] app.js:4 — suspeita. Correção: confirmar.',
    ].join('\n')
    const projeto = () => {
      const { id } = JSON.parse(readFileSync(join(ctx.dir, 'projects', 'current.json'), 'utf8'))
      return JSON.parse(readFileSync(join(ctx.dir, 'projects', id, 'project.json'), 'utf8'))
    }

    const r = registrar(ctx, { kind: 'security', answer })

    assert.equal(r.status, 0, r.stderr)
    let riscos = projeto().risks
    assert.equal(riscos.length, 2, 'só confiança alta ou media vira risco')
    assert.ok(riscos.every((risco) => risco.state === 'open'))
    assert.equal(riscos.find((risco) => risco.text.includes('segredo vazado'))?.level, 'critico')
    assert.equal(riscos.find((risco) => risco.text.includes('entrada sem validação'))?.level, 'alto')

    const repetido = registrar(ctx, { kind: 'security', answer })
    assert.equal(repetido.status, 0, repetido.stderr)
    riscos = projeto().risks
    assert.equal(riscos.length, 2, 'o mesmo texto não cria outro risco')
  })

  test('CA17: achado em item de lista ou em negrito não é ignorado', () => {
    const ctx = repo()
    const answer = [
      '- [CRITICO|alta] app.js:10 — achado em lista. Correção: corrigir.',
      '- **[IMPORTANTE|media]** app.js:11 — achado em lista e negrito. Correção: corrigir.',
      '**[CRITICO|alta]** app.js:12 — achado em negrito. Correção: corrigir.',
    ].join('\n')
    const projeto = () => {
      const { id } = JSON.parse(readFileSync(join(ctx.dir, 'projects', 'current.json'), 'utf8'))
      return JSON.parse(readFileSync(join(ctx.dir, 'projects', id, 'project.json'), 'utf8'))
    }

    const r = registrar(ctx, { kind: 'security', answer })

    assert.equal(r.status, 0, r.stderr)
    const riscos = projeto().risks
    assert.equal(riscos.length, 3, 'os três formatos viram risco')
    assert.ok(riscos.some((risco) => risco.level === 'critico' && risco.text.includes('achado em lista')))
    assert.ok(riscos.some((risco) => risco.level === 'alto' && risco.text.includes('achado em lista e negrito')))
    assert.ok(riscos.some((risco) => risco.level === 'critico' && risco.text.includes('achado em negrito')))
  })
})

describe('proof.mjs: correções da revisão', () => {
  test('CA4: CA com vários comandos só é provado quando cada comando tem último registro ok no snapshot atual', () => {
    const ctx = repo({
      cas: ['CA1'],
      provas: ['- CA1 [unidade]: `node --test a.test.mjs` e `node --test b.test.mjs`'],
    })

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const parcial = status(ctx)
    assert.equal(parcial.status, 1)
    assert.match(linhaDe(parcial.stdout, 'CA1'), /sem evidência/, 'falta o segundo comando')
    assert.match(parcial.stdout, /node --test b\.test\.mjs/, 'comando pendente continua listado')

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const todos = status(ctx)
    assert.equal(todos.status, 0, todos.stdout + todos.stderr)
    assert.match(linhaDe(todos.stdout, 'CA1'), /provado/)

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: false, origin: 'lead' }).status, 0)
    const falhou = status(ctx)
    assert.equal(falhou.status, 1)
    assert.match(linhaDe(falhou.stdout, 'CA1'), /falhou/)
    assert.match(falhou.stdout, /node --test b\.test\.mjs/, 'comando que falhou continua listado')

    writeFileSync(join(ctx.root, 'app.js'), 'dois\n')
    const vencida = status(ctx)
    assert.equal(vencida.status, 1)
    assert.match(linhaDe(vencida.stdout, 'CA1'), /vencida/)
  })

  test('chave inclui a linha do CA nos critérios e a linha de ## Provas', () => {
    const base = specDe({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    const chave = (texto) => parseProofs(texto)[0].chave

    assert.equal(chave(base), chave(specDe({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })))
    assert.notEqual(chave(base), chave(base.replace('- CA1 (C1): algo', '- CA1 (C1): outro')))
    assert.notEqual(
      chave(base),
      chave(specDe({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test b.test.mjs`'] })),
    )

    const ctx = repo({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const specFile = join(ctx.dir, 'plan', `spec-${STAMP}.md`)
    writeFileSync(specFile, readFileSync(specFile, 'utf8').replace('- CA1 (C1): algo', '- CA1 (C1): outro'))
    const r = status(ctx)
    assert.equal(r.status, 1)
    assert.match(linhaDe(r.stdout, 'CA1'), /sem evidência/, 'prova de critério reescrito não vale')
  })

  test('sem snapshot não grava evidência e nunca considera provado', () => {
    const ctx = repo({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    const spec = readFileSync(join(ctx.dir, 'plan', `spec-${STAMP}.md`), 'utf8')
    const { chave } = parseProofs(spec)[0]
    mkdirSync(join(ctx.dir, 'missions', STAMP), { recursive: true })
    writeFileSync(
      evidenceFile(ctx),
      `${JSON.stringify({
        criterio: 'CA1',
        tipo: 'unidade',
        comando: 'node --test a.test.mjs',
        resultado: 'ok',
        snapshot: '',
        quando: new Date().toISOString(),
        origem: 'lead',
        chave,
      })}\n`,
    )
    renameSync(join(ctx.root, '.git'), join(ctx.root, '.git-off'))

    const r = status(ctx)
    assert.equal(r.status, 1)
    assert.doesNotMatch(linhaDe(r.stdout, 'CA1'), /provado/, 'snapshot vazio não prova')

    const antes = readFileSync(evidenceFile(ctx), 'utf8')
    const reg = registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' })
    assert.equal(reg.status, 0, reg.stderr)
    assert.equal(readFileSync(evidenceFile(ctx), 'utf8'), antes, 'não grava sem snapshot')
  })

  test('snapshot imprime o hash e registrar respeita o campo antes', () => {
    const ctx = repo({ cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] })
    const atual = snapshot(ctx.dir).tree

    const s = cli(ctx, ['snapshot'])
    assert.equal(s.status, 0, s.stderr)
    assert.equal(s.stdout.trim(), atual)

    const payload = { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }
    assert.equal(registrar(ctx, { ...payload, antes: '' }).status, 0)
    assert.equal(existsSync(evidenceFile(ctx)), false, 'antes vazio não grava')
    assert.equal(registrar(ctx, { ...payload, antes: 'outro' }).status, 0)
    assert.equal(existsSync(evidenceFile(ctx)), false, 'antes diferente não grava')
    assert.equal(registrar(ctx, { ...payload, antes: atual }).status, 0)
    assert.ok(existsSync(evidenceFile(ctx)), 'antes igual grava')

    renameSync(join(ctx.root, '.git'), join(ctx.root, '.git-off'))
    const falha = cli(ctx, ['snapshot'])
    assert.notEqual(falha.status, 0)
    assert.equal(falha.stdout.trim(), '')
  })

  test('goal é comparado com espaços normalizados dos dois lados', () => {
    const ctx = repo({ currentGoal: 'missão com prova' })
    writeFileSync(join(ctx.dir, 'mission.json'), JSON.stringify({ goal: 'missão   com prova', status: 'running', tasks: [] }))

    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    const r = status(ctx)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(linhaDe(r.stdout, 'CA1'), /provado/)
    assert.deepEqual(proofProblems(ctx.dir, { goal: '  missão   com prova  ' }), [])
  })
})

describe('proof.mjs: spec fechada por outra missão', () => {
  const SPEC = { cas: ['CA1'], provas: ['- CA1 [unidade]: `node --test a.test.mjs`'] }

  test('PR5: missão B sem spec nova não é cobrada depois que A fecha; spec editada volta a cobrar', () => {
    const ctx = repo(SPEC)
    const specFile = join(ctx.dir, 'plan', `spec-${STAMP}.md`)
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)

    const fechada = conferir(ctx, mission())
    assert.equal(fechada.status, 0, fechada.stdout + fechada.stderr)
    const linha = evidencia(ctx).find((l) => l.tipo === 'spec-fechada')
    assert.ok(linha, 'conferir com saída 0 grava a linha spec-fechada')
    assert.equal(linha.nome, `spec-${STAMP}.md`)
    assert.equal(linha.hash, sha256Text(readFileSync(specFile, 'utf8')))

    assert.equal(conferir(ctx, mission()).status, 0)
    assert.equal(evidencia(ctx).filter((l) => l.tipo === 'spec-fechada').length, 1, 'não repete a linha')

    const B = '20260102090000'
    mkdirSync(join(ctx.dir, 'missions', B), { recursive: true })
    writeFileSync(
      join(ctx.dir, 'missions', 'current.json'),
      JSON.stringify({ id: B, goal: GOAL, status: 'running', tasks: {}, decided: [] }),
    )

    const b = conferir(ctx, mission())
    assert.equal(b.status, 0, b.stdout + b.stderr)
    assert.doesNotMatch(b.stdout, /CA1/)

    writeFileSync(specFile, readFileSync(specFile, 'utf8').replace('algo', 'outro'))
    const editada = conferir(ctx, mission())
    assert.equal(editada.status, 1)
    assert.match(editada.stdout, /CA1/)
  })

  test('PR5: sem A ter fechado, missão B continua cobrada pela spec herdada', () => {
    const ctx = repo(SPEC)
    const B = '20260102090000'
    mkdirSync(join(ctx.dir, 'missions', B), { recursive: true })
    writeFileSync(
      join(ctx.dir, 'missions', 'current.json'),
      JSON.stringify({ id: B, goal: GOAL, status: 'running', tasks: {}, decided: [] }),
    )

    const b = conferir(ctx, mission())
    assert.equal(b.status, 1)
    assert.match(b.stdout, /CA1/)
  })

  test('PR5: status diz que a spec foi fechada por outra missão em vez de listar os CA', () => {
    const ctx = repo(SPEC)
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    assert.equal(conferir(ctx, mission()).status, 0)

    const B = '20260102090000'
    mkdirSync(join(ctx.dir, 'missions', B), { recursive: true })
    writeFileSync(
      join(ctx.dir, 'missions', 'current.json'),
      JSON.stringify({ id: B, goal: GOAL, status: 'running', tasks: {}, decided: [] }),
    )

    const r = status(ctx)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /fechada por outra missão/)
    assert.doesNotMatch(r.stdout, /\bCA1\b/)
  })
})

describe('proof.mjs: proofRows', () => {
  test('CA1: proofRows devolve id, texto e o mesmo estado que status sem alterar arquivo', () => {
    const ctx = repo({
      cas: ['CA1', 'CA2', 'CA3', 'CA4', 'CA5', 'CA6'],
      provas: [
        '- CA1 [unidade]: `node --test a.test.mjs`',
        '- CA2 [unidade]: `node --test b.test.mjs`',
        '- CA3 [unidade]: `node --test c.test.mjs`',
        '- CA4 [unidade]: `node --test d.test.mjs`',
        '- CA5 [navegador]: não verificado: sem navegador',
      ],
    })
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test c.test.mjs', ok: true, origin: 'lead' }).status, 0)
    writeFileSync(join(ctx.root, 'app.js'), 'dois\n')
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }).status, 0)
    assert.equal(registrar(ctx, { kind: 'command', command: 'node --test b.test.mjs', ok: false, origin: 'lead' }).status, 0)
    const specFile = join(ctx.dir, 'plan', `spec-${STAMP}.md`)
    const antes = { evidencia: readFileSync(evidenceFile(ctx), 'utf8'), spec: readFileSync(specFile, 'utf8') }

    const rows = proofRows(ctx.dir, mission())
    const r = status(ctx)

    assert.equal(r.status, 1)
    assert.equal(readFileSync(evidenceFile(ctx), 'utf8'), antes.evidencia, 'não altera a evidência')
    assert.equal(readFileSync(specFile, 'utf8'), antes.spec, 'não altera a spec')
    assert.equal(rows.length, 6, 'uma linha por CA')
    const linhasStatus = r.stdout.split('\n')
    const corte = linhasStatus.findIndex((l) => l.trim() === 'Comandos pendentes:')
    const estadoNoStatus = Object.fromEntries(
      linhasStatus
        .slice(0, corte === -1 ? linhasStatus.length : corte)
        .map((l) => /^(CA\d+):\s*(.+)$/.exec(l.trim()))
        .filter(Boolean)
        .map((m) => [m[1], m[2].trim()]),
    )
    for (const row of rows) {
      assert.match(row.id, /^CA\d+$/)
      assert.equal(typeof row.texto, 'string')
      assert.ok(row.texto.includes('algo'), `texto do ${row.id} traz o critério`)
      assert.equal(row.estado, estadoNoStatus[row.id], `estado de ${row.id} igual ao status`)
    }
    assert.deepEqual(rows.map((row) => row.id), Object.keys(estadoNoStatus))
    assert.equal(rows.find((row) => row.id === 'CA5')?.estado, 'não verificado')
  })
})
