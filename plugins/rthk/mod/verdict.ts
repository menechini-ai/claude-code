/** The QA verdict holds: a mission is not closed over tests the `qa` agent judged insufficient. */

import type { Approval, Mission } from '../types'
import { validApprovals } from './approval'

export type Verdict = 'SUFICIENTE' | 'INSUFICIENTE'
export const WAIVER_ID = 'dispensa-qa'

/** The last verdict in the answer, so a restated one wins over an earlier mention. */
export const qaVerdict = (answer: string): Verdict | undefined => answer.match(/\b(?:IN)?SUFICIENTE\b/g)?.at(-1) as Verdict | undefined

export const doneDenial = (content: unknown, saved: unknown): string | undefined => {
  if (typeof content !== 'string' || typeof saved !== 'string') return undefined
  try {
    const m = JSON.parse(content) as { status?: unknown; goal?: unknown; delegationId?: unknown; approvals?: unknown }
    const q = JSON.parse(saved) as { goal?: unknown; verdict?: unknown }
    if (m.status !== 'done' || q.goal !== m.goal || q.verdict !== 'INSUFICIENTE') return undefined
    const approvals = (Array.isArray(m.approvals) ? m.approvals : []).filter(a => a && typeof a === 'object') as Approval[]
    const mission: Mission = {
      goal: typeof m.goal === 'string' ? m.goal : '',
      status: 'done',
      tasks: [],
      approvals,
      ...(typeof m.delegationId === 'string' ? { delegationId: m.delegationId } : {}),
    }
    if (validApprovals(mission).some(a => a.id === WAIVER_ID && a.decision === 'approved')) return undefined
  } catch {
    return undefined
  }
  return `rthk: o qa julgou os testes INSUFICIENTES, então a missão não fecha como done. Corrija o que faltou e despache o rthk:qa de novo, ou peça a decisão ao usuário e registre em approvals com id "${WAIVER_ID}".`
}
