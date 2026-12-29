/** Mission history on disk: which folder a mission goes to and which events its changes produce. */

import type { Mission } from '../types'

export const MISSIONS_DIR = '.rethinking/missions'
export const CURRENT_FILE = `${MISSIONS_DIR}/current.json`

export type Current = { id: string; goal: string; status: Mission['status']; tasks: Record<string, string>; decided: string[] }

export type Event = { type: string } & Record<string, unknown>

const stamp = (ms: number): string => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14)

/** When a mission started: its id (`stamp`, UTC) back in milliseconds. */
export const startOf = (id: string): number => Date.parse(id.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6Z'))

export const parseCurrent = (text: unknown): Current | null => {
  if (typeof text !== 'string') return null
  try {
    const c = JSON.parse(text) as Current
    return /^\d{14}$/.test(c?.id) && typeof c.goal === 'string' ? c : null
  } catch {
    return null
  }
}

/**
 * The next `current.json` and the events that lead to it. A different goal is a different mission, with its
 * own folder, so a new mission never overwrites the record of the one before.
 */
export const advance = (prev: Current | null, m: Mission, nowMs: number): { current: Current; events: Event[] } => {
  const same = prev?.goal === m.goal ? prev : null
  const current: Current = {
    id: same?.id ?? stamp(nowMs),
    goal: m.goal,
    status: m.status,
    tasks: Object.fromEntries(m.tasks.map(t => [t.id, t.state])),
    decided: m.approvals.filter(a => a.decision).map(a => a.id),
  }
  const events: Event[] = []
  if (!same) events.push({ type: 'mission', goal: m.goal, status: m.status })
  else if (same.status !== m.status) events.push({ type: 'status', from: same.status, to: m.status })
  for (const t of m.tasks) if (same?.tasks[t.id] !== t.state) events.push({ type: 'task', task: t.id, agent: t.agent, state: t.state })
  for (const a of m.approvals) {
    if (!a.decision || same?.decided.includes(a.id)) continue
    events.push({
      type: 'approval',
      approval: a.id,
      action: a.action,
      decision: a.decision,
      ...(a.scope != null && { scope: a.scope }),
      ...(a.until != null && { until: a.until }),
    })
  }
  return { current, events }
}

export const appendEvents = (text: string, events: readonly Event[], nowMs: number): string => {
  const at = new Date(nowMs).toISOString()
  return text + events.map(e => `${JSON.stringify({ at, ...e })}\n`).join('')
}
