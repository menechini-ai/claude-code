/** `.rethinking/projects` and the policy in `.claude/rthk.json` belong to the lead: a subagent reads them and never writes them. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const PROJECTS = '.rethinking/projects'
const POLICY = '.claude/rthk.json'

/** The path is the plugin's own copy of the script. */
const OF_PLUGIN = /CLAUDE_PLUGIN_ROOT|rthk/
const WRITERS = new Set(['init', 'objetivo', 'objetivo-estado', 'foco', 'risco', 'risco-estado', 'decisao', 'entrega', 'delegar', 'delegacao-missao', 'delegacao-estado', 'relatorio'])
const INTEGRATE_WRITERS = new Set(['criar', 'coletar', 'integrar'])
const OPENCODE_WRITERS = new Set(['--apply', '--discard'])
const COMMAND = /^[\w-]+$/
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/
const NON_LITERAL = /[$`]/
const WRAPPERS = new Set(['env', 'sudo', 'command', 'builtin', 'time', 'nohup', 'nice', 'exec'])

/** `//` and `/./` name the same place as `/`. */
export const collapse = (text: string): string => text.replace(/\/(?:\.?\/)+/g, '/')

export const baseOf = (token: string): string => token.replace(/\\/g, '/').split('/').pop() ?? ''

/** Shell command split into segments of unquoted tokens, so quotes and `cd ... &&` do not hide the script. */
export const segments = (command: string): string[][] => {
  const out: string[][] = []
  let tokens: string[] = []
  let cur = ''
  let has = false
  let quote: string | null = null
  const pushToken = () => {
    if (has) tokens.push(cur)
    cur = ''
    has = false
  }
  const pushSegment = () => {
    pushToken()
    if (tokens.length) out.push(tokens)
    tokens = []
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) {
      if (c === quote) quote = null
      else if (quote === '"' && c === '\\' && (command[i + 1] === '"' || command[i + 1] === '\\')) {
        cur += command[++i]
        has = true
      } else {
        cur += c
        has = true
      }
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      has = true
    } else if (';\n|&()'.includes(c)) {
      pushSegment()
      if ((c === '|' || c === '&') && (command[i + 1] === c || (c === '|' && command[i + 1] === '&'))) i++
    } else if (/\s/.test(c)) {
      pushToken()
    } else {
      cur += c
      has = true
    }
  }
  pushSegment()
  return out
}

/** The command name after leading assignments and wrappers, with the tokens that follow it. */
export const commandHead = (tokens: readonly string[]): { head: string; rest: string[] } => {
  let i = 0
  while (i < tokens.length && ASSIGN.test(tokens[i]!)) i++
  while (i < tokens.length && WRAPPERS.has(baseOf(tokens[i]!))) {
    i++
    while (i < tokens.length && (tokens[i]!.startsWith('-') || ASSIGN.test(tokens[i]!))) i++
  }
  return { head: i < tokens.length ? baseOf(tokens[i]!).toLowerCase() : '', rest: tokens.slice(i + 1) }
}

/** The `node [flags] <script> [args...]` call in one segment, if there is one. */
export const nodeCall = (tokens: readonly string[]): { script: string; flags: string[]; args: string[] } | undefined => {
  const { head, rest } = commandHead(tokens)
  if (head !== 'node' && head !== 'node.exe') return undefined
  let i = 0
  const flags: string[] = []
  while (i < rest.length && rest[i]!.startsWith('-')) flags.push(rest[i++]!)
  const script = rest[i]
  if (script === undefined) return undefined
  return { script, flags, args: rest.slice(i + 1) }
}

const isLeadOnly = (text: unknown): boolean => {
  if (typeof text !== 'string') return false
  const path = collapse(text.replace(/\\/g, '/'))
  return path.includes(PROJECTS) || path.includes(POLICY)
}

const TEXT_SPLIT = /[\s;|&(){}'"`]+/

const textWrites = (command: string): boolean => {
  if (!/\bnode\b/i.test(command)) return false
  const tokens = command.split(TEXT_SPLIT).filter(Boolean)
  for (let i = 0; i < tokens.length; i++) {
    const name = baseOf(tokens[i]!.replace(/^[<>]+|[<>]+$/g, '')).toLowerCase()
    const next = tokens[i + 1]?.toLowerCase()
    const prev = tokens[i - 1]?.toLowerCase()
    if (name === 'integrate.mjs' || name === 'opencode.mjs') {
      if (prev === '--check') continue
      if (next !== (name === 'integrate.mjs' ? 'fila' : '--status')) return true
    } else if (name === 'project.mjs' && next !== undefined && WRITERS.has(next)) {
      return true
    }
  }
  return false
}

const writes = (tool: string, input: Record<string, unknown>): boolean => {
  if (TOOLS.has(tool)) return isLeadOnly(input.file_path ?? input.notebook_path)
  const command = input.command
  if (tool !== 'Bash' || typeof command !== 'string') return false
  if (isLeadOnly(command) && writeIn(command)) return true
  if (textWrites(command)) return true
  for (const tokens of segments(collapse(command))) {
    const call = nodeCall(tokens)
    if (!call || call.flags.some(f => f === '-c' || f === '--check')) continue
    const script = baseOf(call.script).toLowerCase()
    const sub = call.args[0]
    if (script === 'project.mjs') {
      if (sub === undefined) {
        if (OF_PLUGIN.test(call.script)) return true
      } else if (!COMMAND.test(sub) || WRITERS.has(sub)) return true
    } else if (script === 'integrate.mjs') {
      if (sub !== undefined && (!COMMAND.test(sub) || INTEGRATE_WRITERS.has(sub))) return true
    } else if (script === 'opencode.mjs') {
      if (sub !== undefined && NON_LITERAL.test(sub)) return true
      if (call.args.some(a => OPENCODE_WRITERS.has(a) || /^--(?:apply|discard)=/.test(a))) return true
    }
  }
  return false
}

/** The refusal text when a subagent tries to write the project or the policy; the lead (no `agentId`) always passes. */
export const projectDenial = (agentId: string | undefined, tool: string, input: Record<string, unknown>): string | undefined =>
  agentId && writes(tool, input)
    ? `rthk: subagente não escreve em ${PROJECTS} nem em ${POLICY} (só lê: project.mjs mostrar ou politica). Informe ao orquestrador o que precisa mudar.`
    : undefined
