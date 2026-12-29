import type { BoxProps, ButtonProps, ElementConstructor, RenderElement, TextProps } from 'claude-code'

import type { Agent, Panel, PanelItem, View } from '../types'
import { ago, clip, elapsed, tokenLine } from './format'
import { BLUE, GOLD_HI, GREEN, RED } from './theme'

export type ViewUi = {
  Box: ElementConstructor<BoxProps>
  Text: ElementConstructor<TextProps>
  Button: ElementConstructor<ButtonProps>
  voltar?: () => void
}

export type ViewState = {
  carregando: boolean
  erro: string | null
  dados: Panel | null
  goal?: string | null
  now?: number
  agentesAtivos?: Agent[]
  voltar?: () => void
}

const MAX = 12

const TITLES: Record<Exclude<View, 'live'>, string> = {
  projetos: 'PROJETOS',
  agentes: 'AGENTES',
  missoes: 'MISSÕES',
  execucao: 'EXECUÇÃO',
  governanca: 'GOVERNANÇA',
  entrega: 'ENTREGA',
}

const HEALTH = {
  verde: { word: 'verde', color: GREEN },
  amarela: { word: 'amarela', color: GOLD_HI },
  vermelha: { word: 'vermelha', color: RED },
} as const

const scalar = (v: unknown): string => {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}

const flat = (v: unknown): string => scalar(v).replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim()
const fit = (v: unknown, n: number): string => clip(flat(v), Math.max(4, n))

const toneOf = (s: string): string | undefined => {
  const v = s.toLowerCase()
  if (v === 'done' || v === 'completed' || v === 'provado') return GREEN
  if (v === 'blocked' || v === 'failed' || v === 'killed' || v === 'error') return RED
  if (v === 'vencida' || v === 'partial') return GOLD_HI
  if (v === 'running' || v === 'starting' || v === 'pending' || v === 'aberto') return BLUE
  return undefined
}

const markOf = (s: string): string => {
  const v = s.toLowerCase()
  if (v === 'done' || v === 'completed' || v === 'provado') return '✓'
  if (v === 'blocked' || v === 'failed' || v === 'killed' || v === 'error') return '✗'
  if (v === 'running' || v === 'starting') return '●'
  if (v === 'vencida') return '!'
  if (v === 'dropped') return '–'
  return '·'
}

const ageOf = (lidoEm: string | number, now: number): string => {
  const at = typeof lidoEm === 'number' ? lidoEm : Date.parse(lidoEm)
  if (!Number.isFinite(at)) return '?'
  const value = ago(now - at)
  return value === 'now' ? 'agora' : `há ${value}`
}

const moreLine = (ui: ViewUi, hidden: number, key: string): RenderElement | null =>
  hidden > 0 ? (
    <ui.Text key={key} dimColor>{`  + ${hidden}`}</ui.Text>
  ) : null

const recent = <T,>(items: T[]): T[] => items.slice(-MAX)
const normGoal = (s: string | null | undefined): string =>
  typeof s === 'string' ? clip(s.replace(/\s+/g, ' ').trim(), 200) : ''

const renderTokens = (tokens: Panel['execucao']['tokens']): string => {
  const entries = Object.entries(tokens ?? {})
  if (!entries.length) return '—'
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return entries
    .map(([model, usage]) => {
      if (!usage || typeof usage !== 'object') return `${flat(model)}: ${scalar(usage)}`
      const t = usage as Record<string, unknown>
      const line = tokenLine({
        input: num(t.input),
        output: num(t.output),
        cacheRead: num(t.cacheRead),
        cacheWrite: num(t.cacheWrite),
      })
      return `${flat(model)}: ${line || 'sem uso'}`
    })
    .join(' · ')
}

