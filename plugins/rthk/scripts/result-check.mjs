#!/usr/bin/env node
// Confere o que cada agente declarou contra o que aconteceu, sem modelo: os arquivos contra o diff,
// e os comandos de teste contra os que o mod viu o agente rodar (`events.jsonl`).
// Uso: node result-check.mjs [pasta=.rethinking] [--agente <id>] [--arquivos a,b] [--json]
// Saída 0 se tudo bate, 1 se algo não bate ou não há resultado, 2 se o uso estiver errado.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { changes } from './dispatch.mjs'
import { rethinkingDir } from './root.mjs'

const LISTS = ['files', 'tests', 'unverified']
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** Problemas de um resultado. `changed` são os arquivos do diff; `commands` os que o agente rodou. */
export function checkResult({ result, agent, changed, commands, allowed = null }) {
  if (!result) return ['o agente não terminou com o bloco JSON do contrato']
  const problems = []
  if (!['done', 'partial', 'blocked'].includes(result.status)) problems.push(`status inválido: ${result.status}`)
  for (const key of LISTS) if (!Array.isArray(result[key])) problems.push(`"${key}" precisa ser uma lista`)
  const files = Array.isArray(result.files) ? result.files.map(String) : []
  if (files.length && ['rthk:tester', 'rthk:reviewer', 'rthk:security', 'rthk:qa'].includes(agent)) problems.push(`${agent} não escreve, mas declarou arquivos: ${files.join(', ')}`)
  for (const f of files) {
    if (!changed.includes(f)) problems.push(`declarou ${f}, que não está no diff`)
    if (allowed && !allowed.includes(f)) problems.push(`${f} está fora dos arquivos permitidos`)
  }
  for (const t of Array.isArray(result.tests) ? result.tests : []) {
    const claimed = squash(t?.command)
    const ran = commands.filter((c) => squash(c.command).includes(claimed))
    if (!claimed || !ran.length) problems.push(`declarou o comando "${claimed}", que não foi visto rodando`)
    else if (t.result === 'ok' && !ran.at(-1).ok) problems.push(`declarou "${claimed}" como ok, mas a última execução falhou`)
  }
  return problems
}

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function run(dir, { agent = null, allowed = null } = {}) {
  const current = readJson(join(dir, 'missions', 'current.json'))
  if (!current) return { error: 'sem histórico de missão (.rethinking/missions/current.json): o mod do rthk está carregado?' }
  const folder = join(dir, 'missions', current.id)
  const results = join(folder, 'resultados')
  const names = existsSync(results) ? readdirSync(results).filter((f) => f.endsWith('.json') && (!agent || f === `${agent}.json`)) : []
  if (!names.length) return { error: agent ? `sem resultado do agente ${agent}` : 'nenhum resultado de agente nesta missão' }
  const eventsFile = join(folder, 'events.jsonl')
  const events = existsSync(eventsFile)
    ? readFileSync(eventsFile, 'utf8').split('\n').flatMap((l) => {
        try {
          return l ? [JSON.parse(l)] : []
        } catch {
          return []
        }
      })
    : []
  const root = dirname(resolve(dir))
  const c = changes(root)
  if (c.error) return { error: c.error }
  const changed = c.files
  const local = (f) => (f.startsWith('/') ? relative(root, f) : f.replace(/^\.\//, ''))
  return {
    agents: names.map((name) => {
      const saved = readJson(join(results, name)) ?? {}
      const result = saved.result && Array.isArray(saved.result.files) ? { ...saved.result, files: saved.result.files.map((f) => local(String(f))) } : saved.result
      const commands = events.filter((e) => e.type === 'command' && e.id === saved.id)
      return { id: saved.id, agent: saved.agent, problems: checkResult({ result, agent: saved.agent, changed, commands, allowed }) }
    }),
  }
}

function main(argv) {
  let dir = null
  let agent = null
  let allowed = null
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') json = true
    else if (a === '--agente' && /^[\w-]+$/.test(argv[i + 1] ?? '')) agent = argv[++i]
    else if (a === '--arquivos' && argv[i + 1]) allowed = argv[++i].split(',').map((f) => f.trim()).filter(Boolean)
    else if (a.startsWith('-') || dir) {
      process.stderr.write('uso: node result-check.mjs [pasta=.rethinking] [--agente <id>] [--arquivos a,b] [--json]\n')
      return 2
    } else dir = a
  }
  const r = run(dir ?? rethinkingDir(), { agent, allowed })
  if (json) process.stdout.write(`${JSON.stringify(r, null, 2)}\n`)
  else if (r.error) process.stderr.write(`${r.error}\n`)
  else for (const a of r.agents) process.stdout.write(a.problems.length ? `${a.agent} ${a.id}: ${a.problems.join(' | ')}\n` : `${a.agent} ${a.id}: confere\n`)
  return r.error || r.agents.some((a) => a.problems.length) ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
