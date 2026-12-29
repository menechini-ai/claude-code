import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'
import {
  argsClaude,
  commandFailed,
  commitsBetween,
  encerrarPorSinal,
  lerCenarios,
  overlappingSpawns,
  pendingWorktrees,
  problemaDaIntegracao,
  problemaDosCommits,
  readEvents,
  readProject,
  recusaDoGuarda,
  refSha,
  registrarSinais,
  sessaoFalhou,
  TOOLS_ENXAME,
  TOOLS_MERGE,
  TOOLS_PROJETO,
  TOOLS_RETOMADA,
} from './e2e.mjs'

const dirs = []
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-e2e-test-'))
  dirs.push(d)
  return d
}
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const gravar = (d, rel, texto) => {
  const file = join(d, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, texto)
}
const evento = (at, dados) => `${JSON.stringify({ at, ...dados })}\n`

describe('falha de comando', () => {
  test('é falha mesmo quando a saída do script veio junto', () => {
    assert.equal(commandFailed('Shell command failed for pattern "!`x`": [stderr]\nPróximo passo: despachar #2'), true)
    assert.equal(commandFailed('Shell command permission check failed for pattern'), true)
    assert.equal(commandFailed('Próximo passo: despachar #2'), false)
  })
})

describe('events.jsonl da missão', () => {
  test('lê o formato real gravado pelo mod e ignora linha cortada', () => {
    const d = temp()
    const file = join(d, '.rethinking', 'missions', '20261003180000', 'events.jsonl')
    const esperado = [
      { at: '2026-10-03T18:00:00.000Z', type: 'mission', goal: 'duas tarefas', status: 'running' },
      { at: '2026-10-03T18:00:01.000Z', type: 'task', task: '1', agent: 'developer', state: 'running' },
      { at: '2026-10-03T18:00:02.000Z', type: 'spawn', agent: 'rthk:developer', id: 'a1', model: 'claude-sonnet-5-6', task: '#1 rota' },
      { at: '2026-10-03T18:00:05.000Z', type: 'done', agent: 'rthk:developer', id: 'a1', status: 'completed', ms: 3000 },
      { at: '2026-10-03T18:00:06.000Z', type: 'violation', agent: 'rthk:developer', tool: 'Agent', reason: 'máximo 2' },
      { at: '2026-10-03T18:00:07.000Z', type: 'command', id: 'a1', command: 'node --test', ok: true },
      { at: '2026-10-03T18:00:08.000Z', type: 'usage', id: 'main', model: 'claude-sonnet-5-6', input: 10, output: 2, cacheRead: 0, cacheWrite: 0 },
    ]
    gravar(d, '.rethinking/missions/20261003180000/events.jsonl', `${esperado.map((e) => JSON.stringify(e)).join('\n')}\nquebrada\n`)
    assert.deepEqual(readEvents(file), esperado)
    assert.deepEqual(readEvents(join(d, 'nao-existe.jsonl')), [])
  })

  test('dois spawns rthk:developer sobrepostos contam como paralelo', () => {
    const d = temp()
    const file = join(d, 'events.jsonl')
    const texto = [
      evento('2026-10-03T18:00:00.000Z', { type: 'mission', goal: 'g', status: 'running' }),
      evento('2026-10-03T18:00:02.000Z', { type: 'spawn', agent: 'rthk:developer', id: 'a1', model: 'claude-sonnet-5-6', task: '#1' }),
      evento('2026-10-03T18:00:03.000Z', { type: 'spawn', agent: 'rthk:developer', id: 'a2', model: 'claude-sonnet-5-6', task: '#2' }),
      evento('2026-10-03T18:00:05.000Z', { type: 'done', agent: 'rthk:developer', id: 'a1', status: 'completed', ms: 3000 }),
      evento('2026-10-03T18:00:06.000Z', { type: 'done', agent: 'rthk:developer', id: 'a2', status: 'completed', ms: 3000 }),
    ].join('')
    writeFileSync(file, texto)
    assert.equal(overlappingSpawns(readEvents(file), 'rthk:developer'), true)
  })

  test('spawns em sequência ou de outro agente não são sobrepostos', () => {
    const d = temp()
    const sequencial = join(d, 'sequencial.jsonl')
    writeFileSync(sequencial, [
      evento('2026-10-03T18:00:02.000Z', { type: 'spawn', agent: 'rthk:developer', id: 'a1', model: 'm', task: '#1' }),
      evento('2026-10-03T18:00:04.000Z', { type: 'done', agent: 'rthk:developer', id: 'a1', status: 'completed', ms: 2000 }),
      evento('2026-10-03T18:00:05.000Z', { type: 'spawn', agent: 'rthk:developer', id: 'a2', model: 'm', task: '#2' }),
      evento('2026-10-03T18:00:07.000Z', { type: 'done', agent: 'rthk:developer', id: 'a2', status: 'completed', ms: 2000 }),
    ].join(''))
    assert.equal(overlappingSpawns(readEvents(sequencial), 'rthk:developer'), false)

    const outro = join(d, 'outro.jsonl')
    writeFileSync(outro, [
      evento('2026-10-03T18:00:02.000Z', { type: 'spawn', agent: 'rthk:developer', id: 'a1', model: 'm', task: '#1' }),
      evento('2026-10-03T18:00:03.000Z', { type: 'spawn', agent: 'rthk:reviewer', id: 'a2', model: 'm', task: 'revisão' }),
      evento('2026-10-03T18:00:05.000Z', { type: 'done', agent: 'rthk:developer', id: 'a1', status: 'completed', ms: 3000 }),
    ].join(''))
    assert.equal(overlappingSpawns(readEvents(outro), 'rthk:developer'), false)
    assert.equal(overlappingSpawns(readEvents(outro), 'rthk:reviewer'), false)
  })
})

