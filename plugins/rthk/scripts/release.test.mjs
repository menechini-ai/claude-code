import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPTS = Object.fromEntries(
  ['project', 'scheduler', 'integrate', 'proof', 'checklist', 'attest', 'sync', 'panel'].map((nome) => [
    nome,
    fileURLToPath(new URL(`./${nome}.mjs`, import.meta.url)),
  ]),
)
const STAMP = '202601010900'
const MISSAO = '20260101090000'
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const gravar = (cwd, file, texto) => {
  mkdirSync(dirname(join(cwd, file)), { recursive: true })
  writeFileSync(join(cwd, file), texto)
}
const lerJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const git = (cwd, ...args) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const commitar = (cwd, msg) => {
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '-m', msg)
}
const repo = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-release-'))
  dirs.push(d)
  git(d, 'init', '-q', '-b', 'main')
  git(d, 'config', 'user.name', 't')
  git(d, 'config', 'user.email', 't@t')
  git(d, 'config', 'commit.gpgsign', 'false')
  gravar(d, '.gitignore', '.rethinking/\n')
  return d
}

const rodar = (cwd, nome, ...args) => spawnSync(process.execPath, [SCRIPTS[nome], ...args], { cwd, encoding: 'utf8' })
const ok = (cwd, nome, ...args) => {
  const r = rodar(cwd, nome, ...args)
  assert.equal(r.status, 0, `${nome} ${args.join(' ')}: ${r.stderr || r.stdout}`)
  return r.stdout
}
const json = (cwd, nome, ...args) => JSON.parse(ok(cwd, nome, ...args).trim())
const okStdin = (cwd, nome, args, input) => {
  const r = spawnSync(process.execPath, [SCRIPTS[nome], ...args], { cwd, encoding: 'utf8', input })
  assert.equal(r.status, 0, `${nome} ${args.join(' ')}: ${r.stderr || r.stdout}`)
  return r.stdout
}
const rethinking = (d, ...partes) => join(d, '.rethinking', ...partes)

