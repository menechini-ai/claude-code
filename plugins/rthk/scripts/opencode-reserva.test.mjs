import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { delegate } from './opencode.mjs'

const SCRIPT = fileURLToPath(new URL('./opencode.mjs', import.meta.url))
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

function projeto(prefixo) {
  const root = mkdtempSync(join(tmpdir(), `rthk-${prefixo}-`))
  dirs.push(root)
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/reservas')
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  return { root, sh }
}

function ferramentas(prefixo) {
  const dir = mkdtempSync(join(tmpdir(), `rthk-${prefixo}-`))
  dirs.push(dir)
  return dir
}

function tarefa(root, id) {
  const file = join(root, '.rethinking', 'plan', `tarefa-${id}.md`)
  writeFileSync(file, 'faça x\narquivos: b.txt\n')
  return file
}

function binario(dir, corpo) {
  const p = join(dir, 'opencode')
  writeFileSync(p, `#!/bin/sh\n${corpo}\n`)
  chmodSync(p, 0o755)
  return p
}

const LE_MODELO = `
modelo=""
prev=""
for a in "$@"; do
  if [ "$prev" = "--model" ]; then modelo="$a"; fi
  prev="$a"
done
`

function abrir(root, args, env = {}) {
  const childEnv = { ...process.env }
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete childEnv[k]
    else childEnv[k] = v
  }
  const p = spawn(process.execPath, [SCRIPT, ...args], { cwd: root, env: childEnv })
  let stdout = ''
  let stderr = ''
  p.stdout.on('data', (d) => (stdout += d))
  p.stderr.on('data', (d) => (stderr += d))
  const fim = new Promise((resolve) => p.on('close', (status) => resolve({ status, stdout, stderr })))
  return { p, fim }
}

async function rodar(root, args, env = {}) {
  const r = await abrir(root, args, env).fim
  assert.equal(r.status, 0, r.stderr)
  return { ...r, out: JSON.parse(r.stdout.trim()) }
}

const chamadas = (arquivo) => readFileSync(arquivo, 'utf8').trim().split('\n').filter(Boolean)

async function esperar(cond, { ms = 10000, msg = 'condição' } = {}) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (cond()) return
    await new Promise((res) => setTimeout(res, 20))
  }
  throw new Error(`tempo esgotado esperando ${msg}`)
}

