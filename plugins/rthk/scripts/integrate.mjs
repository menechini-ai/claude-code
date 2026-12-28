#!/usr/bin/env node
// Ciclo das tarefas paralelas: cria a worktree, coleta o patch e integra um por vez na branch da feature.
// Uso: node integrate.mjs criar <id> --arquivos a,b
//      node integrate.mjs coletar <id>
//      node integrate.mjs integrar <id> --verificar "<cmd>" [--verificar "<cmd>"] --mensagem "<m>"
//      node integrate.mjs fila
// Saída (JSON em uma linha): { ok, ... }; exit 0 no resultado, exit 2 em uso errado.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { globToRegex } from './dispatch.mjs'
import { branchOf, check } from './guard.mjs'
import { withLock } from './lock.mjs'
import { allowedFiles, applyPatch, cleanTask, collect, createWorktree, outsideAllowed, safeId } from './opencode.mjs'
import { projectRoot } from './root.mjs'

const PROTEGIDAS = new Set(['main', 'develop', 'master', 'HEAD', ''])
const VERIFY_TIMEOUT_MS = 600000

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] })
const erro = (e) => String(e.stderr ?? e.message).trim().slice(0, 300)
const falha = (reason, extra = {}) => ({ ok: false, reason, ...extra })

const planDir = (root) => join(root, '.rethinking', 'plan')
const recordFile = (root, id) => join(planDir(root), `tarefa-${id}.wt.json`)
const patchFile = (root, id) => join(planDir(root), `tarefa-${id}.patch`)

const lerRegistro = (root, id) => {
  try {
    return JSON.parse(readFileSync(recordFile(root, id), 'utf8'))
  } catch {
    return null
  }
}

const lerRegistros = (root) => {
  let names
  try {
    names = readdirSync(planDir(root)).filter((f) => /^tarefa-.+\.wt\.json$/.test(f)).sort()
  } catch {
    return []
  }
  return names.flatMap((f) => {
    try {
      return [JSON.parse(readFileSync(join(planDir(root), f), 'utf8'))]
    } catch {
      return []
    }
  })
}

const covers = (glob, file) => glob === file || (glob.includes('*') && globToRegex(glob).test(file))
const overlap = (a, b) => a.some((x) => b.some((y) => covers(x, y) || covers(y, x)))

const branchAtual = (root) => git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
const protegida = (branch) => PROTEGIDAS.has(branch)

/** Arquivos que têm mudança local (alterados ou novos) na árvore principal. */
const sujos = (root) => {
  const alterados = git(root, ['diff', 'HEAD', '--name-only']).split('\n').filter(Boolean)
  const novos = git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
  return [...alterados, ...novos]
}

/** Arquivos tocados pelo patch, lidos pelo --numstat do git apply. */
const arquivosDoPatch = (root, patch) =>
  git(root, ['apply', '--numstat', '-z', patch])
    .split('\0')
    .filter(Boolean)
    .map((r) => r.split('\t').slice(2).join('\t'))

function criar(root, id, files) {
  try {
    const branch = branchAtual(root)
    if (protegida(branch)) return falha(`branch protegida: ${branch}`, { id })
    for (const f of files) {
      if (isAbsolute(f) || f.split(/[\\/]/).includes('..')) return falha(`caminho inválido: ${f}`, { id })
    }

    const registros = lerRegistros(root)
    if (registros.some((r) => r.id === id)) return falha(`registro da tarefa ${id} já existe`, { id })
    for (const r of registros) {
      if (overlap(files, r.files ?? [])) return falha(`arquivo em comum com a tarefa ${r.id}`, { id })
    }

    const dirty = sujos(root)
    for (const f of files) {
      const local = dirty.find((d) => covers(f, d))
      if (local) return falha(`arquivo da tarefa sem commit: ${local}`, { id })
    }

    let goal = ''
    try {
      goal = JSON.parse(readFileSync(join(root, '.rethinking', 'mission.json'), 'utf8')).goal ?? ''
    } catch {}
    const wt = createWorktree(root, id, { goal, files, branch })
    const record = lerRegistro(root, id) ?? {}
    return { ok: true, id, worktree: wt, base: record.base, branch: record.branch, files: record.files }
  } catch (e) {
    return falha(erro(e), { id })
  }
}

function coletar(root, id) {
  try {
    const r = collect(root, id)
    return { ok: true, id, files: r.files, patch: r.patch }
  } catch (e) {
    return falha(erro(e), { id })
  }
}

function reverter(root, patch) {
  try {
    git(root, ['apply', '--reverse', '--binary', patch])
    return true
  } catch {
    return false
  }
}

