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
  test('sucesso devolve o texto', () => assert.deepEqual(classify({ code: 0, stdout: `${ev({ type: 'tool_use' })}${textEv('feito')}`, stderr: '' }), { ok: true, fallback: false, reason: '', text: 'feito', tools: 1 }))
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
  test('texto sem uso de ferramenta vira fallback', () => {
    const r = classify({ code: 0, stdout: textEv('resposta qualquer'), stderr: '' })
    assert.equal(r.ok, false)
    assert.equal(r.fallback, true)
    assert.match(r.reason, /resposta sem uso de ferramenta/)
  })
  test('429 escrito como resposta curta vira fallback', () => assert.equal(classify({ code: 0, stdout: textEv('Error 429: rate limit'), stderr: '' }).fallback, true))
  test('texto longo que cita "quota" não é 429', () => assert.equal(classify({ code: 0, stdout: `${ev({ type: 'tool_use' })}${textEv(`Ajustei o quota.ts. ${'x'.repeat(500)}`)}`, stderr: '' }).ok, true))
  test('timeout e binário ausente', () => {
    assert.equal(classify({ code: 1, stdout: '', stderr: '', timedOut: true }).reason, 'timeout')
    assert.match(classify({ code: 1, stdout: '', stderr: '', spawnError: Object.assign(new Error('x'), { code: 'ENOENT' }) }).reason, /não encontrado/)
  })
})

describe('runOpencode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-oc-'))
  const pidFile = join(dir, 'neto.pid')
  after(() => {
    try {
      const p = Number(readFileSync(pidFile, 'utf8').trim())
      if (p) process.kill(p, 'SIGKILL')
    } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  const fake = (name, body) => {
    const p = join(dir, name)
    writeFileSync(p, `#!/bin/sh\n${body}\n`)
    chmodSync(p, 0o755)
    return p
  }
  test('binário falso com sucesso', async () => assert.equal((await runOpencode({ prompt: 'x', bin: fake('ok', `echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"pronto"}}'`) })).text, 'pronto'))
  test('binário falso com 429', async () => {
    const r = await runOpencode({ prompt: 'x', bin: fake('429', 'echo "429 Too Many Requests" >&2; exit 1') })
    assert.equal(r.fallback, true)
    assert.match(r.reason, /^429/)
  })
  test('timeout mata o processo', async () => assert.equal((await runOpencode({ prompt: 'x', timeoutS: 0.2, bin: fake('slow', 'sleep 5') })).reason, 'timeout'))
  test('timeout mata o processo neto', { timeout: 15000 }, async () => {
    const bin = fake('kill-group', `trap '' TERM; sleep 30 & echo $! > "${pidFile}"; wait`)
    let pid
    try {
      assert.equal((await runOpencode({ prompt: 'x', bin, timeoutS: 0.3 })).reason, 'timeout')
      let morto = false
      for (let i = 0; i < 30 && !morto; i++) {
        try {
          pid = Number(readFileSync(pidFile, 'utf8').trim())
          process.kill(pid, 0)
        } catch {
          morto = Number.isInteger(pid) && pid > 0
        }
        if (!morto) await new Promise((r) => setTimeout(r, 100))
      }
      assert.equal(morto, true, 'processo neto continua vivo após o timeout')
    } finally {
      try {
        const p = pid ?? Number(readFileSync(pidFile, 'utf8').trim())
        if (p) process.kill(p, 'SIGKILL')
      } catch {}
    }
  })
  test('timeout mata o neto que ignora SIGTERM mesmo com o pai já fechado', { timeout: 15000 }, async () => {
    const netoFile = join(dir, 'neto-solto.pid')
    const bin = fake('kill-orfao', `(trap '' TERM; exec sleep 30) >/dev/null 2>&1 & echo $! > "${netoFile}"; wait`)
    let pid
    try {
      assert.equal((await runOpencode({ prompt: 'x', bin, timeoutS: 0.3 })).reason, 'timeout')
      pid = Number(readFileSync(netoFile, 'utf8').trim())
      assert.ok(Number.isInteger(pid) && pid > 0)
      const vivo = () => {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      }
      for (let i = 0; i < 30 && vivo(); i++) await new Promise((r) => setTimeout(r, 100))
      assert.equal(vivo(), false, 'processo neto continua vivo após o timeout')
    } finally {
      try {
        const p = pid ?? Number(readFileSync(netoFile, 'utf8').trim())
        if (p) process.kill(p, 'SIGKILL')
      } catch {}
    }
  })
  test('binário inexistente', async () => assert.match((await runOpencode({ prompt: 'x', bin: join(dir, 'nao-existe') })).reason, /não encontrado/))
})

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'

