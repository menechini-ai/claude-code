/** Spawn rules the `rthk` agents are held to, kept apart from the engine so they can be tested alone. */

import type { Approval, Limit } from '../types'

export const MAX_LIVE = 2
/** With the `paralelo` approval recorded in mission.json. */
export const MAX_LIVE_APPROVED = 4
export const APPROVAL_ID = 'paralelo'

const SONNET_ONLY = new Set(['rthk:security'])
const BLOCKED_AT: Record<string, number> = { five_hour: 95, seven_day: 100 }

export type SpawnCheck = {
  type: string
  /** The Agent call's `model`; undefined lets the agent definition decide. */
  model?: string
  parentModel?: string
  /** rthk agents running or starting right now. */
  live: number
  limits: readonly Limit[]
  approvals: readonly Approval[]
  nowMs: number
}

export const isGoverned = (type: string): boolean => type.startsWith('rthk:')

/** The refusal text, or undefined to let the spawn through. Only `rthk:*` agents are governed. */
export const spawnDenial = ({ type, model, parentModel, live, limits, approvals, nowMs }: SpawnCheck): string | undefined => {
  if (!isGoverned(type)) return undefined
  const wanted = (model === 'inherit' ? parentModel : model)?.toLowerCase()
  if (wanted && !/sonnet|haiku/.test(wanted)) return `rthk: ${type} só roda em Sonnet ou Haiku (pedido: ${wanted}). Despache sem "model".`
  if (wanted?.includes('haiku') && SONNET_ONLY.has(type)) return `rthk: ${type} não pode ser rebaixado para Haiku. Despache sem "model".`
  const full = limits.find(l => l.percentUsed >= (BLOCKED_AT[l.kind] ?? Infinity) && !(l.resetsAt && Date.parse(l.resetsAt) <= nowMs))
  if (full) return `rthk: a janela do plano (${full.kind}) está em ${Math.round(full.percentUsed)}%: não despache agentes novos. Termine o que está em andamento ou grave status "blocked".`
  const tight = limits.find(l => l.kind === 'five_hour' && l.percentUsed >= 90 && !(l.resetsAt && Date.parse(l.resetsAt) <= nowMs))
  if (tight) {
    if (live >= 1) return `rthk: a janela do plano (five_hour) está em ${Math.round(tight.percentUsed)}%: no máximo 1 agente rthk por vez. Espere o que está em andamento terminar.`
    return undefined
  }
  const approved = approvals.some(a => a.id === APPROVAL_ID && a.decision === 'approved')
  const max = approved ? MAX_LIVE_APPROVED : MAX_LIVE
  if (live >= max) return `rthk: já há ${live} agentes rthk rodando (máximo ${max}). Espere um terminar${approved ? '' : `, ou peça aprovação ao usuário e registre em approvals com id "${APPROVAL_ID}"`}.`
  return undefined
}
