import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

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
  const p = spawn(process.execPath, [SCRIPT, ...args], { cwd: root, env: { ...process.env, ...env } })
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
    assert.equal(existsSync(join(root, '.rethinking', 'wt', '1')), false)
    assert.equal(r.out.retried.length, 2)
    assert.deepEqual(
      r.out.retried.map((x) => x.model),
      ['opencode/y', 'lan/a'],
    )
    for (const item of r.out.retried) {
      assert.match(item.reason, /429/)
      assert.ok(item.reason.includes(item.model), `motivo sem o modelo ${item.model}: ${item.reason}`)
    }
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
})