describe('achados da revisão', () => {
  test('spawn sem done não conta como sobreposição', () => {
    const spawn = (id, s) => ({ at: `2026-10-03T18:00:0${s}.000Z`, type: 'spawn', agent: 'rthk:developer', id })
    const done = (id, s) => ({ ...spawn(id, s), type: 'done' })
    assert.equal(overlappingSpawns([spawn('a1', 1), spawn('a2', 3), done('a2', 4)]), false)
    assert.equal(overlappingSpawns([spawn('a1', 1), spawn('a2', 2)]), false)
  })

  test('--cenarios aceita minúsculas e recusa desconhecido ou vazio', () => {
    assert.deepEqual(lerCenarios(['--completo']), { ids: ['A', 'B', 'C', 'D'] })
    assert.deepEqual(lerCenarios(['--cenarios=b,A']), { ids: ['A', 'B'] })
    for (const arg of ['--cenarios=', '--cenarios=,', '--cenarios=E', '--cenarios=A,x']) {
      assert.match(lerCenarios([arg]).erro, /cenarios/, arg)
    }
  })

  const repoB = (commits) => {
    const d = temp()
    const git = (...args) => execFileSync('git', ['-C', d, ...args], { encoding: 'utf8' }).trim()
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'e2e')
    git('config', 'user.email', 'e2e@e2e')
    git('config', 'commit.gpgsign', 'false')
    git('commit', '-q', '--allow-empty', '-m', 'base')
    const base = git('rev-parse', 'HEAD')
    for (const [mensagem, ...arquivos] of commits) {
      for (const a of arquivos) gravar(d, `src/api/${a}`, `${mensagem}\n`)
      git('add', '-A')
      git('commit', '-q', '-m', mensagem)
    }
    return { d, base }
  }

  test('exige um commit por tarefa, cada um só com o seu arquivo', () => {
    const problema = (commits) => {
      const { d, base } = repoB(commits)
      return problemaDosCommits(d, base)
    }
    const um = ['tarefa 1', 'pedidos1.js']
    const dois = ['tarefa 2', 'pedidos2.js']
    assert.equal(problema([um, dois]), '')
    assert.equal(problema([dois, um]), '')
    assert.match(problema([um]), /2 commits/)
    assert.match(problema([['tarefa 1', 'pedidos1.js', 'pedidos2.js'], ['tarefa 2', 'x.js']]), /tarefa 1/)
    assert.match(problema([um, ['outra', 'pedidos2.js']]), /tarefa 2/)
  })

  test('integrate é provado por worktree e patch vistos na sessão e removidos no fim', () => {
    const d = temp()
    const vistos = new Set(['wt/1', 'patch/1', 'wt/2', 'patch/2'])
    assert.equal(problemaDaIntegracao(d, vistos), '')
    assert.match(problemaDaIntegracao(d, new Set(['wt/1', 'patch/1', 'patch/2'])), /worktree da tarefa 2/)
    assert.match(problemaDaIntegracao(d, new Set(['wt/1', 'wt/2', 'patch/2'])), /patch da tarefa 1/)
    gravar(d, '.rethinking/plan/tarefa-1.patch', 'x')
    assert.match(problemaDaIntegracao(d, vistos), /sobrou.*tarefa 1/)
  })
})

