import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { relatorios } from './delivery.mjs'
import { collect, health } from './panel.mjs'

const SCRIPT = fileURLToPath(new URL('./panel.mjs', import.meta.url))
const PROJECT = fileURLToPath(new URL('./project.mjs', import.meta.url))
const STAMP = '20260101090000'
const GOAL = 'objetivo da missão'
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const git = (root, ...args) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

const repo = ({ mission = { goal: GOAL, status: 'running', tasks: [] }, current = {}, comProjeto = false } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-panel-'))
  dirs.push(root)
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 't')
  git(root, 'config', 'user.email', 't@t')
  git(root, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'app.js'), 'um\n')
  git(root, 'add', '.')
  git(root, 'commit', '-q', '-m', 'base')
  const dir = join(root, '.rethinking')
  mkdirSync(join(dir, 'plan'), { recursive: true })
  mkdirSync(join(dir, 'missions', STAMP), { recursive: true })
  writeJson(join(dir, 'mission.json'), mission)
  writeJson(join(dir, 'missions', 'current.json'), {
    id: STAMP,
    goal: mission.goal,
    status: mission.status,
    tasks: {},
    decided: [],
    ...current,
  })
  const ctx = { root, dir }
  if (comProjeto) projeto(ctx, 'init', '--nome', 'Projeto X')
  return ctx
}

