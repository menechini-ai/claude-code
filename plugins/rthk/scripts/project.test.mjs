import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { run as checklist } from './checklist.mjs'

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
    assert.deepEqual(notas(d), notaAntes)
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
