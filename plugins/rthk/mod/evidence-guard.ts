/** Evidência e aprovação são gravadas só pelo mod: ninguém escreve `evidence.jsonl` ou `approvals.jsonl`, nem `mission.json` por Bash, nem roda `proof.mjs registrar` à mão. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const EVIDENCE = /(?:^|\/)\.rethinking\/missions\/(?:.*\/)?evidence\.jsonl$/i
const APPROVALS = /(?:^|\/)\.rethinking\/approvals\.jsonl$/i
const GUARDED_IN_BASH = /evidence\.jsonl|approvals\.jsonl|\.rethinking\/mission\.json/i
const REGISTRAR = /proof\.mjs["']?\s+["']?(?:registrar|conferir)\b/i
const WRITERS = /\b(?:tee|cp|mv|rm|touch|truncate|dd|install|ln|shred|sed\s+-\w*i|perl\s+-\w*i)\b/i

export const normalize = (value: string): string => value.replace(/\\/g, '/').replace(/\/\.\//g, '/').replace(/\/+/g, '/')

const isGuarded = (value: unknown): boolean => {
  if (typeof value !== 'string') return false
  const path = normalize(value)
  return EVIDENCE.test(path) || APPROVALS.test(path)
}

const writesGuarded = (command: string): boolean => GUARDED_IN_BASH.test(normalize(command)) && (Boolean(writeIn(command)) || WRITERS.test(command))

export const evidenceDenial = (tool: string, input: Record<string, unknown>): string | undefined => {
  const refused = TOOLS.has(tool)
    ? isGuarded(input.file_path ?? input.notebook_path)
    : tool === 'Bash' && typeof input.command === 'string' && (writesGuarded(input.command) || REGISTRAR.test(input.command))
  return refused ? 'rthk: evidência e aprovação são gravadas só pelo mod; escrever evidence.jsonl ou approvals.jsonl, gravar mission.json por Bash ou rodar proof.mjs registrar/conferir é recusado.' : undefined
}
