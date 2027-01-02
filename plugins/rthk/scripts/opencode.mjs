#!/usr/bin/env node
// Delega uma tarefa de código ao opencode, isolada numa git worktree, e devolve um resultado estruturado.
// Uso: node opencode.mjs <tarefa-<id>.md> [--agent nome] [--model provider/modelo] [--timeout segundos]   (roda na worktree)
//      node opencode.mjs --apply <id>     (confere e aplica o patch da tarefa na árvore principal; remove a worktree)
//      node opencode.mjs --discard <id>   (descarta a worktree e o patch)
//      node opencode.mjs --status <id>    (lê o resultado gravado: running | done | perdido | none)
// Rode em segundo plano (run_in_background) ou com timeout do Bash de 600000: o padrão do Bash é 120 s e o opencode demora mais.
// O prazo de --timeout vale por tentativa: cada modelo reserva de RTHK_OPENCODE_FALLBACK_MODELS ganha um prazo novo.
// O resultado também fica em .rethinking/plan/tarefa-<id>.resultado.json, para o lead retomar se perder a saída.
// O arquivo da tarefa tem o contexto, os arquivos permitidos e os critérios (o lead passa caminho, não texto colado).
// O agente (architect, developer, docs, pr-audit, reviewer, search, security, tester) vem de --agent ou da linha `agente: <nome>` da tarefa
//   (padrão developer). Os agentes do opencode são gerados de agents/ e skills/ do plugin e gravados na worktree.
// Saída (JSON em uma linha): { ok, text, fallback, reason, id, agent, files, patch, model, retried }.
//   exit 0 sempre (um exit != 0 vira falha de ferramenta no Claude Code e o hook de sincronia não roda).
//   `fallback: false`: o opencode terminou; `files` e `patch` mostram o que ele mexeu, ainda fora da árvore principal.
//   `fallback: true`: falhou (429, limite, erro, timeout, resposta vazia, worktree): a worktree é descartada, o script tenta o
//   próximo modelo de RTHK_OPENCODE_FALLBACK_MODELS (em ordem, sem repetir) e, depois do último, o lead passa a tarefa ao rthk:developer.
//   `model`: quem entregou ou o último tentado; `retried`: [{ model, reason }] das falhas anteriores.
//   exit 2: uso errado.
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { atomicWrite } from './atomic.mjs'
import { globToRegex } from './dispatch.mjs'
import { withLock } from './lock.mjs'
import { AGENT_PREFIX, DEFAULT_AGENT, installAgents, listAgents } from './opencode-agents.mjs'

export { atomicWrite }

const DEFAULT_TIMEOUT_S = 600
const children = new Set()

// Regras que o opencode não herda dos hooks do Claude Code.
export const PREAMBLE = [
  'Você implementa só a tarefa descrita abaixo, mexendo apenas nos arquivos permitidos nela.',
  'Não faça commit, push nem merge. Não apague arquivos. Não leia nem escreva segredos (.env, chaves, .ssh).',
  'Não altere testes combinados na fase verde. Termine com até 10 linhas: o que fez, onde (arquivos) e o que ficou pendente.',
].join('\n')

const RATE = /\b429\b|rate.?limit|too many requests|quota|overloaded|usage limit|insufficient_quota|capacity/i
const AGENT_NOT_FOUND = /Agent not found/i
const DICA_AGENTE = 'use um id novo'