import { applyTask, atomicWrite, createWorktree, delegate } from './opencode.mjs'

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
    const r = await delegate({ file: task, id: '1', root, bin: bin('oc', `test -f sem-commit.txt || exit 9; echo novo > b.txt; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`) })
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
    const r = await delegate({ file: task, id: '3', root, bin: bin('oc3', `echo mudou > a.txt; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"ok"}}'`) })
    assert.equal(r.fallback, false, r.reason)
    writeFileSync(join(root, 'a.txt'), 'conflito\n')
    assert.match(applyTask(root, '3').reason, /não aplica/)
  })
  test('discard com worktree travada reporta leftovers e preserva o patch', async () => {
    const r = await delegate({
      file: task,
      id: '4',
      root,
      bin: bin('oc4', `echo novo4 > b4.txt; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`),
    })
    assert.equal(r.fallback, false, r.reason)
    const solto = join(root, '.rethinking', 'wt', '4', 'nao-commitado.txt')
    writeFileSync(solto, 'trabalho\n')
    sh('worktree', 'lock', '.rethinking/wt/4')
    try {
      const p = spawnSync(process.execPath, [join(import.meta.dirname, 'opencode.mjs'), '--discard', '4'], { cwd: root, encoding: 'utf8' })
      const out = JSON.parse(p.stdout.trim())
      assert.equal(out.ok, false)
      assert.ok(Array.isArray(out.leftovers))
      assert.ok(out.leftovers.includes('rthk/tarefa-4'))
      assert.ok(out.leftovers.some((l) => l.endsWith(join('.rethinking', 'wt', '4'))))
      assert.equal(existsSync(solto), true)
      assert.equal(existsSync(join(root, '.rethinking', 'plan', 'tarefa-4.patch')), true)
    } finally {
      try { sh('worktree', 'unlock', '.rethinking/wt/4') } catch {}
      try { sh('worktree', 'remove', '--force', '.rethinking/wt/4') } catch {}
      try { sh('branch', '-D', 'rthk/tarefa-4') } catch {}
      try { rmSync(join(root, '.rethinking', 'plan', 'tarefa-4.patch'), { force: true }) } catch {}
    }
  })
  const limparTravada = (id) => {
    for (const args of [['worktree', 'unlock', `.rethinking/wt/${id}`], ['worktree', 'remove', '--force', `.rethinking/wt/${id}`], ['branch', '-D', `rthk/tarefa-${id}`]]) {
      try { sh(...args) } catch {}
    }
    rmSync(join(root, '.rethinking', 'plan', `tarefa-${id}.patch`), { force: true })
  }
  test('apply com worktree travada aplica e avisa o que sobrou', async () => {
    try {
      const r = await delegate({ file: task, id: '10', root, bin: bin('oc10', `echo novo10 > b10.txt; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`) })
      assert.equal(r.fallback, false, r.reason)
      sh('worktree', 'lock', '.rethinking/wt/10')
      const p = spawnSync(process.execPath, [join(import.meta.dirname, 'opencode.mjs'), '--apply', '10'], { cwd: root, encoding: 'utf8' })
      const out = JSON.parse(p.stdout.trim())
      assert.equal(out.ok, true, out.reason)
      assert.match(out.aviso ?? '', /sobrou: .*rthk\/tarefa-10/)
    } finally {
      limparTravada('10')
    }
  })
  test('fallback com worktree travada põe a sobra no reason', async () => {
    try {
      const r = await delegate({ file: task, id: '11', root, bin: bin('oc11', 'git worktree lock . || exit 9; echo 429 Too Many Requests >&2; exit 1') })
      assert.equal(r.fallback, true)
      assert.match(r.reason, /^429.*sobrou: .*rthk\/tarefa-11/)
    } finally {
      limparTravada('11')
    }
  })
  const planDir = join(root, '.rethinking', 'plan')
  const comTarefa = async (id, texto, cmd) => {
    const file = join(planDir, `tarefa-${id}.md`)
    writeFileSync(file, texto)
    const r = await delegate({ file, id, root, bin: bin(`oc${id}`, `${cmd}; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`) })
    assert.equal(r.fallback, false, r.reason)
    return applyTask(root, id)
  }
  test('apply recusa arquivo fora da linha arquivos:', async () => {
    const r = await comTarefa('5', 'faça x\narquivos: c1.txt\n', 'echo um > c1.txt; echo dois > c2.txt')
    assert.equal(r.ok, false)
    assert.match(r.reason, /c2\.txt/)
    assert.equal(existsSync(join(root, 'c1.txt')), false)
    assert.equal(existsSync(join(root, 'c2.txt')), false)
    assert.equal(existsSync(join(planDir, 'tarefa-5.patch')), true)
  })
  test('apply recusa rename cuja origem está fora da lista', async () => {
    const r = await comTarefa('6', 'faça x\narquivos: novo.txt\n', 'mv a.txt novo.txt')
    assert.equal(r.ok, false)
    assert.match(r.reason, /a\.txt/)
  })
  test('tarefa sem linha arquivos: aplica com aviso', async () => {
    const r = await comTarefa('7', 'faça x\n', 'echo tres > c3.txt')
    assert.equal(r.ok, true, r.reason)
    assert.match(r.aviso ?? '', /sem linha arquivos:/)
  })
  test('apply recusa arquivo fora da linha - arquivos:', async () => {
    const r = await comTarefa('8', 'faça x\n- arquivos: d1.txt\n', 'echo um > d1.txt; echo dois > d2.txt')
    assert.equal(r.ok, false)
    assert.match(r.reason, /d2\.txt/)
    assert.equal(existsSync(join(root, 'd2.txt')), false)
  })
  test('T4: segundo createWorktree do mesmo id lança sem apagar a worktree nem o patch', () => {
    const wt = createWorktree(root, '20')
    writeFileSync(join(wt, 'trabalho.txt'), 'não commitado\n')
    assert.throws(() => createWorktree(root, '20'))
    assert.equal(readFileSync(join(wt, 'trabalho.txt'), 'utf8'), 'não commitado\n')

    const pendente = join(planDir, 'tarefa-21.patch')
    writeFileSync(pendente, 'patch pendente\n')
    assert.throws(() => createWorktree(root, '21'))
    assert.equal(readFileSync(pendente, 'utf8'), 'patch pendente\n')
  })
  test('T5: arquivo commitado dentro da worktree entra no patch', async () => {
    const r = await delegate({ file: task, id: '22', root, bin: bin('oc22', `echo commitado > c22.txt; git add c22.txt; git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q -m agente; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`) })
    assert.equal(r.fallback, false, r.reason)
    assert.deepEqual(r.files, ['c22.txt'])
    assert.match(readFileSync(r.patch, 'utf8'), /c22\.txt/)
  })
  test('createWorktree ignora worktree git aninhada e não rastreada', () => {
    sh('worktree', 'add', '-q', '-b', 'aninhada', '.claude/worktrees/x')
    writeFileSync(join(root, 'solto.txt'), 'solto\n')
    try {
      const wt = createWorktree(root, '23')
      assert.equal(readFileSync(join(wt, 'solto.txt'), 'utf8'), 'solto\n')
    } finally {
      sh('worktree', 'remove', '--force', '.claude/worktrees/x')
      sh('branch', '-D', 'aninhada')
      rmSync(join(root, 'solto.txt'), { force: true })
    }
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
    script(`echo novo > b.txt; echo '{"type":"tool_use"}'; echo '{"type":"text","part":{"text":"feito"}}'`)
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
    const netoFile = join(root, '.rethinking', 'neto.pid')
    script(`sleep 30 & echo $! > "${netoFile}"; wait`)
    const neto = () => (existsSync(netoFile) ? Number(readFileSync(netoFile, 'utf8').trim()) : 0)
    const vivo = (pid) => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    after(() => {
      const pid = neto()
      if (pid && vivo(pid)) process.kill(pid, 'SIGKILL')
    })
    const p = cli('.rethinking/plan/tarefa-9.md')
    const done = collect(p)
    for (let i = 0; i < 50 && readStatus(root, '9').status !== 'running'; i++) await new Promise((r) => setTimeout(r, 100))
    for (let i = 0; i < 50 && !neto(); i++) await new Promise((r) => setTimeout(r, 100))
    const pid = neto()
    assert.ok(pid > 0, 'o opencode falso não gravou o PID do neto')
    p.kill('SIGTERM')
    const out = JSON.parse(await done)
    assert.equal(out.fallback, true)
    assert.match(out.reason, /interrompido \(SIGTERM\)/)
    assert.equal(readStatus(root, '9').status, 'done')
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '9')), false)
    for (let i = 0; i < 30 && vivo(pid); i++) await new Promise((r) => setTimeout(r, 100))
    assert.equal(vivo(pid), false, 'processo neto continua vivo após o SIGTERM')
  })
})

