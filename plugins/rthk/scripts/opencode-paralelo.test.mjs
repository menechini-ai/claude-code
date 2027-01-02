import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

const script = join(import.meta.dirname, 'opencode.mjs')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function criarRepo(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/x')
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  return root
}

// Escreve um arquivo com o nome da worktree (basename do cwd), para cada tarefa ter o seu.
function binFalso(root) {
  const dir = join(root, 'bin')
  mkdirSync(dir, { recursive: true })
  const p = join(dir, 'opencode')
  writeFileSync(
    p,
    [
      '#!/bin/sh',
      'id=$(basename "$PWD")',
      'echo "ok $id" > "f$id.txt"',
      `echo '{"type":"tool_use"}'`,
      `echo '{"type":"text","part":{"text":"feito"}}'`,
      '',
    ].join('\n'),
  )
  chmodSync(p, 0o755)
  return dir
}

function rodar(root, binDir, args) {
  const child = spawn(process.execPath, [script, ...args], { cwd: root, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` } })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (d) => (stdout += d))
  child.stderr.on('data', (d) => (stderr += d))
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr })))
  return { child, done }
}

describe('T9: trava de worktree no opencode', () => {
  const root = criarRepo('rthk-trava-')
  after(() => rmSync(root, { recursive: true, force: true }))
  const binDir = binFalso(root)

  test('CA16: com .rethinking/worktree.lock ocupada, a worktree só surge depois de liberar', { timeout: 30000 }, async () => {
    const id = 't9'
    writeFileSync(join(root, '.rethinking', 'plan', `tarefa-${id}.md`), `faça x\narquivos: f${id}.txt\n`)
    const lock = join(root, '.rethinking', 'worktree.lock')
    writeFileSync(lock, JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token: 'teste' }))
    const status = join(root, '.rethinking', 'plan', `tarefa-${id}.resultado.json`)
    const wt = join(root, '.rethinking', 'wt', id)

    const { done } = rodar(root, binDir, [`.rethinking/plan/tarefa-${id}.md`])
    let antes
    let r
    try {
      for (let i = 0; i < 100 && !existsSync(status); i++) await sleep(50)
      assert.equal(existsSync(status), true, 'o processo não gravou o resultado running')
      await sleep(300)
      antes = existsSync(wt)
    } finally {
      rmSync(lock, { force: true })
      r = await done
    }

    assert.equal(antes, false, 'a worktree foi criada com .rethinking/worktree.lock ocupada')
    assert.equal(r.code, 0, r.stderr)
    const out = JSON.parse(r.stdout)
    assert.equal(out.fallback, false, out.reason)
    assert.deepEqual(out.files, [`f${id}.txt`])
  })
})

describe('R7: trava de worktree protege --discard e --apply', () => {
  const root = criarRepo('rthk-r7-')
  after(() => rmSync(root, { recursive: true, force: true }))
  const binDir = binFalso(root)
  const lock = join(root, '.rethinking', 'worktree.lock')
  const prender = () =>
    writeFileSync(lock, JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token: 'teste' }))

  async function executar(id) {
    writeFileSync(join(root, '.rethinking', 'plan', `tarefa-${id}.md`), `faça x\narquivos: f${id}.txt\n`)
    const r = await rodar(root, binDir, [`.rethinking/plan/tarefa-${id}.md`]).done
    assert.equal(r.code, 0, r.stderr)
    const out = JSON.parse(r.stdout)
    assert.equal(out.fallback, false, out.reason)
    assert.equal(existsSync(join(root, '.rethinking', 'wt', id)), true)
    return id
  }

  test('com a trava ocupada, --discard não remove a worktree até liberar', { timeout: 30000 }, async () => {
    const id = await executar('r7d')
    const wt = join(root, '.rethinking', 'wt', id)
    prender()
    let terminou = false
    const { done } = rodar(root, binDir, ['--discard', id])
    done.then(() => {
      terminou = true
    })
    try {
      await sleep(400)
      assert.equal(existsSync(wt), true, 'a worktree foi removida com a trava ocupada')
      assert.equal(terminou, false, '--discard não esperou a trava')
    } finally {
      rmSync(lock, { force: true })
    }
    const r = await done
    assert.equal(r.code, 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).ok, true)
    assert.equal(existsSync(wt), false)
  })

  test('com a trava ocupada, --apply não muda a árvore principal até liberar', { timeout: 30000 }, async () => {
    const id = await executar('r7a')
    const principal = join(root, `f${id}.txt`)
    prender()
    let terminou = false
    const { done } = rodar(root, binDir, ['--apply', id])
    done.then(() => {
      terminou = true
    })
    try {
      await sleep(400)
      assert.equal(existsSync(principal), false, 'a árvore principal mudou com a trava ocupada')
      assert.equal(terminou, false, '--apply não esperou a trava')
    } finally {
      rmSync(lock, { force: true })
    }
    const r = await done
    assert.equal(r.code, 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).ok, true)
    assert.equal(existsSync(principal), true)
  })
})

describe('T10: 10 execuções simultâneas de opencode.mjs', () => {
  const root = criarRepo('rthk-dez-')
  after(() => rmSync(root, { recursive: true, force: true }))
  const binDir = binFalso(root)

  test('CA17: dez delegações concorrentes terminam com fallback false', { timeout: 60000 }, async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `p${i + 1}`)
    for (const id of ids) {
      writeFileSync(join(root, '.rethinking', 'plan', `tarefa-${id}.md`), `faça ${id}\narquivos: f${id}.txt\n`)
    }
    const execs = ids.map((id) => rodar(root, binDir, [`.rethinking/plan/tarefa-${id}.md`]))
    const resultados = await Promise.all(execs.map((e) => e.done))

    resultados.forEach((r, i) => {
      const id = ids[i]
      assert.equal(r.code, 0, `${id}: ${r.stderr}`)
      const out = JSON.parse(r.stdout)
      assert.equal(out.fallback, false, `${id}: ${out.reason}`)
      assert.deepEqual(out.files, [`f${id}.txt`], id)
    })
  })
})
