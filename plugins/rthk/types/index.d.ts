/** One agent loop: a subagent, a fork, a teammate or a workflow worker. Times are epoch ms. */
export type Agent = {
  id: string
  /** The row's label: the Agent call's description. */
  label: string
  /** general-purpose, Explore, teammate, workflow... */
  type: string
  /** What SendMessage addresses it by. */
  name?: string
  parentId?: string
  model?: string
  /** running, completed, failed, killed, or another engine status. */
  status: string
  startedAt: number
  endedAt?: number
  tools: number
  errors: number
  /** Plain-English line for the tool in flight (or the last one). */
  doing?: string
  doingTool?: string
  /** True while a tool call is open in this loop. */
  busy: boolean
  lastAt: number
  /** Tool name -> calls. */
  mix: Record<string, number>
  outTokens: number
  bg?: boolean
  toolUseId?: string
  /** The plugin that spawned it, when one did. */
  viaPlugin?: string
  /** Plain-English list of what it did, oldest first (capped). */
  log?: string[]
  /** Files it wrote or edited, in order of first touch (capped). */
  files?: string[]
  /** What it handed back to the lead, clipped. */
  result?: string
  /** What really ran it when it is not the engine's own loop, e.g. 'opencode' (drawn as a tag after the name). */
  via?: string
}

/** The main loop: the orchestrator / team lead. */
export type Lead = { doing?: string; doingTool?: string; busy: boolean; tools: number; lastAt: number; startedAt: number }

/** One message between agents. `from`/`to` are agent ids, or 'main'. */
export type Msg = { at: number; from: string; to: string; text: string }

/** One line of the activity feed. */
export type Beat = { at: number; who: string; kind: 'spawn' | 'tool' | 'done' | 'fail' | 'msg' | 'deny'; text: string }

/** One task of the mission. */
export type MissionTask = { id: string; title: string; agent?: string; depends?: string[]; state: 'pending' | 'running' | 'done' | 'blocked' }

/** A human decision the orchestrator needs (or already got). */
export type Approval = { id: string; action: string; reason: string; impact: string; recommendation: string; decision?: 'approved' | 'rejected' | 'adjusted'; scope?: unknown; until?: unknown }

/** The mission file `.rethinking/mission.json`, written by the orchestrator and drawn by the pane. */
export type Mission = {
  goal: string
  status: 'running' | 'done' | 'partial' | 'blocked'
  tasks: MissionTask[]
  approvals: Approval[]
  delegationId?: string
  result?: string
}

/** Tokens spent this session, every loop added up. */
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number }

/** One rate-limit window of the plan, as the engine reports it. */
export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** View shown by `/rthk`: the live pane or one of the six Mission Control views. */
export type View = 'live' | 'projetos' | 'agentes' | 'missoes' | 'execucao' | 'governanca' | 'entrega'

/** One item whose fields are not fixed by the panel JSON. */
export type PanelItem = Record<string, unknown>

/** Health of the current mission, with the reasons behind the colour. */
export type PanelHealth = { nivel: 'verde' | 'amarela' | 'vermelha'; motivos: string[] }

/** Project view data: objectives, progress and open risks. */
export type PanelProject = {
  id: string
  nome: string
  provados: number
  total: number
  objetivos: { id: string; texto: string; estado: string; total: number }[]
  riscos: { id: string; nivel: string; texto: string }[]
}

/** Agents view data: owner, goal and mission history. */
export type PanelAgents = {
  owner: string | null
  objetivo: string | null
  historico: { id: string; agente: string; status: string; ms: number; tarefa: string; bloqueios: string[] }[]
}

/** Missions view data: life cycle, dependency waves, cycles and criteria. */
export type PanelMissions = {
  lista: { id: string; goal: string; state: string }[]
  status: string | null
  ondas: { id: string; title: string; state: string; agent?: string }[][]
  ciclo: string[]
  criterios: { id: string; texto: string; estado: string }[]
}

/** Execution view data: branch, worktrees and usage figures. */
export type PanelExecution = {
  branch: string | null
  worktrees: { id: string; branch: string; base: string; arquivos: string[]; patch: string | null }[]
  pico: number
  ms: number
  tokens: Record<string, Tokens>
}

/** Governance view data: approvals, decisions, findings and violations. */
export type PanelGovernance = {
  pendentes: Approval[]
  aprovacoes: Approval[]
  decisoes: PanelItem[]
  achados: PanelItem[]
  violacoes: PanelItem[]
  bloqueios: { id: string; estado: string; owner: string }[]
}

/** Delivery view data: evidence, artefacts, reports, commits and unverified items. */
export type PanelDelivery = {
  evidencias: PanelItem[]
  artefatos: string[]
  relatorios: string[]
  commits: string[]
  naoVerificado: string[]
}

/** Snapshot read from the recorded state by `scripts/panel.mjs`, drawn by the Mission Control views. */
export type Panel = {
  schema: 1
  lidoEm: string | number
  missaoId: string | null
  goal: string | null
  avisos: string[]
  saude: PanelHealth
  projetos: PanelProject | null
  agentes: PanelAgents
  missoes: PanelMissions
  execucao: PanelExecution
  governanca: PanelGovernance
  entrega: PanelDelivery
}

declare module 'claude-code' {
  interface PluginState {
    rthk: {
      agents: Agent[]
      lead: Lead
      msgs: Msg[]
      beats: Beat[]
      tick: number
      selected: string | null
      mission: Mission | null
      limits: Limit[]
      tokens: Tokens
      announced: Record<string, { band: number; resetsAt: string }>
      audits: Record<string, string>
      view: View
      panel: { carregando: boolean; erro: string | null; dados: Panel | null }
    }
  }
}
