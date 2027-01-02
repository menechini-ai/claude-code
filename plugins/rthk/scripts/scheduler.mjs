#!/usr/bin/env node
// Diz quais tarefas da spec podem ser despachadas agora e por que as outras esperam. Só lê.
// Uso: node scheduler.mjs [--spec arquivo] [--max n]
//   sem --spec, a spec mais nova de .rethinking/plan; sem --max, 2 (4 com a aprovação `paralelo`),
//   e com `executor: opencode` no mission.json, até 10.
// Saída: uma linha JSON `{ ready, waiting }`; 0 ok, 1 entrada ilegível, 2 uso errado.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { validApprovals } from './approval.mjs'
import { globToRegex, specTasks } from './dispatch.mjs'
import { normalizePath } from './opencode.mjs'
import { rethinkingDir } from './root.mjs'

const covers = (glob, file) => {
  const g = normalizePath(glob)
  const f = normalizePath(file)
  return g === f || (g.includes('*') && globToRegex(g).test(f))
}
const overlap = (a, b) => a.some((x) => b.some((y) => covers(x, y) || covers(y, x)))

/** Tamanho da maior cadeia de tarefas que dependem, direta ou indiretamente, de `id`. */
const chain = (tasks, id, seen = new Set([id])) =>
  Math.max(0, ...tasks.filter((t) => t.depends.includes(id) && !seen.has(t.id)).map((t) => 1 + chain(tasks, t.id, new Set([...seen, t.id]))))

/**
 * `tasks` são `{ id, depends, files }`, `states` é `{ id: estado }` e `records` são as worktrees
 * pendentes `{ id, files }`. Tarefa `running` ocupa vaga e segura os arquivos dela.
 */
export function schedule({ tasks, states, records, max }) {
  const running = tasks.filter((t) => states[t.id] === 'running')
  const held = [...records, ...running]
  const pending = tasks
    .filter((t) => !['done', 'running'].includes(states[t.id]))
    .map((t) => ({ ...t, weight: chain(tasks, t.id) }))
    .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id, 'en', { numeric: true }))

  const ready = []
  const waiting = []
  let free = max - running.length
  for (const t of pending) {
    const missing = t.depends.filter((d) => states[d] !== 'done')
    const busy = held.find((h) => overlap(t.files, h.files))
    let reason
    if (missing.length) reason = `dependência pendente: ${missing.join(', ')}`
    else if (!t.files.length) reason = 'sem arquivos na spec'
    else if (busy) reason = `arquivo em comum com a tarefa ${busy.id}`
    else if (free <= 0) reason = 'sem vaga'

    if (reason) {
      waiting.push({ id: t.id, reason })
    } else {
      ready.push(t.id)
      held.push(t)
      free--
    }
  }
  return { ready, waiting }
}

const newestSpec = (planDir) => {
  const name = readdirSync(planDir).filter((f) => /^spec-\d{12}\.md$/.test(f)).sort().pop()
  if (!name) throw new Error('nenhuma spec em .rethinking/plan')
  return join(planDir, name)
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

function readMission(dir) {
  try {
    return readJson(join(dir, 'mission.json'))
  } catch (err) {
    if (err.code === 'ENOENT') return {}
    throw err
  }
}

function run(dir, { spec, max }) {
  const planDir = join(dir, 'plan')
  const text = readFileSync(spec ?? newestSpec(planDir), 'utf8')
  // Só da seção em diante: uma lista numerada antes dela não pode responder pelos arquivos.
  const tasks = specTasks(text.slice(Math.max(0, text.search(/^## Tarefas/m))))
  if (!tasks.length) throw new Error('a spec não tem tarefas')
  const mission = readMission(dir)
  const records = readdirSync(planDir)
    .filter((f) => /^tarefa-.+\.wt\.json$/.test(f))
    .map((f) => readJson(join(planDir, f)))
  const approved = validApprovals(mission).some((a) => a.id === 'paralelo' && a.decision === 'approved')
  const limit = mission.executor === 'opencode' ? Math.min(max ?? 10, 10) : max ?? (approved ? 4 : 2)
  return schedule({
    tasks,
    states: Object.fromEntries((mission.tasks ?? []).map((t) => [t.id, t.state])),
    records,
    max: limit,
  })
}

function main(argv) {
  let values
  try {
    values = parseArgs({ args: argv, options: { spec: { type: 'string' }, max: { type: 'string' } } }).values
    if (values.max !== undefined && !/^[1-9]\d*$/.test(values.max)) throw new Error('--max precisa ser um inteiro positivo')
  } catch (err) {
    process.stderr.write(`${err.message}\nuso: node scheduler.mjs [--spec arquivo] [--max n]\n`)
    return 2
  }
  try {
    const max = values.max === undefined ? undefined : Number(values.max)
    process.stdout.write(`${JSON.stringify(run(rethinkingDir(), { spec: values.spec, max }))}\n`)
    return 0
  } catch (err) {
    process.stderr.write(`rthk: ${err.message}\n`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