async function comPrazo(promessa, ms) {
  let timer
  try {
    return await Promise.race([
      promessa,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`não encerrou em ${ms} ms`)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

const pausar = (ms) => new Promise((res) => setTimeout(res, ms))

function matarPids(arquivo) {
  if (!existsSync(arquivo)) return
  for (const pid of readFileSync(arquivo, 'utf8').split('\n').filter(Boolean)) {
    try {
      process.kill(Number(pid), 'SIGKILL')
    } catch {}
  }
}

function travarWorktree(root, token = 'teste') {
  const lock = join(root, '.rethinking', 'worktree.lock')
  writeFileSync(lock, JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token }))
  return lock
}

describe('reservas do opencode', () => {
  test('T12: percorre as reservas em ordem e devolve o modelo que entregou e cada falha', async () => {
    const { root } = projeto('res12')
    const tools = ferramentas('bin12')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
if [ "$modelo" = "lan/b" ]; then
  if [ -e lixo.txt ]; then
    echo "worktree reaproveitada" >&2
    exit 1
  fi
  echo ok > b.txt
  echo '{"type":"tool_use"}'
  echo '{"type":"text","part":{"text":"feito"}}'
else
  echo lixo > lixo.txt
  echo "429 Too Many Requests $modelo" >&2
  exit 1
fi`,
    )
    const file = tarefa(root, '1')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/b',
      CALLS: calls,
    })

    assert.equal(r.out.fallback, false, r.out.reason)
    assert.equal(r.out.model, 'lan/b')
    assert.deepEqual(chamadas(calls), ['opencode/y', 'lan/a', 'lan/b'])
    assert.deepEqual(r.out.files, ['b.txt'])
    assert.equal(r.out.files.includes('lixo.txt'), false)
    assert.equal(existsSync(join(root, 'lixo.txt')), false)
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '1')), true)
    assert.equal(r.out.retried.length, 2)
    assert.deepEqual(
      r.out.retried.map((x) => x.model),
      ['opencode/y', 'lan/a'],
    )
    for (const item of r.out.retried) {
      assert.match(item.reason, /429/)
      assert.ok(item.reason.includes(item.model), `motivo sem o modelo ${item.model}: ${item.reason}`)
    }
    const apply = await rodar(root, ['--apply', '1'])
    assert.equal(apply.out.ok, true, apply.out.reason)
    assert.equal(readFileSync(join(root, 'b.txt'), 'utf8'), 'ok\n')
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '1')), false)
  })

  test('T13: com todas as reservas falhando, tenta cada modelo uma vez e junta os motivos', async () => {
    const { root, sh } = projeto('res13')
    const tools = ferramentas('bin13')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(root, '2')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/b',
      CALLS: calls,
    })

    assert.equal(r.out.fallback, true)
    assert.deepEqual(chamadas(calls), ['opencode/y', 'lan/a', 'lan/b'])
    assert.equal(r.out.model, 'lan/b')
    assert.deepEqual(
      r.out.retried.map((x) => x.model),
      ['opencode/y', 'lan/a'],
    )
    for (const modelo of ['opencode/y', 'lan/a', 'lan/b']) {
      assert.ok(r.out.reason.includes(modelo), `falta o motivo de ${modelo}: ${r.out.reason}`)
    }
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '2')), false)
    assert.equal(sh('branch', '--list', 'rthk/tarefa-2').trim(), '')
  })

  test('T14: modelo igual ao de --model, repetido ou inválido não roda de novo', async () => {
    const { root } = projeto('res14')
    const tools = ferramentas('bin14')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
if [ "$modelo" = "lan/b" ]; then
  echo ok > b.txt
  echo '{"type":"tool_use"}'
  echo '{"type":"text","part":{"text":"feito"}}'
else
  echo "429 Too Many Requests $modelo" >&2
  exit 1
fi`,
    )
    const file = tarefa(root, '3')
    const r = await rodar(root, [file, '--model', 'lan/a'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/a,-x,lan/b',
      CALLS: calls,
    })

    assert.equal(r.out.fallback, false, r.out.reason)
    assert.deepEqual(chamadas(calls), ['lan/a', 'lan/b'])
    assert.equal(r.out.model, 'lan/b')
    assert.deepEqual(
      r.out.retried.map((x) => x.model),
      ['lan/a'],
    )
    assert.match(r.stderr, /-x/)
  })

  test('T15: lista vazia e binário ausente geram uma só tentativa', async () => {
    const a = projeto('res15a')
    const tools = ferramentas('bin15')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(a.root, '4')
    const vazia = await rodar(a.root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: '',
      CALLS: calls,
    })
    assert.equal(vazia.out.fallback, true)
    assert.deepEqual(chamadas(calls), ['opencode/y'])
    assert.equal((vazia.out.retried ?? []).length, 0)

    const b = projeto('res15b')
    const onlyGit = ferramentas('so-git')
    const realGit = process.env.PATH.split(':')
      .map((d) => join(d, 'git'))
      .find((p) => existsSync(p))
    assert.ok(realGit, 'git não encontrado no PATH')
    symlinkSync(realGit, join(onlyGit, 'git'))
    const fileB = tarefa(b.root, '5')
    const ausente = await rodar(b.root, [fileB], {
      PATH: onlyGit,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/b',
    })
    assert.equal(ausente.out.fallback, true)
    assert.match(ausente.out.reason, /não encontrado/)
    assert.equal((ausente.out.retried ?? []).length, 0)
    assert.equal(existsSync(join(b.root, '.rethinking', 'wt', '5')), false)
  })

  test('T16: regrava o resultado running na nova tentativa com timeoutS do tempo gasto mais o prazo', async () => {
    const { root } = projeto('res16')
    const tools = ferramentas('bin16')
    binario(
      tools,
      `${LE_MODELO}
if [ "$modelo" = "lan/a" ]; then
  sleep 1.5
  echo ok > b.txt
  echo '{"type":"tool_use"}'
  echo '{"type":"text","part":{"text":"feito"}}'
else
  sleep 0.8
  echo "429 Too Many Requests $modelo" >&2
  exit 1
fi`,
    )
    const file = tarefa(root, '6')
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-6.resultado.json')
    const ler = () => {
      try {
        return JSON.parse(readFileSync(resultPath, 'utf8'))
      } catch {
        return null
      }
    }
    const { fim } = abrir(root, [file, '--model', 'opencode/y', '--timeout', '3'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
    })
    let terminou = false
    fim.then(() => {
      terminou = true
    })
    let inicial = null
    let retentativa = null
    for (let i = 0; i < 300 && !terminou && !retentativa; i++) {
      const r = ler()
      if (r?.status === 'running') {
        if (!inicial) inicial = r
        if (r.model === 'lan/a') retentativa = r
      }
      if (!retentativa) await new Promise((res) => setTimeout(res, 30))
    }
    const r = await fim
    const out = JSON.parse(r.stdout.trim())

    assert.equal(out.fallback, false, out.reason)
    assert.equal(out.model, 'lan/a')
    assert.ok(inicial, 'não leu o resultado running da primeira tentativa')
    assert.ok(retentativa, 'não leu o resultado running da reserva')
    assert.equal(retentativa.model, 'lan/a')
    assert.equal(retentativa.at, inicial.at)
    assert.equal(typeof retentativa.timeoutS, 'number')
    assert.ok(retentativa.timeoutS >= 3.5, `timeoutS=${retentativa.timeoutS} não cobre o tempo gasto mais o prazo`)
  })

  test('CA21: com --model opencode/y e reservas repetidas, cada modelo roda uma vez', async () => {
    const { root } = projeto('res21')
    const tools = ferramentas('bin21')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(root, '7')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/a,lan/b',
      CALLS: calls,
    })

    assert.equal(r.out.fallback, true)
    assert.deepEqual(chamadas(calls), ['opencode/y', 'lan/a', 'lan/b'])
    assert.deepEqual(
      r.out.retried.map((x) => x.model),
      ['opencode/y', 'lan/a'],
    )
  })

  test('T17: erro local de worktree não tenta as reservas nem chama o opencode', async () => {
    const { root, sh } = projeto('res17')
    const tools = ferramentas('bin17')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    sh('branch', 'rthk/tarefa-8')
    const file = tarefa(root, '8')
    const r = await rodar(root, [file], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a,lan/b',
      CALLS: calls,
    })

    assert.equal(r.out.fallback, true)
    assert.match(r.out.reason, /worktree falhou/)
    assert.equal(existsSync(calls), false, 'o opencode foi chamado apesar do erro local')
    assert.deepEqual(r.out.retried ?? [], [])
  })

  test('T18: SIGTERM durante a reserva grava o modelo reserva e a tentativa principal em retried', async () => {
    const { root, sh } = projeto('res18')
    const tools = ferramentas('bin18')
    const calls = join(tools, 'calls.txt')
    const pids = join(tools, 'pids.txt')
    const dormindo = join(tools, 'dormindo')
    binario(
      tools,
      `${LE_MODELO}
echo $$ >> "$PIDS"
echo "$modelo" >> "$CALLS"
if [ "$modelo" = "lan/a" ]; then
  : > "$DORMINDO"
  exec sleep 60
fi
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(root, '9')
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-9.resultado.json')
    const { p, fim } = abrir(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
      CALLS: calls,
      PIDS: pids,
      DORMINDO: dormindo,
    })
    let r
    try {
      await esperar(() => existsSync(dormindo), { msg: 'a reserva começar' })
      p.kill('SIGTERM')
      r = await comPrazo(fim, 10000)
    } finally {
      try {
        p.kill('SIGKILL')
      } catch {}
      matarPids(pids)
    }
    assert.equal(r.status, 0, r.stderr)
    const gravado = JSON.parse(readFileSync(resultPath, 'utf8'))
    assert.equal(gravado.model, 'lan/a')
    assert.equal(gravado.fallback, true)
    assert.deepEqual(
      gravado.retried.map((x) => x.model),
      ['opencode/y'],
    )
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '9')), false, 'a worktree da tarefa 9 ficou')
    assert.equal(sh('branch', '--list', 'rthk/tarefa-9').trim(), '', 'a branch rthk/tarefa-9 ficou')
  })

  test('T19: trava da worktree ocupada antes da primeira tentativa; SIGTERM encerra em até 10 s com fallback', async () => {
    const { root } = projeto('res19')
    const tools = ferramentas('bin19')
    const calls = join(tools, 'calls.txt')
    const pids = join(tools, 'pids.txt')
    binario(
      tools,
      `${LE_MODELO}
echo $$ >> "$PIDS"
echo "$modelo" >> "$CALLS"
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(root, '10')
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-10.resultado.json')
    travarWorktree(root)
    const { p, fim } = abrir(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
      CALLS: calls,
      PIDS: pids,
    })
    let r
    try {
      await esperar(() => existsSync(resultPath), { msg: 'o script iniciar' })
      await pausar(500)
      assert.equal(p.exitCode, null, 'encerrou com a trava ocupada')
      p.kill('SIGTERM')
      r = await comPrazo(fim, 10000)
    } finally {
      try {
        p.kill('SIGKILL')
      } catch {}
      matarPids(pids)
    }
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout.trim())
    assert.equal(out.fallback, true)
    assert.match(out.reason, /interrompido \(SIGTERM\)/)
    assert.equal(existsSync(calls), false, 'o opencode foi chamado com a trava ocupada')
  })

  test('T22: trava ocupada e depois liberada, o delegate espera e entrega com ok verdadeiro', async () => {
    const { root } = projeto('res22')
    const tools = ferramentas('bin22')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    const file = tarefa(root, '13')
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-13.resultado.json')
    const lock = travarWorktree(root)
    const { p, fim } = abrir(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
      CALLS: calls,
    })
    let r
    try {
      await esperar(() => existsSync(resultPath), { msg: 'o script iniciar com a trava ocupada' })
      assert.equal(existsSync(calls), false, 'o opencode foi chamado com a trava ocupada')
      await pausar(500)
      assert.equal(p.exitCode, null, 'encerrou com a trava ocupada')
      rmSync(lock, { force: true })
      r = await comPrazo(fim, 10000)
    } finally {
      try {
        p.kill('SIGKILL')
      } catch {}
    }
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout.trim())
    assert.equal(out.ok, true, out.reason)
    assert.equal(out.fallback, false, out.reason)
    assert.deepEqual(out.files, ['b.txt'])
    assert.equal(readFileSync(join(root, '.rethinking', 'wt', '13', 'b.txt'), 'utf8'), 'ok\n')
  })

  test('T20: binário falso ocupa a trava com o pid do teste e dá 429; SIGTERM encerra em até 10 s com fallback', async () => {
    const { root } = projeto('res20')
    const tools = ferramentas('bin20')
    const calls = join(tools, 'calls.txt')
    const pids = join(tools, 'pids.txt')
    const lock = join(root, '.rethinking', 'worktree.lock')
    const until = Date.now() + 60000
    binario(
      tools,
      `${LE_MODELO}
echo $$ >> "$PIDS"
echo "$modelo" >> "$CALLS"
printf '{"pid":%s,"until":%s,"token":"teste"}\\n' "$LOCK_PID" "$LOCK_UNTIL" > "$LOCK_FILE"
echo "429 Too Many Requests $modelo" >&2
exit 1`,
    )
    const file = tarefa(root, '11')
    const { p, fim } = abrir(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
      CALLS: calls,
      PIDS: pids,
      LOCK_FILE: lock,
      LOCK_PID: String(process.pid),
      LOCK_UNTIL: String(until),
    })
    let r
    try {
      await esperar(
        () => {
          try {
            if (JSON.parse(readFileSync(lock, 'utf8')).pid !== process.pid) return false
          } catch {
            return false
          }
          try {
            const lista = readFileSync(pids, 'utf8').trim().split('\n').filter(Boolean)
            return lista.length > 0 && lista.every((pid) => {
              try {
                process.kill(Number(pid), 0)
                return false
              } catch {
                return true
              }
            })
          } catch {
            return false
          }
        },
        { msg: 'o binário falso ocupar a trava e terminar' },
      )
      p.kill('SIGTERM')
      r = await comPrazo(fim, 10000)
    } finally {
      try {
        p.kill('SIGKILL')
      } catch {}
      matarPids(pids)
    }
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout.trim())
    assert.equal(out.fallback, true)
    assert.match(out.reason, /interrompido \(SIGTERM\)/)
    assert.match(out.reason, /sobrou:/)
    assert.equal(out.model, 'opencode/y')
  })

  test('T21: SIGTERM na espera da trava não apaga entrega existente do mesmo id', async () => {
    const { root, sh } = projeto('res21b')
    const tools = ferramentas('bin21b')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    const file = tarefa(root, '12')
    const env = { PATH: `${tools}:${process.env.PATH}`, RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a', CALLS: calls }
    const entrega = await rodar(root, [file, '--model', 'opencode/y'], env)
    assert.equal(entrega.out.fallback, false, entrega.out.reason)
    const wt = join(root, '.rethinking', 'wt', '12')
    const patch = join(root, '.rethinking', 'plan', 'tarefa-12.patch')
    const record = join(root, '.rethinking', 'plan', 'tarefa-12.wt.json')
    assert.equal(existsSync(wt), true)
    assert.equal(existsSync(patch), true)
    assert.equal(existsSync(record), true)
    assert.notEqual(sh('branch', '--list', 'rthk/tarefa-12').trim(), '')
    travarWorktree(root)
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-12.resultado.json')
    rmSync(resultPath, { force: true })
    const { p, fim } = abrir(root, [file, '--model', 'opencode/y'], env)
    let r
    try {
      await esperar(
        () => {
          try {
            const j = JSON.parse(readFileSync(resultPath, 'utf8'))
            return j.status === 'running' && j.pid === p.pid
          } catch {
            return false
          }
        },
        { msg: 'o segundo processo esperar a trava' },
      )
      p.kill('SIGTERM')
      r = await comPrazo(fim, 10000)
    } finally {
      try {
        p.kill('SIGKILL')
      } catch {}
    }
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout.trim())
    assert.equal(out.fallback, true)
    assert.match(out.reason, /interrompido \(SIGTERM\)/)
    assert.equal(existsSync(wt), true, 'apagou a worktree da entrega existente')
    assert.equal(existsSync(patch), true, 'apagou o patch da entrega existente')
    assert.equal(existsSync(record), true, 'apagou o registro da entrega existente')
    assert.notEqual(sh('branch', '--list', 'rthk/tarefa-12').trim(), '', 'apagou a branch da entrega existente')
    assert.equal(readFileSync(join(wt, 'b.txt'), 'utf8'), 'ok\n')
  })

  test('T4: entrega pendente do mesmo id é reaproveitada sem chamar o opencode', async () => {
    const { root } = projeto('res4')
    const tools = ferramentas('bin4')
    const calls = join(tools, 'calls.txt')
    binario(
      tools,
      `${LE_MODELO}
echo "$modelo" >> "$CALLS"
echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    const file = tarefa(root, '14')
    const env = { PATH: `${tools}:${process.env.PATH}`, CALLS: calls }
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-14.resultado.json')
    const patch = join(root, '.rethinking', 'plan', 'tarefa-14.patch')
    const entrega = await rodar(root, [file, '--model', 'opencode/y'], env)
    assert.equal(entrega.out.fallback, false, entrega.out.reason)
    assert.equal(existsSync(patch), true)
    const antes = readFileSync(resultPath)
    const chamadasAntes = chamadas(calls)

    const repetida = await rodar(root, [file, '--model', 'opencode/y'], env)
    assert.equal(typeof repetida.out.aviso, 'string', 'sem aviso da entrega pendente')
    assert.ok(repetida.out.aviso.length > 0, 'aviso vazio')
    assert.equal(readFileSync(resultPath).equals(antes), true, 'resultado mudou byte a byte')
    assert.deepEqual(chamadas(calls), chamadasAntes, 'o opencode foi chamado de novo')
    assert.equal(existsSync(patch), true)
  })

  test('T5: SIGTERM durante a coleta mantém patch, worktree e entrega', async () => {
    const { root } = projeto('res5')
    const tools = ferramentas('bin5')
    const realGit = process.env.PATH.split(':')
      .map((d) => join(d, 'git'))
      .find((p) => existsSync(p))
    assert.ok(realGit, 'git não encontrado no PATH')
    const gitFalso = join(tools, 'git')
    writeFileSync(
      gitFalso,
      `#!/bin/sh
diff=0
cached=0
nome=0
for a in "$@"; do
  case "$a" in
    diff) diff=1 ;;
    --cached) cached=1 ;;
    --name-only) nome=1 ;;
  esac