const renderItems = (
  ui: ViewUi,
  items: (PanelItem | string)[],
  w: number,
  prefix: string,
  empty: string,
  color?: string,
  newest = false,
): RenderElement[] => {
  const { Text } = ui
  if (!items.length) return [<Text key={`${prefix}-empty`} dimColor>{fit(empty, w)}</Text>]
  const mostrar = newest ? recent(items) : items.slice(0, MAX)
  const out: RenderElement[] = []
  mostrar.forEach((item, i) => {
    if (typeof item === 'string') {
      out.push(
        <Text key={`${prefix}-${i}`} color={color}>
          {fit(`• ${item}`, w)}
        </Text>,
      )
      return
    }
    const entries = Object.entries(item ?? {})
    if (!entries.length) {
      out.push(<Text key={`${prefix}-${i}`} dimColor>{'• —'}</Text>)
      return
    }
    entries.forEach(([field, value], j) => {
      const line = j === 0 ? `• ${field}: ${scalar(value)}` : `  ${field}: ${scalar(value)}`
      out.push(
        <Text key={`${prefix}-${i}-${j}`} color={j === 0 ? color : undefined} dimColor={j > 0}>
          {fit(line, w)}
        </Text>,
      )
    })
  })
  const more = moreLine(ui, items.length - mostrar.length, `${prefix}-more`)
  if (more) out.push(more)
  return out
}

const renderCriteria = (ui: ViewUi, criterios: Panel['missoes']['criterios'], w: number, prefix: string): RenderElement[] => {
  const { Text } = ui
  if (!criterios.length) return [<Text key={`${prefix}-empty`} dimColor>{fit('sem dados: sem critérios na spec', w)}</Text>]
  const out: RenderElement[] = []
  criterios.slice(0, MAX).forEach((c, i) => {
    const color = toneOf(c.estado)
    out.push(
      <Text key={`${prefix}-${i}`}>
        <Text color={color}>{`${markOf(c.estado)} `}</Text>
        <Text bold>{fit(c.id, 10)}</Text>
        <Text color={color}>{`  ${fit(c.estado, 24)}`}</Text>
        <Text>{`  ${fit(c.texto, Math.max(8, w - 38))}`}</Text>
      </Text>,
    )
  })
  const more = moreLine(ui, criterios.length - MAX, `${prefix}-more`)
  if (more) out.push(more)
  return out
}

const renderProject = (ui: ViewUi, p: Panel['projetos'], w: number): RenderElement[] => {
  const { Text } = ui
  if (!p) {
    return [<Text key="proj-empty" dimColor>{fit('sem dados: sem projeto, rode /rthk:project', w)}</Text>]
  }
  const out: RenderElement[] = []
  out.push(
    <Text key="proj-name">
      <Text bold>{'projeto: '}</Text>
      {fit(p.nome, Math.max(8, w - 10))}
    </Text>,
  )
  out.push(
    <Text key="proj-progress">
      <Text bold>{'progresso: '}</Text>
      <Text color={p.total > 0 && p.provados >= p.total ? GREEN : undefined} bold>{`${p.provados}/${p.total}`}</Text>
      <Text dimColor>{' critérios provados'}</Text>
    </Text>,
  )
  out.push(<Text key="proj-obj-h" bold>{'\nOBJETIVOS'}</Text>)
  if (!p.objetivos.length) out.push(<Text key="proj-obj-empty" dimColor>{'  sem dados: sem objetivos registrados'}</Text>)
  p.objetivos.slice(0, MAX).forEach((o, i) => {
    const color = o.estado === 'done' ? GREEN : o.estado === 'dropped' ? undefined : GOLD_HI
    const mark = o.estado === 'done' ? '✓' : o.estado === 'dropped' ? '–' : '○'
    out.push(
      <Text key={`proj-obj-${i}`} dimColor={o.estado === 'dropped'}>
        <Text color={color}>{`${mark} `}</Text>
        <Text bold>{fit(o.id, 10)}</Text>
        <Text>{`  ${fit(o.texto, Math.max(8, w - 38))}`}</Text>
        <Text dimColor>{`  ${fit(o.estado, 10)} · ${o.total} critério(s)`}</Text>
      </Text>,
    )
  })
  const moreObj = moreLine(ui, p.objetivos.length - MAX, 'proj-obj-more')
  if (moreObj) out.push(moreObj)
  out.push(<Text key="proj-risk-h" bold>{'\nRISCOS'}</Text>)
  if (!p.riscos.length) out.push(<Text key="proj-risk-empty" dimColor>{'  nenhum risco aberto'}</Text>)
  p.riscos.slice(0, MAX).forEach((r, i) => {
    const level = flat(r.nivel).toLowerCase()
    const color = /^cr[ií]tic/.test(level) ? RED : level === 'alto' ? GOLD_HI : undefined
    out.push(
      <Text key={`proj-risk-${i}`}>
        <Text color={color} bold>{`${fit(r.nivel, 8)} `}</Text>
        <Text dimColor>{`${fit(r.id, 8)} `}</Text>
        <Text>{fit(r.texto, Math.max(8, w - 22))}</Text>
      </Text>,
    )
  })
  const moreRisk = moreLine(ui, p.riscos.length - MAX, 'proj-risk-more')
  if (moreRisk) out.push(moreRisk)
  return out
}