import * as opencode from './opencode.mjs'

describe('arquivos permitidos', () => {
  test('allowedFiles: sem linha é null, linha vazia é [] e tira crases e ./', () => {
    assert.equal(opencode.allowedFiles('faça x'), null)
    assert.deepEqual(opencode.allowedFiles('faça x\narquivos:\n'), [])
    assert.deepEqual(opencode.allowedFiles('faça x\n  Arquivos: `a.js`, ./b/c.js, `./d.js`\nfim'), ['a.js', 'b/c.js', 'd.js'])
    assert.deepEqual(opencode.allowedFiles('arquivos: a.js\narquivos: b.js'), ['a.js'])
  })
  test('allowedFiles aceita marcador de lista, negrito e "arquivos permitidos"', () => {
    for (const linha of ['- arquivos: a.js', '**arquivos:** a.js', 'Arquivos permitidos: a.js', '* **Arquivos permitidos**: a.js']) {
      assert.deepEqual(opencode.allowedFiles(`faça x\n${linha}\nfim`), ['a.js'], linha)
    }
    assert.deepEqual(opencode.allowedFiles('- arquivos: **a.js**, **`b.js`**'), ['a.js', 'b.js'])
    assert.deepEqual(opencode.allowedFiles('**arquivos:** src/**, **/a.js'), ['src/**', '**/a.js'])
  })
  test('allowedFiles ignora menção no meio da linha', () => {
    assert.equal(opencode.allowedFiles('edite os arquivos: a.js\nveja - arquivos: b.js'), null)
  })
  test('outsideAllowed devolve só o que está fora da lista', () => {
    assert.deepEqual(opencode.outsideAllowed(['src/x/y.js'], ['src/**']), [])
    assert.deepEqual(opencode.outsideAllowed(['a.js', 'b/a.js'], ['a.js']), ['b/a.js'])
    assert.deepEqual(opencode.outsideAllowed(['a.js'], []), ['a.js'])
  })
})

