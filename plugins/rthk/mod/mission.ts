/** The mission file `.rethinking/mission.json`: parsing and progress. */

import type { Approval, Mission, MissionTask } from '../types'
import { clip } from './format'

export const MISSION_FILE = /(^|\/)\.rethinking\/mission\.json$/i

const TASK_STATES = ['pending', 'running', 'done', 'blocked']
const STATUSES = ['running', 'done', 'partial', 'blocked']
const DECISIONS = ['approved', 'rejected', 'adjusted']
const str = (v: unknown, n = 200) => (typeof v === 'string' ? clip(v.replace(/\s+/g, ' ').trim(), n) : '')

/** Read the mission file the orchestrator wrote. Anything malformed returns null (the pane keeps its last good one). */
export const parseMission = (text: string): Mission | null => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const goal = str(o.goal)
  if (!goal) return null
  const tasks: MissionTask[] = (Array.isArray(o.tasks) ? o.tasks : []).slice(0, 40).flatMap((t, i) => {
    const r = (t ?? {}) as Record<string, unknown>
    const title = str(r.title, 120)
    if (!title) return []
    const state = TASK_STATES.includes(r.state as string) ? (r.state as MissionTask['state']) : 'pending'
    const depends = (Array.isArray(r.depends) ? r.depends : []).map(d => str(d, 20)).filter(Boolean).slice(0, 10)
    return [{ id: str(r.id, 20) || String(i + 1), title, state, ...(depends.length ? { depends } : {}), ...(str(r.agent, 30) ? { agent: str(r.agent, 30) } : {}) }]
  })
  const approvals: Approval[] = (Array.isArray(o.approvals) ? o.approvals : []).slice(0, 20).flatMap((a, i) => {
    const r = (a ?? {}) as Record<string, unknown>
    const action = str(r.action)
    if (!action) return []
    const scope = typeof r.scope === 'string' ? str(r.scope) : r.scope
    return [
      {
        id: str(r.id) || `a${i + 1}`,
        action,
        reason: str(r.reason),
        impact: str(r.impact),
        recommendation: str(r.recommendation),
        ...(DECISIONS.includes(r.decision as string) ? { decision: r.decision as Approval['decision'] } : {}),
        ...(scope != null && scope !== '' ? { scope } : {}),
        ...(r.until != null ? { until: r.until } : {}),
      },
    ]
  })
  const status = STATUSES.includes(o.status as string) ? (o.status as Mission['status']) : 'running'
  return { goal, status, tasks, approvals, ...(str(o.delegationId) ? { delegationId: str(o.delegationId) } : {}), ...(str(o.result, 400) ? { result: str(o.result, 400) } : {}) }
}

/** Dependencies of a task that are not done yet (unknown ids count as not done). */
export const waitingOn = (m: Mission, t: MissionTask): string[] => (t.depends ?? []).filter(d => m.tasks.find(x => x.id === d)?.state !== 'done')

export const pendingApprovals = (m: Mission | null): Approval[] => (m ? m.approvals.filter(a => !a.decision) : [])

/** Done / total tasks, with a bar of `width` cells. */
export const progress = (m: Mission | null, width = 20): { done: number; total: number; bar: string } => {
  const total = m?.tasks.length ?? 0
  const done = m?.tasks.filter(t => t.state === 'done').length ?? 0
  const fill = total ? Math.round((done / total) * width) : 0
  return { done, total, bar: '█'.repeat(fill) + '░'.repeat(width - fill) }
}