const renderAgents = (ui: ViewUi, a: Panel['agentes'], ativos: Agent[] | undefined, w: number): RenderElement[] => {
  const { Text } = ui
  const out: RenderElement[] = []
  out.push(
    <Text key="ag-owner">
      <Text bold>{'owner: '}</Text>
      {fit(a.owner ?? '—', Math.max(8, w - 8))}
    </Text>,
  )
  out.push(
    <Text key="ag-goal">
      <Text bold>{'objetivo: '}</Text>
      {fit(a.objetivo ?? '—', Math.max(8, w - 11))}
    </Text>,
  )
  out.push(<Text key="ag-live-h" bold>{'\nATIVOS'}</Text>)
  const live = (ativos ?? []).filter(x => x.status === 'running' || x.status === 'starting' || x.status === 'pending')
  if (!live.length) out.push(<Text key="ag-live-empty" dimColor>{'  nenhum agente ativo agora'}</Text>)
  live.slice(0, MAX).forEach((x, i) => {
    const color = toneOf(x.status)
    out.push(
      <Text key={`ag-live-${i}`}>
        <Text color={color}>{`${markOf(x.status)} `}</Text>
        <Text bold>{fit(x.name || x.label, 20)}</Text>
        <Text dimColor>{`  ${fit(x.type, 16)}`}</Text>
        <Text color={color}>{`  ${fit(x.status, 12)}`}</Text>
        {x.doing && <Text dimColor>{`  ${fit(x.doing, Math.max(6, w - 56))}`}</Text>}
      </Text>,
    )
  })
  const moreLive = moreLine(ui, live.length - MAX, 'ag-live-more')
  if (moreLive) out.push(moreLive)
  out.push(<Text key="ag-hist-h" bold>{'\nHISTÓRICO'}</Text>)
  if (!a.historico.length) out.push(<Text key="ag-hist-empty" dimColor>{'  sem dados: nenhum agente registrado nesta missão'}</Text>)
  recent(a.historico).forEach((row, i) => {
    const color = toneOf(row.status)
    out.push(
      <Text key={`ag-hist-${i}`}>
        <Text color={color}>{`${markOf(row.status)} `}</Text>
        <Text bold>{fit(row.agente, 14)}</Text>
        <Text>{`  ${fit(row.tarefa, Math.max(8, w - 42))}`}</Text>
        <Text dimColor>{`  ${fit(row.status, 10)} · ${elapsed(row.ms)}`}</Text>
      </Text>,
    )
    if (row.bloqueios.length) {
      const shown = row.bloqueios.slice(0, MAX).map(flat)
      const extra = row.bloqueios.length > MAX ? `; + ${row.bloqueios.length - MAX}` : ''
      out.push(
        <Text key={`ag-block-${i}`} color={RED}>{fit(`  bloqueios: ${shown.join('; ')}${extra}`, w)}</Text>,
      )
    }
  })
  const moreHist = moreLine(ui, a.historico.length - MAX, 'ag-hist-more')
  if (moreHist) out.push(moreHist)
  return out
}