const projeto = (ctx, ...args) => {
  const r = spawnSync(process.execPath, [PROJECT, ...args], { cwd: ctx.root, encoding: 'utf8' })
  assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`)
  return r.stdout
}

const projetoId = (ctx) => JSON.parse(readFileSync(join(ctx.dir, 'projects', 'current.json'), 'utf8')).id
const projetoDir = (ctx) => join(ctx.dir, 'projects', projetoId(ctx))

const rodar = (ctx, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ctx.root, encoding: 'utf8' })
const panelJson = (ctx, ...args) => {
  const r = rodar(ctx, ...args)
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout.trim())
}

const eventos = (ctx, id, lista) =>
  writeFileSync(
    join(ctx.dir, 'missions', id, 'events.jsonl'),
    `${lista.map((e) => JSON.stringify(e)).join('\n')}\n`,
  )

const SPEC_PROVA = [
  '# Spec: x',
  '',
  '- Status: confirmada pelo usuário',
  '',
  '## Critérios de aceitação',
  '- CA1 (C1): algo',
  '',
  '## Provas',
  '- CA1 [unidade]: `node --test a.test.mjs`',
  '',
].join('\n')

const retrato = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort()
    .map((f) => [relative(dir, f), readFileSync(f, 'base64')])

const elemento = (dados) => {
  const verificado = health(dados)
  assert.equal(verificado.nivel, dados.saude.nivel)
  return dados
}

describe('panel.mjs: coleta sem alterar o estado', () => {
  test('CA2: depois de node panel.mjs, todos os arquivos de .rethinking/ têm o mesmo conteúdo', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
    eventos(ctx, STAMP, [
      { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      { at: '2026-01-01T09:00:01.000Z', type: 'spawn', id: 'a1', agent: 'rthk:developer', task: 'tarefa 1' },
    ])
    const antes = retrato(ctx.dir)

    const dados = panelJson(ctx)

    assert.equal(dados.schema, 1)
    assert.equal(dados.missaoId, STAMP)
    assert.deepEqual(retrato(ctx.dir), antes)
  })

  test('CA3: sem projeto, panel.mjs sai 0, projetos é null e goal é o da missão', () => {
    const ctx = repo()

    const r = rodar(ctx)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(r.status, 0, r.stderr)
    assert.equal(dados.projetos, null)
    assert.equal(dados.goal, GOAL)
    assert.equal(dados.missaoId, STAMP)
  })

  test('CA4: com project.json ilegível, panel.mjs sai 0 e avisos cita o arquivo', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
    writeFileSync(join(projetoDir(ctx), 'project.json'), '{')

    const r = rodar(ctx)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(r.status, 0, r.stderr)
    assert.match(String(dados.avisos.join('\n')), /project\.json/)
    assert.equal(dados.goal, GOAL)
  })

  test('CA4: com o log do projeto ilegível, panel.mjs sai 0 e avisos cita o arquivo', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
    writeFileSync(join(projetoDir(ctx), 'events.jsonl'), '{')

    const r = rodar(ctx)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(r.status, 0, r.stderr)
    assert.match(String(dados.avisos.join('\n')), /events\.jsonl/)
    assert.equal(dados.goal, GOAL)
  })
})

describe('panel.mjs: saúde e progresso', () => {
  test('CA5: provados soma os done_when de objetivos done; total exclui dropped', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'aberto', '--pronto', 'a', '--pronto', 'b')
    projeto(ctx, 'objetivo', 'fechado', '--pronto', 'c', '--pronto', 'd', '--pronto', 'e')
    projeto(ctx, 'objetivo-estado', 'o2', 'done', '--evidencia', 'testes verdes')
    projeto(ctx, 'objetivo', 'descartado', '--pronto', 'f')
    projeto(ctx, 'objetivo-estado', 'o3', 'dropped')
    projeto(ctx, 'objetivo', 'outro fechado', '--pronto', 'g')
    projeto(ctx, 'objetivo-estado', 'o4', 'done', '--evidencia', 'ok')
    projeto(ctx, 'risco', 'risco aberto', '--nivel', 'alto')
    projeto(ctx, 'risco', 'risco fechado', '--nivel', 'critico')
    projeto(ctx, 'risco-estado', 'r2', 'closed')

    const dados = collect(ctx.dir, { missao: STAMP })

    assert.ok(dados.projetos, 'projetos preenchido')
    assert.equal(dados.projetos.provados, 4)
    assert.equal(dados.projetos.total, 6)
    assert.ok(Array.isArray(dados.projetos.objetivos))
    const fechado = dados.projetos.objetivos.find((o) => o.id === 'o2')
    assert.equal(fechado?.estado, 'done')
    assert.equal(fechado?.total, 3)
    const risco = dados.projetos.riscos.find((r) => r.id === 'r1')
    assert.equal(risco?.nivel, 'alto')
    assert.equal(risco?.texto, 'risco aberto')
  })

  const causaVermelha = {
    'missão blocked': (ctx) => {
      writeJson(join(ctx.dir, 'mission.json'), { goal: GOAL, status: 'blocked', tasks: [] })
      writeJson(join(ctx.dir, 'missions', 'current.json'), {
        id: STAMP,
        goal: GOAL,
        status: 'blocked',
        tasks: {},
        decided: [],
      })
    },
    'tarefa blocked': (ctx) => {
      writeJson(join(ctx.dir, 'mission.json'), {
        goal: GOAL,
        status: 'running',
        tasks: [{ id: '1', title: 'Passo 1', agent: 'developer', state: 'blocked', depends: [] }],
      })
    },
    'delegação blocked': (ctx) => {
      projeto(ctx, 'init', '--nome', 'Projeto X')
      projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
      projeto(ctx, 'delegar', 'o1', '--owner', 'backend', '--resultado', 'rota', '--criterio', 'responde', '--prova', 'teste')
      writeJson(join(ctx.dir, 'mission.json'), {
        goal: GOAL,
        status: 'running',
        tasks: [],
        delegationId: 'd1',
      })
      writeFileSync(
        join(ctx.dir, 'plan', 'spec-202601010900.md'),
        [
          '# Spec',
          '',
          '- Status: confirmada pelo usuário',
          '- Delegação: d1',
          '',
          '## Tarefas',
          '- [ ] 1. Passo 1. — arquivos: src/api/pedidos.js — depende de: nada — entrega: passo',
          '',
        ].join('\n'),
      )
      projeto(ctx, 'delegacao-missao', 'd1', '--spec', '.rethinking/plan/spec-202601010900.md')
      projeto(ctx, 'delegacao-estado', 'd1', 'blocked')
    },
    'evento violation': (ctx) => {
      eventos(ctx, STAMP, [
        { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
        { at: '2026-01-01T09:00:01.000Z', type: 'violation', agent: 'rthk:developer', tool: 'Bash', reason: 'comando proibido' },
      ])
    },
    'risco crítico aberto': (ctx) => {
      projeto(ctx, 'init', '--nome', 'Projeto X')
      projeto(ctx, 'risco', 'grave', '--nivel', 'critico')
    },
  }

  for (const [caso, estragar] of Object.entries(causaVermelha)) {
    test(`CA6: ${caso} dá saúde vermelha com motivo`, () => {
      const ctx = repo()
      estragar(ctx)

      const dados = elemento(collect(ctx.dir, { missao: STAMP }))

      assert.equal(dados.saude.nivel, 'vermelha')
      assert.ok(Array.isArray(dados.saude.motivos) && dados.saude.motivos.length > 0)
    })
  }

  test('CA7: aprovação sem decisão dá saúde amarela', () => {
    const ctx = repo({
      mission: { goal: GOAL, status: 'running', tasks: [], approvals: [{ id: 'a1', action: 'publicar' }] },
    })

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.equal(dados.saude.nivel, 'amarela')
    assert.ok(dados.saude.motivos.length > 0)
  })

  test('CA7: risco alto aberto dá saúde amarela', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'risco', 'prazo curto', '--nivel', 'alto')

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.equal(dados.saude.nivel, 'amarela')
    assert.ok(dados.saude.motivos.length > 0)
  })

  test('CA7: CA vencida dá saúde amarela', () => {
    const ctx = repo()
    writeFileSync(join(ctx.dir, 'plan', `spec-${STAMP}.md`), SPEC_PROVA)
    writeFileSync(
      join(ctx.dir, 'missions', STAMP, 'evidence.jsonl'),
      `${JSON.stringify({
        criterio: 'CA1',
        tipo: 'unidade',
        comando: 'node --test a.test.mjs',
        resultado: 'ok',
        snapshot: 'desatualizado',
        quando: '2026-01-01T09:00:00.000Z',
        origem: 'lead',
      })}\n`,
    )

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.equal(dados.missoes.criterios[0]?.id, 'CA1')
    assert.equal(dados.missoes.criterios[0]?.estado, 'vencida')
    assert.equal(dados.saude.nivel, 'amarela')
    assert.ok(dados.saude.motivos.length > 0)
  })

  test('CA7: sem pendência, risco alto ou CA vencida, a saúde é verde', () => {
    const ctx = repo()

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.equal(dados.saude.nivel, 'verde')
    assert.ok(Array.isArray(dados.saude.motivos))
  })
})

describe('panel.mjs: missões, ondas e histórico', () => {
  const comTarefas = (tasks) =>
    repo({
      mission: { goal: GOAL, status: 'running', tasks },
      current: { tasks: Object.fromEntries(tasks.map((t) => [t.id, t.state])) },
    })

  test('CA8: tarefas 1, 2 dependente de 1 e 3 livre geram ondas [1,3] e [2]', () => {
    const ctx = comTarefas([
      { id: '1', title: 'um', agent: 'developer', state: 'pending', depends: [] },
      { id: '2', title: 'dois', agent: 'developer', state: 'pending', depends: ['1'] },
      { id: '3', title: 'três', agent: 'developer', state: 'pending', depends: [] },
    ])

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.deepEqual(
      dados.missoes.ondas.map((onda) => onda.map((t) => t.id)),
      [['1', '3'], ['2']],
    )
    assert.deepEqual(dados.missoes.ciclo, [])
  })

  test('CA8: ciclo de dependências é apontado em ciclo', () => {
    const ctx = comTarefas([
      { id: '1', title: 'um', agent: 'developer', state: 'pending', depends: ['2'] },
      { id: '2', title: 'dois', agent: 'developer', state: 'pending', depends: ['1'] },
    ])

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.ok(Array.isArray(dados.missoes.ondas))
    const ciclo = JSON.stringify(dados.missoes.ciclo)
    assert.match(ciclo, /"1"/)
    assert.match(ciclo, /"2"/)
  })

  test('CA9: o histórico traz só eventos da missão atual e resultados opencode iniciados depois dela', () => {
    const ctx = repo()
    const ANTIGA = '20260101080000'
    const ATUAL = '20260102090000'
    mkdirSync(join(ctx.dir, 'missions', ANTIGA), { recursive: true })
    writeJson(join(ctx.dir, 'missions', ANTIGA, 'mission.json'), { goal: 'antiga', status: 'done', tasks: [] })
    writeJson(join(ctx.dir, 'missions', ATUAL, 'mission.json'), { goal: GOAL, status: 'running', tasks: [] })
    writeJson(join(ctx.dir, 'missions', 'current.json'), {
      id: ATUAL,
      goal: GOAL,
      status: 'running',
      tasks: {},
      decided: [],
    })
    eventos(ctx, ANTIGA, [
      { at: '2026-01-01T08:00:00.000Z', type: 'mission', goal: 'antiga', status: 'running' },
      { at: '2026-01-01T08:00:01.000Z', type: 'spawn', id: 'velho', agent: 'rthk:developer', task: 'tarefa antiga' },
      { at: '2026-01-01T08:01:00.000Z', type: 'done', id: 'velho', agent: 'rthk:developer', status: 'completed', ms: 59000 },
    ])
    eventos(ctx, ATUAL, [
      { at: '2026-01-02T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      { at: '2026-01-02T09:00:01.000Z', type: 'spawn', id: 'novo', agent: 'rthk:developer', task: 'tarefa nova' },
      { at: '2026-01-02T09:00:02.000Z', type: 'done', id: 'novo', agent: 'rthk:developer', status: 'completed', ms: 5000 },
    ])
    const antigoMs = Date.parse('2026-01-01T10:00:00.000Z')
    const novoMs = Date.parse('2026-01-02T09:05:00.000Z')
    writeJson(join(ctx.dir, 'plan', 'tarefa-antiga.resultado.json'), {
      id: 'antiga',
      agent: 'developer',
      status: 'done',
      at: antigoMs,
      endedAt: antigoMs + 1000,
      ok: true,
    })
    writeJson(join(ctx.dir, 'plan', 'tarefa-nova.resultado.json'), {
      id: 'nova',
      agent: 'developer',
      status: 'done',
      at: novoMs,
      endedAt: novoMs + 2000,
      ok: true,
    })

    const dados = panelJson(ctx, '--missao', ATUAL)
    const historico = dados.agentes.historico

    assert.ok(historico.some((h) => h.id === 'novo'))
    assert.ok(historico.some((h) => h.id === 'nova'))
    assert.ok(!historico.some((h) => h.id === 'velho'))
    assert.ok(!historico.some((h) => h.id === 'antiga'))
    assert.ok(!JSON.stringify(historico).includes('tarefa antiga'))
  })
})

describe('panel.mjs: entradas inválidas do estado', () => {
  test('missão inválida em collect não lê fora de missions e registra aviso', () => {
    const ctx = repo()
    writeJson(join(ctx.root, 'fora', 'mission.json'), { goal: 'FORA', status: 'done', tasks: [] })

    const dados = collect(ctx.dir, { missao: '../../fora' })

    assert.equal(dados.goal, GOAL)
    assert.notEqual(dados.missaoId, '../../fora')
    assert.match(String(dados.avisos.join('\n')), /missão inválida/)
  })

  test('CLI --missao inválido ou sem valor sai 2 com mensagem de uso', () => {
    const ctx = repo()
    writeJson(join(ctx.root, 'fora', 'mission.json'), { goal: 'FORA', status: 'done', tasks: [] })

    const fora = rodar(ctx, '--missao', '../../fora')
    assert.equal(fora.status, 2, fora.stdout)
    assert.match(fora.stderr, /uso/)

    const semValor = rodar(ctx, '--missao')
    assert.equal(semValor.status, 2, semValor.stdout)
    assert.match(semValor.stderr, /uso/)
  })

  test('id inválido em current.json vira aviso e não lê fora de missions', () => {
    const ctx = repo()
    writeJson(join(ctx.root, 'fora', 'mission.json'), { goal: 'FORA', status: 'done', tasks: [] })
    writeJson(join(ctx.dir, 'missions', 'current.json'), {
      id: '../../fora',
      goal: GOAL,
      status: 'running',
      tasks: {},
      decided: [],
    })

    const dados = collect(ctx.dir)

    assert.equal(dados.missaoId, null)
    assert.equal(dados.goal, GOAL)
    assert.match(String(dados.avisos.join('\n')), /current\.json/)
    assert.match(String(dados.avisos.join('\n')), /id inválido/)
  })

  test('mission.json com itens que não são objeto em tasks é filtrado com aviso', () => {
    const ctx = repo({
      mission: {
        goal: GOAL,
        status: 'running',
        tasks: [null, 'x', 3, { id: '1', title: 'um', agent: 'developer', state: 'pending', depends: [] }],
      },
    })

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.deepEqual(
      dados.missoes.ondas.map((onda) => onda.map((t) => t.id)),
      [['1']],
    )
    assert.match(String(dados.avisos.join('\n')), /mission\.json/)
    assert.match(String(dados.avisos.join('\n')), /tasks/)
  })

  test('mission.json com itens que não são objeto em approvals é filtrado com aviso', () => {
    const ctx = repo({
      mission: {
        goal: GOAL,
        status: 'running',
        tasks: [],
        approvals: [null, 'x', { id: 'a1', action: 'publicar' }],
      },
    })

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.deepEqual(
      dados.governanca.pendentes.map((p) => p.id),
      ['a1'],
    )
    assert.match(String(dados.avisos.join('\n')), /mission\.json/)
    assert.match(String(dados.avisos.join('\n')), /approvals/)
  })

  test('sem missão atual, não mostra tempo nem tokens de missão antiga', () => {
    const ctx = repo()
    eventos(ctx, STAMP, [
      { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      {
        at: '2026-01-01T09:00:01.000Z',
        type: 'usage',
        id: 'main',
        model: 'modelo-x',
        input: 10,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
      { at: '2026-01-01T09:05:01.000Z', type: 'status', from: 'running', to: 'done' },
    ])
    writeJson(join(ctx.dir, 'missions', 'current.json'), {})

    const dados = panelJson(ctx)

    assert.equal(dados.missaoId, null)
    assert.equal(dados.execucao.ms, 0)
    assert.deepEqual(dados.execucao.tokens, {})
  })
})

describe('panel.mjs: correções da revisão', () => {
  const SPEC_ANTIGA = [
    '# Spec: x',
    '',
    '- Status: confirmada pelo usuário',
    '',
    '## Critérios de aceitação',
    '- CA1 (C1): critério antigo um',
    '- CA2 (C2): critério antigo dois',
    '',
    '## Provas',
    '- CA1 [unidade]: `node --test antigo1.test.mjs`',
    '- CA2 [unidade]: `node --test antigo2.test.mjs`',
    '',
  ].join('\n')

  const SPEC_ATUAL = [
    '# Spec: x',
    '',
    '- Status: confirmada pelo usuário',
    '',
    '## Critérios de aceitação',
    '- CA9 (C9): critério da missão atual',
    '',
    '## Provas',
    '- CA9 [unidade]: `node --test atual.test.mjs`',
    '',
  ].join('\n')

  test('missão antiga usa a própria evidência e spec, sem calcular vencida', () => {
    const ctx = repo()
    const ANTIGA = '20250101090000'
    mkdirSync(join(ctx.dir, 'missions', ANTIGA), { recursive: true })
    writeJson(join(ctx.dir, 'missions', ANTIGA, 'mission.json'), {
      goal: 'objetivo antigo',
      status: 'done',
      tasks: [],
    })
    writeFileSync(join(ctx.dir, 'plan', `spec-${ANTIGA}.md`), SPEC_ANTIGA)
    writeFileSync(join(ctx.dir, 'plan', `spec-${STAMP}.md`), SPEC_ATUAL)
    writeFileSync(
      join(ctx.dir, 'missions', ANTIGA, 'evidence.jsonl'),
      [
        { criterio: 'CA1', resultado: 'falhou', snapshot: 'velho', quando: '2025-01-01T09:00:00.000Z' },
        { criterio: 'CA1', resultado: 'ok', snapshot: 'velho', quando: '2025-01-01T09:01:00.000Z' },
        { criterio: 'CA2', resultado: 'ok', snapshot: 'velho', quando: '2025-01-01T09:02:00.000Z' },
        { criterio: 'CA2', resultado: 'falhou', snapshot: 'velho', quando: '2025-01-01T09:03:00.000Z' },
      ]
        .map((l) => `${JSON.stringify(l)}\n`)
        .join(''),
    )

    const dados = panelJson(ctx, '--missao', ANTIGA)

    assert.equal(dados.missaoId, ANTIGA)
    assert.equal(dados.goal, 'objetivo antigo')
    assert.equal(dados.agentes.objetivo, 'objetivo antigo')
    assert.equal(dados.missoes.status, 'done')
    assert.deepEqual(
      dados.missoes.criterios.map((c) => [c.id, c.estado]),
      [
        ['CA1', 'provado'],
        ['CA2', 'falhou'],
      ],
    )
  })

  test('missão antiga sem mission.json não herda goal nem status da atual', () => {
    const ctx = repo()
    const ANTIGA = '20250101080000'
    mkdirSync(join(ctx.dir, 'missions', ANTIGA), { recursive: true })

    const dados = collect(ctx.dir, { missao: ANTIGA })

    assert.equal(dados.missaoId, ANTIGA)
    assert.equal(dados.goal, '')
    assert.equal(dados.agentes.objetivo, '')
    assert.equal(dados.missoes.status, '')
  })

  test('missão inexistente falha com saída 2 sem gravar arquivo', () => {
    const ctx = repo()
    const FALTA = '20250101090000'

    const r = rodar(ctx, '--missao', FALTA)

    assert.equal(r.status, 2, r.stdout)
    assert.match(r.stderr, /missão inexistente/)
    assert.equal(existsSync(join(ctx.dir, 'missions', FALTA)), false)
    assert.throws(() => collect(ctx.dir, { missao: FALTA }), /missão inexistente/)
  })

  test('sem missão nem projeto emite aviso em vez de sair vazio em silêncio', () => {
    const ctx = repo()
    writeJson(join(ctx.dir, 'missions', 'current.json'), {})
    writeJson(join(ctx.dir, 'mission.json'), {})

    const r = rodar(ctx)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(r.status, 0, r.stderr)
    assert.match(String(dados.avisos.join('\n')), /sem missão/)
  })

  test('violation sem id não cria linha de agente e liga pelo tipo quando dá', () => {
    const ctx = repo()
    eventos(ctx, STAMP, [
      { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      { at: '2026-01-01T09:00:01.000Z', type: 'spawn', id: 'a1', agent: 'rthk:developer', task: 'tarefa 1' },
      {
        at: '2026-01-01T09:00:02.000Z',
        type: 'violation',
        agent: 'rthk:developer',
        tool: 'Bash',
        reason: 'comando proibido',
      },
      {
        at: '2026-01-01T09:00:03.000Z',
        type: 'violation',
        agent: 'rthk:security',
        tool: 'Agent',
        reason: 'despacho recusado',
      },
    ])

    const dados = collect(ctx.dir, { missao: STAMP })
    const historico = dados.agentes.historico

    assert.equal(historico.length, 1)
    assert.equal(historico[0].id, 'a1')
    assert.equal(historico[0].status, 'running')
    assert.deepEqual(historico[0].bloqueios, ['comando proibido'])
    assert.ok(historico.every((h) => h.status !== 'bloqueado'))
    assert.equal(dados.governanca.violacoes.length, 2)
  })

  test('bloqueios lista só delegações com estado blocked, não as concluídas', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
    projeto(ctx, 'delegar', 'o1', '--owner', 'backend', '--resultado', 'rota', '--criterio', 'responde', '--prova', 'teste')
    writeFileSync(
      join(ctx.dir, 'plan', 'spec-202601010900.md'),
      [
        '# Spec',
        '',
        '- Status: confirmada pelo usuário',
        '- Delegação: d1',
        '',
        '## Tarefas',
        '- [ ] 1. Passo 1. — arquivos: src/api/pedidos.js — depende de: nada — entrega: passo',
        '',
      ].join('\n'),
    )
    writeJson(join(ctx.dir, 'mission.json'), {
      goal: GOAL,
      status: 'running',
      tasks: [],
      delegationId: 'd1',
    })
    projeto(ctx, 'delegacao-missao', 'd1', '--spec', '.rethinking/plan/spec-202601010900.md')
    projeto(ctx, 'delegacao-estado', 'd1', 'verifying')
    projeto(ctx, 'delegacao-estado', 'd1', 'done', '--evidencia', 'ok')

    const dados = collect(ctx.dir, { missao: STAMP })

    assert.deepEqual(dados.governanca.bloqueios, [])
  })

  test('recusa de despacho (tool Agent) não se liga ao histórico e fica só em violações', () => {
    const ctx = repo()
    eventos(ctx, STAMP, [
      { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      { at: '2026-01-01T09:00:01.000Z', type: 'spawn', id: 'a1', agent: 'rthk:developer', task: 'tarefa 1' },
      {
        at: '2026-01-01T09:00:02.000Z',
        type: 'violation',
        agent: 'rthk:developer',
        tool: 'Agent',
        reason: 'despacho recusado',
      },
    ])

    const dados = collect(ctx.dir, { missao: STAMP })
    const historico = dados.agentes.historico

    assert.equal(historico.length, 1)
    assert.deepEqual(historico[0].bloqueios, [])
    assert.equal(dados.governanca.violacoes.length, 1)
    assert.equal(dados.governanca.violacoes[0].motivo, 'despacho recusado')
  })

  test('worktrees em execução ignoram sobra de worktree de missão anterior', () => {
    const ctx = repo()
    writeJson(join(ctx.dir, 'plan', 'tarefa-1.wt.json'), {
      id: '1',
      goal: GOAL,
      branch: 'rthk/1',
      base: 'main',
      files: ['app.js'],
    })
    writeFileSync(join(ctx.dir, 'plan', 'tarefa-1.patch'), 'diff 1\n')
    writeJson(join(ctx.dir, 'plan', 'tarefa-2.wt.json'), {
      id: '2',
      goal: GOAL,
      branch: 'rthk/2',
      base: 'main',
      files: [],
    })
    writeJson(join(ctx.dir, 'plan', 'tarefa-velha.wt.json'), {
      id: 'velha',
      goal: 'objetivo anterior',
      branch: 'rthk/velha',
      base: 'main',
      files: ['velho.js'],
    })
    writeFileSync(join(ctx.dir, 'plan', 'tarefa-velha.patch'), 'diff velho\n')

    const dados = collect(ctx.dir, { missao: STAMP })
    const worktrees = dados.execucao.worktrees

    assert.deepEqual(
      worktrees.map((w) => w.id),
      ['1', '2'],
    )
    const um = worktrees.find((w) => w.id === '1')
    assert.equal(um?.branch, 'rthk/1')
    assert.equal(um?.base, 'main')
    assert.deepEqual(um?.arquivos, ['app.js'])
    assert.ok(um?.patch?.endsWith('tarefa-1.patch'))
    assert.equal(worktrees.find((w) => w.id === '2')?.patch, null)
    assert.equal(worktrees.some((w) => w.id === 'velha'), false)
  })
})

describe('panel.mjs: rodada do QA e do reviewer', () => {
  const commitEm = (root, quando, mensagem) => {
    writeFileSync(join(root, 'app.js'), `${mensagem}\n`)
    git(root, 'add', 'app.js')
    const r = spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', mensagem], {
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_DATE: quando, GIT_COMMITTER_DATE: quando },
    })
    assert.equal(r.status, 0, r.stderr)
  }

  test('commits: só o commit dentro do intervalo dos eventos aparece em collect e no relatório', () => {
    const ctx = repo()
    eventos(ctx, STAMP, [
      { at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' },
      { at: '2026-01-01T09:10:00.000Z', type: 'status', from: 'running', to: 'done' },
    ])
    commitEm(ctx.root, '2026-01-01T08:00:00Z', 'commit fora antes')
    commitEm(ctx.root, '2026-01-01T09:05:00Z', 'commit dentro do intervalo')
    commitEm(ctx.root, '2026-01-01T10:00:00Z', 'commit fora depois')

    const dados = collect(ctx.dir, { missao: STAMP })
    assert.ok(dados.entrega.commits.some((c) => c.includes('commit dentro do intervalo')), dados.entrega.commits.join('\n'))
    assert.ok(!dados.entrega.commits.some((c) => c.includes('commit fora')), dados.entrega.commits.join('\n'))

    relatorios(ctx.dir, { missao: STAMP })
    const relatorio = readFileSync(join(ctx.dir, 'missions', STAMP, 'relatorio.md'), 'utf8')
    assert.match(relatorio, /commit dentro do intervalo/)
    assert.ok(!relatorio.includes('commit fora'))
  })

  test('saúde verde com risco crítico já fechado e aprovação já decidida', () => {
    const ctx = repo({
      comProjeto: true,
      mission: {
        goal: GOAL,
        status: 'running',
        tasks: [],
        approvals: [{ id: 'a1', action: 'publicar', decision: 'approved' }],
      },
    })
    projeto(ctx, 'risco', 'grave', '--nivel', 'critico')
    projeto(ctx, 'risco-estado', 'r1', 'closed')

    const dados = elemento(collect(ctx.dir, { missao: STAMP }))

    assert.deepEqual(dados.projetos.riscos, [])
    assert.deepEqual(dados.governanca.pendentes, [])
    assert.equal(dados.saude.nivel, 'verde', JSON.stringify(dados.saude))
    assert.deepEqual(dados.saude.motivos, [])
  })

  test('delegação blocked aparece em governanca.bloqueios', () => {
    const ctx = repo({ comProjeto: true })
    projeto(ctx, 'objetivo', 'entregar', '--pronto', 'testes verdes')
    projeto(ctx, 'delegar', 'o1', '--owner', 'backend', '--resultado', 'rota', '--criterio', 'responde', '--prova', 'teste')
    writeJson(join(ctx.dir, 'mission.json'), {
      goal: GOAL,
      status: 'running',
      tasks: [],
      delegationId: 'd1',
    })
    writeFileSync(
      join(ctx.dir, 'plan', 'spec-202601010900.md'),
      [
        '# Spec',
        '',
        '- Status: confirmada pelo usuário',
        '- Delegação: d1',
        '',
        '## Tarefas',
        '- [ ] 1. Passo 1. — arquivos: src/api/pedidos.js — depende de: nada — entrega: passo',
        '',
      ].join('\n'),
    )
    projeto(ctx, 'delegacao-missao', 'd1', '--spec', '.rethinking/plan/spec-202601010900.md')
    projeto(ctx, 'delegacao-estado', 'd1', 'blocked')

    const dados = collect(ctx.dir, { missao: STAMP })

    const bloqueio = dados.governanca.bloqueios.find((b) => b.id === 'd1')
    assert.ok(bloqueio, JSON.stringify(dados.governanca.bloqueios))
    assert.equal(bloqueio.estado, 'blocked')
    assert.equal(bloqueio.owner, 'backend')
  })

  test('entrega.evidencias só tem linhas com criterio', () => {
    const ctx = repo()
    writeFileSync(join(ctx.dir, 'plan', `spec-${STAMP}.md`), SPEC_PROVA)
    writeFileSync(
      join(ctx.dir, 'missions', STAMP, 'evidence.jsonl'),
      [
        { criterio: 'CA1', tipo: 'unidade', comando: 'node --test a.test.mjs', resultado: 'ok', quando: '2026-01-01T09:00:00.000Z' },
        { tipo: 'spec-fechada', nome: `spec-${STAMP}.md`, hash: 'abc', quando: '2026-01-01T09:01:00.000Z' },
      ]
        .map((l) => `${JSON.stringify(l)}\n`)
        .join(''),
    )

    const dados = collect(ctx.dir, { missao: STAMP })

    assert.ok(dados.entrega.evidencias.length > 0)
    assert.ok(dados.entrega.evidencias.every((e) => typeof e.criterio === 'string'), JSON.stringify(dados.entrega.evidencias))
    assert.equal(dados.entrega.evidencias.some((e) => e.tipo === 'spec-fechada'), false)
  })

  test('linha cortada em events.jsonl e evidence.jsonl: saída 0, resto presente, aviso com o arquivo e relatório mostra', () => {
    const ctx = repo()
    writeFileSync(join(ctx.dir, 'plan', `spec-${STAMP}.md`), SPEC_PROVA)
    writeFileSync(
      join(ctx.dir, 'missions', STAMP, 'events.jsonl'),
      [
        JSON.stringify({ at: '2026-01-01T09:00:00.000Z', type: 'spawn', id: 'a1', agent: 'rthk:developer', task: 'tarefa 1' }),
        '{"at":"2026-01-01T09:00:01.000Z","type":"do',
      ].join('\n'),
    )
    writeFileSync(
      join(ctx.dir, 'missions', STAMP, 'evidence.jsonl'),
      [
        JSON.stringify({
          criterio: 'CA1',
          tipo: 'unidade',
          comando: 'node --test a.test.mjs',
          resultado: 'ok',
          quando: '2026-01-01T09:00:00.000Z',
        }),
        '{"criterio":"CA1","resultado":"o',
      ].join('\n'),
    )

    const r = rodar(ctx)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(r.status, 0, r.stderr)
    const avisos = String(dados.avisos.join('\n'))
    assert.match(avisos, /events\.jsonl/)
    assert.match(avisos, /evidence\.jsonl/)
    assert.ok(dados.agentes.historico.some((h) => h.id === 'a1'))
    assert.ok(dados.entrega.evidencias.some((e) => e.criterio === 'CA1'))

    relatorios(ctx.dir, { missao: STAMP })
    const relatorio = readFileSync(join(ctx.dir, 'missions', STAMP, 'relatorio.md'), 'utf8')
    assert.match(relatorio, /events\.jsonl/)
    assert.match(relatorio, /evidence\.jsonl/)
  })

  test('estado grande: CLI limita histórico, evidências e missões mantendo os mais novos, com aviso; collect continua completo', () => {
    const ctx = repo()
    const N_EVENTOS = 150
    const N_EVIDENCIAS = 150
    const N_MISSOES = 40
    const linhasEventos = []
    for (let i = 0; i < N_EVENTOS; i++) {
      linhasEventos.push(
        JSON.stringify({
          at: new Date(Date.UTC(2026, 0, 1, 9, 0, i)).toISOString(),
          type: 'spawn',
          id: `ag-${i}`,
          agent: 'rthk:developer',
          task: `tarefa ${i}`,
        }),
      )
    }
    writeFileSync(join(ctx.dir, 'missions', STAMP, 'events.jsonl'), `${linhasEventos.join('\n')}\n`)
    const linhasEvidencia = []
    for (let i = 0; i < N_EVIDENCIAS; i++) {
      linhasEvidencia.push(
        JSON.stringify({
          criterio: 'CA1',
          tipo: 'unidade',
          comando: `cmd-${i}`,
          resultado: 'ok',
          quando: new Date(Date.UTC(2026, 0, 1, 9, 0, i)).toISOString(),
        }),
      )
    }
    writeFileSync(join(ctx.dir, 'missions', STAMP, 'evidence.jsonl'), `${linhasEvidencia.join('\n')}\n`)
    const idsMissoes = []
    for (let i = 1; i <= N_MISSOES; i++) {
      const id = `202601${String(i).padStart(2, '0')}090000`
      idsMissoes.push(id)
      if (id === STAMP) continue
      writeJson(join(ctx.dir, 'missions', id, 'mission.json'), { goal: `missão ${i}`, status: 'done', tasks: [] })
    }
    const ordenadas = [...idsMissoes].sort()

    const completo = collect(ctx.dir, { missao: STAMP })
    assert.equal(completo.agentes.historico.length, N_EVENTOS)
    assert.equal(completo.entrega.evidencias.length, N_EVIDENCIAS)
    assert.equal(completo.missoes.lista.length, N_MISSOES)

    const r = rodar(ctx, '--missao', STAMP)
    assert.equal(r.status, 0, r.stderr)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(dados.agentes.historico.length, 100)
    assert.ok(dados.agentes.historico.some((h) => h.id === `ag-${N_EVENTOS - 1}`))
    assert.ok(!dados.agentes.historico.some((h) => h.id === 'ag-0'))

    assert.equal(dados.entrega.evidencias.length, 100)
    assert.ok(dados.entrega.evidencias.some((e) => e.comando === `cmd-${N_EVIDENCIAS - 1}`))
    assert.ok(!dados.entrega.evidencias.some((e) => e.comando === 'cmd-0'))

    assert.equal(dados.missoes.lista.length, 30)
    assert.deepEqual(
      dados.missoes.lista.map((m) => m.id),
      ordenadas.slice(-30),
    )

    const avisos = String(dados.avisos.join('\n'))
    assert.match(avisos, /histórico.*50/)
    assert.match(avisos, /evidências.*50/)
    assert.match(avisos, /missões.*10/)
  })

  test('artefatos saem do mais antigo ao mais novo pela data do arquivo, não pelo nome', () => {
    const ctx = repo()
    for (const [nome, ano] of [['novo.txt', 2026], ['velho.txt', 2020]]) {
      writeFileSync(join(ctx.root, nome), nome)
      const quando = new Date(Date.UTC(ano, 0, 1))
      utimesSync(join(ctx.root, nome), quando, quando)
    }
    writeJson(join(ctx.dir, 'missions', STAMP, 'resultados', 'r.json'), { files: ['novo.txt', 'velho.txt'], unverified: [] })
    assert.deepEqual(collect(ctx.dir, { missao: STAMP }).entrega.artefatos, ['velho.txt', 'novo.txt'])
  })

  test('CA7: CLI limita decisões, violações, commits e artefatos mantendo os mais novos, com aviso; collect continua completo', () => {
    const ctx = repo({ comProjeto: true })
    const N = 150
    const decisoes = Array.from({ length: N }, (_, i) => ({ id: `d-${i}`, texto: `DEC-${i}` }))
    writeFileSync(
      join(projetoDir(ctx), 'decisions.jsonl'),
      `${decisoes.map((d) => JSON.stringify(d)).join('\n')}\n`,
    )
    const linhasEventos = [
      JSON.stringify({ at: '2026-01-01T09:00:00.000Z', type: 'mission', goal: GOAL, status: 'running' }),
      ...Array.from({ length: N }, (_, i) =>
        JSON.stringify({
          at: new Date(Date.UTC(2026, 0, 1, 9, 0, 1) + i * 1000).toISOString(),
          type: 'violation',
          agent: 'rthk:developer',
          tool: 'Bash',
          reason: `VIO-${i}`,
        }),
      ),
      JSON.stringify({ at: '2026-01-01T10:00:00.000Z', type: 'status', from: 'running', to: 'done' }),
    ]
    writeFileSync(join(ctx.dir, 'missions', STAMP, 'events.jsonl'), `${linhasEventos.join('\n')}\n`)
    for (let i = 0; i < N; i++) {
      const quando = new Date(Date.UTC(2026, 0, 1, 9, 0, 1) + i * 1000).toISOString()
      commitEm(ctx.root, quando, `commit-${i}`)
    }
    writeJson(join(ctx.dir, 'missions', STAMP, 'resultados', 'r.json'), {
      files: Array.from({ length: N }, (_, i) => `ARQ-${i}`),
      unverified: [],
    })

    const completo = collect(ctx.dir, { missao: STAMP })
    assert.equal(completo.governanca.decisoes.length, N)
    assert.equal(completo.governanca.violacoes.length, N)
    assert.equal(completo.entrega.commits.length, N)
    assert.equal(completo.entrega.artefatos.length, N)

    const r = rodar(ctx, '--missao', STAMP)
    assert.equal(r.status, 0, r.stderr)
    const dados = JSON.parse(r.stdout.trim())

    assert.equal(dados.governanca.decisoes.length, 100)
    assert.ok(dados.governanca.decisoes.some((d) => d.id === `d-${N - 1}`))
    assert.ok(!dados.governanca.decisoes.some((d) => d.id === 'd-0'))

    assert.equal(dados.governanca.violacoes.length, 100)
    assert.ok(dados.governanca.violacoes.some((v) => v.motivo === `VIO-${N - 1}`))
    assert.ok(!dados.governanca.violacoes.some((v) => v.motivo === 'VIO-0'))

    assert.equal(dados.entrega.commits.length, 100)
    assert.ok(dados.entrega.commits.some((c) => c.includes(`commit-${N - 1}`)))
    assert.ok(!dados.entrega.commits.some((c) => c.endsWith(' commit-0')))

    assert.equal(dados.entrega.artefatos.length, 100)
    assert.ok(dados.entrega.artefatos.includes(`ARQ-${N - 1}`))
    assert.ok(!dados.entrega.artefatos.includes('ARQ-0'))

    const avisos = String(dados.avisos.join('\n'))
    assert.match(avisos, /decisões.*50 itens antigos omitidos/)
    assert.match(avisos, /violações.*50 itens antigos omitidos/)
    assert.match(avisos, /commits.*50 itens antigos omitidos/)
    assert.match(avisos, /artefatos.*50 itens antigos omitidos/)
  })
})