function integrar(root, id, { verificar, mensagem }) {
  try {
    return withLock(join(root, '.rethinking', 'integracao'), () => {
      const branch = branchAtual(root)
      if (protegida(branch)) return falha(`branch protegida: ${branch}`, { id })
      const record = lerRegistro(root, id)
      if (record?.branch && branch !== record.branch) {
        return falha(`branch ${branch} não é a da tarefa (${record.branch})`, { id })
      }

      let allowed
      if (record) {
        allowed = record.files
      } else {
        const task = join(planDir(root), `tarefa-${id}.md`)
        allowed = existsSync(task) ? allowedFiles(readFileSync(task, 'utf8')) : null
      }
      if (!Array.isArray(allowed) || !allowed.length) return falha('sem lista de arquivos permitidos', { id })

      const patch = patchFile(root, id)
      if (!existsSync(patch)) return falha(`sem patch da tarefa ${id}`, { id })

      let files
      try {
        files = arquivosDoPatch(root, patch)
      } catch (e) {
        return falha(`patch da tarefa ${id} ilegível: ${erro(e)}`, { id })
      }
      const fora = outsideAllowed(files, allowed)
      if (fora.length) return falha(`fora dos arquivos permitidos: ${fora.join(', ')}`, { id, fora })
      if (!files.length) return falha(`patch vazio da tarefa ${id}`, { id })
      const dirty = git(root, ['status', '--porcelain', '--', ...files]).trim()
      if (dirty) return falha(`mudança local nos arquivos da tarefa: ${dirty.replace(/\n/g, '; ').slice(0, 300)}`, { id })

      for (const cmd of verificar) {
        if (/\bgit\s+push\b/i.test(cmd)) return falha(`a verificação não pode rodar git push: ${cmd}`, { id })
        let why
        try {
          why = check(cmd, root, branchOf)
        } catch (e) {
          why = `não consegui verificar o comando: ${e.message}`
        }
        if (why) return falha(`comando de verificação bloqueado: ${why}`, { id })
      }

      const aplicado = applyPatch(root, id, { allowed })
      if (!aplicado.ok) return falha(aplicado.reason, { id, ...(aplicado.fora ? { fora: aplicado.fora } : {}) })
      const tocados = aplicado.files

      for (const cmd of verificar) {
        const r = spawnSync(cmd, { cwd: root, shell: true, encoding: 'utf8', timeout: VERIFY_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 })
        if (r.error || r.status !== 0) {
          const motivo = r.error ? (r.error.code === 'ETIMEDOUT' ? 'timeout' : r.error.message) : `saiu com código ${r.status}`
          const saida = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().split('\n').slice(-3).join(' ').slice(0, 300)
          const voltou = reverter(root, patch)
          const reason = `verificação falhou: ${cmd} (${motivo}${saida ? `: ${saida}` : ''})${voltou ? '' : '; não consegui reverter o patch'}`
          return falha(reason, { id, patch, comando: cmd })
        }
      }

      try {
        git(root, ['add', '-A', '--', ...tocados])
        git(root, ['commit', '-q', '-m', mensagem, '--', ...tocados])
      } catch (e) {
        try {
          git(root, ['reset', '-q', 'HEAD', '--', ...tocados])
        } catch {}
        const voltou = reverter(root, patch)
        return falha(`commit falhou: ${erro(e)}${voltou ? '' : '; não consegui reverter o patch'}`, { id, patch })
      }

      const commit = git(root, ['rev-parse', 'HEAD']).trim()
      const { leftovers } = cleanTask(root, id)
      const aviso = leftovers.length ? `sobrou: ${leftovers.join(', ')}` : undefined
      return { ok: true, id, commit, files: tocados, ...(aviso ? { aviso } : {}) }
    })
  } catch (e) {
    return falha(erro(e), { id })
  }
}

function fila(root) {
  return lerRegistros(root).map((r) => ({ ...r, patch: existsSync(patchFile(root, r.id)) }))
}

const USO =
  'uso: node integrate.mjs criar <id> --arquivos a,b | coletar <id> | integrar <id> --verificar "<cmd>" --mensagem "<m>" | fila\n'

function usage(message) {
  process.stderr.write(`${message ? `${message}\n` : ''}${USO}`)
  return 2
}

function main(argv) {
  const [cmd, ...rest] = argv
  if (!['criar', 'coletar', 'integrar', 'fila'].includes(cmd)) return usage(`comando desconhecido: ${cmd ?? ''}`)
  if (cmd === 'fila') {
    const out = { ok: true, fila: fila(projectRoot()) }
    process.stdout.write(`${JSON.stringify(out)}\n`)
    return 0
  }

  const options =
    cmd === 'criar'
      ? { arquivos: { type: 'string' } }
      : cmd === 'integrar'
        ? { verificar: { type: 'string', multiple: true }, mensagem: { type: 'string' } }
        : {}
  let parsed
  try {
    parsed = parseArgs({ args: rest, options, allowPositionals: true })
  } catch (e) {
    return usage(e.message)
  }
  const { values, positionals } = parsed
  if (positionals.length !== 1) return usage(`comando ${cmd} exige um id`)
  const id = positionals[0]
  if (!safeId(id)) return usage(`id inválido: ${id}`)

  const root = projectRoot()
  let out
  if (cmd === 'criar') {
    if (values.arquivos === undefined) return usage('criar exige --arquivos a,b')
    const files = values.arquivos.split(',').map((f) => f.trim()).filter(Boolean)
    if (!files.length) return usage('criar exige --arquivos a,b')
    out = criar(root, id, files)
  } else if (cmd === 'coletar') {
    out = coletar(root, id)
  } else {
    const verificar = values.verificar ?? []
    if (!verificar.length || verificar.some((c) => !c.trim())) return usage('integrar exige --verificar "<cmd>"')
    if (typeof values.mensagem !== 'string' || !values.mensagem.trim()) return usage('integrar exige --mensagem "<m>"')
    out = integrar(root, id, { verificar, mensagem: values.mensagem })
  }
  process.stdout.write(`${JSON.stringify(out)}\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
