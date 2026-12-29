import { baseOf, collapse, commandHead, nodeCall, segments } from './project-guard'

const CHECK_FLAGS = new Set(['-c', '--check'])
const MERGE_BASE = 'merge-develop.mjs'
const READ_HEADS = new Set(['cat', 'grep', 'rg', 'ls', 'head', 'tail', 'wc', 'git', 'echo'])

const hasUnquotedControl = (command: string): boolean => {
  let quote: string | null = null
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) {
      if (c === quote) quote = null
      else if (quote === '"' && c === '\\' && (command[i + 1] === '"' || command[i + 1] === '\\')) i++
      continue
    }
    if (c === "'" || c === '"') quote = c
    else if (';|&()\n\r'.includes(c)) return true
  }
  return false
}

const mentionsMerge = (text: string): boolean =>
  text.replace(/\\/g, '').replace(/['"`]/g, '').toLowerCase().includes(MERGE_BASE)

const exactNumber = (tokens: readonly string[]): string | undefined => {
  if (tokens.length !== 3) return undefined
  const [head, script = '', number = ''] = tokens
  if (head !== 'node' || baseOf(script).toLowerCase() !== MERGE_BASE) return undefined
  if (!/^\d+$/.test(number) || tokens.some(t => t.includes('`') || t.includes('$('))) return undefined
  return number
}

const isReadSegment = (tokens: readonly string[]): boolean => {
  if (tokens.some(t => t.includes('`') || t.includes('$('))) return false
  const { head } = commandHead(tokens)
  if (READ_HEADS.has(head)) return true
  const call = nodeCall(tokens)
  return Boolean(call && call.flags.length > 0 && call.flags.every(f => CHECK_FLAGS.has(f)))
}

type MergeInspect = { state: 'none' } | { state: 'bad' } | { state: 'ok'; number: string }

const inspect = (command: string): MergeInspect => {
  if (typeof command !== 'string' || !mentionsMerge(command)) return { state: 'none' }
  const trimmed = command.trim()
  const parts = segments(collapse(trimmed))
  if (!hasUnquotedControl(trimmed) && parts.length === 1) {
    const number = exactNumber(parts[0]!)
    if (number !== undefined) return { state: 'ok', number }
  }
  const citing = parts.filter(tokens => mentionsMerge(tokens.join(' ')))
  if (citing.length > 0 && !trimmed.includes('`') && citing.every(isReadSegment)) return { state: 'none' }
  return { state: 'bad' }
}

/** Whether the Bash command runs merge-develop.mjs in any form (reading the file does not count). */
export const mergeExecution = (command: string): boolean => inspect(command).state !== 'none'

/** The PR number when the command is exactly the allowed single form; undefined otherwise. */
export const mergeNumber = (command: string): string | undefined => {
  const found = inspect(command)
  return found.state === 'ok' ? found.number : undefined
}

export function auditVerdict(answer: string): { verdict: 'PASS' | 'FAIL'; sha: string } | undefined {
  if (typeof answer !== 'string') return undefined
  const first = answer.split(/\r?\n/, 1)[0].trim()
  if (first !== 'PASS' && first !== 'FAIL') return undefined
  const match = answer.match(/^SHA:\s*([0-9a-f]{40})\s*$/m)
  if (!match) return undefined
  return { verdict: first, sha: match[1] }
}

export function mergeDenial(command: string, fileText: string | null, audits: Record<string, string>): string | undefined {
  const found = inspect(command)
  if (found.state === 'none') return undefined
  if (found.state === 'bad') {
    return 'merge-develop.mjs só roda sozinho na forma única: node <caminho>/merge-develop.mjs <número>, sem encadear comandos nem opções.'
  }
  const number = found.number
  let parsed: unknown
  try {
    parsed = JSON.parse(fileText ?? '')
  } catch {
    return `Não foi possível ler o pr-audit-${number}.json.`
  }
  const headSha = parsed && typeof parsed === 'object' ? (parsed as { headSha?: unknown }).headSha : undefined
  if (typeof headSha !== 'string' || !headSha) {
    return `O pr-audit-${number}.json não tem headSha.`
  }
  if (!audits || audits[headSha] !== 'PASS') {
    return `Sem PASS do rthk:pr-audit visto para o headSha ${headSha}.`
  }
  return undefined
}
