import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { classify, readStatus, runOpencode, safeId } from './opencode.mjs'

const ev = (o) => `${JSON.stringify(o)}\n`
const textEv = (t) => ev({ type: 'text', part: { text: t } })

describe('classify', () => {
  test('sucesso devolve o texto', () => assert.deepEqual(classify({ code: 0, stdout: textEv('feito'), stderr: '' }), { ok: true, fallback: false, reason: '', text: 'feito', tools: 0 }))
  test('conta os eventos tool_use', () => assert.equal(classify({ code: 0, stdout: `${ev({ type: 'tool_use' })}${ev({ type: 'tool_use' })}${textEv('ok')}`, stderr: '' }).tools, 2))
  test('429 no stderr com código != 0 vira fallback', () => {
    const r = classify({ code: 1, stdout: '', stderr: 'Error: 429 Too Many Requests' })
    assert.equal(r.fallback, true)
    assert.match(r.reason, /^429/)
  })
  test('evento de erro vira fallback', () => {
    const r = classify({ code: 0, stdout: ev({ type: 'error', error: { message: 'rate limit exceeded' } }), stderr: '' })
    assert.equal(r.fallback, true)
    assert.match(r.reason, /429\/limite/)
  })
  test('outro erro vira fallback com o código', () => assert.match(classify({ code: 7, stdout: '', stderr: 'boom' }).reason, /código 7: boom/))
  test('resposta vazia vira fallback', () => assert.equal(classify({ code: 0, stdout: '', stderr: '' }).reason, 'resposta vazia'))
  test('429 escrito como resposta curta vira fallback', () => assert.equal(classify({ code: 0, stdout: textEv('Error 429: rate limit'), stderr: '' }).fallback, true))
  test('texto longo que cita "quota" não é 429', () => assert.equal(classify({ code: 0, stdout: textEv(`Ajustei o quota.ts. ${'x'.repeat(500)}`), stderr: '' }).ok, true))
  test('timeout e binário ausente', () => {
    assert.equal(classify({ code: 1, stdout: '', stderr: '', timedOut: true }).reason, 'timeout')
    assert.match(classify({ code: 1, stdout: '', stderr: '', spawnError: Object.assign(new Error('x'), { code: 'ENOENT' }) }).reason, /não encontrado/)
  })
})

describe('runOpencode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-oc-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = (name, body) => {
    const p = join(dir, name)
    writeFileSync(p, `#!/bin/sh\n${body}\n`)
    chmodSync(p, 0o755)
    return p
  }
  test('binário falso com sucesso', async () => assert.equal((await runOpencode({ prompt: 'x', bin: fake('ok', `echo '{"type":"text","part":{"text":"pronto"}}'`) })).text, 'pronto'))
  test('binário falso com 429', async () => {
    const r = await runOpencode({ prompt: 'x', bin: fake('429', 'echo "429 Too Many Requests" >&2; exit 1') })
    assert.equal(r.fallback, true)
    assert.match(r.reason, /^429/)
  })
  test('timeout mata o processo', async () => assert.equal((await runOpencode({ prompt: 'x', timeoutS: 0.2, bin: fake('slow', 'sleep 5') })).reason, 'timeout'))
  test('binário inexistente', async () => assert.match((await runOpencode({ prompt: 'x', bin: join(dir, 'nao-existe') })).reason, /não encontrado/))
})

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'

import { applyTask, atomicWrite, delegate } from './opencode.mjs'

describe('worktree', () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-wt-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/x')
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  const task = join(root, '.rethinking', 'plan', 'tarefa-1.md')
  writeFileSync(task, 'faça x')
  const bin = (name, body) => {
    const p = join(root, name)
    writeFileSync(p, `#!/bin/sh\n${body}\n`)
    chmodSync(p, 0o755)
    return p
  }

  test('isola a edição, devolve o patch e só muda a árvore principal no apply', async () => {
    writeFileSync(join(root, 'sem-commit.txt'), 'teste vermelho\n') // vem junto para a worktree
    const r = await delegate({ file: task, id: '1', root, bin: bin('oc', `test -f sem-commit.txt || exit 9; echo novo > b.txt; echo '{"type":"text","part":{"text":"feito"}}'`) })
    assert.equal(r.fallback, false, r.reason)
    assert.deepEqual(r.files, ['b.txt'])
    assert.equal(existsSync(join(root, 'b.txt')), false)
    assert.equal(applyTask(root, '1').ok, true)
    assert.equal(readFileSync(join(root, 'b.txt'), 'utf8'), 'novo\n')
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '1')), false)
  })
  test('429 descarta a worktree e pede fallback', async () => {
    const r = await delegate({ file: task, id: '2', root, bin: bin('oc429', 'echo 429 Too Many Requests >&2; exit 1') })
    assert.equal(r.fallback, true)
    assert.match(r.reason, /^429/)
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '2')), false)
    assert.equal(sh('branch', '--list', 'rthk/tarefa-2').trim(), '')
  })
  test('patch que não aplica é recusado', async () => {
    const r = await delegate({ file: task, id: '3', root, bin: bin('oc3', `echo mudou > a.txt; echo '{"type":"text","part":{"text":"ok"}}'`) })
    assert.equal(r.fallback, false, r.reason)
    writeFileSync(join(root, 'a.txt'), 'conflito\n')
    assert.match(applyTask(root, '3').reason, /não aplica/)
  })
  test('atomicWrite não deixa temporário', () => {
    const f = join(root, 'x', 'y.json')
    atomicWrite(f, '{}')
    assert.equal(readFileSync(f, 'utf8'), '{}')
    assert.deepEqual(readdirSync(join(root, 'x')), ['y.json'])
  })
})

