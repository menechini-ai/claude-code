#!/usr/bin/env node
// Relatório de uma missão a partir do histórico em `.rethinking/missions/`: quem rodou, quanto levou,
// tokens por modelo, recusas, aprovações e o que o dispatch propôs. Sem modelo.
// Uso: node report.mjs [pasta=.rethinking] [--id <missão>] [--todas] [--json]
// Saída 0, 1 se não há histórico, 2 se o uso estiver errado.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rethinkingDir } from './root.mjs'

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
const parseEvents = (text) =>
  text.split('\n').flatMap((l) => {
    try {
      return l ? [JSON.parse(l)] : []
    } catch {
      return []
    }
  })

const TOKENS = ['input', 'output', 'cacheRead', 'cacheWrite']

/** Resume os eventos de uma missão. */
export function summarize(events) {
  const agents = {}
  const models = {}
  const row = (type) => (agents[type] ??= { spawns: 0, failed: 0, denied: 0, ms: 0, output: 0, tasks: [] })
  const typeOf = new Map(events.filter((e) => e.type === 'spawn').map((e) => [e.id, e.agent]))
  for (const e of events) {
    if (e.type === 'spawn') {
      row(e.agent).spawns++
      if (e.task) row(e.agent).tasks.push(e.task)
    }
    else if (e.type === 'deny' || e.type === 'violation') row(e.agent).denied++
    else if (e.type === 'done') {
      row(e.agent).ms += e.ms ?? 0
      if (e.status !== 'completed') row(e.agent).failed++
    } else if (e.type === 'usage') {
      const m = (models[e.model] ??= Object.fromEntries(TOKENS.map((k) => [k, 0])))
      for (const k of TOKENS) m[k] += e[k] ?? 0
      const type = e.id === 'main' ? 'lead' : typeOf.get(e.id)
      if (type) row(type).output += e.output ?? 0
    }
  }
  const at = events.map((e) => Date.parse(e.at)).filter(Number.isFinite)
  return {
    goal: events.find((e) => e.type === 'mission')?.goal ?? '',
    status: events.findLast((e) => e.type === 'status')?.to ?? events.find((e) => e.type === 'mission')?.status ?? '',
    start: at.length ? new Date(Math.min(...at)).toISOString() : '',
    ms: at.length ? Math.max(...at) - Math.min(...at) : 0,
    agents,
    models,
    denials: events.filter((e) => e.type === 'deny' || e.type === 'violation').map((e) => e.reason),
    approvals: events.filter((e) => e.type === 'approval').map((e) => `${e.approval}: ${e.decision}`),
    failedCommands: events.filter((e) => e.type === 'command' && !e.ok).map((e) => e.command),
  }
}

export function load(dir, id = null) {
  const root = join(dir, 'missions')
  const ids = existsSync(root) ? readdirSync(root).filter((n) => /^\d{14}$/.test(n)).sort() : []
  const chosen = id ?? readJson(join(root, 'current.json'))?.id ?? ids.at(-1)
  return ids.filter((n) => id === '*' || n === chosen).map((n) => ({
    id: n,
    ...summarize(parseEvents(readText(join(root, n, 'events.jsonl')))),
    dispatch: readJson(join(root, n, 'dispatch.json')),
  }))
}

const minutes = (ms) => `${Math.round(ms / 6000) / 10} min`
const num = (n) => n.toLocaleString('pt-BR')

export function format(m) {
  const out = [`Missão ${m.id}: ${m.goal}`, `Status: ${m.status} · ${minutes(m.ms)} entre o primeiro e o último evento`, 'Agentes:']
  const names = Object.entries(m.agents)
  const why = (n) => (m.dispatch?.selected ?? []).find((s) => `rthk:${s.agent}` === n)?.why
  out.push(...(names.length ? names.map(([n, a]) => `- ${n}: ${a.spawns} despacho(s), ${minutes(a.ms)}, ${num(a.output)} tokens de saída${a.failed ? `, ${a.failed} falha(s)` : ''}${a.denied ? `, ${a.denied} recusa(s)` : ''}${a.tasks.length ? ` · para: ${a.tasks.join('; ')}` : ''}${why(n) ? ` · porque: ${why(n)}` : ''}`) : ['- nenhum']))
  out.push('Tokens por modelo (entrada / saída / cache lido / cache escrito):')
  const models = Object.entries(m.models)
  out.push(...(models.length ? models.map(([n, t]) => `- ${n}: ${TOKENS.map((k) => num(t[k])).join(' / ')}`) : ['- não medido']))
  for (const s of m.dispatch?.selected ?? []) out.push(`Dispatch propôs ${s.agent}${s.task ? ` (tarefa ${s.task})` : ''}: ${s.why}`)
  for (const s of m.dispatch?.skipped ?? []) out.push(`Dispatch deixou fora ${s.agent}: ${s.why}`)
  if (m.approvals.length) out.push(`Aprovações: ${m.approvals.join('; ')}`)
  for (const d of m.denials) out.push(`Recusa: ${d}`)
  for (const c of m.failedCommands) out.push(`Comando que falhou: ${c}`)
  return out.join('\n')
}

function main(argv) {
  let dir = null
  let id = null
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') json = true
    else if (a === '--todas') id = '*'
    else if (a === '--id' && /^\d{14}$/.test(argv[i + 1] ?? '')) id = argv[++i]
    else if (a.startsWith('-') || dir) {
      process.stderr.write('uso: node report.mjs [pasta=.rethinking] [--id <missão>] [--todas] [--json]\n')
      return 2
    } else dir = a
  }
  const list = load(dir ?? rethinkingDir(), id)
  if (!list.length) {
    process.stderr.write('nenhum histórico em .rethinking/missions/\n')
    return 1
  }
  if (json) process.stdout.write(`${JSON.stringify(list, null, 2)}\n`)
  else if (id === '*') for (const m of list) process.stdout.write(`${m.id} · ${m.status} · ${Object.values(m.agents).reduce((n, a) => n + a.spawns, 0)} despacho(s) · ${num(Object.values(m.models).reduce((n, t) => n + t.output, 0))} tokens de saída · ${m.goal}\n`)
  else process.stdout.write(`${format(list[0])}\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
