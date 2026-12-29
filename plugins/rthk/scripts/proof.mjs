#!/usr/bin/env node
// Provas da missão: lê a seção `## Provas` da spec, registra evidência vista
// pelo mod em `missions/<id>/evidence.jsonl` e confere o que falta.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { validApprovals } from './approval.mjs'
import { parseReview, parseSpec } from './checklist.mjs'
import { isProjectMissionDir, sha256Text, snapshot } from './evidence.mjs'
import { withLock } from './lock.mjs'
import { appendEvent } from './project.mjs'
import { rethinkingDir } from './root.mjs'

const section = (text, title) => {
  const lines = String(text).split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().toLowerCase().startsWith(title.toLowerCase()))
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith('## '))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

const normalizarComando = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
const normalizarGoal = (text) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '')

/** Provas declaradas em `## Provas`: uma entrada por `CA`. */
export function parseProofs(text) {
  const criterios = new Map()
  for (const raw of section(text, 'Critérios de aceitação').split('\n')) {
    const m = /^- (CA\d+)\b/.exec(raw.trim())
    if (m && !criterios.has(m[1])) criterios.set(m[1], raw.trim())
  }
  const out = []
  for (const raw of section(text, 'Provas').split('\n')) {
    const line = raw.trim()
    const m = /^- (CA\d+)\s*(?:\[([^\]]+)\])?\s*:?\s*(.*)$/.exec(line)
    if (!m) continue
    const id = m[1]
    const tipo = (m[2] ?? '').trim().toLowerCase()
    const body = m[3].trim()
    const comandos = [...body.matchAll(/`([^`]+)`/g)].map((x) => x[1].trim())
    const nao = /^não verificado(?:\s*:\s*(.*))?$/i.exec(body)
    const naoVerificado = nao ? nao[1]?.trim() || 'não verificado' : undefined
    const revisao = !naoVerificado && (tipo === 'revisao' || (!comandos.length && /revis/i.test(body)))
    out.push({
      id,
      tipo,
      comandos,
      ...(naoVerificado ? { naoVerificado } : {}),
      ...(revisao ? { revisao: true } : {}),
      chave: sha256Text(`${criterios.get(id) ?? ''}\n${line}`),
    })
  }
  return out
}

const latestSpec = (dir) => {
  const plan = join(dir, 'plan')
  if (!existsSync(plan)) return null
  const name = readdirSync(plan)
    .filter((f) => /^spec-\d{12,14}\.md$/.test(f))
    .sort()
    .pop()
  if (!name) return null
  return { name, text: readFileSync(join(plan, name), 'utf8') }
}

const contexto = (dir, missionGoal) => {
  let current
  try {
    current = JSON.parse(readFileSync(join(dir, 'missions', 'current.json'), 'utf8'))
  } catch {
    return null
  }
  if (!current || typeof current.id !== 'string' || !/^\d{14}$/.test(current.id)) return null
  let rootGoal
  try {
    rootGoal = JSON.parse(readFileSync(join(dir, 'mission.json'), 'utf8'))?.goal
  } catch {}
  const goalAtual = normalizarGoal(current.goal)
  const active =
    (typeof rootGoal !== 'string' || normalizarGoal(rootGoal) === goalAtual) &&
    (missionGoal === undefined || normalizarGoal(missionGoal) === goalAtual)
  return { id: current.id, goal: current.goal, active }
}

const evidenceFile = (dir, id) => join(dir, 'missions', id, 'evidence.jsonl')

const linhasEvidencia = (file) => {
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line)
      if (obj && typeof obj === 'object') out.push(obj)
    } catch {}
  }
  return out
}

/** Lê o ledger ignorando linha cortada. */
const lerEvidencia = (dir, ctx) => {
  if (!ctx?.active) return []
  return linhasEvidencia(evidenceFile(dir, ctx.id)).filter((obj) => typeof obj.criterio === 'string')
}

const specFechadaPorOutra = (dir, currentId, specText) => {
  if (!currentId) return false
  const hash = sha256Text(specText)
  const raiz = join(dir, 'missions')
  if (!existsSync(raiz)) return false
  for (const id of readdirSync(raiz)) {
    if (id === currentId || !/^\d{14}$/.test(id)) continue
    const file = join(raiz, id, 'evidence.jsonl')
    if (linhasEvidencia(file).some((l) => l.tipo === 'spec-fechada' && l.hash === hash)) return true
  }
  return false
}

export const specClosedByOther = (dir, mission, specText) => {
  const ctx = contexto(dir, mission?.goal)
  return Boolean(ctx?.active && specFechadaPorOutra(dir, ctx.id, specText))
}

const acrescentarEvidencia = (dir, ctx, linhas) => {
  if (!ctx?.active || !linhas.length) return
  const file = evidenceFile(dir, ctx.id)
  withLock(file, () => {
    mkdirSync(dirname(file), { recursive: true })
    let text = ''
    try {
      text = readFileSync(file, 'utf8')
    } catch {}
    const prefixo = text && !text.endsWith('\n') ? '\n' : ''
    appendFileSync(file, `${prefixo}${linhas.map((l) => JSON.stringify(l)).join('\n')}\n`)
  })
}

const relevantesDe = (ca, proof, evidencias) =>
  evidencias.filter((e) => e.criterio === ca.id && (!proof.chave || !e.chave || e.chave === proof.chave))

const doComando = (relevantes, comando) => {
  const alvo = normalizarComando(comando)
  return relevantes.filter((e) => normalizarComando(e.comando) === alvo)
}

const estadoRegistro = (registro, snap) => {
  if (!snap || registro.snapshot !== snap) return 'vencida'
  return registro.resultado === 'ok' ? 'provado' : 'falhou'
}

const estadoComando = (relevantes, comando, snap) => {
  const registros = doComando(relevantes, comando)
  if (!registros.length) return 'sem evidência'
  return estadoRegistro(registros[registros.length - 1], snap)
}

const estadoDe = (ca, proof, evidencias, snap) => {
  if (!proof) return 'sem prova declarada'
  if (proof.naoVerificado) return 'não verificado'
  const relevantes = relevantesDe(ca, proof, evidencias)
  if (proof.comandos?.length) {
    const estadosCmd = proof.comandos.map((cmd) => estadoComando(relevantes, cmd, snap))
    if (estadosCmd.includes('falhou')) return 'falhou'
    if (estadosCmd.includes('vencida')) return 'vencida'
    if (estadosCmd.includes('sem evidência')) return 'sem evidência'
    return 'provado'
  }
  if (!relevantes.length) return 'sem evidência'
  return estadoRegistro(relevantes[relevantes.length - 1], snap)
}

const pendentesDe = (ca, proof, evidencias, snap) => {
  if (!proof?.comandos?.length) return []
  const relevantes = relevantesDe(ca, proof, evidencias)
  return proof.comandos.filter((cmd) => estadoComando(relevantes, cmd, snap) !== 'provado')
}

const estados = (dir, ctx, specText) => {
  const spec = parseSpec(specText)
  const proofs = new Map(parseProofs(specText).map((p) => [p.id, p]))
  const evidencias = lerEvidencia(dir, ctx)
  const snap = snapshot(dir)?.tree ?? ''
  return spec.cas.map((ca) => {
    const proof = proofs.get(ca.id)
    return {
      ca,
      proof,
      estado: estadoDe(ca, proof, evidencias, snap),
      pendentes: pendentesDe(ca, proof, evidencias, snap),
    }
  })
}

/** Critérios da spec mais nova com o mesmo estado que `status`. */
export function proofRows(dir, mission) {
  const spec = latestSpec(dir)
  if (!spec) return []
  const ctx = contexto(dir, mission?.goal)
  const cas = parseSpec(spec.text).cas
  if (ctx?.active && specFechadaPorOutra(dir, ctx.id, spec.text)) {
    return cas.map((ca) => ({ id: ca.id, texto: ca.text.trim(), estado: 'fechada por outra missão' }))
  }
  return estados(dir, ctx, spec.text).map(({ ca, estado }) => ({ id: ca.id, texto: ca.text.trim(), estado }))
}

/** Os `CA` ainda não provados e não dispensados por aprovação válida. */
export function proofProblems(dir, mission) {
  const spec = latestSpec(dir)
  if (!spec) return []
  const ctx = contexto(dir, mission?.goal)
  if (ctx?.active && specFechadaPorOutra(dir, ctx.id, spec.text)) return []
  const linhas = estados(dir, ctx, spec.text)
  const dispensados = new Set(
    validApprovals(mission, Date.now())
      .filter((a) => a?.decision === 'approved')
      .map((a) => /^dispensa-evidencia-(CA\d+)$/.exec(a.id)?.[1])
      .filter(Boolean),
  )
  return linhas
    .filter(({ ca, estado }) => estado !== 'provado' && !dispensados.has(ca.id))
    .map(({ ca, estado }) => `${ca.id}: ${estado}`)
}

const hashAtual = (dir) => snapshot(dir)?.tree ?? ''

const antesConfere = (payload, snap) => {
  if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'antes')) return true
  return typeof payload.antes === 'string' && payload.antes !== '' && payload.antes === snap
}

const snapshotParaGravar = (dir, payload, linhas) => {
  if (!linhas.length) return ''
  const snap = hashAtual(dir)
  if (!snap || !antesConfere(payload, snap)) return ''
  return snap
}

const registrar = (dir, payload) => {
  const ctx = contexto(dir)
  if (payload?.kind === 'command') {
    if (!ctx?.active) return 0
    const spec = latestSpec(dir)
    if (!spec) return 0
    const specText = spec.text
    const alvo = normalizarComando(payload.command)
    const quando = new Date().toISOString()
    const linhas = []
    for (const proof of parseProofs(specText)) {
      if (!proof.comandos.some((c) => normalizarComando(c) === alvo)) continue
      linhas.push({
        criterio: proof.id,
        tipo: proof.tipo,
        comando: alvo,
        resultado: payload.ok ? 'ok' : 'falhou',
        quando,
        origem: payload.origin ?? 'desconhecido',
        chave: proof.chave,
      })
    }
    const snap = snapshotParaGravar(dir, payload, linhas)
    if (!snap) return 0
    for (const l of linhas) l.snapshot = snap
    acrescentarEvidencia(dir, ctx, linhas)
    return 0
  }
  if (payload?.kind === 'review') {
    if (!ctx?.active) return 0
    const spec = latestSpec(dir)
    if (!spec) return 0
    const specText = spec.text
    const proofs = parseProofs(specText).filter((p) => p.revisao)
    const rows = new Map(parseReview(String(payload.answer ?? '')).rows.map((r) => [r.id, r]))
    const quando = new Date().toISOString()
    const linhas = []
    for (const proof of proofs) {
      const row = rows.get(proof.id)
      if (!row) continue
      linhas.push({
        criterio: proof.id,
        tipo: 'revisao',
        comando: '',
        resultado: row.attended === 'sim' ? 'ok' : 'falhou',
        quando,
        origem: 'review',
        chave: proof.chave,
      })
    }
    const snap = snapshotParaGravar(dir, payload, linhas)
    if (!snap) return 0
    for (const l of linhas) l.snapshot = snap
    acrescentarEvidencia(dir, ctx, linhas)
    return 0
  }
  if (payload?.kind === 'security') {
    const achados = []
    for (const raw of String(payload.answer ?? '').split(/\r?\n/)) {
      const linha = raw.trim().replace(/^[-*+]\s+/, '')
      const m = /^(?:\*\*)?\[(CRITICO|IMPORTANTE)\|([^\]]+)\](?:\*\*)?\s*(.*)$/i.exec(linha)
      if (!m) continue
      const sev = m[1].toUpperCase()
      const conf = m[2].trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
      if (!['alta', 'media'].includes(conf)) continue
      const text = m[3].trim().replace(/^\*\*\s*/, '').replace(/\s*\*\*$/, '').trim()
      if (!text) continue
      achados.push({ text, level: sev === 'CRITICO' ? 'critico' : 'alto' })
    }
    if (!achados.length) return 0
    appendEvent(dir, (p) => {
      const vistos = new Set(p.risks.map((r) => r.text))
      let n = Math.max(0, ...p.risks.map((r) => Number(String(r.id).slice(1)) || 0))
      const novos = []
      for (const a of achados) {
        if (vistos.has(a.text)) continue
        vistos.add(a.text)
        novos.push({ type: 'risco', id: `r${++n}`, text: a.text, level: a.level })
      }
      return novos
    })
    return 0
  }
  return 2
}

const status = (dir) => {
  const spec = latestSpec(dir)
  if (!spec) {
    process.stderr.write('sem spec em plan/\n')
    return 2
  }
  const ctx = contexto(dir)
  if (ctx?.active && specFechadaPorOutra(dir, ctx.id, spec.text)) {
    process.stdout.write('spec fechada por outra missão; nada pendente\n')
    return 0
  }
  const linhas = estados(dir, ctx, spec.text)
  const out = []
  const pendentes = []
  for (const { ca, estado, pendentes: comandosPendentes } of linhas) {
    out.push(`${ca.id}: ${estado}`)
    if (estado !== 'provado') {
      for (const cmd of comandosPendentes) pendentes.push(`${ca.id}: ${cmd}`)
    }
  }
  if (pendentes.length) out.push('Comandos pendentes:', ...pendentes.map((c) => `  ${c}`))
  process.stdout.write(`${out.join('\n')}\n`)
  return linhas.every(({ estado }) => estado === 'provado') ? 0 : 1
}

const registrarSpecFechada = (dir, ctx, spec) => {
  if (!ctx?.active || !spec) return
  const hash = sha256Text(spec.text)
  const ja = linhasEvidencia(evidenceFile(dir, ctx.id)).some(
    (l) => l.tipo === 'spec-fechada' && l.nome === spec.name && l.hash === hash,
  )
  if (ja) return
  acrescentarEvidencia(dir, ctx, [
    { tipo: 'spec-fechada', nome: spec.name, hash, quando: new Date().toISOString() },
  ])
}

const conferir = (dir, mission) => {
  if (!isProjectMissionDir(dir)) return 0
  const problems = proofProblems(dir, mission)
  if (problems.length) {
    process.stdout.write(`${problems.join('\n')}\n`)
    return 1
  }
  const spec = latestSpec(dir)
  if (spec) {
    const ctx = contexto(dir, mission?.goal)
    const fechadaPorOutra = Boolean(ctx?.active && specFechadaPorOutra(dir, ctx.id, spec.text))
    const todosProvados = Boolean(ctx?.active && estados(dir, ctx, spec.text).every(({ estado }) => estado === 'provado'))
    if (fechadaPorOutra || todosProvados) registrarSpecFechada(dir, ctx, spec)
  }
  return 0
}

const imprimirSnapshot = (dir) => {
  const tree = hashAtual(dir)
  process.stdout.write(`${tree}\n`)
  return tree ? 0 : 1
}

const main = ([cmd = 'status']) => {
  const dir = rethinkingDir()
  try {
    if (cmd === 'status') return status(dir)
    if (cmd === 'snapshot') return imprimirSnapshot(dir)
    if (cmd === 'registrar') {
      const payload = JSON.parse(readFileSync(0, 'utf8'))
      return registrar(dir, payload)
    }
    if (cmd === 'conferir') {
      const mission = JSON.parse(readFileSync(0, 'utf8'))
      return conferir(dir, mission)
    }
    process.stderr.write('uso: proof.mjs [status|snapshot|registrar|conferir]\n')
    return 2
  } catch (err) {
    process.stderr.write(`rthk: ${err.message}\n`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
