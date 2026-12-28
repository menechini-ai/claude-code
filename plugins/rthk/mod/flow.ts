/** Order and size of a mission: a task waits for what it depends on, and dispatches stop at the approved budget. */

import { isGoverned } from './governance'

export const BUDGET_FILE = '.rethinking/budget.json'
/** Each approval `orcamento`, `orcamento-2`, ... recorded in mission.json allows this many more dispatches. */
export const EXTRA_PER_APPROVAL = 4

type Task = { id?: unknown; state?: unknown; depends?: unknown; agent?: unknown }
export type FlowMission = { goal?: unknown; status?: unknown; tasks?: Task[]; approvals?: { id?: unknown; decision?: unknown }[] }
export type Budget = { goal: string; despachos: number; teto: number }

const parse = <T>(text: unknown): T | null => {
  if (typeof text !== 'string') return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

export const parseFlow = (text: unknown): FlowMission | null => parse<FlowMission>(text)

export const parseBudget = (text: unknown): Budget | null => {
  const b = parse<Budget>(text)
  return b && typeof b.goal === 'string' && Number.isInteger(b.teto) && b.teto > 0 ? b : null
}

// A single value instead of a list is still a dependency, never "no dependency".
const waits = (task: Task, tasks: Task[]): string[] =>
  [task.depends]
    .flat()
    .filter(d => d !== undefined && d !== null && d !== '')
    .map(String)
    .filter(id => tasks.find(t => String(t.id) === id)?.state !== 'done')

/** A mission still in progress: `blocked` is paused, not finished, so its rules still hold. */
export const isOpen = (mission: FlowMission | null): boolean => mission?.status === 'running' || mission?.status === 'blocked'

/** The task id an Agent description starts with: "#2 [backend] criar endpoint". */
export const taskIdOf = (description: string): string | undefined => /^\s*#([\w-]+)/.exec(description)?.[1]

export const dependencyDenial = (type: string, description: string, mission: FlowMission | null): string | undefined => {
  if (!isGoverned(type) || !mission || !isOpen(mission)) return undefined
  const tasks = Array.isArray(mission.tasks) ? mission.tasks : []
  const id = taskIdOf(description)
  if (id === undefined) {
    // Without the id the order cannot be checked, so code is not written blind while a task is waiting.
    const blocked = tasks.some(t => t.state !== 'done' && waits(t, tasks).length > 0 && (type === 'rthk:developer' || type === `rthk:${String(t.agent)}`))
    return blocked ? `rthk: há tarefa de ${type} esperando dependência: comece a descrição com o id da tarefa ("#2 ...").` : undefined
  }
  const task = tasks.find(t => String(t.id) === id)
  if (!task) return `rthk: a tarefa #${id} não existe em mission.json.`
  const pending = waits(task, tasks)
  return pending.length ? `rthk: a tarefa #${id} depende de ${pending.map(p => `#${p}`).join(', ')}, que ainda não está done. Termine e marque a dependência antes.` : undefined
}

export const budgetDenial = (type: string, spawned: number, budget: Budget | null, mission: FlowMission | null): string | undefined => {
  if (!isGoverned(type) || !mission || !isOpen(mission) || !budget || budget.goal !== mission.goal) return undefined
  const approved = (Array.isArray(mission.approvals) ? mission.approvals : []).filter(a => a.decision === 'approved' && /^orcamento(-\d+)?$/.test(String(a.id))).length
  const max = budget.teto + approved * EXTRA_PER_APPROVAL
  if (spawned < max) return undefined
  return `rthk: orçamento da missão estourado (${spawned} despachos; previstos ${budget.despachos}, teto ${max}). Peça a decisão ao usuário e, se aprovar, registre em approvals com id "orcamento${approved ? `-${approved + 1}` : ''}".`
}

/** How many rthk agents the mission history has seen start. */
export const spawnCount = (events: unknown): number => (typeof events === 'string' ? events.split('\n').filter(l => l.includes('"type":"spawn"')).length : 0)