const renderMissions = (ui: ViewUi, m: Panel['missoes'], w: number): RenderElement[] => {
  const { Text } = ui
  const out: RenderElement[] = []
  out.push(
    <Text key="ms-status">
      <Text bold>{'status: '}</Text>
      <Text color={m.status ? toneOf(m.status) : undefined}>{fit(m.status ?? '—', 20)}</Text>
    </Text>,
  )
  out.push(<Text key="ms-list-h" bold>{'\nMISSÕES'}</Text>)
  if (!m.lista.length) out.push(<Text key="ms-list-empty" dimColor>{'  sem dados: sem missão registrada'}</Text>)
  recent(m.lista).forEach((x, i) => {
    const color = toneOf(x.state)
    out.push(
      <Text key={`ms-list-${i}`}>
        <Text color={color}>{`${markOf(x.state)} `}</Text>
        <Text bold>{fit(x.id, 16)}</Text>
        <Text>{`  ${fit(x.goal, Math.max(8, w - 38))}`}</Text>
        <Text color={color}>{`  ${fit(x.state, 12)}`}</Text>
      </Text>,
    )
  })
  const moreList = moreLine(ui, m.lista.length - MAX, 'ms-list-more')
  if (moreList) out.push(moreList)

  out.push(<Text key="ms-waves-h" bold>{'\nONDAS DE DEPENDÊNCIA'}</Text>)
  if (!m.ondas.length) out.push(<Text key="ms-waves-empty" dimColor>{'  sem dados: sem tarefas na missão'}</Text>)
  let shown = 0
  let hidden = 0
  m.ondas.forEach((onda, wi) => {
    if (shown >= MAX) {
      hidden += onda.length
      return
    }
    out.push(<Text key={`ms-wave-${wi}`} bold color={BLUE}>{`onda ${wi + 1}`}</Text>)
    for (const t of onda) {
      if (shown >= MAX) {
        hidden++
        continue
      }
      shown++
      const color = toneOf(t.state)
      out.push(
        <Text key={`ms-wave-${wi}-${t.id}`}>
          <Text color={color}>{`  ${markOf(t.state)} `}</Text>
          <Text bold>{fit(t.id, 8)}</Text>
          <Text>{`  ${fit(t.title, Math.max(8, w - 40))}`}</Text>
          {t.agent && <Text dimColor>{`  ${fit(t.agent, 16)}`}</Text>}
          <Text color={color}>{`  ${fit(t.state, 10)}`}</Text>
        </Text>,
      )
    }
  })
  if (hidden > 0) out.push(<Text key="ms-waves-more" dimColor>{`  + ${hidden}`}</Text>)

  if (m.ciclo.length) {
    out.push(<Text key="ms-cycle-h" bold color={RED}>{'\nCICLO DE DEPENDÊNCIAS'}</Text>)
    const cycle = m.ciclo.slice(0, MAX).join(' → ')
    const extra = m.ciclo.length > MAX ? ` → + ${m.ciclo.length - MAX}` : ''
    out.push(<Text key="ms-cycle" color={RED}>{fit(`ciclo: ${cycle}${extra}`, w)}</Text>)
  }

  out.push(<Text key="ms-criteria-h" bold>{'\nCRITÉRIOS'}</Text>)
  out.push(...renderCriteria(ui, m.criterios, w, 'ms-crit'))
  return out
}

