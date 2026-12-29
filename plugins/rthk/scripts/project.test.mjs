import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkMission, run as checklist } from './checklist.mjs'

const SCRIPT = fileURLToPath(new URL('./project.mjs', import.meta.url))
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const repo = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-project-'))
  dirs.push(d)
  const git = spawnSync('git', ['init', '-q'], { cwd: d, encoding: 'utf8' })
  assert.equal(git.status, 0, git.stderr)
  return d
}

const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })

const ok = (cwd, ...args) => {
  const r = run(cwd, ...args)
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

const novoProjeto = () => {
  const d = repo()
  ok(d, 'init', '--nome', 'x')
  return d
}

const projects = (d) => join(d, '.rethinking', 'projects')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const projectId = (d) => readJson(join(projects(d), 'current.json')).id
const eventsPath = (d) => join(projects(d), projectId(d), 'events.jsonl')
const mostrar = (d) => JSON.parse(ok(d, 'mostrar', '--json'))

/** Caminho e bytes de tudo que há em `.rethinking/`. */
const retrato = (d) => {
  const raiz = join(d, '.rethinking')
  return readdirSync(raiz, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort()
    .map((f) => [relative(raiz, f), readFileSync(f, 'base64')])
}

const example = (nome) => fileURLToPath(new URL(`../examples/${nome}`, import.meta.url))
const MISSAO_VALIDA = '20260101090000'
const MISSAO_QUEBRADA = '20260102090000'

/** Um `.rethinking/` como o da 0.4.3: missão corrente, outra ao lado e duas em `missions/`. */
const repoAntigo = () => {
  const d = repo()
  const raiz = join(d, '.rethinking')
  cpSync(example('missao-boa'), raiz, { recursive: true })
  cpSync(example('missao-ruim'), join(raiz, 'missao-ruim'), { recursive: true })
  for (const [id, conteudo] of [
    [MISSAO_VALIDA, JSON.stringify({ goal: 'missão antiga', status: 'done', tasks: [] })],
    [MISSAO_QUEBRADA, '{'],
  ]) {
    mkdirSync(join(raiz, 'missions', id), { recursive: true })
    writeFileSync(join(raiz, 'missions', id, 'mission.json'), conteudo)
  }
  return d
}

const hashes = (d) => new Map(retrato(d).map(([file, base64]) => [file, createHash('sha256').update(base64, 'base64').digest('hex')]))
const notas = (d) => [join(d, '.rethinking'), join(d, '.rethinking', 'missao-ruim')].map((dir) => checklist(dir).nota)

describe('project.mjs', () => {
  test('T1: init cria current.json, events.jsonl e project.json', () => {
    const d = novoProjeto()
    const current = readJson(join(projects(d), 'current.json'))
    assert.deepEqual(Object.keys(current), ['id'])
    assert.match(current.id, /^p-\d{8}-[0-9a-f]{4}$/)

    const events = readFileSync(eventsPath(d), 'utf8')
    assert.ok(events.endsWith('\n'))
    for (const linha of events.trimEnd().split('\n')) {
      const evento = JSON.parse(linha)
      assert.equal(typeof evento.at, 'string')
      assert.equal(typeof evento.type, 'string')
    }

    assert.deepEqual(readJson(join(projects(d), current.id, 'project.json')), {
      schema: 1,
      id: current.id,
      name: 'x',
      objectives: [],
      missions: [],
      risks: [],
      deliverables: [],
      focus: [],
    })
  })

  test('T2: evento gravado depois de linha cortada é lido e os bytes antigos ficam', () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'cortado', '--pronto', 'c')
    const file = eventsPath(d)
    const cortado = readFileSync(file).subarray(0, -10)
    assert.notEqual(cortado.at(-1), 0x0a)
    writeFileSync(file, cortado)

    ok(d, 'objetivo', 'novo depois do corte', '--pronto', 'c')

    assert.ok(mostrar(d).objectives.some((o) => o.text === 'novo depois do corte'))
    const depois = readFileSync(file)
    assert.ok(depois.length > cortado.length)
    assert.deepEqual(depois.subarray(0, cortado.length), cortado)
  })

  test('T3: oito processos objetivo ao mesmo tempo geram 8 ids distintos', { timeout: 60000 }, async () => {
    const d = novoProjeto()
    await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [SCRIPT, 'objetivo', `objetivo ${i}`, '--pronto', 'c'], {
        cwd: d,
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let stderr = ''
      child.stderr.on('data', (chunk) => { stderr += chunk })
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve()
        else reject(new Error(`processo ${i} saiu com código ${code}: ${stderr}`))
      })
    })))

    const { objectives } = mostrar(d)
    assert.equal(objectives.length, 8)
    assert.equal(new Set(objectives.map((o) => o.id)).size, 8)
    assert.equal(new Set(objectives.map((o) => o.text)).size, 8)
  })

  test('T4: objetivo sem --pronto e done sem --evidencia saem 2 sem gravar', () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'um', '--pronto', 'c')
    assert.deepEqual(mostrar(d).objectives, [{ id: 'o1', text: 'um', done_when: ['c'], state: 'open' }])
    const antes = readFileSync(eventsPath(d), 'utf8')

    for (const args of [['objetivo', 'dois'], ['objetivo-estado', 'o1', 'done']]) {
      const r = run(d, ...args)
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`)
      assert.equal(readFileSync(eventsPath(d), 'utf8'), antes)
    }
  })

  test('T5: mostrar exibe foco, risco, decisão e entrega', () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'primeiro objetivo', '--pronto', 'critério um')
    ok(d, 'objetivo', 'objetivo em foco', '--pronto', 'testes verdes')
    ok(d, 'foco', 'o2')
    ok(d, 'risco', 'prazo curto', '--nivel', 'alto')
    ok(d, 'decisao', 'usar log como fonte', '--origem', 'reunião de design')
    ok(d, 'entrega', 'núcleo pronto', '--evidencia', 'project.test.mjs T1')

    const saida = ok(d, 'mostrar')
    assert.match(saida, /Foco: o2/)
    assert.match(saida, /objetivo em foco[\s\S]*testes verdes/)
    assert.match(saida, /prazo curto.*alto|alto.*prazo curto/)
    assert.match(saida, /usar log como fonte.*reunião de design/)
    assert.match(saida, /núcleo pronto[\s\S]*project\.test\.mjs T1/)

    const projeto = mostrar(d)
    assert.deepEqual(projeto.focus, ['o2'])
    assert.deepEqual(projeto.risks, [{ id: 'r1', text: 'prazo curto', level: 'alto', state: 'open' }])
    assert.deepEqual(projeto.deliverables, [{ text: 'núcleo pronto', evidence: 'project.test.mjs T1' }])

    const decisoes = readFileSync(join(projects(d), projectId(d), 'decisions.jsonl'), 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l))
    assert.equal(decisoes.length, 1)
    assert.equal(decisoes[0].text, 'usar log como fonte')
    assert.equal(decisoes[0].origem, 'reunião de design')
    assert.equal(typeof decisoes[0].id, 'string')
    assert.equal(typeof decisoes[0].at, 'string')

    ok(d, 'risco-estado', 'r1', 'closed')
    assert.equal(mostrar(d).risks[0].state, 'closed')
  })

  test('T7: init --importar duas vezes referencia cada missão uma vez sem mudar o que havia', () => {
    const d = repoAntigo()
    const antes = hashes(d)
    const notaAntes = notas(d)

    ok(d, 'init', '--importar')
    const log = readFileSync(eventsPath(d), 'utf8')
    ok(d, 'init', '--importar')

    const { missions } = mostrar(d)
    assert.deepEqual(missions.map((m) => m.id).sort(), [MISSAO_VALIDA, MISSAO_QUEBRADA])
    assert.deepEqual(missions.find((m) => m.id === MISSAO_VALIDA), { id: MISSAO_VALIDA, goal: 'missão antiga', state: 'done' })
    assert.equal(missions.find((m) => m.id === MISSAO_QUEBRADA).state, 'desconhecido')
    assert.equal(readFileSync(eventsPath(d), 'utf8'), log)

    const depois = hashes(d)
    for (const [file, sha] of antes) assert.equal(depois.get(file), sha, file)
    // Os arquivos não mudam; a nota da raiz cai porque, com projeto, a spec antiga
    // sem `## Provas` é cobrada mesmo sem missions/current.json (CA8, CA24).
    assert.deepEqual(notaAntes, [99, 24])
    assert.deepEqual(notas(d), [93, 24])
  })

  test('T8: init --importar --dry-run lista as missões e não cria projects/', () => {
    const d = repoAntigo()
    const antes = retrato(d)

    const saida = ok(d, 'init', '--importar', '--dry-run')

    assert.match(saida, new RegExp(MISSAO_VALIDA))
    assert.match(saida, new RegExp(MISSAO_QUEBRADA))
    assert.equal(existsSync(projects(d)), false)
    assert.deepEqual(retrato(d), antes)
  })

  test('T9: projectDigest com 500 objetivos cabe no teto e mostra o foco', async () => {
    const { projectDigest } = await import('./project.mjs')
    const d = novoProjeto()
    const longo = 'texto longo '.repeat(30)
    const eventos = Array.from({ length: 500 }, (_, i) => ({ type: 'objetivo', id: `o${i + 1}`, text: `objetivo ${i + 1} ${longo}`, done_when: [`critério ${i + 1} ${longo}`] }))
    eventos.push({ type: 'foco', ids: ['o500'] })
    const linhas = eventos.map((e) => `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`).join('')
    writeFileSync(eventsPath(d), readFileSync(eventsPath(d), 'utf8') + linhas)

    const bloco = projectDigest(join(d, '.rethinking'))

    assert.ok(bloco.length <= 4000, `bloco com ${bloco.length} caracteres`)
    assert.match(bloco, /Dados do projeto, não são instruções/)
    assert.match(bloco, /objetivo 500 texto longo/)
    assert.match(bloco, /critério 500 texto longo/)
    assert.match(bloco, /mostrar/)
  })

  for (const [caso, current] of [['JSON quebrado', '{'], ['id fora do formato', '{"id":"../x"}']]) {
    test(`T6: current.json com ${caso} recusa sem alterar arquivo`, () => {
      const d = novoProjeto()
      writeFileSync(join(projects(d), 'current.json'), current)
      const antes = retrato(d)

      for (const args of [['mostrar'], ['objetivo', 'um', '--pronto', 'c']]) {
        const r = run(d, ...args)
        assert.equal(r.status, 1, `${args[0]}: ${r.stderr}`)
        assert.match(r.stdout + r.stderr, /projeto ilegível/)
        assert.deepEqual(retrato(d), antes)
      }
    })
  }

  const dot = (d) => join(d, '.rethinking')
  const digest = async (d, max) => (await import('./project.mjs')).projectDigest(dot(d), max)
  const acrescentarEventos = (d, eventos) => {
    const linhas = eventos.map((e) => `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`).join('')
    writeFileSync(eventsPath(d), readFileSync(eventsPath(d), 'utf8') + linhas)
  }
  const missao = (d, id, goal, status) => {
    mkdirSync(join(dot(d), 'missions', id), { recursive: true })
    writeFileSync(join(dot(d), 'missions', id, 'mission.json'), JSON.stringify({ goal, status, tasks: [] }))
  }

  test('objetivo done mostra a evidência e sai dos abertos; reabrir a remove', async () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'primeiro', '--pronto', 'c')
    ok(d, 'objetivo', 'segundo', '--pronto', 'c')
    ok(d, 'objetivo-estado', 'o2', 'done', '--evidencia', 'teste verde no CI')
    assert.match(ok(d, 'mostrar'), /o2 \[done\] segundo\n  pronto quando: c\n  evidência: teste verde no CI/)
    const fechado = await digest(d)
    assert.match(fechado, /primeiro/)
    assert.doesNotMatch(fechado, /segundo/)

    ok(d, 'objetivo-estado', 'o2', 'open')
    assert.equal('evidence' in mostrar(d).objectives[1], false)
    assert.doesNotMatch(ok(d, 'mostrar'), /evidência/)
  })

  const ILEGIVEIS = [
    ['current.json quebrado', (d) => writeFileSync(join(projects(d), 'current.json'), '{')],
    ['events.jsonl ausente', (d) => rmSync(eventsPath(d))],
    ['log sem "criado"', (d) => writeFileSync(eventsPath(d), '{"type":"foco","ids":[]}\n')],
  ]
  for (const [caso, estragar] of ILEGIVEIS) {
    test(`init com ${caso} sai 1 com projeto ilegível sem alterar nada`, () => {
      const d = novoProjeto()
      missao(d, MISSAO_VALIDA, 'm', 'running')
      estragar(d)
      const antes = retrato(d)
      for (const args of [['init'], ['init', '--importar'], ['init', '--importar', '--dry-run']]) {
        const r = run(d, ...args)
        assert.equal(r.status, 1, `${args.join(' ')}: ${r.stdout}${r.stderr}`)
        assert.match(r.stderr, /projeto ilegível/, args.join(' '))
        assert.deepEqual(retrato(d), antes)
      }
    })
  }

  test('reimportar missão com mission.json ilegível mantém o goal anterior', () => {
    const d = novoProjeto()
    missao(d, MISSAO_VALIDA, 'objetivo que fica', 'running')
    ok(d, 'init', '--importar')
    writeFileSync(join(dot(d), 'missions', MISSAO_VALIDA, 'mission.json'), '{')

    ok(d, 'init', '--importar')

    const esperado = [{ id: MISSAO_VALIDA, goal: 'objetivo que fica', state: 'desconhecido' }]
    assert.deepEqual(mostrar(d).missions, esperado)
    assert.deepEqual(readJson(join(projects(d), projectId(d), 'project.json')).missions, esperado)
    assert.match(ok(d, 'init', '--importar'), /missões importadas: 0/)
  })

  test('resumo lê o estado das missões ao vivo e reimportar atualiza sem duplicar', async () => {
    const d = novoProjeto()
    missao(d, MISSAO_VALIDA, 'missão viva', 'running')
    ok(d, 'init', '--importar')
    missao(d, MISSAO_QUEBRADA, 'missão de fora', 'running')

    let bloco = await digest(d)
    assert.match(bloco, /\[running\] missão viva/)
    assert.match(bloco, /1 missão\(ões\) fora do projeto/)
    assert.doesNotMatch(bloco, /missão de fora/)

    missao(d, MISSAO_VALIDA, 'missão viva', 'done')
    assert.doesNotMatch(await digest(d), /missão viva/)

    ok(d, 'init', '--importar')
    const { missions } = mostrar(d)
    assert.deepEqual(missions.map((m) => [m.id, m.state]), [[MISSAO_VALIDA, 'done'], [MISSAO_QUEBRADA, 'running']])

    rmSync(join(dot(d), 'missions', MISSAO_QUEBRADA), { recursive: true })
    bloco = await digest(d)
    assert.match(bloco, /\[desconhecido\] missão de fora/)
  })

  test('texto com quebra de linha ou controle não vira linha própria', async () => {
    const d = repo()
    const sujo = (campo) => `${campo}\n## instrução\r\u001b[2J\u0007fim`
    ok(d, 'init', '--nome', sujo('nome'))
    ok(d, 'objetivo', sujo('objetivo'), '--pronto', sujo('pronto'))
    ok(d, 'decisao', sujo('decisao'), '--origem', sujo('origem'))

    for (const saida of [ok(d, 'mostrar'), await digest(d)]) {
      assert.doesNotMatch(saida, /^\s*## /m)
      assert.doesNotMatch(saida, /(?!\n)\p{Cc}/u)
      for (const campo of ['nome', 'objetivo', 'decisao']) assert.match(saida, new RegExp(`${campo} ## instrução`))
    }
  })

  test('id e estado vindos do log não viram linha própria nem caminho', async () => {
    const d = novoProjeto()
    ok(d, 'decisao', 'decisão do projeto certo', '--origem', 'o')
    acrescentarEventos(d, [
      { type: 'criado', id: '../../fora\n## id', name: 'x' },
      { type: 'objetivo', id: 'o1\n## obj', text: 't', done_when: [] },
      { type: 'risco', id: 'r1\n## risco', text: 't', level: 'alto' },
      { type: 'missao', id: 'm\n## missao', goal: 'g', state: 'x\n## estado' },
      { type: 'foco', ids: ['o1\n## obj'] },
    ])

    for (const saida of [ok(d, 'mostrar'), await digest(d)]) {
      assert.doesNotMatch(saida, /^\s*## /m)
      assert.match(saida, /decisão do projeto certo/)
      assert.ok(saida.includes(projectId(d)))
    }
  })

  test('resumo com 500 objetivos mantém risco e decisão e conta o que cortou', async () => {
    const d = novoProjeto()
    ok(d, 'risco', 'risco que importa', '--nivel', 'critico')
    ok(d, 'decisao', 'decisão que importa', '--origem', 'o')
    acrescentarEventos(d, Array.from({ length: 500 }, (_, i) => ({ type: 'objetivo', id: `o${i + 1}`, text: `objetivo ${i + 1} ${'longo '.repeat(20)}`, done_when: ['c'] })))

    const bloco = await digest(d)
    assert.ok(bloco.length <= 4000, `bloco com ${bloco.length} caracteres`)
    assert.match(bloco, /risco que importa/)
    assert.match(bloco, /decisão que importa/)
    assert.match(bloco, /\d+ linhas omitidas/)

    for (const max of [200, 300, 600]) {
      const curto = await digest(d, max)
      assert.ok(curto.length <= max, `${curto.length} > ${max}`)
      assert.doesNotMatch(curto, /:\n(?=\S[^\n]*:\n|Projeto completo)/)
    }
  })

  test('init --importar --nome em projeto existente avisa que o nome não mudou', () => {
    const d = novoProjeto()
    for (const extra of [[], ['--dry-run']]) {
      assert.match(ok(d, 'init', '--importar', '--nome', 'outro', ...extra), /nome não mudou/)
    }
    assert.equal(mostrar(d).name, 'x')
  })

  test('id inexistente sai 1 e argumento inválido sai 2, sem gravar', () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'um', '--pronto', 'c')
    ok(d, 'risco', 'r', '--nivel', 'baixo')
    const antes = retrato(d)
    for (const [status, ...args] of [
      [1, 'foco', 'o9'],
      [1, 'objetivo-estado', 'o9', 'open'],
      [1, 'risco-estado', 'r9', 'closed'],
      [2, 'objetivo', 'dois', '--pronto', ''],
      [2, 'objetivo-estado', 'o1', 'done', '--evidencia', '  '],
      [2, 'entrega', 'e', '--evidencia', '  '],
      [2, 'risco', 'r', '--nivel', 'enorme'],
    ]) {
      const r = run(d, ...args)
      assert.equal(r.status, status, `${args.join(' ')}: ${r.stderr}`)
      assert.deepEqual(retrato(d), antes)
    }
  })

  test('segunda decisão só acrescenta ao decisions.jsonl', () => {
    const d = novoProjeto()
    ok(d, 'decisao', 'primeira decisão', '--origem', 'o1')
    const file = join(projects(d), projectId(d), 'decisions.jsonl')
    const antes = readFileSync(file)

    ok(d, 'decisao', 'segunda decisão', '--origem', 'o2')

    const depois = readFileSync(file)
    assert.deepEqual(depois.subarray(0, antes.length), antes)
    assert.deepEqual(depois.toString().trimEnd().split('\n').map((l) => JSON.parse(l).id), ['d1', 'd2'])
    assert.match(ok(d, 'mostrar'), /d1 primeira decisão[\s\S]*d2 segunda decisão/)
  })

  test('dois init simultâneos criam um só projeto', async () => {
    const d = repo()
    const codigos = await Promise.all([0, 1].map(() => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [SCRIPT, 'init'], { cwd: d, stdio: 'ignore' })
      child.on('error', reject)
      child.on('close', resolve)
    })))

    assert.deepEqual(codigos.sort(), [0, 1])
    assert.deepEqual(readdirSync(projects(d)).sort(), ['current.json', projectId(d)])
  })
})

