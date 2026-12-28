/** The structured block an rthk agent ends its answer with, and the commands it actually ran. */

export const STATUSES = ['done', 'partial', 'blocked']
/** Agents that must end with the block. */
export const REPORTING = new Set(['rthk:developer', 'rthk:tester', 'rthk:reviewer', 'rthk:security', 'rthk:qa', 'rthk:docs'])

/** The last ```json fence that parses into an object with a known status; null when there is none. */
export const resultBlock = (answer: string): Record<string, unknown> | null => {
  const fences = [...answer.matchAll(/```json\s*\n([\s\S]*?)```/g)].reverse()
  for (const fence of fences) {
    try {
      const value = JSON.parse(fence[1]!) as Record<string, unknown>
      if (value && STATUSES.includes(value.status as string)) return value
    } catch {}
  }
  return null
}

/** A command as it goes to events.jsonl: one line, clipped, with what looks like a credential masked. */
export const safeCommand = (command: string): string =>
  command
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/((?:token|secret|password|passwd|api[_-]?key|authorization)\s*[=:]\s*)(?:bearer\s+)?["']?[^\s"']+/gi, '$1***')
    .replace(/\b(?:gh[pousr]_|sk-|AKIA)[A-Za-z0-9_-]{12,}/g, '***')
    .slice(0, 500)
