// Evidência acorrentada ao diff: snapshot do conteúdo da árvore de trabalho,
// hashes canônicos e leitura do ledger `.rethinking/attest.jsonl`.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { atomicWrite } from './atomic.mjs'
import { withLock } from './lock.mjs'

export const ATTEST_FILE = 'attest.jsonl'

const sha256 = (text) => createHash('sha256').update(text).digest('hex')

/** JSON canônico (chaves ordenadas) para os digests não dependerem da ordem das chaves. */
export function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export const digest = (value) => sha256(stable(value))

/** Hash das verificações registradas no mission.json. */
export function digestVerifications(list) {
  const rows = Array.isArray(list) ? list : []
  return digest(rows.map((v) => ({ comando: String(v?.comando ?? ''), resultado: String(v?.resultado ?? '') })))
}

/** Hash dos itens do checklist (sem o próprio atestado). */
export function digestItems(items) {
  return digest(items)
}

const real = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return resolve(p)
  }
}

export function gitToplevel(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim()
  } catch {
    return ''
  }
}

/** True quando `dir` é um `.rethinking/` na raiz de um repositório Git (não exemplos nem pasta avulsa). */
export function isProjectMissionDir(dir) {
  const abs = real(dir)
  if (basename(abs) !== '.rethinking') return false
  const root = dirname(abs)
  return existsSync(join(root, '.git')) && real(gitToplevel(abs)) === root
}

/**
 * Snapshot do conteúdo da árvore de trabalho (arquivos rastreados e novos não
 * ignorados), sem `.rethinking/`. Usa um índice temporário do Git: não mexe no
 * índice real e não muda quando o mesmo conteúdo é commitado.
 */
export function snapshot(dir) {
  const root = gitToplevel(dir)
  if (!root) return null
  const temp = mkdtempSync(join(tmpdir(), 'rthk-attest-'))
  const index = join(temp, 'index')
  const excludes = join(temp, 'ignore')
  const env = { ...process.env, GIT_INDEX_FILE: index }
  try {
    // Ignora `.rethinking/` também quando o projeto esqueceu de pôr no .gitignore,
    // sem tocar no .gitignore nem no índice real. Mantém o ignore global, se houver.
    let globalIgnore = ''
    try {
      const configured = execFileSync('git', ['-C', root, 'config', '--path', '--get', 'core.excludesFile'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      if (configured && existsSync(configured)) globalIgnore = readFileSync(configured, 'utf8')
    } catch {}
    if (!globalIgnore) {
      const xdg = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
      const fallback = join(xdg, 'git', 'ignore')
      if (existsSync(fallback)) globalIgnore = readFileSync(fallback, 'utf8')
    }
    writeFileSync(excludes, `${globalIgnore}\n.rethinking/\n`)
    const run = (args) =>
      execFileSync('git', ['-C', root, '-c', `core.excludesFile=${excludes}`, ...args], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 15000,
      }).trim()
    try {
      run(['read-tree', 'HEAD'])
    } catch {}
    run(['add', '-A', '--', '.'])
    const tree = run(['write-tree'])
    let head = ''
    try {
      head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 3000,
      }).trim()
    } catch {}
    let branch = ''
    try {
      branch = execFileSync('git', ['-C', root, 'branch', '--show-current'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 3000,
      }).trim()
    } catch {}
    return { tree, head, branch, root }
  } catch {
    return null
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

export const attestPath = (dir) => join(dir, ATTEST_FILE)

export function readAttestations(dir) {
  const file = attestPath(dir)
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (item && typeof item.snapshot === 'string') out.push(item)
    } catch {}
  }
  return out
}

export function latestAttestation(dir) {
  const list = readAttestations(dir)
  return list.length ? list[list.length - 1] : null
}

export function appendAttestation(dir, entry) {
  withLock(attestPath(dir), () => {
    const list = readAttestations(dir)
    const text = `${[...list, entry].map((e) => JSON.stringify(e)).join('\n')}\n`
    atomicWrite(attestPath(dir), text)
  })
}

/** Revisão emparelhada com a spec mais nova (mesmo critério do checklist). */
export function latestReview(dir) {
  const plan = join(dir, 'plan')
  if (!existsSync(plan)) return null
  const stamp = readdirSync(plan)
    .map((f) => /^spec-(\d{12})\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .pop()
  if (!stamp) return null
  const name = `review-${stamp}.md`
  const file = join(plan, name)
  if (!existsSync(file)) return null
  return { name, stamp, text: readFileSync(file, 'utf8') }
}

export const sha256Text = sha256

/**
 * Confere o atestado contra o estado atual. Devolve `{ na }` quando o item não
 * se aplica, ou `{ total, problems }`.
 */
export function checkEvidence(dir, mission, coreItems) {
  if (!isProjectMissionDir(dir)) return { na: 'fora de um projeto Git com .rethinking/ na raiz' }
  if (mission?.status !== 'done') return { na: 'missão ainda não terminou' }
  const last = latestAttestation(dir)
  if (!last) {
    return {
      total: 1,
      problems: ['status done sem atestado: rode node attest.mjs (com o checklist ok) e rode o checklist de novo'],
    }
  }
  const problems = []
  let total = 0
  const rule = (ok, msg) => {
    total++
    if (!ok) problems.push(msg)
  }
  const snap = snapshot(dir)
  rule(Boolean(snap) && snap.tree === last.snapshot, snap ? 'o diff mudou depois do último atestado: peça nova revisão e rode attest.mjs de novo' : 'não consegui calcular o snapshot do diff (git falhou)')

  const review = latestReview(dir)
  const reviewSha = review ? sha256(review.text) : ''
  const verdict = review ? /^- Veredito:\s*(\S+)/m.exec(review.text)?.[1] ?? '' : ''
  rule(Boolean(reviewSha) && reviewSha === last.reviewSha, review ? 'a revisão mudou depois do atestado: rode attest.mjs de novo' : 'sem arquivo de revisão para conferir o atestado')
  rule(last.veredito === 'PASS' && verdict === 'PASS', 'atestado sem veredito PASS da revisão')
  rule(digestVerifications(mission.verificacoes) === last.verificacoes, 'as verificações mudaram depois do atestado: rode attest.mjs de novo')
  rule(digestItems(coreItems) === last.checklist, 'o checklist mudou depois do atestado: rode attest.mjs de novo')
  return { total, problems }
}

export { sha256 }
