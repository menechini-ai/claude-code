// Memória entre missões: ledger local em `.rethinking/licoes.jsonl`.
// Regista decisões (rulings), pendências, achados do reviewer e a nota final de
// cada missão fechada. Sem modelo, sem rede e sem dependência externa.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { atomicWrite } from './atomic.mjs'
import { withLock } from './lock.mjs'

export const LESSONS_FILE = 'licoes.jsonl'
const MAX_LESSONS = 200
const MAX_TEXT = 300
const MAX_FINDINGS = 5

export const lessonsPath = (dir) => join(dir, LESSONS_FILE)

const clip = (value, max = MAX_TEXT) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Lê o ledger; linhas inválidas são ignoradas para uma linha quebrada não apagar o resto. */
export function readLessons(dir) {
  const file = lessonsPath(dir)
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (item && typeof item.texto === 'string' && item.texto.trim()) out.push(item)
    } catch {}
  }
  return out
}

/** Id curto e estável de uma lição, para validá-la pela linha de comando. */
export const lessonId = (l) => createHash('sha256').update(`${l.tipo ?? ''}\u0000${l.texto}`).digest('hex').slice(0, 8)

export const isValidated = (l) => l.estado === 'validada'

/** Promove uma lição candidata: só com a evidência de quem conferiu. Devolve a lição, ou null se o id não existe. */
export function validateLesson(dir, id, evidencia, { at = new Date().toISOString() } = {}) {
  return withLock(lessonsPath(dir), () => {
    const all = readLessons(dir)
    const hit = all.find((l) => lessonId(l) === id)
    if (!hit) return null
    Object.assign(hit, { estado: 'validada', evidencia: clip(evidencia), validadaEm: at })
    atomicWrite(lessonsPath(dir), `${all.map((l) => JSON.stringify(l)).join('\n')}\n`)
    return hit
  })
}

/** Filtra por termos (todos precisam aparecer em texto, missão ou tipo). */
export function searchLessons(lessons, query = '') {
  const terms = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return lessons
  return lessons.filter((l) => {
    const hay = `${l.texto ?? ''} ${l.missao ?? ''} ${l.tipo ?? ''}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}

function section(text, title) {
  const lines = String(text ?? '').split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().toLowerCase().startsWith(title.toLowerCase()))
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith('## '))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

/** Achados `[GRAVIDADE|confiança] ...` da revisão, sem repetir. */
export function parseFindings(review) {
  const out = []
  for (const line of section(review, 'Achados').split('\n')) {
    const t = line.trim()
    if (!/^\[(CRITICO|IMPORTANTE|INFO)\|/i.test(t)) continue
    const text = clip(t)
    if (text && !out.includes(text)) out.push(text)
    if (out.length >= MAX_FINDINGS) break
  }
  return out
}

/** Branch anotada na spec mais nova, se houver. */
export function branchOfSpec(dir) {
  const plan = join(dir, 'plan')
  if (!existsSync(plan)) return ''
  const stamp = readdirSync(plan)
    .map((f) => /^spec-(\d{12})\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .pop()
  if (!stamp) return ''
  const text = readFileSync(join(plan, `spec-${stamp}.md`), 'utf8')
  return /^- Branch:\s*(\S+)/m.exec(text)?.[1] ?? ''
}

function latestReview(dir) {
  const plan = join(dir, 'plan')
  if (!existsSync(plan)) return ''
  const stamp = readdirSync(plan)
    .map((f) => /^spec-(\d{12})\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .pop()
  if (!stamp) return ''
  const file = join(plan, `review-${stamp}.md`)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** Lições que uma missão fechada produz (sem deduplicar). */
export function lessonsFromMission(mission, { review = '', branch = '', at = new Date().toISOString() } = {}) {
  const missao = clip(mission?.goal, 120)
  const base = { at, ...(missao ? { missao } : {}), ...(branch ? { branch } : {}) }
  const out = []
  for (const r of Array.isArray(mission?.rulings) ? mission.rulings : []) {
    const texto = clip(r)
    if (texto) out.push({ ...base, tipo: 'decisao', texto })
  }
  for (const p of Array.isArray(mission?.pendencias) ? mission.pendencias : []) {
    const texto = clip([p?.acao, p?.comando ? `comando: ${p.comando}` : ''].filter(Boolean).join(' — '))
    if (texto) out.push({ ...base, tipo: 'pendencia', texto })
  }
  for (const texto of parseFindings(review)) out.push({ ...base, tipo: 'achado', texto })
  const notas = (Array.isArray(mission?.notas) ? mission.notas : []).filter((n) => Number.isFinite(n))
  if (notas.length) {
    const texto = clip(`Nota do checklist: ${notas.join(' → ')}${mission?.result ? ` — ${mission.result}` : ''}`)
    out.push({ ...base, tipo: 'resultado', texto })
  }
  return out
}

/** Regista as lições de uma missão `done`/`partial`, sem duplicar tipo+texto. */
export function recordLessons(dir, mission, { at = new Date().toISOString(), review, branch } = {}) {
  // Sem nada a gravar, só lê: não cria a trava nem a pasta.
  if (!mission || !['done', 'partial'].includes(mission.status)) return { added: 0, total: readLessons(dir).length }
  return withLock(lessonsPath(dir), () => {
    const existing = readLessons(dir)
    const fresh = lessonsFromMission(mission, {
      review: review ?? latestReview(dir),
      branch: branch ?? branchOfSpec(dir),
      at,
    })
    const seen = new Set(existing.map((l) => `${l.tipo ?? ''}\u0000${l.texto}`))
    const added = fresh.filter((l) => {
      const key = `${l.tipo}\u0000${l.texto}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (!added.length) return { added: 0, total: existing.length }
    const all = [...existing, ...added].slice(-MAX_LESSONS)
    atomicWrite(lessonsPath(dir), `${all.map((l) => JSON.stringify(l)).join('\n')}\n`)
    return { added: added.length, total: all.length }
  })
}

/** Texto curto das lições mais recentes para o contexto de sessão. */
export function lessonsDigest(lessons, limit = 3, maxChars = 160) {
  return lessons
    .slice(-limit)
    .reverse()
    .map((l) => `[${l.tipo ?? 'licao'}] ${clip(l.texto, maxChars)}`)
    .join(' | ')
}
