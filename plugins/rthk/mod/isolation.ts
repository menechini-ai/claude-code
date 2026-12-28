/** Worktree fence, task records and parallel-writer rules for the rthk mod; pure so they can be tested alone. */

export type TaskRecord = { id: string; goal: string; files?: string[]; base?: string; branch?: string; at?: number }

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const WRITER_AGENTS = new Set(['rthk:developer', 'rthk:docs'])

export const isWriteTool = (tool: string): boolean => WRITE_TOOLS.has(tool)

/** Collapse `.` and `..` and use `/` even on Windows paths, so a prefix check cannot be fooled. */
const normalizePath = (path: string): string => {
  const parts = path.replace(/\\/g, '/').split('/')
  const out: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      out.pop()
      continue
    }
    out.push(part)
  }
  return `/${out.join('/')}`
}

/** The worktree root (`.../.rethinking/wt/<id>`) containing `cwd`, when there is one. */
const worktreeRoot = (cwd: string): string | undefined => /^(.*\/\.rethinking\/wt\/[^/]+)(?:\/|$)/.exec(normalizePath(cwd))?.[1]

export const isWorktreeCwd = (cwd: unknown): boolean => typeof cwd === 'string' && worktreeRoot(cwd) !== undefined

export const worktreePath = (root: string, id: string): string => `${root.replace(/\/+$/, '')}/.rethinking/wt/${id}`

export const taskRecordPath = (id: string): string => `.rethinking/plan/tarefa-${id}.wt.json`

export const parseTaskRecord = (text: unknown): TaskRecord | null => {
  if (typeof text !== 'string') return null
  try {
    const raw = JSON.parse(text) as Partial<TaskRecord>
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.goal !== 'string') return null
    return {
      id: raw.id,
      goal: raw.goal,
      ...(Array.isArray(raw.files) ? { files: raw.files.filter(f => typeof f === 'string') } : {}),
      ...(typeof raw.base === 'string' ? { base: raw.base } : {}),
      ...(typeof raw.branch === 'string' ? { branch: raw.branch } : {}),
      ...(typeof raw.at === 'number' ? { at: raw.at } : {}),
    }
  } catch {
    return null
  }
}

export const missionGoalOf = (content: unknown): string | undefined => {
  if (typeof content !== 'string') return undefined
  try {
    const raw = JSON.parse(content) as { goal?: unknown }
    return typeof raw?.goal === 'string' ? raw.goal : undefined
  } catch {
    return undefined
  }
}

export const doneTaskIds = (content: unknown): string[] => {
  if (typeof content !== 'string') return []
  try {
    const raw = JSON.parse(content) as { tasks?: unknown }
    if (!raw || !Array.isArray(raw.tasks)) return []
    return raw.tasks.flatMap(t => {
      const task = t as { id?: unknown; state?: unknown } | null
      return task && task.state === 'done' && typeof task.id === 'string' && /^[\w.-]+$/.test(task.id) ? [task.id] : []
    })
  } catch {
    return []
  }
}

export const doneRecordDenial = (content: unknown, records: ReadonlyMap<string, unknown>): string | undefined => {
  const goal = missionGoalOf(content)
  for (const id of doneTaskIds(content)) {
    const record = parseTaskRecord(records.get(id))
    if (record && (goal === undefined || record.goal === goal)) {
      return `rthk: a tarefa #${id} está done, mas ainda tem registro de worktree (${taskRecordPath(id)}): integre a tarefa com integrate.mjs integrar antes de marcar done.`
    }
  }
  return undefined
}

/** An agent in a worktree only edits inside it or in /tmp; outside a worktree nothing is fenced. */
export const fenceDenial = (cwd: string | undefined, tool: string, input: Record<string, unknown>): string | undefined => {
  if (typeof cwd !== 'string' || !WRITE_TOOLS.has(tool)) return undefined
  const root = worktreeRoot(cwd)
  if (!root) return undefined
  const path = input.file_path ?? input.notebook_path
  if (typeof path !== 'string') return undefined
  const target = normalizePath(path)
  if (target === root || target.startsWith(`${root}/`) || target === '/tmp' || target.startsWith('/tmp/')) return undefined
  return `rthk: o agente na worktree só edita dentro de ${root} ou em /tmp (recusado: ${path}).`
}

/** The task records and patches drive integration; only the lead writes them. */
export const planFileDenial = (agentId: string | undefined, tool: string, input: Record<string, unknown>): string | undefined => {
  if (!agentId || !WRITE_TOOLS.has(tool)) return undefined
  const path = input.file_path ?? input.notebook_path
  if (typeof path !== 'string') return undefined
  if (!/\/\.rethinking\/plan\/tarefa-[^/]+\.(?:wt\.json|patch)$/.test(normalizePath(path))) return undefined
  return `rthk: subagente não escreve o registro nem o patch de uma tarefa (${path}): o ciclo de worktree é do lead com integrate.mjs ou opencode.mjs.`
}

/** Native worktree isolation starts from main and loses the feature, so rthk agents use integrate.mjs criar. */
export const isolationDenial = (tool: string, input: Record<string, unknown>): string | undefined => {
  const type = input.subagent_type ?? input.subagentType
  if (tool !== 'Agent' || typeof type !== 'string' || !type.startsWith('rthk:') || input.isolation !== 'worktree') return undefined
  return `rthk: não use isolation "worktree" nativo em ${type}: ele nasce da main e perderia o trabalho da feature. Use integrate.mjs criar <id> --arquivos ... e despache com #<id>.`
}

export const isWriter = (type: unknown): boolean => typeof type === 'string' && WRITER_AGENTS.has(type)

/**
 * Parallel writers only mix when every live one has its own worktree: if this spawn or any live writer has a
 * task record, both sides must have one.
 */
export const writerDenial = (type: string, hasRecord: boolean, liveWriters: readonly { hasRecord: boolean }[]): string | undefined => {
  if (!isWriter(type)) return undefined
  if (!hasRecord && !liveWriters.some(w => w.hasRecord)) return undefined
  if (hasRecord && liveWriters.every(w => w.hasRecord)) return undefined
  return 'rthk: tarefas de escrita em paralelo exigem worktree própria para cada uma: crie a worktree com integrate.mjs criar <id> --arquivos ... antes de despachar, ou espere o escritor atual terminar.'
}