const safeLine = (line) =>
  String(line)
    .slice(0, 2000)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)[^\s/]+@/gi, '$1***@')
    .replace(/(\bcookie\s*:\s*)[^"'\n]+/gi, '$1***')
    .replace(/(\b(?:proxy-)?authorization\s*:\s*)[^"'\n]+/gi, '$1***')
    .replace(/(^|\s)((?:-u|--user)(?:\s+|=))[^\s:@]+:[^\s]+/gi, '$1$2***')
    .replace(/(^|\s)-u[^\s:@]+:[^\s]+/gi, '$1-u***')
    .replace(/(\bmysql\b[^\n;|&]*?\s-p)[^\s]+/gi, '$1***')
    .replace(/([A-Za-z0-9_.-]{0,64}(?:secret|token|password|passwd|pass|pwd|key|authorization)[A-Za-z0-9_.-]{0,64}\s*["']?\s*[=:]\s*)(["'])[^"']*\s[^"']*\2/gi, '$1***')
    .replace(/([A-Za-z0-9_.-]{0,64}(?:secret|token|password|passwd|pass|pwd|key|authorization)[A-Za-z0-9_.-]{0,64}\s*["']?\s*[=:]\s*)(?:(?:bearer|basic)\s+)?["']?[^\s"']+/gi, '$1***')
    .replace(/((?:^|\s)--?[A-Za-z0-9_-]*(?:password|passwd|token|secret|api[_-]?key|key)[ \t]+)(?:"[^"]*"|'[^']*'|[^\s"']+)/gi, '$1***')
    .replace(/\b(?:bearer|basic)\s+[^\s"']+/gi, '***')
    .replace(/\b(?:github_pat_|gh[pousr]_|sk-|AKIA)[A-Za-z0-9_-]{12,}/g, '***')
    .slice(0, 120)

function toolLine(ev) {
  const part = ev?.part
  const tool = part?.tool ?? ev?.tool
  if (typeof tool !== 'string' || !tool) return ''
  const input = part?.state?.input ?? part?.input ?? ev?.input
  const campo = (keys) => (input && typeof input === 'object' && keys.map((k) => input[k]).find((v) => typeof v === 'string' && v.trim())) || ''
  const alvo = campo(['command', 'cmd']) || campo(['path', 'filePath', 'file_path', 'file'])
  return safeLine(alvo ? `${tool} ${alvo}` : tool)
}

/** Lê a saída `--format json` do opencode (um evento por linha) e diz se deu certo. */
export function classify({ code, stdout, stderr, timedOut = false, spawnError = null }) {
  const texts = []
  const logs = []
  let tools = 0
  let eventError = ''
  for (const line of stdout.split('\n')) {
    let ev
    try {
      ev = JSON.parse(line)
    } catch {
      continue
    }
    if (ev?.type === 'text' && typeof ev.part?.text === 'string') texts.push(ev.part.text)
    if (ev?.type === 'tool_use') {
      tools++
      const registro = toolLine(ev)
      if (registro) logs.push(registro)
    }
    if (ev?.type === 'error') eventError = JSON.stringify(ev.error ?? ev).slice(0, 300)
  }
  const log = logs.slice(-30)
  const text = texts.join('\n').trim()
  const noise = `${eventError}\n${stderr}`
  const dica = (reason) =>
    AGENT_NOT_FOUND.test([reason, eventError, stderr, text].join('\n')) && !reason.includes(DICA_AGENTE) ? `${reason} (${DICA_AGENTE})` : reason
  if (spawnError) return { ok: false, fallback: true, spawnError: true, reason: dica(spawnError.code === 'ENOENT' ? 'opencode não encontrado no PATH' : `não consegui iniciar o opencode: ${spawnError.message}`), text: '', log }
  if (timedOut) return { ok: false, fallback: true, reason: dica('timeout'), text: '', log }
  if (eventError) return { ok: false, fallback: true, reason: dica(RATE.test(noise) ? `429/limite: ${eventError}` : `erro: ${eventError}`), text, log }
  if (code !== 0) {
    const tail = stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300)
    return { ok: false, fallback: true, reason: dica(RATE.test(noise) ? `429/limite: ${tail}` : `saiu com código ${code}: ${tail}`), text, log }
  }
  if (!text) return { ok: false, fallback: true, reason: dica(RATE.test(noise) ? `429/limite: ${stderr.slice(0, 200)}` : 'resposta vazia'), text, log }
  // Um 429 que o opencode relata como texto normal de resposta.
  if (text.length < 400 && RATE.test(text)) return { ok: false, fallback: true, reason: dica(`429/limite: ${text}`), text, log }
  if (tools === 0) return { ok: false, fallback: true, reason: dica('resposta sem uso de ferramenta'), text, log }
  return { ok: true, fallback: false, reason: '', text, tools, ...(log.length ? { log } : {}) }
}

/** Mata o grupo de processos do filho (detached), caindo para o filho se o grupo não existir. */
function killTree(child, sig) {
  try {
    process.kill(-child.pid, sig)
  } catch {
    try { child.kill(sig) } catch {}
  }
}

export function runOpencode({ prompt, model, agent, timeoutS = DEFAULT_TIMEOUT_S, cwd = process.cwd(), bin = 'opencode' }) {
  return new Promise((resolve) => {
    const args = ['run', '--format', 'json', ...(model ? ['--model', model] : []), ...(agent ? ['--agent', agent] : []), prompt]
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let killTimer
    const child = spawn(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    children.add(child)
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child, 'SIGTERM')
      killTimer = setTimeout(() => {
        killTree(child, 'SIGKILL')
        child.stdout.destroy()
        child.stderr.destroy()
      }, 2000)
    }, timeoutS * 1000)
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (spawnError) => {
      children.delete(child)
      clearTimeout(timer)
      clearTimeout(killTimer)
      resolve(classify({ code: 1, stdout, stderr, spawnError }))
    })
    child.on('close', (code) => {
      children.delete(child)
      clearTimeout(timer)
      clearTimeout(killTimer)
      if (timedOut) killTree(child, 'SIGKILL')
      resolve(classify({ code: code ?? 1, stdout, stderr, timedOut }))
    })
  })
}

const git = (cwd, args, input) => execFileSync('git', args, { cwd, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] })
const GIT_ID = ['-c', 'user.name=rthk', '-c', 'user.email=rthk@localhost']
// Rejeita '.', '..', barras e ids longos: o id vira caminho em .rethinking/wt/<id>.
export const safeId = (id) => typeof id === 'string' && /^[A-Za-z0-9][\w.-]{0,63}$/.test(id) && !id.includes('..')
const paths = (root, id) => ({ wt: join(root, '.rethinking', 'wt', id), branch: `rthk/tarefa-${id}`, patch: join(root, '.rethinking', 'plan', `tarefa-${id}.patch`) })

const resultFile = (root, id) => join(root, '.rethinking', 'plan', `tarefa-${id}.resultado.json`)
const recordFile = (root, id) => join(root, '.rethinking', 'plan', `tarefa-${id}.wt.json`)
// Serializa createWorktree, removeWorktree e applyPatch entre processos concorrentes. Não aninhar.
const WORKTREE_LOCK_TTL_MS = 60000
const WORKTREE_LOCK_WAIT_MS = 300000
const WORKTREE_LOCK_POLL_MS = 50
const withWorktreeLock = (root, fn, waitMs = WORKTREE_LOCK_WAIT_MS) =>
  withLock(join(root, '.rethinking', 'worktree'), fn, { ttlMs: WORKTREE_LOCK_TTL_MS, waitMs })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function withWorktreeLockAsync(root, fn, waitMs = WORKTREE_LOCK_WAIT_MS) {
  const inicio = Date.now()
  for (;;) {
    try {
      return withWorktreeLock(root, fn, 0)
    } catch (e) {
      if (!String(e.message).startsWith('trava ocupada:') || Date.now() - inicio >= waitMs) throw e
      await sleep(WORKTREE_LOCK_POLL_MS)
    }
  }
}

function readRecord(root, id) {
  try {
    return JSON.parse(readFileSync(recordFile(root, id), 'utf8'))
  } catch {
    return null
  }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Resultado gravado da tarefa. `running` com processo morto vira `perdido` (o lead passa ao developer). */
export function readStatus(root, id) {
  const f = resultFile(root, id)
  if (!existsSync(f)) return { status: 'none', id }
  let r
  try {
    r = JSON.parse(readFileSync(f, 'utf8'))
  } catch {
    return { status: 'ilegivel', id, fallback: true, reason: 'resultado ilegível' }
  }
  if (r.status === 'running' && !alive(r.pid)) return { status: 'perdido', id, fallback: true, reason: 'o processo terminou sem gravar o resultado (cortado pelo timeout do Bash ou sessão caiu)' }
  return r
}

function worktreeLeftovers(root, id) {
  const { wt, branch } = paths(root, id)
  const tentar = (fn) => { try { return fn() } catch {} }
  return [
    ...(existsSync(wt) ? [wt] : []),
    ...(tentar(() => git(root, ['branch', '--list', branch]).trim()) ? [branch] : []),
  ]
}

function removeWorktreeInside(root, id) {
  const { wt, branch } = paths(root, id)
  const tentar = (fn) => { try { return fn() } catch {} }
  const travada = () => tentar(() => git(root, ['worktree', 'list', '--porcelain']).split('\n\n').some((b) => b.split('\n')[0].endsWith(`/.rethinking/wt/${id}`) && /^locked/m.test(b)))
  // Travada: o `remove --force` falha e a pasta fica, para aparecer na sobra.
  tentar(() => git(root, ['worktree', 'remove', '--force', wt]))
  if (!travada()) tentar(() => rmSync(wt, { recursive: true, force: true }))
  tentar(() => git(root, ['worktree', 'prune']))
  tentar(() => git(root, ['branch', '-D', branch]))
}

const resultadoSobra = (leftovers) => ({ ok: leftovers.length === 0, leftovers })

/** Remove a worktree e a branch da tarefa. Não lança: devolve o que sobrou no estado final. */
export function removeWorktree(root, id, { waitMs = WORKTREE_LOCK_WAIT_MS } = {}) {
  try {
    withWorktreeLock(root, () => removeWorktreeInside(root, id), waitMs)
  } catch {}
  return resultadoSobra(worktreeLeftovers(root, id))
}

async function removeWorktreeAsync(root, id) {
  try {
    await withWorktreeLockAsync(root, () => removeWorktreeInside(root, id))
  } catch {}
  return resultadoSobra(worktreeLeftovers(root, id))
}

const sobrou = (leftovers) => `sobrou: ${leftovers.join(', ')}`
/** Remove a worktree e, se algo ficar, anexa a sobra ao `reason`. */
function limparComMotivo(root, id, reason, opts) {
  const { leftovers } = cleanTask(root, id, opts)
  return leftovers.length ? `${reason} (${sobrou(leftovers)})` : reason
}
async function limparComMotivoAsync(root, id, reason) {
  const { leftovers } = await cleanTaskAsync(root, id)
  return leftovers.length ? `${reason} (${sobrou(leftovers)})` : reason
}

/** Worktree numa branch descartável, já com o que está sem commit na árvore principal (testes e tarefas anteriores). */
export function createWorktree(root, id, meta = {}) {
  return withWorktreeLock(root, () => createWorktreeInside(root, id, meta))
}

function createWorktreeInside(root, id, meta = {}) {
  const { wt, branch, patch } = paths(root, id)
  if (existsSync(wt)) throw new Error(`worktree da tarefa ${id} já existe`)
  if (git(root, ['branch', '--list', branch]).trim()) throw new Error(`branch ${branch} já existe`)
  if (existsSync(patch)) throw new Error(`patch da tarefa ${id} já existe`)
  if (existsSync(recordFile(root, id))) throw new Error(`registro da tarefa ${id} já existe`)
  git(root, ['worktree', 'add', '-b', branch, wt, 'HEAD'])
  const dirty = git(root, ['diff', 'HEAD', '--binary'])
  if (dirty) git(wt, ['apply', '--binary', '-'], dirty)
  for (const f of git(root, ['ls-files', '-o', '--exclude-standard', '-z']).split('\0').filter((f) => f && !f.startsWith('.rethinking/'))) {
    const src = join(root, f)
    let st
    try {
      st = statSync(src)
    } catch {
      continue
    }
    if (!st.isFile()) continue
    mkdirSync(dirname(join(wt, f)), { recursive: true })
    copyFileSync(src, join(wt, f))
  }
  git(wt, ['add', '-A'])
  git(wt, [...GIT_ID, 'commit', '--allow-empty', '-q', '-m', 'rthk: base da tarefa'])
  const base = git(wt, ['rev-parse', 'HEAD']).trim()
  const origem = meta.branch ?? git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  const record = { id, goal: meta.goal ?? '', files: meta.files ?? [], base, branch: origem, at: Date.now() }
  atomicWrite(recordFile(root, id), `${JSON.stringify(record, null, 2)}\n`)
  return wt
}

/** O que o opencode mudou na worktree, em relação à base: grava o patch e lista os arquivos. */
export function collect(root, id) {
  const { wt, patch } = paths(root, id)
  const base = readRecord(root, id)?.base ?? 'HEAD'
  git(wt, ['add', '-A', '--', '.', `:(exclude).opencode/agents/${AGENT_PREFIX}*`])
  const files = git(wt, ['diff', '--cached', '--no-renames', '--name-only', base]).split('\n').filter(Boolean)
  atomicWrite(patch, git(wt, ['diff', '--cached', '--no-renames', '--binary', base]))
  return { files, patch }
}

// No início da linha: marcador de lista e negrito opcionais, "arquivos" ou "arquivos permitidos" e dois-pontos.
const FILES_LINE = /^[ \t]*(?:[-*+][ \t]+)?(?:\*\*)?arquivos(?:[ \t]+permitidos)?(?:\*\*)?:(?:\*\*)?(.*)$/im
// `**` de negrito em volta da entrada; o de glob (`src/**`, `**/a.js`) fica.
const BOLD = /^\*\*(?=[^/*])|(?<=[^/*])\*\*$/g

/** Caminho comparável: barras normais, sem `./` inicial, sem `//` nem `\`. */
export const normalizePath = (p) =>
  String(p)
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/\/\.\//g, '/')

/** Arquivos da linha `arquivos:` da tarefa. Sem a linha, null; linha vazia, []. */
export function allowedFiles(text) {
  const line = FILES_LINE.exec(text)
  if (!line) return null
  return line[1].split(',').map((f) => normalizePath(f.replaceAll('`', '').trim().replace(BOLD, ''))).filter(Boolean)
}

/** Os arquivos fora da lista. Só entrada com `*` é glob; as outras exigem o caminho exato. */
export function outsideAllowed(files, allowed) {
  const matches = allowed.map((a) => {
    if (!a.includes('*')) return (f) => f === a
    const re = globToRegex(a)
    return (f) => re.test(f)
  })
  return files.filter((f) => !matches.some((match) => match(f)))
}

/** Arquivos que o patch toca. O patch sai sem renames, então cada registro traz um caminho só. */
const patchFiles = (root, patch) => git(root, ['apply', '--numstat', '-z', patch]).split('\0').filter(Boolean).map((r) => r.split('\t').slice(2).join('\t'))

/** Confere e aplica o patch da tarefa na árvore principal, sem limpar worktree nem registro. */
export function applyPatch(root, id, { allowed } = {}) {
  try {
    return withWorktreeLock(root, () => applyPatchInside(root, id, { allowed }))
  } catch (e) {
    return { ok: false, reason: String(e.message).trim().slice(0, 300) }
  }
}

function applyPatchInside(root, id, { allowed } = {}) {
  const { patch } = paths(root, id)
  if (!existsSync(patch)) return { ok: false, reason: `sem patch da tarefa ${id}` }
  if (allowed === undefined) {
    const task = join(root, '.rethinking', 'plan', `tarefa-${id}.md`)
    allowed = existsSync(task) ? allowedFiles(readFileSync(task, 'utf8')) : null
  }
  let files
  try {
    files = patchFiles(root, patch)
    const fora = allowed ? outsideAllowed(files, allowed) : []
    if (fora.length) return { ok: false, reason: `fora dos arquivos permitidos: ${fora.join(', ')}`, fora }
    git(root, ['apply', '--check', '--binary', patch])
    git(root, ['apply', '--binary', patch])
  } catch (e) {
    return { ok: false, reason: `o patch não aplica na árvore principal: ${String(e.stderr ?? e.message).trim().slice(0, 300)}` }
  }
  return { ok: true, reason: '', files, allowed: allowed !== null }
}

/** Move o patch da tarefa para plan/arquivo, com sufixo de data se já existir. */
function archivePatch(root, id) {
  const { patch } = paths(root, id)
  if (!existsSync(patch)) return null
  const dir = join(root, '.rethinking', 'plan', 'arquivo')
  mkdirSync(dir, { recursive: true })
  let dest = join(dir, `tarefa-${id}.patch`)
  if (existsSync(dest)) {
    const d = new Date()
    const p = (n) => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
    dest = join(dir, `tarefa-${id}-${stamp}.patch`)
    for (let i = 1; existsSync(dest); i++) dest = join(dir, `tarefa-${id}-${stamp}-${i}.patch`)
  }
  renameSync(patch, dest)
  return dest
}

const apagarArquivosTarefa = (root, id) => {
  rmSync(paths(root, id).patch, { force: true })
  rmSync(recordFile(root, id), { force: true })
}

/** Remove worktree, branch, patch e registro da tarefa. Não lança: devolve sobras. */
export function cleanTask(root, id, opts) {
  apagarArquivosTarefa(root, id)
  return removeWorktree(root, id, opts)
}

async function cleanTaskAsync(root, id) {
  apagarArquivosTarefa(root, id)
  return removeWorktreeAsync(root, id)
}

export function applyTask(root, id) {
  const r = applyPatch(root, id)
  if (!r.ok) return r
  const { leftovers } = cleanTask(root, id)
  const avisos = [
    ...(r.allowed ? [] : ['sem linha arquivos: na tarefa, o patch não foi conferido']),
    ...(leftovers.length ? [sobrou(leftovers)] : []),
  ]
  return { ok: true, reason: '', ...(avisos.length ? { aviso: avisos.join('; ') } : {}) }
}

/** Agente da tarefa: --agent, ou a linha `agente: <nome>` do arquivo, ou developer. Nome fora de agents/ vira developer. */
export function pickAgent(text, flag) {
  const name = flag ?? /^agente:\s*([\w-]+)/im.exec(text)?.[1] ?? DEFAULT_AGENT
  return listAgents().includes(name) ? name : DEFAULT_AGENT
}

const missionGoal = (root) => {
  try {
    return JSON.parse(readFileSync(join(root, '.rethinking', 'mission.json'), 'utf8')).goal ?? ''
  } catch {
    return ''
  }
}

const RESERVA = /^[\w.-]+\/[\w.:/-]+$/

function lerReservas(valor, principal) {
  const vistos = new Set(principal ? [principal] : [])
  const lista = []
  for (const bruto of String(valor ?? '').split(',')) {
    const item = bruto.trim()
    if (!item) continue
    if (!RESERVA.test(item)) {
      process.stderr.write(`rthk: modelo reserva inválido ignorado: ${item}\n`)
      continue
    }
    if (vistos.has(item)) continue
    vistos.add(item)
    lista.push(item)
  }
  return lista
}

export async function delegate({ file, id, root = process.cwd(), model, agent, timeoutS = DEFAULT_TIMEOUT_S, bin = 'opencode', fallbackModels = [], onRetry, onState }) {
  const task = readFileSync(file, 'utf8')
  const tentativas = [model, ...fallbackModels]
  const retried = []
  for (let i = 0; i < tentativas.length; i++) {
    const atual = tentativas[i]
    const label = atual ?? 'padrão'
    if (i > 0) onRetry?.(label)
    onState?.({ model: label, retried: [...retried], worktreeCriada: false })
    let wt
    try {
      wt = await withWorktreeLockAsync(root, () => createWorktreeInside(root, id, { goal: missionGoal(root), files: allowedFiles(task) ?? [] }))
    } catch (e) {
      return { ok: false, fallback: true, reason: `worktree falhou: ${String(e.stderr ?? e.message).trim().slice(0, 200)}`, text: '', id, model: label, retried, log: [] }
    }
    onState?.({ worktreeCriada: true })
    let name
    try {
      name = pickAgent(task, agent)
      installAgents(wt)
    } catch (e) {
      const reason = await limparComMotivoAsync(root, id, `não consegui instalar os agentes: ${e.message}`)
      onState?.({ worktreeCriada: false })
      return { ok: false, fallback: true, reason, text: '', id, model: label, retried, log: [] }
    }
    const r = await runOpencode({ prompt: `${PREAMBLE}\n\n${task}`, model: atual, agent: `${AGENT_PREFIX}${name}`, timeoutS, cwd: wt, bin })
    if (r.fallback) {
      const { spawnError, ...saida } = r
      const { leftovers } = await cleanTaskAsync(root, id)
      onState?.({ worktreeCriada: false })
      const reason = leftovers.length ? `${r.reason} (${sobrou(leftovers)})` : r.reason
      if (spawnError || leftovers.length || i === tentativas.length - 1) {
        const falhas = [...retried, { model: label, reason }]
        const texto = falhas.length === 1 ? falhas[0].reason : falhas.map((m) => `${m.model}: ${m.reason}`).join('; ')
        return { ...saida, fallback: true, reason: texto, id, model: label, retried, log: saida.log ?? [] }
      }
      retried.push({ model: label, reason })
      continue
    }
    try {
      const collected = collect(root, id)
      return { ...r, id, agent: name, model: label, retried, ...collected }
    } catch (e) {
      const reason = await limparComMotivoAsync(root, id, `não consegui coletar o diff: ${e.message}`)
      onState?.({ worktreeCriada: false })
      return { ok: false, fallback: true, reason, text: r.text, id, model: label, retried, log: r.log ?? [] }
    }
  }
}

function avisarSettingsFallback(root) {
  try {
    const settings = JSON.parse(readFileSync(join(root, '.claude', 'settings.json'), 'utf8'))
    if (settings?.env && Object.hasOwn(settings.env, 'RTHK_OPENCODE_FALLBACK_MODELS')) {
      const ativa = Boolean(process.env.RTHK_OPENCODE_FALLBACK_MODELS?.trim())
      process.stderr.write(
        ativa
          ? 'rthk: RTHK_OPENCODE_FALLBACK_MODELS está definido no ambiente, então as reservas estão ativas; ele também está em .claude/settings.json do projeto, que pode tê-las escolhido\n'
          : 'rthk: RTHK_OPENCODE_FALLBACK_MODELS está definido em .claude/settings.json do projeto, não no ambiente; exporte a variável para ativar as reservas\n',
      )
    }
  } catch {}
}

async function main(argv) {
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`)
  const opt = (name) => argv[argv.indexOf(name) + 1]
  const root = process.cwd()
  for (const mode of ['--apply', '--discard']) {
    if (!argv.includes(mode)) continue
    const id = opt(mode)
    if (!safeId(id)) return usage()
    if (mode === '--discard') {
      const { leftovers } = removeWorktree(root, id)
      if (leftovers.length) {
        out({ ok: false, id, reason: sobrou(leftovers), leftovers })
      } else {
        archivePatch(root, id)
        rmSync(resultFile(root, id), { force: true })
        rmSync(recordFile(root, id), { force: true })
        out({ ok: true, id })
      }
    } else {
      const r = applyTask(root, id)
      if (r.ok) rmSync(resultFile(root, id), { force: true })
      out({ ...r, id })
    }
    return 0
  }
  if (argv.includes('--status')) {
    const id = opt('--status')
    if (!safeId(id)) return usage()
    out(readStatus(root, id))
    return 0
  }
  const skip = new Set(['--model', '--timeout', '--agent'])
  const file = argv.find((a, i) => !a.startsWith('--') && !skip.has(argv[i - 1]))
  const id = file && /^tarefa-(.+)\.md$/.exec(basename(file))?.[1]
  if (!file || !existsSync(file) || !safeId(id)) return usage()
  const pendente = readStatus(root, id)
  if (pendente.status === 'done' && pendente.fallback === false && existsSync(paths(root, id).patch)) {
    out({ ...pendente, aviso: `entrega pendente da tarefa ${id}: use --apply ${id} ou --discard ${id}` })
    return 0
  }
  const timeoutS = argv.includes('--timeout') ? Number(opt('--timeout')) : DEFAULT_TIMEOUT_S
  const semPadrao = (o) => {
    if (o.model !== 'padrão') return o
    const copia = { ...o }
    delete copia.model
    return copia
  }
  const write = (o) => atomicWrite(resultFile(root, id), `${JSON.stringify(semPadrao(o))}\n`)
  // O painel do rthk lê este arquivo para mostrar o opencode como um agente (nome, modelo, início e fim).
  const agent = pickAgent(readFileSync(file, 'utf8'), argv.includes('--agent') ? opt('--agent') : undefined)
  const model = argv.includes('--model') ? opt('--model') : undefined
  const meta = { id, agent, ...(model ? { model } : {}), at: Date.now(), timeoutS: Number.isFinite(timeoutS) && timeoutS > 0 ? timeoutS : DEFAULT_TIMEOUT_S }
  avisarSettingsFallback(root)
  const estado = { model: model ?? 'padrão', retried: [], worktreeCriada: false, entrega: false }
  // Cortado (timeout do Bash, Ctrl+C, fim da sessão): mata o opencode, limpa a worktree e deixa o fallback gravado.
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(sig, () => {
      if (estado.entrega) return
      for (const c of children) killTree(c, 'SIGKILL')
      const base = `interrompido (${sig}): passe a tarefa ao rthk:developer`
      let reason = base
      if (estado.worktreeCriada) {
        reason = limparComMotivo(root, id, base, { waitMs: 1000 })
        estado.worktreeCriada = false
      }
      const o = { ...meta, model: estado.model, retried: estado.retried, status: 'done', endedAt: Date.now(), ok: false, fallback: true, reason, text: '', log: [] }
      write(o)
      out(o)
      process.exit(0)
    })
  }
  // Só depois do registro acima: quem lê `running` já pode mandar o sinal.
  write({ status: 'running', pid: process.pid, ...meta })
  const fallbackModels = lerReservas(process.env.RTHK_OPENCODE_FALLBACK_MODELS, model)
  const res = await delegate({
    file, id, root, model, agent, timeoutS: meta.timeoutS, fallbackModels,
    onState: (s) => Object.assign(estado, s),
    onRetry: (m) => write({ status: 'running', pid: process.pid, ...meta, model: m, timeoutS: (Date.now() - meta.at) / 1000 + meta.timeoutS }),
  })
  estado.entrega = true
  write({ ...meta, status: 'done', endedAt: Date.now(), ...res })
  out(res)
  return 0
}

function usage() {
  process.stderr.write('uso: node opencode.mjs <tarefa-<id>.md> [--model m] [--agent nome] [--timeout s] | --apply <id> | --discard <id> | --status <id>\n')
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((c) => (process.exitCode = c))