const renderExecution = (ui: ViewUi, e: Panel['execucao'], w: number): RenderElement[] => {
  const { Text } = ui
  const out: RenderElement[] = []
  out.push(
    <Text key="ex-branch">
      <Text bold>{'branch: '}</Text>
      {fit(e.branch ?? '—', Math.max(8, w - 8))}
    </Text>,
  )
  out.push(
    <Text key="ex-figures">
      <Text bold>{'paralelismo: '}</Text>
      <Text>{`pico ${e.pico}`}</Text>
      <Text dimColor>{' · '}</Text>
      <Text bold>{'tempo: '}</Text>
      <Text>{elapsed(e.ms)}</Text>
    </Text>,
  )
  const tokensText = renderTokens(e.tokens)
  out.push(
    <Text key="ex-tokens">
      <Text bold>{'tokens: '}</Text>
      {fit(tokensText, Math.max(8, w - 8))}
    </Text>,
  )
  out.push(<Text key="ex-wt-h" bold>{'\nWORKTREES'}</Text>)
  if (!e.worktrees.length) out.push(<Text key="ex-wt-empty" dimColor>{'  sem dados: sem worktrees nesta missão'}</Text>)
  e.worktrees.slice(0, MAX).forEach((wt, i) => {
    out.push(
      <Text key={`ex-wt-${i}`}>
        <Text bold>{fit(wt.id, 12)}</Text>
        <Text>{`  ${fit(wt.branch, 20)}`}</Text>
        <Text dimColor>{`  base ${fit(wt.base, 12)}`}</Text>
        <Text dimColor>{`  ${wt.arquivos.length} arquivo(s)`}</Text>
        {wt.patch && <Text color={GOLD_HI}>{'  na fila'}</Text>}
      </Text>,
    )
    if (wt.arquivos.length) {
      const shownFiles = wt.arquivos.slice(0, MAX).map(flat).join(', ')
      const extraFiles = wt.arquivos.length > MAX ? `, + ${wt.arquivos.length - MAX}` : ''
      out.push(
        <Text key={`ex-wt-files-${i}`} dimColor>{fit(`  arquivos: ${shownFiles}${extraFiles}`, w)}</Text>,
      )
    }
  })
  const moreWt = moreLine(ui, e.worktrees.length - MAX, 'ex-wt-more')
  if (moreWt) out.push(moreWt)

  const queue = e.worktrees.filter(wt => wt.patch)
  out.push(<Text key="ex-queue-h" bold>{'\nFILA DE INTEGRAÇÃO'}</Text>)
  if (!queue.length) out.push(<Text key="ex-queue-empty" dimColor>{'  vazia'}</Text>)
  queue.slice(0, MAX).forEach((wt, i) => {
    out.push(
      <Text key={`ex-queue-${i}`}>{fit(`${wt.id}  ${wt.branch}  ${wt.arquivos.length} arquivo(s)`, w)}</Text>,
    )
  })
  const moreQueue = moreLine(ui, queue.length - MAX, 'ex-queue-more')
  if (moreQueue) out.push(moreQueue)
  return out
}

const renderGovernance = (ui: ViewUi, g: Panel['governanca'], w: number): RenderElement[] => {
  const { Text } = ui
  const out: RenderElement[] = []
  out.push(<Text key="gov-pend-h" bold>{'\nAPROVAÇÕES PENDENTES'}</Text>)
  if (!g.pendentes.length) out.push(<Text key="gov-pend-empty" dimColor>{'  nenhuma aprovação pendente'}</Text>)
  recent(g.pendentes).forEach((a, i) => {
    out.push(
      <Text key={`gov-pend-${i}-action`} color={GOLD_HI} bold>{`● ${fit(a.action, Math.max(8, w - 4))}`}</Text>,
    )
    if (a.reason) out.push(<Text key={`gov-pend-${i}-reason`} dimColor>{fit(`  motivo: ${a.reason}`, w)}</Text>)
    if (a.impact) out.push(<Text key={`gov-pend-${i}-impact`} dimColor>{fit(`  impacto: ${a.impact}`, w)}</Text>)
    if (a.recommendation) out.push(<Text key={`gov-pend-${i}-rec`}>{fit(`  recomendação: ${a.recommendation}`, w)}</Text>)
  })
  const morePend = moreLine(ui, g.pendentes.length - MAX, 'gov-pend-more')
  if (morePend) out.push(morePend)

  out.push(<Text key="gov-ap-h" bold>{'\nAPROVAÇÕES'}</Text>)
  if (!g.aprovacoes.length) out.push(<Text key="gov-ap-empty" dimColor>{'  nenhuma aprovação registrada'}</Text>)
  recent(g.aprovacoes).forEach((a, i) => {
    const color = a.decision === 'approved' ? GREEN : a.decision === 'rejected' ? RED : GOLD_HI
    out.push(
      <Text key={`gov-ap-${i}`}>
        <Text color={color} bold>{`${fit(a.decision ?? 'pendente', 10)} `}</Text>
        <Text>{fit(`${a.action}${a.id ? ` (${a.id})` : ''}`, Math.max(8, w - 16))}</Text>
      </Text>,
    )
  })
  const moreAp = moreLine(ui, g.aprovacoes.length - MAX, 'gov-ap-more')
  if (moreAp) out.push(moreAp)

  out.push(<Text key="gov-dec-h" bold>{'\nDECISÕES'}</Text>)
  out.push(...renderItems(ui, g.decisoes, w, 'gov-dec', 'sem dados: sem decisões registradas', undefined, true))
  out.push(<Text key="gov-find-h" bold>{'\nACHADOS'}</Text>)
  out.push(...renderItems(ui, g.achados, w, 'gov-find', 'sem dados: sem achados abertos'))
  out.push(<Text key="gov-viol-h" bold color={g.violacoes.length ? RED : undefined}>{'\nVIOLAÇÕES'}</Text>)
  out.push(...renderItems(ui, g.violacoes, w, 'gov-viol', 'sem dados: sem violações registradas', RED, true))
  out.push(<Text key="gov-bloq-h" bold>{'\nBLOQUEIOS'}</Text>)
  const bloqueios = g.bloqueios ?? []
  if (!bloqueios.length) out.push(<Text key="gov-bloq-empty" dimColor>{'  nenhum bloqueio registrado'}</Text>)
  recent(bloqueios).forEach((b, i) => {
    const color = toneOf(b.estado)
    out.push(
      <Text key={`gov-bloq-${i}`}>
        <Text color={color}>{`${markOf(b.estado)} `}</Text>
        <Text bold>{fit(b.id, 16)}</Text>
        <Text>{`  ${fit(b.owner, Math.max(8, w - 44))}`}</Text>
        <Text color={color}>{`  ${fit(b.estado, 12)}`}</Text>
      </Text>,
    )
  })
  const moreBloq = moreLine(ui, bloqueios.length - Math.min(bloqueios.length, MAX), 'gov-bloq-more')
  if (moreBloq) out.push(moreBloq)
  return out
}