import { spawn } from 'node:child_process'

describe('id seguro para nome de worktree', () => {
  test('aceita ids simples e recusa travessia, barra, vazio e longo', () => {
    for (const ok of ['1', 'tarefa-1', 'a_b.c', 'A1']) assert.equal(safeId(ok), true, ok)
    for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', '.oculto', '-x', 'a..b', 'x'.repeat(65), undefined, 1]) {
      assert.equal(safeId(bad), false, String(bad))
    }
  })
  test('--apply, --discard e --status recusam id com travessia sem tocar em arquivos', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-id-'))
    after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, '.rethinking', 'wt', 'ok'), { recursive: true })
    for (const args of [['--apply', '..'], ['--discard', '../ok'], ['--status', 'a/b']]) {
      const r = spawnSync(process.execPath, [join(import.meta.dirname, 'opencode.mjs'), ...args], { cwd: root, encoding: 'utf8' })
      assert.equal(r.status, 2, args.join(' '))
      assert.equal(r.stdout.trim(), '')
    }
    assert.equal(existsSync(join(root, '.rethinking', 'wt', 'ok')), true)
  })
})

describe('resultado gravado e interrupção', () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-st-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/x')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  writeFileSync(join(root, '.rethinking', 'plan', 'tarefa-9.md'), 'faça')
  const fakeBin = join(root, 'bin')
  mkdirSync(fakeBin)
  const script = (body) => {
    writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\n${body}\n`)
    chmodSync(join(fakeBin, 'opencode'), 0o755)
  }
  const cli = (...args) => spawn(process.execPath, [join(import.meta.dirname, 'opencode.mjs'), ...args], { cwd: root, env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` } })
  const collect = (p) => new Promise((res) => {
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.on('close', () => res(out.trim()))
  })
  const resultPath = join(root, '.rethinking', 'plan', 'tarefa-9.resultado.json')

  test('sem resultado, status é none; processo morto vira perdido', () => {
    assert.equal(readStatus(root, '9').status, 'none')
    writeFileSync(resultPath, JSON.stringify({ status: 'running', id: '9', pid: 999999999 }))
    const r = readStatus(root, '9')
    assert.equal(r.status, 'perdido')
    assert.equal(r.fallback, true)
    rmSync(resultPath)
  })
  test('grava o resultado ao terminar e --status o devolve', async () => {
    script(`echo novo > b.txt; echo '{"type":"text","part":{"text":"feito"}}'`)
    const out = JSON.parse(await collect(cli('.rethinking/plan/tarefa-9.md')))
    assert.equal(out.fallback, false, out.reason)
    const st = JSON.parse(await collect(cli('--status', '9')))
    assert.equal(st.status, 'done')
    assert.deepEqual(st.files, ['b.txt'])
    assert.equal(st.agent, 'developer')
    assert.equal(typeof st.at, 'number')
    assert.equal(typeof st.endedAt, 'number')
    JSON.parse(await collect(cli('--discard', '9')))
    assert.equal(existsSync(resultPath), false)
  })
  test('SIGTERM mata o opencode, limpa a worktree e grava o fallback', async () => {
    script('sleep 30')
    const p = cli('.rethinking/plan/tarefa-9.md')
    const done = collect(p)
    for (let i = 0; i < 50 && readStatus(root, '9').status !== 'running'; i++) await new Promise((r) => setTimeout(r, 100))
    await new Promise((r) => setTimeout(r, 400))
    p.kill('SIGTERM')
    const out = JSON.parse(await done)
    assert.equal(out.fallback, true)
    assert.match(out.reason, /interrompido \(SIGTERM\)/)
    assert.equal(readStatus(root, '9').status, 'done')
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '9')), false)
  })
})