const hashes = (d) => {
  const raiz = rethinking(d)
  const out = new Map()
  for (const e of readdirSync(raiz, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue
    const file = join(e.parentPath, e.name)
    out.set(relative(raiz, file), createHash('sha256').update(readFileSync(file)).digest('hex'))
  }
  return out
}

const gravarMissao = (d, mission) => {
  mkdirSync(rethinking(d, 'missions', MISSAO), { recursive: true })
  writeFileSync(rethinking(d, 'mission.json'), JSON.stringify(mission, null, 2))
  writeFileSync(rethinking(d, 'missions', MISSAO, 'mission.json'), JSON.stringify(mission, null, 2))
  writeFileSync(rethinking(d, 'missions', 'current.json'), JSON.stringify({ id: MISSAO, goal: mission.goal, status: mission.status }))
}

describe('release 0.5.0: fluxo ponta a ponta', () => {
  test('T1a/CA1: projeto, delegação, integração, prova e fim em processo novo', { timeout: 60000 }, () => {
    const d = repo()
    gravar(d, 'src/api/pedidos1.js', "export const listar = () => ['pedido']\n")
    gravar(d, 'src/api/pedidos2.js', 'export const criar = () => ({ id: 1 })\n')
    commitar(d, 'base')
    git(d, 'checkout', '-q', '-b', 'feature/x')

    ok(d, 'project', 'init', '--nome', 'loja')
    ok(d, 'project', 'objetivo', 'entregar rotas de pedidos', '--pronto', 'as duas tarefas integradas')
    ok(d, 'project', 'delegar', 'o1', '--owner', 'backend', '--resultado', 'entregar rotas de pedidos',
      '--criterio', 'roda node --test', '--prova', 'node --test', '--escopo', 'src/api/**', '--entrega', 'rotas')

    const spec = `.rethinking/plan/spec-${STAMP}.md`
    gravar(d, spec, [
      '# Spec: entregar rotas de pedidos',
      '',
      '- Status: confirmada pelo usuário',
      '- Delegação: d1',
      '',
      '## Critérios de aceitação',
      '- CA1 (C1): `node --test` passa para as duas rotas',
      '',
      '## Tarefas',
      '- [ ] 1. Rota de listagem — arquivos: src/api/pedidos1.js — depende de: nada — entrega: listar',
      '- [ ] 2. Rota de criação — arquivos: src/api/pedidos2.js — depende de: nada — entrega: criar',
      '',
      '## Provas',
      '- CA1 [unidade]: `node --test`',
      '',
    ].join('\n'))

    const missaoInicial = JSON.parse(ok(d, 'project', 'delegacao-missao', 'd1', '--spec', spec).trim())
    assert.equal(missaoInicial.delegationId, 'd1')
    gravarMissao(d, missaoInicial)
    assert.deepEqual(json(d, 'scheduler'), { ready: ['1', '2'], waiting: [] })

    const base = git(d, 'rev-parse', 'HEAD')
    for (const [id, arquivo, texto] of [
      ['1', 'src/api/pedidos1.js', "export const listar = () => ['a', 'b']\n"],
      ['2', 'src/api/pedidos2.js', 'export const criar = (id) => ({ id })\n'],
    ]) {
      const criada = json(d, 'integrate', 'criar', id, '--arquivos', arquivo)
      assert.equal(criada.ok, true, criada.reason)
      gravar(rethinking(d, 'wt', id), arquivo, texto)
      const coletada = json(d, 'integrate', 'coletar', id)
      assert.equal(coletada.ok, true, coletada.reason)
    }
    for (const id of ['1', '2']) {
      const r = json(d, 'integrate', 'integrar', id, '--verificar', 'true', '--mensagem', `tarefa ${id}`)
      assert.equal(r.ok, true, r.reason)
    }
    assert.equal(git(d, 'rev-list', '--count', `${base}..HEAD`), '2')
    assert.equal(git(d, 'log', '-1', '--format=%s'), 'tarefa 2')
    for (const id of ['1', '2']) {
      assert.equal(existsSync(rethinking(d, 'wt', id)), false, `worktree ${id}`)
      assert.equal(existsSync(rethinking(d, 'plan', `tarefa-${id}.patch`)), false, `patch ${id}`)
      assert.equal(existsSync(rethinking(d, 'plan', `tarefa-${id}.wt.json`)), false, `registro ${id}`)
    }

    const missaoFinal = {
      ...missaoInicial,
      status: 'done',
      phase: 'entrega',
      tasks: missaoInicial.tasks.map((t) => ({ ...t, state: 'done' })),
      result: 'as duas rotas foram integradas em commits separados',
      verificacoes: [{ comando: 'node --test', resultado: 'ok' }],
      requests: [{ pedido: 'entregar rotas de pedidos', onde: 'src/api/pedidos1.js, src/api/pedidos2.js' }],
    }
    gravarMissao(d, missaoFinal)

    okStdin(d, 'proof', ['registrar'], JSON.stringify({ kind: 'command', command: 'node --test', ok: true, origin: 'release.test' }))
    okStdin(d, 'proof', ['conferir'], JSON.stringify(missaoFinal))

    gravar(d, `.rethinking/plan/review-${STAMP}.md`, [
      '# Revisão: entregar rotas de pedidos',
      '',
      '- Veredito: PASS',
      '',
      '## Critérios de aceitação',
      '| CA | Atendido | Evidência |',
      '| --- | --- | --- |',
      '| CA1 | sim | src/api/pedidos1.js:1 |',
      '',
      '## Nível',
      '- N1: sim — nomes e estrutura seguem os scripts vizinhos',
      '- N2: sim — arquivos ficam em src/api, como as demais rotas',
      '- N3: sim — o fluxo está descrito no relatório da missão',
      '- N4: sim — o diff tem só src/api/pedidos1.js e src/api/pedidos2.js',
      '- N5: sim — nada a refazer na forma',
      '',
    ].join('\n'))
    const atestado = json(d, 'attest', '--json')
    assert.equal(atestado.ok, true, atestado.reason)
    assert.match(ok(d, 'checklist'), /Nota do checklist: 100\/100/)

    ok(d, 'project', 'delegacao-estado', 'd1', 'verifying')
    ok(d, 'project', 'delegacao-estado', 'd1', 'done', '--evidencia', 'dois commits integrados')
    ok(d, 'project', 'objetivo-estado', 'o1', 'done', '--evidencia', 'as duas rotas integradas')
    assert.match(ok(d, 'project', 'init', '--importar'), /missões importadas: 1/)
    const mostrando = ok(d, 'project', 'mostrar')
    assert.match(mostrando, /- o1 \[done\] entregar rotas de pedidos/)
    assert.match(mostrando, /- d1 \[done\]/)
    assert.match(mostrando, new RegExp(`- ${MISSAO} \\[done\\]`))
    const projetoId = lerJson(rethinking(d, 'projects', 'current.json')).id

    const caminhos = ok(d, 'project', 'relatorio').trim().split('\n')
    assert.ok(caminhos.some((c) => c.endsWith(`missions/${MISSAO}/relatorio.md`)), caminhos.join('\n'))
    assert.ok(caminhos.some((c) => c.endsWith(`projects/${projetoId}/relatorio.md`)), caminhos.join('\n'))
    assert.ok(existsSync(rethinking(d, 'missions', MISSAO, 'relatorio.md')))
    assert.ok(existsSync(rethinking(d, 'projects', projetoId, 'relatorio.md')))

    const painel = json(d, 'panel', '--missao', MISSAO)
    assert.equal(painel.missaoId, MISSAO)
    assert.equal(painel.missoes.status, 'done')
    assert.equal(painel.missoes.criterios.find((c) => c.id === 'CA1')?.estado, 'provado')

    const inicio = JSON.parse(okStdin(d, 'sync', [], JSON.stringify({ hook_event_name: 'SessionStart', cwd: d })))
    const contexto = inicio.hookSpecificOutput.additionalContext
    assert.match(contexto, /Projeto loja/)
    assert.ok(contexto.includes(projetoId), contexto)
  })
})

describe('release 0.5.0: queda no integrar', () => {
  test('T1b/CA2: integrar morto na verificação não commita e a nova tentativa manda reverter', { timeout: 30000 }, async () => {
    const d = repo()
    gravar(d, 'a.txt', 'um\n')
    commitar(d, 'base')
    git(d, 'checkout', '-q', '-b', 'feature/x')
    gravar(d, '.rethinking/mission.json', JSON.stringify({ goal: 'queda no integrar', status: 'running', tasks: [] }))
    const antes = git(d, 'rev-parse', 'HEAD')
    assert.equal(json(d, 'integrate', 'criar', '1', '--arquivos', 'a.txt').ok, true)
    gravar(rethinking(d, 'wt', '1'), 'a.txt', 'mudou\n')
    assert.equal(json(d, 'integrate', 'coletar', '1').ok, true)
    const patch = rethinking(d, 'plan', 'tarefa-1.patch')

    const morte = rodar(d, 'integrate', 'integrar', '1', '--verificar', 'kill -9 $PPID', '--mensagem', 'tarefa 1')
    assert.equal(morte.status, null)
    assert.equal(morte.signal, 'SIGKILL')
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(readFileSync(join(d, 'a.txt'), 'utf8'), 'mudou\n')

    const trava = lerJson(rethinking(d, 'integracao.lock'))
    await sleep(Math.max(0, trava.until - Date.now()) + 200)

    const r = json(d, 'integrate', 'integrar', '1', '--verificar', 'true', '--mensagem', 'tarefa 1')
    assert.equal(r.ok, false)
    assert.match(r.reason, /mudança local/)
    assert.match(r.proximo, /git apply -R/)
    assert.ok(r.proximo.includes(patch), r.proximo)
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(readFileSync(join(d, 'a.txt'), 'utf8'), 'mudou\n')
    assert.equal(existsSync(patch), true)
    assert.equal(existsSync(rethinking(d, 'wt', '1')), true)
  })
})

describe('release 0.5.0: migração da 0.4.3', () => {
  test('T1c/CA3: init --importar mantém o sha256 de todo arquivo anterior e só cria projects/', () => {
    const d = repo()
    const FIXTURE_043 = {
      'mission.json': `${JSON.stringify({ goal: 'objetivo da 0.4.3', status: 'done', tasks: [] }, null, 2)}\n`,
      'plan/spec-202612170900.md': [
        '# Spec: missão da 0.4.3',
        '',
        '- Carimbo: 202612170900',
        '- Status: confirmada pelo usuário',
        '',
        '## Critérios de aceitação',
        '- CA1 (C1): `node --test` passa',
        '',
        '## Tarefas',
        '- [x] 1. Fazer — arquivos: a.js — depende de: nada — entrega: a.js',
        '',
      ].join('\n'),
      'plan/design-202612170900.md': '# Design: missão da 0.4.3\n\nDecisão registrada.\n',
      'plan/review-202612170900.md': '# Revisão: missão da 0.4.3\n\n- Veredito: PASS\n',
      'plan/tarefa-1.wt.json': `${JSON.stringify({ id: '1', goal: 'objetivo da 0.4.3', files: ['a.js'], base: 'abc', branch: 'feature/x', at: 1 })}\n`,
      'missions/20261217090000/mission.json': `${JSON.stringify({ goal: 'missão antiga da 0.4.3', status: 'done', tasks: [{ id: '1', title: 'Fazer', agent: 'developer', state: 'done', depends: [] }] }, null, 2)}\n`,
      'missions/20261217090000/evidence.jsonl': `${JSON.stringify({ criterio: 'CA1', tipo: 'unidade', comando: 'node --test', resultado: 'ok', quando: '2026-12-17T09:00:00.000Z', origem: 'lead' })}\n`,
    }
    for (const [rel, texto] of Object.entries(FIXTURE_043)) gravar(d, `.rethinking/${rel}`, texto)
    const antes = hashes(d)

    ok(d, 'project', 'init', '--importar')

    const depois = hashes(d)
    for (const [rel, sha] of antes) assert.equal(depois.get(rel), sha, rel)
    const novos = [...depois.keys()].filter((rel) => !antes.has(rel))
    assert.ok(novos.length > 0)
    for (const rel of novos) assert.match(rel, /^projects\//, rel)
    assert.deepEqual(json(d, 'project', 'mostrar', '--json').missions, [
      { id: '20261217090000', goal: 'missão antiga da 0.4.3', state: 'done' },
    ])
  })
})