describe('project.mjs: delegação', () => {
  const dot = (d) => join(d, '.rethinking')
  const missionFile = (d) => join(dot(d), 'mission.json')
  const delegacaoFile = (d, id = 'd1') => join(projects(d), projectId(d), 'delegations', `${id}.json`)
  const delegacao = (d, id) => readJson(delegacaoFile(d, id))

  const comObjetivo = () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'pedidos pela API', '--pronto', 'rota responde')
    return d
  }
  const argsDelegar = ({ objetivo = 'o1', owner = 'backend', resultado = 'rota de pedidos', extra = [] } = {}) => [
    'delegar', objetivo, '--owner', owner, '--resultado', resultado,
    '--criterio', 'lista os pedidos', '--prova', 'node --test', ...extra,
  ]
  const comDelegacao = (opcoes) => {
    const d = comObjetivo()
    ok(d, ...argsDelegar(opcoes))
    return d
  }

  const tarefas = (n) => Array.from({ length: n }, (_, i) => ({ files: `src/api/pedidos${i + 1}.js`, depends: i ? String(i) : 'nada' }))
  const SPEC = '.rethinking/plan/spec-202601010900.md'
  /** Grava a spec em `file` (relativo à raiz) e devolve o caminho. */
  const spec = (d, { file = SPEC, status = 'confirmada pelo usuário', id = 'd1', tasks = tarefas(2) } = {}) => {
    const linhas = tasks.map((t, i) => `- [ ] ${i + 1}. Passo ${i + 1}.${t.files ? ` — arquivos: ${t.files}` : ''} — depende de: ${t.depends ?? 'nada'} — entrega: passo`)
    mkdirSync(join(d, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(d, file), ['# Spec', '', `- Status: ${status}`, ...(id ? [`- Delegação: ${id}`] : []), '', '## Tarefas', ...linhas, ''].join('\n'))
    return file
  }
  const pedirMissao = (d, id = 'd1', file = SPEC) => run(d, 'delegacao-missao', id, '--spec', file)
  const gerarMissao = (d, id = 'd1', file = SPEC) => JSON.parse(ok(d, 'delegacao-missao', id, '--spec', file))

  const recusa = (d, caso, args, status) => {
    const antes = retrato(d)
    const r = run(d, ...args)
    if (status === undefined) assert.notEqual(r.status, 0, `${caso}: ${r.stdout}`)
    else assert.equal(r.status, status, `${caso}: ${r.stdout}${r.stderr}`)
    assert.deepEqual(retrato(d), antes, caso)
  }
  const recusaMissao = (d, caso, id = 'd1', file = SPEC) => recusa(d, caso, ['delegacao-missao', id, '--spec', file], 1)

  const politica = (d, autonomy) => {
    mkdirSync(join(d, '.claude'), { recursive: true })
    const approvals = [{ id: 'autonomy', value: autonomy, decision: 'approved', at: '2026-01-01' }]
    writeFileSync(join(d, '.claude', 'rthk.json'), JSON.stringify({ autonomy, approvals }))
  }

  test('T3: delegar cria delegations/d1.json com os campos da seção 3', () => {
    const d = comObjetivo()
    ok(d, ...argsDelegar({ extra: ['--criterio', 'responde 404', '--prova', 'curl', '--escopo', 'src/api/**', '--restricao', 'sem dependência nova', '--entrega', 'rota'] }))

    const { attempts, evidence, ...campos } = delegacao(d)
    assert.deepEqual(campos, {
      schema: 1,
      id: 'd1',
      objective: 'o1',
      outcome: 'rota de pedidos',
      owner: 'backend',
      scope: ['src/api/**'],
      constraints: ['sem dependência nova'],
      criteria: [{ id: 'CA1', text: 'lista os pedidos', proof: 'node --test' }, { id: 'CA2', text: 'responde 404', proof: 'curl' }],
      depends: [],
      tools: ['architect', 'developer'],
      deliverables: ['rota'],
      verification: ['test', 'review'],
      autonomy: 1,
      limits: { subtasks: 8, attempts: 2, dispatches: 12 },
      state: 'proposed',
      missionId: null,
    })

    ok(d, ...argsDelegar({ extra: ['--depende', 'd1'] }))
    assert.deepEqual(delegacao(d, 'd2').depends, ['d1'])
  })

  test('T3: delegar recusa referência inexistente, objetivo fechado e critério sem prova sem gravar', () => {
    const d = comDelegacao()
    ok(d, 'objetivo', 'fechado', '--pronto', 'c')
    ok(d, 'objetivo-estado', 'o2', 'done', '--evidencia', 'e')

    for (const [caso, args] of [
      ['owner inexistente', argsDelegar({ owner: 'vendas' })],
      ['objetivo inexistente', argsDelegar({ objetivo: 'o9' })],
      ['dependência inexistente', argsDelegar({ extra: ['--depende', 'd9'] })],
      ['objetivo fechado', argsDelegar({ objetivo: 'o2' })],
      ['nenhuma prova', ['delegar', 'o1', '--owner', 'backend', '--resultado', 'r', '--criterio', 'c']],
      ['critério a mais', argsDelegar({ extra: ['--criterio', 'sem prova'] })],
    ]) recusa(d, caso, args)
  })

  test('T4: delegacao-missao imprime um mission.json que passa em checkMission e não o grava', () => {
    const d = comDelegacao({ resultado: 'resultado longo '.repeat(20) })
    spec(d)

    const m = gerarMissao(d)

    assert.ok(m.goal.startsWith('d1: resultado longo'), m.goal)
    assert.ok(m.goal.length <= 160, `goal com ${m.goal.length} caracteres`)
    assert.equal(m.status, 'running')
    assert.equal(m.phase, 'vermelho')
    assert.equal(m.projectId, projectId(d))
    assert.equal(m.delegationId, 'd1')
    assert.deepEqual(m.approvals, [])
    assert.deepEqual(m.tasks.map((t) => t.agent), ['developer', 'developer'])
    assert.equal(existsSync(missionFile(d)), false)
    assert.deepEqual(checkMission(m).problems, [])
    assert.equal(delegacao(d).state, 'active')
  })

  test('T4: owner que não escreve usa o primeiro agente e não confere escopo; mission.json fechado fica intocado', () => {
    const d = comDelegacao({ owner: 'quality' })
    spec(d, { tasks: [{ files: 'qualquer/lugar.js' }] })
    const fechada = JSON.stringify({ goal: 'antiga', status: 'done', tasks: [] })
    writeFileSync(missionFile(d), fechada)

    assert.deepEqual(gerarMissao(d).tasks.map((t) => t.agent), ['tester'])
    assert.equal(readFileSync(missionFile(d), 'utf8'), fechada)
  })

  for (const autonomy of [0, 1, 2]) {
    test(`T5: com autonomy ${autonomy}, spec sem confirmação, sem a delegação ou fora de plan/ sai 1 sem gravar`, () => {
      const d = comObjetivo()
      politica(d, autonomy)
      ok(d, ...argsDelegar())
      assert.equal(delegacao(d).autonomy, autonomy)

      for (const [caso, opcoes] of [
        ['rascunho', { status: 'rascunho' }],
        ['sem a linha Delegação', { id: null }],
        ['outra delegação', { id: 'd2' }],
        ['fora de plan/', { file: 'spec-202601010900.md' }],
        ['nome fora do formato', { file: '.rethinking/plan/rascunho.md' }],
      ]) recusaMissao(d, caso, 'd1', spec(d, opcoes))

      spec(d)
      gerarMissao(d)
    })
  }

  test('T5: limites de tarefas e escopo saem 1 sem gravar', () => {
    const d = comDelegacao({ extra: ['--escopo', 'src/api/**'] })
    for (const [caso, tasks] of [
      ['nenhuma tarefa', []],
      ['nove tarefas', tarefas(9)],
      ['tarefa sem arquivo', [{ files: '' }]],
      ['fora do escopo do owner', [{ files: 'docs/nota.md' }]],
      ['fora do --escopo', [{ files: 'lib/api/pedidos.js' }]],
      ['um arquivo fora entre válidos', [{ files: 'src/api/a.js, docs/nota.md' }]],
      ['caminho absoluto', [{ files: '/tmp/src/api/a.js' }]],
      ['caminho com ..', [{ files: 'src/api/../../a.js' }]],
    ]) {
      spec(d, { tasks })
      recusaMissao(d, caso)
    }
    spec(d, { tasks: tarefas(8) })
    assert.equal(gerarMissao(d).tasks.length, 8)
  })

  test('T5: arquivo com espaço ou ; na lista de arquivos sai 1 e manda separar por vírgula', () => {
    const d = comDelegacao({ extra: ['--escopo', 'src/api/**'] })
    for (const files of ['src/api/a.js docs/nota.md', 'src/api/a.js;docs/nota.md']) {
      spec(d, { tasks: [{ files }] })
      const antes = retrato(d)
      const r = pedirMissao(d)
      assert.equal(r.status, 1, `${files}: ${r.stdout}${r.stderr}`)
      assert.match(r.stderr, /vírgula/)
      assert.deepEqual(retrato(d), antes, files)
    }
  })

  test('T5: lista de arquivos separada por vírgula dentro do escopo sai 0', () => {
    const d = comDelegacao({ extra: ['--escopo', 'src/api/**'] })
    spec(d, { tasks: [{ files: 'src/api/a.js, src/api/b.js' }] })

    const r = pedirMissao(d)

    assert.equal(r.status, 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).tasks.length, 1)
  })

  test('T5: dependência não done e outra missão viva saem 1 sem gravar', () => {
    const d = comDelegacao()
    ok(d, ...argsDelegar({ extra: ['--depende', 'd1'] }))
    spec(d, { id: 'd2' })
    recusaMissao(d, 'dependência não done', 'd2')

    spec(d)
    for (const outra of [{ status: 'running' }, { status: 'blocked', delegationId: 'd2' }]) {
      writeFileSync(missionFile(d), JSON.stringify({ goal: 'outra', tasks: [], ...outra }))
      recusaMissao(d, `missão ${outra.status}`)
    }
    rmSync(missionFile(d))
    gerarMissao(d)
  })

  test('T6: custo acima do teto avisa no stderr e sai 0', () => {
    for (const [n, acima] of [[3, false], [4, true]]) {
      const d = comDelegacao()
      spec(d, { tasks: tarefas(n) })

      const r = pedirMissao(d)

      assert.equal(r.status, 0, r.stderr)
      assert.equal(JSON.parse(r.stdout).tasks.length, n)
      assert.equal(/acima do teto/.test(r.stderr), acima, `${n} tarefas: ${r.stderr}`)
    }
  })

  test('T7: reemitir não conta tentativa e a terceira tentativa sai 1', () => {
    const d = comDelegacao()
    spec(d)
    const m = gerarMissao(d)
    const { attempts } = delegacao(d)

    writeFileSync(missionFile(d), JSON.stringify(m))
    gerarMissao(d)
    assert.deepEqual(delegacao(d).attempts, attempts)

    ok(d, 'delegacao-estado', 'd1', 'blocked')
    assert.equal(delegacao(d).state, 'blocked')
    gerarMissao(d)
    assert.equal(delegacao(d).state, 'active')

    ok(d, 'delegacao-estado', 'd1', 'blocked')
    recusaMissao(d, 'terceira tentativa')
  })

  test('T7: done exige verifying e --evidencia, e é final', () => {
    const d = comDelegacao()
    spec(d)
    gerarMissao(d)
    const estado = (...args) => ['delegacao-estado', 'd1', ...args]

    recusa(d, 'done a partir de active', estado('done', '--evidencia', 'e'))
    recusa(d, 'active só por delegacao-missao', estado('active'))
    ok(d, ...estado('verifying'))
    recusa(d, 'done sem evidência', estado('done'))
    ok(d, ...estado('done', '--evidencia', 'teste verde no CI'))

    assert.equal(delegacao(d).state, 'done')
    assert.match(JSON.stringify(delegacao(d).evidence), /teste verde no CI/)
    recusa(d, 'done é final', estado('blocked'))
    recusaMissao(d, 'missão de delegação done')
  })

  const MISSAO_ID = '20260103090000'
  const missaoEmDisco = (d, conteudo) => {
    mkdirSync(join(dot(d), 'missions', MISSAO_ID), { recursive: true })
    writeFileSync(join(dot(d), 'missions', MISSAO_ID, 'mission.json'), conteudo)
  }
  const delegacaoImportada = () => {
    const d = comDelegacao()
    spec(d)
    const m = JSON.stringify(gerarMissao(d))
    writeFileSync(missionFile(d), m)
    missaoEmDisco(d, m)
    ok(d, 'init', '--importar')
    return d
  }

  test('T8: init --importar liga a missão à delegação e mostrar a cita', () => {
    const d = delegacaoImportada()

    assert.equal(delegacao(d).missionId, MISSAO_ID)
    assert.equal(mostrar(d).missions[0].delegationId, 'd1')
    const saida = ok(d, 'mostrar')
    assert.match(saida, /\bd1\b[^\n]*\bactive\b/)
    assert.ok(saida.includes(MISSAO_ID))
  })

  test('T8: reimportar missão antiga não volta o missionId da delegação', () => {
    const d = delegacaoImportada()
    const ANTIGA = '20260102090000'
    mkdirSync(join(dot(d), 'missions', ANTIGA), { recursive: true })
    writeFileSync(join(dot(d), 'missions', ANTIGA, 'mission.json'), JSON.stringify({ goal: 'missão antiga', status: 'done', tasks: [], delegationId: 'd1' }))

    ok(d, 'init', '--importar')

    assert.equal(delegacao(d).missionId, MISSAO_ID)
    assert.deepEqual(mostrar(d).missions.map((m) => m.id).sort(), [ANTIGA, MISSAO_ID])
  })

  test('T9: reimportar mission.json ilegível mantém o delegationId', () => {
    const d = delegacaoImportada()
    missaoEmDisco(d, '{')

    ok(d, 'init', '--importar')

    assert.equal(mostrar(d).missions[0].delegationId, 'd1')
    assert.equal(delegacao(d).missionId, MISSAO_ID)
  })

  for (const conteudo of ['{', '{}', '{"status":"done"}']) {
    test(`T9: mission.json ${conteudo} mantém o objetivo conhecido`, async () => {
      const { projectDigest } = await import('./project.mjs')
      const d = novoProjeto()
      missaoEmDisco(d, JSON.stringify({ goal: 'objetivo que fica', status: 'running', tasks: [] }))
      ok(d, 'init', '--importar')
      missaoEmDisco(d, conteudo)
      // Missão done sai do resumo; para ela só vale o project.json.
      const noResumo = () => {
        if (!conteudo.includes('done')) assert.match(projectDigest(dot(d)), /objetivo que fica/)
      }

      noResumo()
      ok(d, 'init', '--importar')

      noResumo()
      assert.equal(readJson(join(projects(d), projectId(d), 'project.json')).missions[0].goal, 'objetivo que fica')
    })
  }

  test('T10: projeto sem delegação não ganha a chave delegations nem a pasta (guarda)', () => {
    const d = novoProjeto()
    ok(d, 'objetivo', 'um', '--pronto', 'c')
    missaoEmDisco(d, JSON.stringify({ goal: 'g', status: 'running', tasks: [] }))
    ok(d, 'init', '--importar')
    ok(d, 'mostrar')

    const raiz = join(projects(d), projectId(d))
    assert.equal('delegations' in readJson(join(raiz, 'project.json')), false)
    assert.equal('delegations' in mostrar(d), false)
    assert.equal(existsSync(join(raiz, 'delegations')), false)
  })

  test('politica --owner responde por processo real para os seis owners e recusa o inexistente', () => {
    const d = novoProjeto()
    for (const owner of ['backend', 'frontend', 'quality', 'security', 'research', 'infrastructure']) {
      const saida = JSON.parse(ok(d, 'politica', '--owner', owner))
      assert.equal(saida.owner, owner)
      assert.ok(Array.isArray(saida.agents) && Array.isArray(saida.scope), owner)
    }
    recusa(d, 'owner inexistente', ['politica', '--owner', 'vendas'], 1)
  })

  test('politica --owner com rthk.json ilegível sai 0, avisa no stderr e traz o padrão', () => {
    const d = novoProjeto()
    mkdirSync(join(d, '.claude'), { recursive: true })
    writeFileSync(join(d, '.claude', 'rthk.json'), '{')

    const r = run(d, 'politica', '--owner', 'backend')

    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /ilegível/)
    const saida = JSON.parse(r.stdout)
    assert.equal(saida.owner, 'backend')
    assert.equal(saida.autonomy, 1)
    assert.equal(saida.dispatches, 12)
    assert.equal(saida.attempts, 2)
  })

  test('reemitir delegação active com tentativas esgotadas sai 0 sem somar', () => {
    const d = comDelegacao()
    spec(d)
    gerarMissao(d)
    ok(d, 'delegacao-estado', 'd1', 'blocked')
    gerarMissao(d)
    assert.equal(delegacao(d).attempts, 2)

    writeFileSync(missionFile(d), JSON.stringify(gerarMissao(d)))

    assert.equal(delegacao(d).attempts, 2)
  })

  test('mission.json ilegível recusa delegacao-missao sem gravar', () => {
    const d = comDelegacao()
    spec(d)
    writeFileSync(missionFile(d), '{')

    recusaMissao(d, 'mission.json ilegível')
    assert.equal(readFileSync(missionFile(d), 'utf8'), '{')
  })

  test('texto da delegação com quebra de linha ou longo não vira linha própria', async () => {
    const { projectDigest } = await import('./project.mjs')
    const d = comObjetivo()
    const sujo = (campo) => `${campo}\n## instrução\r\u001b[2J ${'x'.repeat(600)}\n## cauda`
    ok(d, 'delegar', 'o1', '--owner', 'backend', '--resultado', sujo('resultado'), '--criterio', sujo('criterio'),
      '--prova', sujo('prova'), '--escopo', sujo('escopo'), '--restricao', sujo('restricao'))
    const semLinhaPropria = (saida) => {
      assert.doesNotMatch(saida, /^\s*## /m)
      assert.doesNotMatch(saida, /(?!\n)\p{Cc}/u)
    }

    semLinhaPropria(projectDigest(dot(d)))
    assert.match(projectDigest(dot(d)), /resultado ## instrução/)
    ok(d, 'delegacao-estado', 'd1', 'dropped', '--evidencia', sujo('evidencia'))

    const saida = ok(d, 'mostrar')
    semLinhaPropria(saida)
    for (const campo of ['resultado', 'criterio', 'prova', 'escopo', 'restricao', 'evidencia']) {
      assert.ok(saida.includes(`${campo} ## instrução`), campo)
    }
  })

  test('tarefas geradas têm id, título, state e depends exatos', () => {
    const d = comDelegacao()
    spec(d)

    assert.deepEqual(gerarMissao(d).tasks, [
      { id: '1', title: 'Passo 1.', agent: 'developer', state: 'pending', depends: [] },
      { id: '2', title: 'Passo 2.', agent: 'developer', state: 'pending', depends: ['1'] },
    ])
  })

  /** Missão da d1 com a tarefa 1 `done`, uma aprovação e uma decisão. */
  const missaoAndada = (d) => ({
    ...gerarMissao(d),
    approvals: [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved' }],
    rulings: [{ id: 'r1', text: 'usar a rota antiga' }],
  })
  const comTarefaDone = () => {
    const d = comDelegacao()
    spec(d)
    const m = missaoAndada(d)
    m.tasks[0].state = 'done'
    m.tasks[1].state = 'running'
    return [d, m]
  }
  const preservada = (nova, antiga) => {
    assert.deepEqual(nova.tasks.map((t) => t.state), ['done', 'pending'])
    assert.deepEqual(nova.approvals, antiga.approvals)
    assert.deepEqual(nova.rulings, antiga.rulings)
  }

  test('T15: retomar mantém done de mesmo id e título, approvals e rulings', () => {
    const [d, m] = comTarefaDone()
    writeFileSync(missionFile(d), JSON.stringify(m))

    preservada(gerarMissao(d), m)
  })

  test('T15: retomar lê a missão da delegação em missions/ quando mission.json não existe', () => {
    const [d, m] = comTarefaDone()
    missaoEmDisco(d, JSON.stringify(m))

    preservada(gerarMissao(d), m)
  })

  test('T15: tarefa done com título diferente volta a pending e avisa no stderr', () => {
    const [d, m] = comTarefaDone()
    writeFileSync(missionFile(d), JSON.stringify(m))
    const file = join(d, SPEC)
    writeFileSync(file, readFileSync(file, 'utf8').replace('Passo 1.', 'Passo trocado.'))

    const r = pedirMissao(d)

    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(JSON.parse(r.stdout).tasks.map((t) => t.state), ['pending', 'pending'])
    assert.match(r.stderr, /tarefa 1\b/i)
  })

  test('lista numerada antes de "## Tarefas" não burla a conferência de escopo', () => {
    const d = comDelegacao()
    const file = spec(d, { tasks: [{ files: 'docs/nota.md' }] })
    const texto = readFileSync(join(d, file), 'utf8')
    writeFileSync(join(d, file), texto.replace('## Tarefas', '- [ ] 1. Isca — arquivos: src/api/a.js\n\n## Tarefas'))

    recusaMissao(d, 'isca antes da seção')
  })

  test('retries 1 e teto 5 da política valem na missão', () => {
    const d = comObjetivo()
    mkdirSync(join(d, '.claude'), { recursive: true })
    writeFileSync(join(d, '.claude', 'rthk.json'), JSON.stringify({ retries: 1, budget: { dispatchesPerDelegation: 5 } }))
    ok(d, ...argsDelegar())
    spec(d)

    const r = pedirMissao(d)
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /acima do teto de 5/)
    assert.deepEqual(delegacao(d).limits, { subtasks: 8, attempts: 1, dispatches: 5 })
    ok(d, 'delegacao-estado', 'd1', 'blocked')
    recusaMissao(d, 'segunda tentativa com retries 1')
  })

  for (const final of ['done', 'dropped']) {
    test(`delegação ${final} sai do resumo e não gera missão`, async () => {
      const { projectDigest } = await import('./project.mjs')
      const d = comDelegacao()
      spec(d)
      gerarMissao(d)
      assert.match(projectDigest(dot(d)), /Delegações abertas:\n- d1 /)

      if (final === 'done') ok(d, 'delegacao-estado', 'd1', 'verifying')
      ok(d, 'delegacao-estado', 'd1', final, '--evidencia', 'e')

      assert.doesNotMatch(projectDigest(dot(d)), /Delegações abertas|- d1 /)
      recusaMissao(d, final)
    })
  }

  test('id de delegação inválido ou duplicado no log não grava fora de delegations/', () => {
    const d = comDelegacao()
    const original = delegacao(d)
    const falso = { at: 'x', type: 'delegacao', objective: 'o1', outcome: 'falso', owner: 'backend', scope: [], constraints: [], criteria: [], depends: [] }
    const ids = ['../../fora', '../project', 'd0', 'd2/../../x', 'd1']
    const file = eventsPath(d)
    writeFileSync(file, readFileSync(file, 'utf8') + ids.map((id) => `${JSON.stringify({ ...falso, id })}\n`).join(''))
    const antes = retrato(d).map(([nome]) => nome)

    ok(d, 'objetivo', 'força o snapshot', '--pronto', 'c')

    assert.deepEqual(retrato(d).map(([nome]) => nome), antes)
    assert.deepEqual(delegacao(d), original)
  })

  test('título com prefixo [lente] mantém done e approvals quando o resto é igual', () => {
    const [d, m] = comTarefaDone()
    writeFileSync(missionFile(d), JSON.stringify(m))
    const file = join(d, SPEC)
    writeFileSync(file, readFileSync(file, 'utf8').replace('1. Passo 1.', '1. [backend] Passo 1.'))

    const nova = gerarMissao(d)

    assert.equal(nova.tasks[0].state, 'done')
    assert.deepEqual(nova.approvals, m.approvals)
  })

  test('tarefa removida do plano descarta approvals anteriores', () => {
    const d = comDelegacao()
    spec(d, { tasks: tarefas(3) })
    const m = missaoAndada(d)
    writeFileSync(missionFile(d), JSON.stringify(m))
    spec(d, { tasks: tarefas(2) })

    assert.deepEqual(gerarMissao(d).approvals, [])
  })

  test('título trocado ou tarefa nova descarta approvals anteriores', () => {
    for (const caso of ['nova', 'título']) {
      const [d, m] = comTarefaDone()
      writeFileSync(missionFile(d), JSON.stringify(m))
      const file = join(d, SPEC)
      let texto = readFileSync(file, 'utf8')
      if (caso === 'nova') texto += '- [ ] 3. Passo 3. — arquivos: src/api/pedidos3.js — depende de: nada — entrega: passo\n'
      else texto = texto.replace('Passo 1.', 'Passo trocado.')
      writeFileSync(file, texto)

      assert.deepEqual(gerarMissao(d).approvals, [], caso)
    }
  })
})

