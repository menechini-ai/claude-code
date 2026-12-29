/** Aprovações da missão: o que ainda vale e o que o usuário de fato aprovou. */

import type { Approval, Mission } from '../types'
import { EXTRA_PER_APPROVAL } from './flow'
import { MAX_LIVE_APPROVED } from './governance'

const ms = (value: unknown): number =>
  value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(String(value))

/**
 * Aprovações que ainda valem em `now`. Sem `until` ou `scope`, valem como hoje:
 * `scope` precisa bater com o `delegationId` ou o `goal` da missão.
 */
export const validApprovals = (mission: Mission | null, now: Date | number | string = Date.now()): Approval[] => {
  const list = Array.isArray(mission?.approvals) ? mission.approvals : []
  const at = ms(now)
  return list.filter(a => {
    if (!a) return false
    if (a.until != null && !(ms(a.until) > at)) return false
    if (a.scope != null && a.scope !== mission?.delegationId && a.scope !== mission?.goal) return false
    return true
  })
}

export const APPROVALS_FILE = '.rethinking/approvals.jsonl'

const HEADER = 'Aprovação'
const OPTIONS = [
  { label: 'Aprovar', description: 'Libera o que está nas linhas' },
  { label: 'Rejeitar', description: 'Não libera' },
  { label: 'Ajustar', description: 'Não libera; diga o que mudar' },
] as const
const LAST_LINE = 'Aprovar?'
const LINE = /^\[([\w.-]+)\] (.+?)(?: \(libera: [^()]*\))?(?:; até (\S+))?$/

type Answer = (typeof OPTIONS)[number]['label']
export type ApprovalRecord = { at: number; goal: string; line: string; answer: Answer }
type Item = { id?: unknown; action?: unknown; decision?: unknown; until?: unknown; scope?: unknown }
type Option = { label?: unknown; description?: unknown; preview?: unknown }

/** O que um id reservado libera; o texto é do código, nunca do lead. */
const effectOf = (id: string): string | undefined => {
  if (id === 'paralelo') return `até ${MAX_LIVE_APPROVED} agentes rthk ao mesmo tempo`
  if (/^orcamento(-\d+)?$/.test(id)) return `mais ${EXTRA_PER_APPROVAL} despachos`
  if (id === 'dispensa-qa') return 'fechar sem o qa ou com testes INSUFICIENTES'
  if (id.startsWith('dispensa-evidencia-')) return `fechar sem prova do ${id.slice('dispensa-evidencia-'.length)}`
  if (id.startsWith('dispensa-')) return `pular o portão ${id.slice('dispensa-'.length)}`
  if (id === 'critico') return 'a ação de risco crítico descrita'
  return undefined
}

/** A linha da pergunta para esta aprovação; `undefined` quando não dá para perguntar sem ambiguidade. */
export const approvalLine = ({ id, action, until }: Item): string | undefined => {
  if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || typeof action !== 'string') return undefined
  const text = action.replace(/\s+/g, ' ').trim()
  const limit = until == null ? '' : String(until)
  // Controle e formato (bidi, largura zero) escondem na tela o que se aprova.
  if (/[\p{Cc}\p{Cf}]/u.test(text + limit)) return undefined
  // "; até " na ação se confundiria com a validade; a resposta só relê uma validade sem espaço nem quebra de linha.
  if (!text || text.includes('libera:') || text.includes('; até ') || /\s|libera:/.test(limit)) return undefined
  const effect = effectOf(id)
  return `[${id}] ${text}${effect ? ` (libera: ${effect})` : ''}${limit ? `; até ${limit}` : ''}`
}

const isCanonical = (line: string): boolean => {
  const [, id, action, until] = LINE.exec(line) ?? []
  return approvalLine({ id, action, until }) === line
}

