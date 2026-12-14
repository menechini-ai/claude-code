/** Limit-awareness rules, kept apart from the engine so they can be tested alone. */

/** One rate-limit window as the engine reports it. */
export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** Per window kind: the highest band already announced in the current block, and that block's reset time. */
export type Announced = Record<string, { band: number; resetsAt: string }>

export type Crossing = { kind: string; threshold: number; percentUsed: number; resetsAt?: string; message: string }

type Reading = Limit & { nowMs: number }
type Band = { threshold: number; exhausted?: true; message: (r: Reading) => string }

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const WINDOW_MS: Record<string, number> = { five_hour: 5 * HOUR_MS, seven_day: 7 * 24 * HOUR_MS }
const LABELS: Record<string, string> = { five_hour: '5 horas', seven_day: '7 dias' }
const SHORT: Record<string, string> = { five_hour: '5h', seven_day: '7d' }

const PREFIX = 'Aviso automático do plugin rethinking (não é mensagem do usuário).'

const msUntilReset = ({ resetsAt, nowMs }: Reading): number => (resetsAt == null ? Number.NaN : Date.parse(resetsAt) - nowMs)

export const formatDuration = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours >= 48) return `${Math.round(hours / 24)} dias`
  const rest = minutes % 60
  return rest === 0 || hours >= 10 ? `${hours} h` : `${hours} h ${rest} min`
}

const formatResetTime = (resetsAt: string | undefined): string =>
  resetsAt == null ? 'em horário desconhecido' : new Date(resetsAt).toLocaleString('pt-BR', { weekday: 'short', hour: 'numeric', minute: '2-digit' })

/** The model has no clock, so the time left comes with the wall time. */
export const describeReset = (r: Reading): string => {
  const left = msUntilReset(r)
  return left > 0 ? `reinicia em ${formatDuration(left)}, ${formatResetTime(r.resetsAt)}` : `reinicia ${formatResetTime(r.resetsAt)}`
}

const nearing = (guidance: string) => (r: Reading) =>
  `${PREFIX} ${Math.round(r.percentUsed)}% da janela de ${LABELS[r.kind] ?? r.kind} do plano usada (${describeReset(r)}). ${guidance}`

export const BANDS: Record<string, Band[]> = {
  five_hour: [
    { threshold: 90, message: nearing('Evite começar tarefas grandes e use no máximo 1 subagente por vez.') },
    { threshold: 95, message: nearing('Termine o que está em andamento, não despache novos agentes e prepare o fechamento da missão.') },
    {
      threshold: 100,
      exhausted: true,
      message: r =>
        `${PREFIX} A janela de 5 horas do plano esgotou (${describeReset(r)}). Termine só o que está em andamento, grave status "blocked" em .rethinking/mission.json se houver missão, avise o usuário de quando voltar e pare. Não comece trabalho novo, não ative uso extra e não contorne o limite.`,
    },
  ],
  seven_day: [
    { threshold: 95, message: nearing('Esperar 5 horas não restaura esta janela. Reduza o gasto até o reinício semanal.') },
    {
      threshold: 100,
      exhausted: true,
      message: r =>
        `${PREFIX} A janela de 7 dias do plano esgotou (${describeReset(r)}). Termine só o que está em andamento, grave status "blocked" em .rethinking/mission.json se houver missão, avise o usuário e pare. Não ative uso extra e não contorne o limite.`,
    },
  ],
}

/** Projects usage at the reset from the window's average pace; true when it resets before running out. */
export const onPace = (r: Reading): boolean => {
  const window = WINDOW_MS[r.kind]
  const left = msUntilReset(r)
  if (window == null || !(left > 0) || left >= window) return false
  return (r.percentUsed * window) / (window - left) < 100
}

export const crossedBand = (percentUsed: number, bands: readonly Band[]): Band | undefined => bands.findLast(b => percentUsed >= b.threshold)

/**
 * Which bands to announce now. Only the highest band crossed, once per block (a new
 * `resetsAt` re-arms it). Below the exhausted band, a window on pace to reset first gets
 * no notice: any usage notice makes the model cut scope, so it is reported as `paced`.
 */
export const evaluate = (limits: readonly Limit[], prev: Announced, nowMs: number): { announced: Announced; crossings: Crossing[]; paced: Crossing[] } => {
  const announced: Announced = { ...prev }
  const crossings: Crossing[] = []
  const paced: Crossing[] = []
  for (const limit of limits) {
    const bands = BANDS[limit.kind]
    if (!bands) continue
    const resetsAt = limit.resetsAt ?? ''
    const entry = prev[limit.kind]?.resetsAt === resetsAt ? prev[limit.kind] : undefined
    announced[limit.kind] = entry ?? { band: 0, resetsAt }
    const crossed = crossedBand(limit.percentUsed, bands)
    if (!crossed || crossed.threshold <= (entry?.band ?? 0)) continue
    const reading: Reading = { ...limit, nowMs }
    const crossing: Crossing = { kind: limit.kind, threshold: crossed.threshold, percentUsed: limit.percentUsed, resetsAt: limit.resetsAt, message: crossed.message(reading) }
    if (!crossed.exhausted && onPace(reading)) {
      paced.push(crossing)
      continue
    }
    announced[limit.kind] = { band: crossed.threshold, resetsAt }
    crossings.push(crossing)
  }
  return { announced, crossings, paced }
}

/** "5h 42% · 7d 10%" for the pane header, and how loud it should be. */
export const limitLine = (limits: readonly Limit[]): { text: string; level: 'ok' | 'warn' | 'full' } => {
  const known = limits.filter(l => SHORT[l.kind] !== undefined)
  const top = Math.max(0, ...known.map(l => l.percentUsed))
  return {
    text: known.map(l => `${SHORT[l.kind]} ${Math.round(l.percentUsed)}%`).join(' · '),
    level: top >= 100 ? 'full' : top >= 90 ? 'warn' : 'ok',
  }
}