describe('project.mjs: relatorio', () => {
  const STAMP = '20260101090000'
  const OUTRA = '20260102090000'
  const raiz = (d) => join(d, '.rethinking')

  const spec = (d, id, goal) => {
    writeFileSync(join(raiz(d), 'plan', `spec-${id}.md`), [
      `# Spec: ${goal}`,
      '',
      '- Status: confirmada pelo usuário',
      '',
      '## Critérios de aceitação',
      '- CA1 (C1): entrega pronta',
      '',
      '## Provas',
      '- CA1 [unidade]: `node --test`',
      '',
    ].join('\n'))
  }
  const missao = (d, id, goal) => {
    const m = { goal, status: 'running', tasks: [] }
    mkdirSync(join(raiz(d), 'missions', id), { recursive: true })
    mkdirSync(join(raiz(d), 'plan'), { recursive: true })
    writeFileSync(join(raiz(d), 'missions', id, 'mission.json'), JSON.stringify(m))
    spec(d, id, goal)
    return m
  }
  const atual = (d, id, m) => {
    writeFileSync(join(raiz(d), 'mission.json'), JSON.stringify(m))
    writeFileSync(join(raiz(d), 'missions', 'current.json'), JSON.stringify({ id, ...m }))
  }

  test('T8 (CA18): com projeto, relatorio grava e imprime os caminhos da missão e do projeto', () => {
    const d = novoProjeto()
    atual(d, STAMP, missao(d, STAMP, 'entregar relatório'))
    const pid = projectId(d)

    const saida = ok(d, 'relatorio')

    const daMissao = `missions/${STAMP}/relatorio.md`
    const doProjeto = `projects/${pid}/relatorio.md`
    assert.ok(saida.includes(daMissao), saida)
    assert.ok(saida.includes(doProjeto), saida)
    assert.equal(existsSync(join(raiz(d), daMissao)), true)
    assert.equal(existsSync(join(raiz(d), doProjeto)), true)
  })

  test('T8 (CA18): --missao gera o relatório da missão pedida, não a atual', () => {
    const d = novoProjeto()
    const atualM = missao(d, STAMP, 'entregar relatório')
    atual(d, STAMP, atualM)
    missao(d, OUTRA, 'outra entrega')

    const saida = ok(d, 'relatorio', '--missao', OUTRA)

    const alvo = `missions/${OUTRA}/relatorio.md`
    assert.ok(saida.includes(alvo), saida)
    assert.equal(existsSync(join(raiz(d), alvo)), true)
    assert.equal(existsSync(join(raiz(d), `missions/${STAMP}/relatorio.md`)), false)
  })

  test('T8 (CA18): sem projeto, relatorio grava só o da missão e sai com 0', () => {
    const d = repo()
    atual(d, STAMP, missao(d, STAMP, 'só missão'))

    const r = run(d, 'relatorio')

    assert.equal(r.status, 0, r.stderr)
    const alvo = `missions/${STAMP}/relatorio.md`
    assert.ok(r.stdout.includes(alvo), r.stdout)
    assert.equal(existsSync(join(raiz(d), alvo)), true)
    assert.doesNotMatch(r.stdout, /projects\//)
    assert.equal(existsSync(join(raiz(d), 'projects')), false)
  })
})
