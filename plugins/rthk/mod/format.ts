/** Plain-text helpers: tool-call labels, durations, model names. No engine, no state. */

export const shortTool = (tool: string) => {
  if (tool.startsWith('mcp__')) {
    const parts = tool.split('__')
    return parts[parts.length - 1] || tool
  }
  return tool
}

export const base = (p: unknown) => (typeof p === 'string' ? p.split('/').filter(Boolean).pop() ?? p : '')
export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const host = (u: unknown) => {
  if (typeof u !== 'string') return ''
  const m = /^https?:\/\/([^/]+)/.exec(u)
  return m ? m[1]! : clip(u, 40)
}

/** A tool call in plain English. */
export const labelOf = (tool: string, input: Record<string, unknown>): string => {
  const s = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  switch (tool) {
    case 'Bash':
      return `running ${clip(s('description') || s('command').split('\n')[0]!, 60)}`
    case 'Read':
      return `reading ${base(input.file_path)}`
    case 'Write':
      return `writing ${base(input.file_path)}`
    case 'Edit':
    case 'MultiEdit':
      return `editing ${base(input.file_path)}`
    case 'NotebookEdit':
      return `editing ${base(input.notebook_path)}`
    case 'Grep':
      return `searching for "${clip(s('pattern'), 36)}"`
    case 'Glob':
      return `finding ${clip(s('pattern'), 40)}`
    case 'WebFetch':
      return `fetching ${host(input.url)}`
    case 'WebSearch':
      return `searching the web: ${clip(s('query'), 40)}`
    case 'Agent':
    case 'Task':
      return `delegating "${clip(s('description') || 'a task', 40)}"`
    case 'SendMessage':
      return `messaging ${clip(s('to') || s('recipient'), 24)}`
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'updating the plan'
    case 'Skill':
      return `using skill ${clip(s('skill'), 30)}`
    case 'SubagentHandback':
      return 'entregando o resultado'
    default:
      return `calling ${clip(shortTool(tool), 40)}`
  }
}

export const elapsed = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

export const ago = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 5) return 'now'
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h`
}

export const shortModel = (m?: string) => {
  if (!m) return ''
  const hit = /(opus|sonnet|haiku|fable)[-\s]?(\d+(?:[-.]\d+)?)?/i.exec(m)
  if (!hit) return clip(m, 14)
  return `${hit[1]!.toLowerCase()}${hit[2] ? ` ${hit[2].replace('-', '.')}` : ''}`
}


export const EDIT_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']

/** The file an edit tool call touches, if any. */
export const fileOf = (tool: string, input: Record<string, unknown>): string | undefined => {
  if (!EDIT_TOOLS.includes(tool)) return undefined
  const p = input.file_path ?? input.notebook_path
  return typeof p === 'string' && p ? p : undefined
}

/** "entrada 12k · saída 3k · cache 80k" for the pane; empty until something was measured. */
export const tokenLine = (t: { input: number; output: number; cacheRead: number; cacheWrite: number }): string => {
  const k = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`)
  return t.input + t.output + t.cacheRead + t.cacheWrite === 0 ? '' : `entrada ${k(t.input + t.cacheWrite)} · saída ${k(t.output)} · cache lido ${k(t.cacheRead)}`
}