describe('T6: Agent not found pede id novo', () => {
  test('CA9: falha com Agent not found mantém fallback e ganha a dica', () => {
    const casos = [
      classify({ code: 0, stdout: ev({ type: 'error', error: { message: 'Agent not found: "rthk-developer"' } }), stderr: '' }),
      classify({ code: 1, stdout: '', stderr: 'Error: Agent not found: "rthk-developer"' }),
    ]
    for (const r of casos) {
      assert.equal(r.fallback, true)
      assert.match(r.reason, /Agent not found/)
      assert.match(r.reason, /use um id novo/)
    }
    const porTexto = classify({ code: 0, stdout: textEv('Agent not found: "rthk-developer"'), stderr: '' })
    assert.equal(porTexto.fallback, true)
    assert.match(porTexto.reason, /use um id novo/)
    assert.doesNotMatch(classify({ code: 7, stdout: '', stderr: 'boom' }).reason, /use um id novo/)
  })
})

describe('T18: log do que o opencode fez', () => {
  const toolEv = (tool, input) => ev({ type: 'tool_use', part: { tool, state: { input } } })
  test('registra ferramenta e arquivo ou comando, mascara segredo e aceita campo ausente', () => {
    const stdout = [
      toolEv('read', { path: '/tmp/a.txt' }),
      toolEv('shell', { command: 'curl -H "Authorization: Bearer abc123" https://x' }),
      toolEv('shell', { command: 'echo token=segredo; echo ghp_abcdefghijklmnop' }),
      ev({ type: 'tool_use', part: { tool: 'read', state: { input: {} } } }),
      textEv('feito'),
    ].join('')
    const r = classify({ code: 0, stdout, stderr: '' })
    assert.equal(r.ok, true)
    assert.deepEqual(r.log, [
      'read /tmp/a.txt',
      'shell curl -H "Authorization: ***" https://x',
      'shell echo token=*** echo ***',
      'read',
    ])
  })
  test('guarda as últimas 30 linhas e limita cada uma a 120 caracteres', () => {
    const many = Array.from({ length: 35 }, (_, i) => toolEv('read', { path: `f${i}.txt` })).join('')
    const r = classify({ code: 0, stdout: `${many}${textEv('ok')}`, stderr: '' })
    assert.deepEqual(r.log, Array.from({ length: 30 }, (_, i) => `read f${i + 5}.txt`))
    const long = classify({ code: 0, stdout: `${toolEv('shell', { command: 'x'.repeat(300) })}${textEv('ok')}`, stderr: '' })
    assert.equal(long.log[0].length, 120)
  })
  test('log existe também nos fallbacks', () => {
    const r = classify({ code: 0, stdout: toolEv('read', { path: 'a.txt' }), stderr: '' })
    assert.equal(r.fallback, true)
    assert.deepEqual(r.log, ['read a.txt'])
    const spawn = classify({ code: 1, stdout: '', stderr: '', spawnError: Object.assign(new Error('x'), { code: 'ENOENT' }) })
    assert.deepEqual(spawn.log, [])
  })
})

