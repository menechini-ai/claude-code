const MERGE_SCRIPT = /(?:^|[\s;&|])node\s+(?:"[^"]*merge-develop\.mjs"|'[^']*merge-develop\.mjs'|[^\s"']*merge-develop\.mjs)(?:\s+(\S+))?(?:\s|$)/

export function auditVerdict(answer: string): { verdict: 'PASS' | 'FAIL'; sha: string } | undefined {
  if (typeof answer !== 'string') return undefined
  const first = answer.split(/\r?\n/, 1)[0].trim()
  if (first !== 'PASS' && first !== 'FAIL') return undefined
  const match = answer.match(/^SHA:\s*([0-9a-f]{40})\s*$/m)
  if (!match) return undefined
  return { verdict: first, sha: match[1] }
}

export function mergeDenial(command: string, fileText: string | null, audits: Record<string, string>): string | undefined {
  const match = command.match(MERGE_SCRIPT)
  if (!match) return undefined
  const number = match[1]
  if (!number || !/^\d+$/.test(number)) {
    return 'merge-develop.mjs exige o número do PR.'
  }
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