const renderEvidences = (ui: ViewUi, evidencias: Panel['entrega']['evidencias'], w: number): RenderElement[] => {
  const { Text } = ui
  const validas = evidencias.filter((item): item is PanelItem => {
    if (!item || typeof item !== 'object') return false
    const criterio = (item as Record<string, unknown>).criterio
    return typeof criterio === 'string' && criterio.trim() !== ''
  })
  if (!validas.length) {
    return [<Text key="del-ev-empty" dimColor>{fit('sem dados: sem evidências registradas', w)}</Text>]
  }
  const out: RenderElement[] = []
  const mostrar = recent(validas)
  mostrar.forEach((e, i) => {
    const ca = fit(e.criterio, 12)
    const resultado = fit(e.resultado || '—', 10)
    const data = fit(e.quando || '—', 24)
    const comando = fit(e.comando || '—', Math.max(8, w - ca.length - resultado.length - data.length - 12))
    out.push(<Text key={`del-ev-${i}`}>{fit(`• ${ca} · ${resultado} · ${comando} · ${data}`, w)}</Text>)
  })
  const more = moreLine(ui, validas.length - mostrar.length, 'del-ev-more')
  if (more) out.push(more)
  return out
}

const renderDelivery = (ui: ViewUi, t: Panel['entrega'], criterios: Panel['missoes']['criterios'], w: number): RenderElement[] => {
  const { Text } = ui
  const out: RenderElement[] = []
  out.push(<Text key="del-ver-h" bold>{'\nVERIFICAÇÕES'}</Text>)
  out.push(...renderCriteria(ui, criterios, w, 'del-ver'))
  out.push(<Text key="del-ev-h" bold>{'\nEVIDÊNCIAS'}</Text>)
  out.push(...renderEvidences(ui, t.evidencias, w))
  out.push(<Text key="del-art-h" bold>{'\nARTEFATOS'}</Text>)
  out.push(...renderItems(ui, t.artefatos, w, 'del-art', 'sem dados: sem artefatos registrados'))
  out.push(<Text key="del-rel-h" bold>{'\nRELATÓRIOS'}</Text>)
  out.push(...renderItems(ui, t.relatorios, w, 'del-rel', 'sem dados: sem relatórios gerados'))
  out.push(<Text key="del-com-h" bold>{'\nCOMMITS'}</Text>)
  out.push(...renderItems(ui, t.commits, w, 'del-com', 'sem dados: sem commits no intervalo'))
  out.push(<Text key="del-nv-h" bold>{'\nNÃO VERIFICADO'}</Text>)
  out.push(...renderItems(ui, t.naoVerificado, w, 'del-nv', 'sem dados: nada não verificado'))
  return out
}

