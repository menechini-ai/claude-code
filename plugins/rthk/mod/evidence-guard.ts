/** Evidência é gravada só pelo mod: ninguém escreve `evidence.jsonl` nem roda `proof.mjs registrar` à mão. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const EVIDENCE = /(?:^|\/)\.rethinking\/missions\/(?:.*\/)?evidence\.jsonl$/i
const REGISTRAR = /proof\.mjs["']?\s+["']?(?:registrar|conferir)\b/i
const WRITERS = /\b(?:tee|cp|mv|rm|touch|truncate|dd|install|ln|shred|sed\s+-\w*i|perl\s+-\w*i)\b/i

const normalize = (value: string): string => value.replace(/\\/g, '/').replace(/\/\.\//g, '/').replace(/\/+/g, '/')

const isEvidence = (value: unknown): boolean => typeof value === 'string' && EVIDENCE.test(normalize(value))

const writesEvidence = (command: string): boolean => /evidence\.jsonl/i.test(command) && (Boolean(writeIn(command)) || WRITERS.test(command))

export const evidenceDenial = (tool: string, input: Record<string, unknown>): string | undefined => {
  const refused = TOOLS.has(tool)
    ? isEvidence(input.file_path ?? input.notebook_path)
    : tool === 'Bash' && typeof input.command === 'string' && (writesEvidence(input.command) || REGISTRAR.test(input.command))
  return refused ? 'rthk: a evidência é gravada só pelo mod; escrever evidence.jsonl ou rodar proof.mjs registrar/conferir é recusado.' : undefined
}