/** Linhas respondidas pelo usuário num resultado de `AskUserQuestion`; qualquer coisa fora do formato não conta. */
export const approvedItems = (result: unknown): { line: string; answer: Answer }[] => {
  const r = (result ?? {}) as { questions?: unknown; answers?: Record<string, unknown>; afkTimeoutMs?: unknown; followUp?: unknown; response?: unknown }
  if (r.afkTimeoutMs !== undefined || r.followUp !== undefined || r.response !== undefined || !Array.isArray(r.questions)) return []
  return (r.questions as { question?: unknown; header?: unknown; multiSelect?: unknown; options?: Option[] }[]).flatMap(q => {
    if (typeof q?.question !== 'string' || q.header !== HEADER || q.multiSelect || !Array.isArray(q.options)) return []
    const fixed = OPTIONS.every(({ label, description }, i) => q.options?.[i]?.label === label && q.options[i].description === description && q.options[i].preview === undefined)
    if (q.options.length !== OPTIONS.length || !fixed) return []
    const answer = OPTIONS.find(o => o.label === r.answers?.[q.question as string])?.label
    const lines = q.question.split('\n')
    if (!answer || lines.pop() !== LAST_LINE || !lines.every(isCanonical)) return []
    return lines.map(line => ({ line, answer }))
  })
}

const readMission = (text: unknown): { goal?: unknown; approved: Item[] } | undefined => {
  if (typeof text !== 'string') return undefined
  try {
    const m = JSON.parse(text) as { goal?: unknown; approvals?: unknown } | null
    if (!m || typeof m !== 'object') return undefined
    const list = Array.isArray(m.approvals) ? (m.approvals as (Item | null)[]) : []
    return { goal: m.goal, approved: list.filter((a): a is Item => a?.decision === 'approved') }
  } catch {
    return undefined
  }
}

const sameItem = (a: Item, b: Item): boolean => a.id === b.id && a.action === b.action && a.scope === b.scope && JSON.stringify(a.until) === JSON.stringify(b.until)

/** Recusa do `mission.json` que traz `approved` sem resposta do usuário; `before` é o que já está no disco. */
export const approvalDenial = (content: unknown, before: unknown, records: readonly ApprovalRecord[]): string | undefined => {
  const next = readMission(content)
  if (!next) return 'rthk: não dá para conferir as aprovações desta edição. Grave o mission.json inteiro, em JSON válido, com Write.'
  const ids = next.approved.map(a => a.id)
  if (new Set(ids).size !== ids.length) return 'rthk: há id de aprovação approved repetido em approvals. Use um id diferente para cada aprovação.'
  const saved = readMission(before)
  const legacy = saved && saved.goal === next.goal ? saved.approved : []
  const missing = next.approved.filter(a => {
    if (legacy.some(old => sameItem(old, a))) return false
    const line = approvalLine(a)
    return !line || records.findLast(r => r.goal === next.goal && r.line === line)?.answer !== 'Aprovar'
  })
  if (!missing.length) return undefined
  const lines = missing.map(approvalLine)
  if (lines.includes(undefined)) {
    return 'rthk: há aprovação approved que não cabe numa pergunta (id só com letras, números, ".", "_" e "-"; ação sem "libera:", "; até " nem caractere de controle ou invisível; until sem espaço, como 2026-12-30T00:00:00Z). Corrija o item.'
  }
  // A resposta é gravada sob o goal do disco: sem esta missão lá, ela se perde.
  const first = saved?.goal === undefined || saved.goal !== next.goal ? 'Antes de perguntar, grave o mission.json sem `decision` (com o goal desta missão). ' : ''
  return `rthk: approved sem a sua aprovação registrada. ${first}Pergunte com AskUserQuestion (header "${HEADER}", multiSelect false, sem preview, opções em label: description ${OPTIONS.map(o => `${o.label}: "${o.description}"`).join(', ')}), exatamente com este texto:\n${[...lines, LAST_LINE].join('\n')}\nSem tela para responder, grave status "blocked" com pendencias.`
}