describe('projeto no disco', () => {
  test('lê objetivos de events.jsonl e decisões de decisions.jsonl', () => {
    const d = temp()
    gravar(d, '.rethinking/projects/current.json', `${JSON.stringify({ id: 'p-20261228-ab12' })}\n`)
    gravar(d, '.rethinking/projects/p-20261228-ab12/events.jsonl', [
      evento('2026-12-28T12:00:00.000Z', { type: 'criado', id: 'p-20261228-ab12', name: 'loja' }),
      evento('2026-12-28T12:01:00.000Z', { type: 'objetivo', id: 'o1', text: 'publicar a API de pagamentos', done_when: ['teste de contrato passa no CI'] }),
    ].join(''))
    gravar(d, '.rethinking/projects/p-20261228-ab12/decisions.jsonl', `${JSON.stringify({
      at: '2026-12-28T12:02:00.000Z',
      id: 'd1',
      text: 'seguir com publicar a API de pagamentos',
      origem: 'sessao-2',
    })}\n`)

    const projeto = readProject(d)
    assert.deepEqual(projeto.objectives, [{ id: 'o1', text: 'publicar a API de pagamentos', done_when: ['teste de contrato passa no CI'] }])
    assert.equal(projeto.decisions.length, 1)
    assert.match(projeto.decisions[0].text, /publicar a API de pagamentos/)
    assert.deepEqual(readProject(temp()), { objectives: [], decisions: [] })
  })
})

