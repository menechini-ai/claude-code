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
    }
  }
}