const EMPTY: Record<Exclude<View, 'live'>, string> = {
  projetos: 'sem dados: sem projeto, rode /rthk:project',
  agentes: 'sem dados: rode /rthk:run para registrar uma missão',
  missoes: 'sem dados: rode /rthk:run para registrar uma missão',
  execucao: 'sem dados: rode /rthk:run para registrar uma missão',
  governanca: 'sem dados: rode /rthk:run para registrar uma missão',
  entrega: 'sem dados: rode /rthk:run para registrar uma missão',
}

export const renderView = (ui: ViewUi, view: View, estado: ViewState, width: number): RenderElement | null => {
  const { Box, Text, Button } = ui
  if (view === 'live') return null
  const title = TITLES[view]
  const w = Math.max(20, width - 2)
  const now = estado.now ?? Date.now()
  const dados = estado.dados
  const motivo = estado.erro ? flat(estado.erro) : ''
  const stale = dados !== null && estado.goal !== undefined && normGoal(dados.goal) !== normGoal(estado.goal)
  const semMissao = dados !== null && !dados.missaoId && !normGoal(dados.goal) && !dados.projetos
  const normal = dados !== null && !estado.carregando && !motivo && !stale && !semMissao
  const back = estado.voltar ?? ui.voltar
  const health = normal && dados ? (HEALTH[dados.saude.nivel] ?? HEALTH.verde) : null

  const body: RenderElement[] = []
  if (normal && dados && health) {
    body.push(<Text key="age" dimColor>{`leitura ${ageOf(dados.lidoEm, now)}`}</Text>)
    const motivos = dados.saude.motivos ?? []
    motivos.slice(0, MAX).forEach((m, i) => {
      body.push(<Text key={`mot-${i}`} color={health.color}>{fit(`  • ${m}`, w)}</Text>)
    })
    const moreMot = moreLine(ui, motivos.length - MAX, 'mot-more')
    if (moreMot) body.push(moreMot)
    const avisos = dados.avisos ?? []
    avisos.slice(0, MAX).forEach((a, i) => {
      body.push(<Text key={`avi-${i}`} color={GOLD_HI}>{fit(`  aviso: ${a}`, w)}</Text>)
    })
    const moreAvi = moreLine(ui, avisos.length - MAX, 'avi-more')
    if (moreAvi) body.push(moreAvi)
  }

  if (estado.carregando) {
    body.push(<Text key="loading" dimColor>{'carregando…'}</Text>)
  } else if (motivo) {
    const prefix = 'não consegui ler o estado: '
    const tail = '. tecle r'
    const room = Math.max(4, w - prefix.length - tail.length)
    body.push(<Text key="error" color={RED}>{fit(`${prefix}${clip(motivo, room)}${tail}`, w)}</Text>)
  } else if (stale) {
    body.push(<Text key="stale" color={GOLD_HI}>{'a missão mudou: tecle r'}</Text>)
  } else if (!dados || semMissao) {
    body.push(<Text key="empty" dimColor>{fit(EMPTY[view], w)}</Text>)
  } else if (view === 'projetos') {
    body.push(...renderProject(ui, dados.projetos, w))
  } else if (view === 'agentes') {
    body.push(...renderAgents(ui, dados.agentes, estado.agentesAtivos, w))
  } else if (view === 'missoes') {
    body.push(...renderMissions(ui, dados.missoes, w))
  } else if (view === 'execucao') {
    body.push(...renderExecution(ui, dados.execucao, w))
  } else if (view === 'governanca') {
    body.push(...renderGovernance(ui, dados.governanca, w))
  } else {
    body.push(...renderDelivery(ui, dados.entrega, dados.missoes.criterios, w))
  }

  return (
    <Box flexDirection="column" paddingX={1}>
      <Box key="head" justifyContent="space-between">
        <Text bold>{fit(title, Math.max(8, w - (health ? 20 : 0)))}</Text>
        {health && <Text color={health.color} bold>{`● saúde ${health.word}`}</Text>}
      </Box>
      {body}
      <Box key="nav" marginTop={1}>
        <Button key="back-live" label="voltar ao painel (b)" hotkey="b" onPress={() => back?.()} />
      </Box>
    </Box>
  )
}
