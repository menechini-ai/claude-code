import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, test } from 'node:test'

import { commandFailed, commitsBetween, overlappingSpawns, pendingWorktrees, readEvents, readProject, refSha } from './e2e.mjs'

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
const linhas = (lista) => lista.map((e) => JSON.stringify(e)).join('\n') + '\n'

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
