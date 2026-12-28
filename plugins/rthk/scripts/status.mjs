#!/usr/bin/env node
// Onde a missão está e qual é o próximo passo, calculado dos arquivos (sem modelo).
// Uso: node status.mjs [pasta=.rethinking]
// Saída 0 (também sem missão), 1 se o mission.json for inválido.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { gateProblems } from './dispatch.mjs'
import { load } from './report.mjs'
import { rethinkingDir } from './root.mjs'

const list = (v) => (Array.isArray(v) ? v : [])
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)
const name = (t) => `#${t.id} ${t.title ?? ''} (${t.agent ?? 'sem agente'})`

/** `gateProblems` trata falha do git como "nada mudou": sem repositório, isso não é resposta. */
const checkedGates = (dir, m) => {
  try {
    execFileSync('git', ['-C', dirname(resolve(dir)), 'rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' })
  } catch {
    throw new Error('sem repositório git')
  }
  return gateProblems(dir, m)
}

export function status(dir, { gates = checkedGates } = {}) {
  const m = readJson(join(dir, 'mission.json'))
  if (!m) return null
  const tasks = list(m.tasks)
  const waiting = (t) => list(t.depends).map(String).filter((id) => tasks.find((x) => String(x.id) === id)?.state !== 'done')
  const by = (state) => tasks.filter((t) => t.state === state)
  const open = tasks.filter((t) => t.state === 'pending')
  // O que não der para conferir é dito: silêncio aqui leria como "está tudo certo".
  const unchecked = []
  const attempt = (label, fn, fallback) => {
    try {
      return fn()
    } catch (error) {
      unchecked.push(`${label} (${String(error.message).split('\n')[0]})`)
      return fallback
    }
  }
  const budget = attempt('orçamento', () => readJson(join(dir, 'budget.json')), null)
  const history = attempt('histórico', () => load(dir).find((h) => h.goal === m.goal), undefined)
  const missing = attempt('portões', () => gates(dir, m), [])
  const out = {
    goal: m.goal,
    status: m.status,
    counts: Object.fromEntries(['done', 'running', 'pending', 'blocked'].map((s) => [s, by(s).length])),
    running: by('running'),
    ready: open.filter((t) => !waiting(t).length),
    waiting: open.filter((t) => waiting(t).length).map((t) => ({ ...t, on: waiting(t) })),
    decision: list(m.approvals).find((a) => !a.decision) ?? null,
    missing,
    unchecked,
    budget: budget?.goal === m.goal ? budget : null,
    spawns: history ? Object.values(history.agents).reduce((n, a) => n + a.spawns, 0) : 0,
    minutes: history ? Math.round(history.ms / 6000) / 10 : null,
    output: history ? Object.values(history.models).reduce((n, x) => n + x.output, 0) : null,
    pending: list(m.pendencias),
    result: m.result ?? '',
  }
  out.next = nextStep(out, by('blocked'))
  return out
}

function nextStep(s, blocked) {
  if (s.decision) return `decidir "${s.decision.action}" (${s.decision.id})`
  if (s.status === 'done' || s.status === 'partial') return 'missão encerrada: veja /rthk:report'
  if (s.status === 'blocked') return s.pending[0] ? `resolver a pendência: ${s.pending[0].acao}` : 'destravar a missão (sem pendência registrada)'
  if (s.budget && s.spawns >= s.budget.teto) return 'orçamento no teto: decidir se aprova mais despachos ("orcamento") ou divide a missão'
  if (s.running.length) return `esperar ${s.running.map((t) => `#${t.id}`).join(', ')}`
  if (s.ready.length) return `despachar ${name(s.ready[0])}`
  if (blocked.length) return `destravar ${name(blocked[0])}`
  if (s.waiting.length) return `rever dependências: ${s.waiting.map((t) => `#${t.id}`).join(', ')} esperam tarefa que não vai rodar`
  if (s.missing.length) return `cumprir o que falta: ${s.missing[0]}`
  if (s.unchecked.length) return `resolver o que não foi verificado antes de fechar: ${s.unchecked[0]}`
  return 'validar e fechar a missão'
}

export function format(s) {
  const out = [`Missão: ${s.goal}`, `Status: ${s.status}`, `Tarefas: ${s.counts.done} done, ${s.counts.running} running, ${s.counts.pending} pending, ${s.counts.blocked} blocked`]
  if (s.ready.length) out.push(`Liberadas: ${s.ready.map(name).join('; ')}`)
  if (s.waiting.length) out.push(`Esperando: ${s.waiting.map((t) => `#${t.id} (por ${t.on.map((i) => `#${i}`).join(', ')})`).join('; ')}`)
  out.push(`Decisão pendente: ${s.decision ? s.decision.action : 'nenhuma'}`)
  if (s.missing.length) out.push('Falta para fechar:', ...s.missing.map((p) => `- ${p}`))
  for (const u of s.unchecked) out.push(`Não verificado: ${u}`)
  if (s.budget) out.push(`Despachos: ${s.spawns} feitos, ${s.budget.despachos} previstos, teto ${s.budget.teto}`)
  if (s.minutes !== null) out.push(`Até agora: ${s.minutes} min, ${s.output.toLocaleString('pt-BR')} tokens de saída`)
  if (s.result) out.push(`Resultado: ${s.result}`)
  out.push(`Próximo passo: ${s.next}`)
  return out.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const s = status(process.argv[2] ?? rethinkingDir())
    process.stdout.write(`${s ? format(s) : 'Nenhuma missão em andamento. Use /rthk:run <tarefa>.'}\n`)
  } catch (error) {
    process.stdout.write(`mission.json inválido: ${String(error.message).split('\n')[0]}\n`)
    process.exitCode = 1
  }
}
