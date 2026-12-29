import { baseOf, collapse, commandHead, nodeCall, segments } from './project-guard'

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])
const CHECK_FLAGS = new Set(['-c', '--check'])
const MERGE_BASE = 'merge-develop.mjs'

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

function executesTokens(tokens: readonly string[]): boolean {
  const call = nodeCall(tokens)
  if (call && baseOf(call.script).toLowerCase() === MERGE_BASE && !call.flags.some(f => CHECK_FLAGS.has(f))) return true
  const { head, rest } = commandHead(tokens)
  if (SHELLS.has(head)) {
    const at = rest.findIndex(t => t === '--command' || /^-[a-z]*c[a-z]*$/.test(t))
    const inner = at === -1 ? undefined : rest[at + 1]
    if (inner && executes(inner)) return true
  }
  if (head === 'eval') {
    const inner = rest.join(' ')
    if (inner && executes(inner)) return true
  }
  return false
}

function executes(command: string): boolean {
  if (typeof command !== 'string' || !command.includes(MERGE_BASE)) return false
  return segments(collapse(command)).some(tokens => executesTokens(tokens))
}

type MergeInspect = { state: 'none' } | { state: 'bad' } | { state: 'ok'; number: string }

const inspect = (command: string): MergeInspect => {
  if (!executes(command)) return { state: 'none' }
  const parts = segments(collapse(command.trim()))
  if (parts.length !== 1 || hasUnquotedControl(command.trim())) return { state: 'bad' }
  const tokens = parts[0]!
  if (tokens.length !== 3) return { state: 'bad' }
  const [head, script, number] = tokens
  if (head !== 'node' || baseOf(script!).toLowerCase() !== MERGE_BASE) return { state: 'bad' }
  if (!/^\d+$/.test(number!) || tokens.some(t => t.includes('`') || t.includes('$('))) return { state: 'bad' }
  return { state: 'ok', number: number! }
}

/** Whether the Bash command runs merge-develop.mjs in any form (reading the file does not count). */
export const mergeExecution = (command: string): boolean => executes(command)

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