describe('T18: máscara de segredos com sufixo, flags e URLs', () => {
  const toolEv = (tool, input) => ev({ type: 'tool_use', part: { tool, state: { input } } })
  test('cobre sufixo, --password, -u, userinfo, JSON, Basic/Bearer e github_pat_', () => {
    const shell = (command) => toolEv('shell', { command })
    const stdout = [
      shell('AWS_SECRET_ACCESS_KEY=abc123def env'),
      shell('app --password hunter2'),
      shell('curl -u bob:hunter2 https://x'),
      shell('psql postgres://bob:hunter2@h'),
      shell('echo {"token":"abc123"}'),
      shell('curl -H "Authorization: Basic dXNlcjpwYXNz" https://x'),
      shell('echo Bearer tok123456'),
      shell('echo github_pat_abcdefghijklmnop'),
      textEv('feito'),
    ].join('')
    const r = classify({ code: 0, stdout, stderr: '' })
    assert.equal(r.ok, true)
    const log = r.log.join('\n')
    for (const segredo of ['abc123def', 'hunter2', 'abc123', 'dXNlcjpwYXNz', 'tok123456', 'github_pat_abcdefghijklmnop']) {
      assert.doesNotMatch(log, new RegExp(segredo))
    }
    assert.match(log, /AWS_SECRET_ACCESS_KEY=\*\*\*/)
    assert.match(log, /--password \*\*\*/)
    assert.match(log, /-u \*\*\*/)
    assert.match(log, /bob:\*\*\*@h/)
    assert.match(log, /\{"token":\*\*\*"/)
    assert.match(log, /Authorization: \*\*\*/)
    assert.match(log, /shell echo \*\*\*/)
  })
})

describe('T18: máscara cobre flags longas, aspas, variáveis, mysql, cookie e URL com @', () => {
  const toolEv = (tool, input) => ev({ type: 'tool_use', part: { tool, state: { input } } })
  const shell = (command) => toolEv('shell', { command })
  test('cobre os casos pedidos e corta a linha antes das regex', { timeout: 5000 }, () => {
    const casos = [
      ['app --client-secret segredo1', 'segredo1'],
      ['app --access-token segredo2', 'segredo2'],
      ['app --auth-token segredo3', 'segredo3'],
      ['app --password "a b"', 'a b'],
      ['PASSWORD="a b" env', 'a b'],
      ['DB_PASS=segredo4 env', 'segredo4'],
      ['MYSQL_PWD=segredo5 env', 'segredo5'],
      ['curl -ubob:senha https://x', 'senha'],
      ['mysql -pSenha db', 'Senha'],
      ['curl -H "Cookie: session=segredo6" https://x', 'segredo6'],
      ['psql postgres://bob:p@ss@h', 'p@ss'],
    ]
    const stdout = casos.map(([command]) => shell(command)).join('') + textEv('ok')
    const r = classify({ code: 0, stdout, stderr: '' })
    assert.equal(r.ok, true)
    const log = r.log.join('\n')
    for (const [command, segredo] of casos) {
      const escapado = segredo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      assert.doesNotMatch(log, new RegExp(escapado), command)
      assert.match(log, /\*\*\*/, command)
    }

    const inicio = Date.now()
    const long = classify({ code: 0, stdout: `${toolEv('shell', { command: 'x'.repeat(50000) })}${textEv('ok')}`, stderr: '' })
    assert.equal(long.log[0].length, 120)
    assert.ok(Date.now() - inicio < 2000, `demorou ${Date.now() - inicio}ms`)
  })
})

describe('T18: máscara cobre Authorization com qualquer esquema e limita quantificadores', () => {
  const toolEv = (tool, input) => ev({ type: 'tool_use', part: { tool, state: { input } } })
  const shell = (command) => toolEv('shell', { command })
  test('mascara o valor inteiro até a aspa e corta a linha antes das regex', { timeout: 5000 }, () => {
    const stdout = [
      shell('curl -H "Authorization: Token 9944b09199c62bcf" https://x'),
      shell('curl -H "Proxy-Authorization: ApiKey abc123" https://x'),
    ].join('') + textEv('ok')
    const r = classify({ code: 0, stdout, stderr: '' })
    assert.equal(r.ok, true)
    assert.deepEqual(r.log, [
      'shell curl -H "Authorization: ***" https://x',
      'shell curl -H "Proxy-Authorization: ***" https://x',
    ])

    const inicio = Date.now()
    const long = classify({ code: 0, stdout: `${shell('key'.repeat(700))}${textEv('ok')}`, stderr: '' })
    assert.equal(long.log[0].length, 120)
    assert.ok(Date.now() - inicio < 1000, `demorou ${Date.now() - inicio}ms`)
  })
})

describe('--discard arquiva o patch em plan/arquivo', () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-arq-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/x')
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  const task = join(root, '.rethinking', 'plan', 'tarefa-30.md')
  writeFileSync(task, 'faça x\n')
  const bin = join(root, 'oc-arq')
  writeFileSync(bin, '#!/bin/sh\necho novo > b30.txt\necho \'{"type":"tool_use"}\'\necho \'{"type":"text","part":{"text":"feito"}}\'\n')
  chmodSync(bin, 0o755)
  const discard = (id) => {
    const p = spawnSync(process.execPath, [join(import.meta.dirname, 'opencode.mjs'), '--discard', id], { cwd: root, encoding: 'utf8' })
    assert.equal(p.status, 0, p.stderr)
    return JSON.parse(p.stdout.trim())
  }

  test('move o patch para plan/arquivo sem apagar e usa sufixo com a data se já existir', async () => {
    const plan = join(root, '.rethinking', 'plan')
    const orig = join(plan, 'tarefa-30.patch')
    const arquivo = join(plan, 'arquivo', 'tarefa-30.patch')

    const r = await delegate({ file: task, id: '30', root, bin })
    assert.equal(r.fallback, false, r.reason)
    const conteudo = readFileSync(orig, 'utf8')
    assert.equal(discard('30').ok, true)
    assert.equal(existsSync(orig), false)
    assert.equal(readFileSync(arquivo, 'utf8'), conteudo)

    const r2 = await delegate({ file: task, id: '30', root, bin })
    assert.equal(r2.fallback, false, r2.reason)
    assert.equal(discard('30').ok, true)
    assert.equal(existsSync(orig), false)
    assert.equal(readFileSync(arquivo, 'utf8'), conteudo)
    const extras = readdirSync(join(plan, 'arquivo')).filter((f) => /^tarefa-30-.+\.patch$/.test(f))
    assert.equal(extras.length, 1, extras.join(', '))
    assert.match(extras[0], new RegExp(String(new Date().getFullYear())))
  })
})