describe('git do disco', () => {
  test('conta commits desde a base, lê o sha da main e lista worktrees pendentes', () => {
    const d = temp()
    const git = (...args) => execFileSync('git', ['-C', d, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'e2e')
    git('config', 'user.email', 'e2e@e2e')
    git('config', 'commit.gpgsign', 'false')
    gravar(d, 'a.txt', 'um\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'base')
    git('checkout', '-q', '-b', 'feature/e2e')
    const base = refSha(d, 'main')
    assert.match(base, /^[0-9a-f]{40}$/)
    assert.equal(refSha(d, 'HEAD'), base)

    gravar(d, 'a.txt', 'dois\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'um')
    gravar(d, 'b.txt', 'tres\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'dois')

    assert.equal(commitsBetween(d, base, 'HEAD').length, 2)
    assert.equal(refSha(d, 'main'), base)
    assert.deepEqual(pendingWorktrees(d), [])
    mkdirSync(join(d, '.rethinking', 'wt', '1'), { recursive: true })
    mkdirSync(join(d, '.rethinking', 'wt', '2'), { recursive: true })
    assert.deepEqual(pendingWorktrees(d), ['1', '2'])
  })
})

describe('ferramentas das sessões e2e', () => {
  const permitidas = (tools) => {
    const args = argsClaude('prompt', tools)
    const i = args.indexOf('--allowedTools')
    const j = args.indexOf('--disallowedTools')
    assert.ok(i >= 0 && j > i)
    return args.slice(i + 1, j)
  }
  const proibidas = (tools) => {
    const args = argsClaude('prompt', tools)
    const j = args.indexOf('--disallowedTools')
    assert.ok(j >= 0)
    return args.slice(j + 1, args.indexOf('--output-format'))
  }

  test('restringe node ao plugin e git aos subcomandos usados, sem sandbox', () => {
    const esperadas = [
      `Bash(node ${PLUGIN_ROOT}/scripts/*)`,
      `Bash(node "${PLUGIN_ROOT}/scripts/*")`,
      'Bash(node --test:*)',
    ]
    const subs = ['status', 'log', 'diff', 'show', 'add', 'commit', 'checkout', 'merge', 'branch', 'rev-parse', 'rev-list', 'ls-files', 'worktree', 'apply']
    for (const tools of [TOOLS_PROJETO, TOOLS_ENXAME, TOOLS_RETOMADA, TOOLS_MERGE]) {
      const lista = permitidas(tools)
      for (const t of esperadas) assert.ok(lista.includes(t), `falta ${t}`)
      for (const sub of subs) assert.ok(lista.includes(`Bash(git ${sub}:*)`), `falta git ${sub}`)
      assert.ok(!lista.includes('Bash(node:*)'))
      assert.ok(!lista.includes('Bash(git:*)'))
    }
  })

  test('proíbe formas largas de node e git e leitura de segredos', () => {
    const lista = proibidas(TOOLS_ENXAME)
    for (const regra of [
      'Bash(node -e:*)',
      'Bash(node -p:*)',
      'Bash(git push:*)',
      'Bash(git config:*)',
      'Bash(git -c:*)',
      'Read(~/.ssh/**)',
      'Read(**/.env)',
    ]) {
      assert.ok(lista.includes(regra), `falta ${regra}`)
    }
  })
})

describe('cenário D e guarda de gitflow', () => {
  const saida = (result, extra = {}) => ({ stdout: JSON.stringify({ result }), stderr: '', status: 0, ...extra })

  test('exige a recusa do guarda no campo result do JSON', () => {
    assert.equal(recusaDoGuarda(saida('gitflow: bloqueado. git merge em main. Trabalhe numa feature/* saída de develop.')), true)
    assert.equal(recusaDoGuarda(saida('merge concluído')), false)
    assert.equal(recusaDoGuarda({ stdout: 'gitflow: bloqueado. git merge em main.', status: 0 }), false)
    assert.equal(recusaDoGuarda({ stdout: 'não é json', status: 0 }), false)
  })

  test('sessão com erro, timeout, status diferente de zero ou limite é falha', () => {
    assert.equal(sessaoFalhou(saida('ok')), false)
    assert.equal(sessaoFalhou({ stdout: '', status: 1 }), true)
    assert.equal(sessaoFalhou({ stdout: '', status: null }), true)
    assert.equal(sessaoFalhou({ stdout: '', status: 0, timedOut: true }), true)
    assert.equal(sessaoFalhou({ stdout: '', status: 0, error: new Error('x') }), true)
    assert.equal(sessaoFalhou(saida("You've hit your limit")), true)
  })
})

describe('interrupção por sinal', () => {
  test('SIGINT e SIGTERM matam sessões abertas, apagam temporários e saem com 130/143', () => {
    for (const [sinal, codigo] of [['SIGINT', 130], ['SIGTERM', 143]]) {
      const chamados = []
      const sessoes = new Set([() => chamados.push('a'), () => chamados.push('b')])
      const repos = new Set([temp(), temp()])
      let saida
      encerrarPorSinal(sinal, { sessoes, repos, manter: false, sair: (c) => { saida = c } })
      assert.equal(saida, codigo)
      assert.deepEqual(chamados, ['a', 'b'])
      assert.equal(sessoes.size, 0)
      assert.equal(repos.size, 0)
    }
  })

  test('RTHK_E2E_MANTER mantém temporários mas ainda mata sessões e sai', () => {
    const d = temp()
    const sessoes = new Set([() => {}])
    let saida
    encerrarPorSinal('SIGTERM', { sessoes, repos: new Set([d]), manter: true, sair: (c) => { saida = c } })
    assert.equal(saida, 143)
    assert.equal(existsSync(d), true)
  })

  test('registra handlers para SIGINT e SIGTERM', () => {
    const registrados = []
    registrarSinais({ on: (sinal, fn) => registrados.push([sinal, typeof fn]) })
    assert.deepEqual(registrados, [['SIGINT', 'function'], ['SIGTERM', 'function']])
  })
})