done
if [ "$diff" = 1 ] && [ "$cached" = 1 ] && [ "$nome" = 1 ]; then
  kill -TERM "$PPID"
fi
exec "${realGit}" "$@"
`,
    )
    chmodSync(gitFalso, 0o755)
    binario(
      tools,
      `echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    const file = tarefa(root, '15')
    await rodar(root, [file, '--model', 'opencode/y'], { PATH: `${tools}:${process.env.PATH}` })
    const resultPath = join(root, '.rethinking', 'plan', 'tarefa-15.resultado.json')
    const gravado = JSON.parse(readFileSync(resultPath, 'utf8'))
    assert.equal(gravado.fallback, false, gravado.reason)
    assert.equal(existsSync(join(root, '.rethinking', 'plan', 'tarefa-15.patch')), true)
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '15')), true)
  })

  test('T6: na espera da trava da reserva, o estado usa o modelo reserva sem repeti-lo em retried', async () => {
    const { root } = projeto('res6')
    const tools = ferramentas('bin6')
    const bin = binario(
      tools,
      `${LE_MODELO}
if [ "$modelo" = "lan/a" ]; then
  echo ok > b.txt
  echo '{"type":"tool_use"}'
  echo '{"type":"text","part":{"text":"feito"}}'
else
  echo "429 Too Many Requests $modelo" >&2
  exit 1
fi`,
    )
    const file = tarefa(root, '16')
    const lock = join(root, '.rethinking', 'worktree.lock')
    const estado = { model: 'opencode/y', retried: [], worktreeCriada: false }
    let capturado
    let liberou = false
    let timer
    try {
      const r = await delegate({
        file,
        id: '16',
        root,
        model: 'opencode/y',
        fallbackModels: ['lan/a'],
        bin,
        onRetry: () => {
          writeFileSync(lock, JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token: 'teste' }))
          timer = setTimeout(() => {
            rmSync(lock, { force: true })
            liberou = true
          }, 400)
        },
        onState: (s) => {
          Object.assign(estado, s)
          if (s.worktreeCriada) {
            if (estado.model === 'lan/a') assert.equal(liberou, true, 'a worktree foi criada antes de a trava ser liberada')
          } else if (existsSync(lock) && estado.model === 'lan/a') {
            capturado = { model: estado.model, retried: estado.retried.map((x) => x.model) }
          }
        },
      })
      assert.equal(r.fallback, false, r.reason)
    } finally {
      clearTimeout(timer)
      rmSync(lock, { force: true })
    }
    assert.ok(capturado, 'não capturou o estado na espera da trava da reserva')
    assert.equal(capturado.model, 'lan/a')
    assert.equal(capturado.retried.includes('lan/a'), false)
  })

  test('T7: sucesso sem --model não grava model no resultado e mantém "padrão" no stdout', async () => {
    const { root } = projeto('res7')
    const tools = ferramentas('bin7')
    binario(
      tools,
      `echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    const file = tarefa(root, '17')
    const r = await rodar(root, [file], { PATH: `${tools}:${process.env.PATH}` })
    assert.equal(r.out.fallback, false, r.out.reason)
    assert.equal(r.out.model, 'padrão')
    assert.match(r.stdout, /"padrão"/)
    const gravado = JSON.parse(readFileSync(join(root, '.rethinking', 'plan', 'tarefa-17.resultado.json'), 'utf8'))
    assert.equal(gravado.status, 'done')
    assert.equal(Object.hasOwn(gravado, 'model'), false)
  })

  test('T8: RTHK_OPENCODE_FALLBACK_MODELS só em .claude/settings.json avisa que não está no ambiente', async () => {
    const { root } = projeto('res8')
    const tools = ferramentas('bin8')
    binario(
      tools,
      `echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    mkdirSync(join(root, '.claude'), { recursive: true })
    writeFileSync(
      join(root, '.claude', 'settings.json'),
      `${JSON.stringify({ env: { RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a' } }, null, 2)}\n`,
    )
    const file = tarefa(root, '18')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: undefined,
    })
    assert.equal(r.out.fallback, false, r.out.reason)
    assert.match(r.stderr, /RTHK_OPENCODE_FALLBACK_MODELS/)
    assert.match(r.stderr, /\.claude\/settings\.json/)
    assert.match(r.stderr, /não no ambiente/)
  })

  test('T8: RTHK_OPENCODE_FALLBACK_MODELS no ambiente e em .claude/settings.json avisa que as reservas estão ativas', async () => {
    const { root } = projeto('res8b')
    const tools = ferramentas('bin8b')
    binario(
      tools,
      `echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    mkdirSync(join(root, '.claude'), { recursive: true })
    writeFileSync(
      join(root, '.claude', 'settings.json'),
      `${JSON.stringify({ env: { RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a' } }, null, 2)}\n`,
    )
    const file = tarefa(root, '18')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a',
    })
    assert.equal(r.out.fallback, false, r.out.reason)
    assert.match(r.stderr, /reservas estão ativas/)
    assert.match(r.stderr, /\.claude\/settings\.json/)
    assert.match(r.stderr, /pode tê-las escolhido/)
    assert.doesNotMatch(r.stderr, /não no ambiente/)
  })

  test('T8: RTHK_OPENCODE_FALLBACK_MODELS vazio no ambiente não conta como reservas ativas', async () => {
    const { root } = projeto('res8c')
    const tools = ferramentas('bin8c')
    binario(
      tools,
      `echo ok > b.txt
echo '{"type":"tool_use"}'
echo '{"type":"text","part":{"text":"feito"}}'`,
    )
    mkdirSync(join(root, '.claude'), { recursive: true })
    writeFileSync(
      join(root, '.claude', 'settings.json'),
      `${JSON.stringify({ env: { RTHK_OPENCODE_FALLBACK_MODELS: 'lan/a' } }, null, 2)}\n`,
    )
    const file = tarefa(root, '18')
    const r = await rodar(root, [file, '--model', 'opencode/y'], {
      PATH: `${tools}:${process.env.PATH}`,
      RTHK_OPENCODE_FALLBACK_MODELS: '',
    })
    assert.equal(r.out.fallback, false, r.out.reason)
    assert.match(r.stderr, /\.claude\/settings\.json/)
    assert.match(r.stderr, /não no ambiente/)
    assert.doesNotMatch(r.stderr, /reservas estão ativas/)
  })
})
