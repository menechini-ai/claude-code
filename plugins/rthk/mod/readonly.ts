/** Read-only rthk agents that have Bash: the common ways of writing through it are refused. */

export const READ_ONLY = new Set(['rthk:tester', 'rthk:security', 'rthk:pr-audit'])

const WRITERS = /^(?:sudo\s+)?(?:rm|mv|cp|touch|mkdir|rmdir|truncate|dd|chmod|chown|ln|install|tee|patch|shred)\b/
const GIT_WRITE = /^git\s+(?:-[Cc]\s+\S+\s+)*(?:add|am|apply|checkout|cherry-pick|clean|commit|merge|mv|push|rebase|reset|restore|revert|rm|stash|switch|tag)\b/
const IN_PLACE = /^(?:sed|perl)\b.*\s-[a-zA-Z]*i\b/
const ADD_PACKAGE = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:install|add|i)\s+[^-\s]|pip3?\s+install\b)/
/** Writing here is scratch work, not a change to the project. */
const SCRATCH = /^(?:\/dev\/null|\/tmp\/|\$TMPDIR\b|&\d)/

/** Quoted text is data: keep it only when it is a plain word (a file name), so `>` inside a string is not a redirect. */
const unquote = (command: string): string => command.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g, (_, a, b) => (/^[\w./$-]*$/.test(a ?? b) ? (a ?? b) : 'Q'))

/** What makes the command a write, or undefined. A net against the usual forms, not a sandbox. */
export const writeIn = (command: string): string | undefined => {
  const text = unquote(command)
  for (const redirect of text.matchAll(/(?:^|[^<>=-])>{1,2}\|?\s*([^\s;|&()]+|&\d)/g)) {
    if (!SCRATCH.test(redirect[1]!)) return `redirecionamento para ${redirect[1]}`
  }
  for (const part of text.split(/[;\n]|&&|\|\||\||\$\(/)) {
    const cmd = part.trim().replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '')
    if (WRITERS.test(cmd) || GIT_WRITE.test(cmd) || IN_PLACE.test(cmd) || ADD_PACKAGE.test(cmd)) {
      const target = cmd.split(/\s+/).at(-1)!
      if (!(WRITERS.test(cmd) && SCRATCH.test(target))) return cmd.slice(0, 80)
    }
  }
  return undefined
}

export const readOnlyDenial = (agentType: string | undefined, tool: string, command: unknown): string | undefined => {
  if (!agentType || !READ_ONLY.has(agentType) || tool !== 'Bash' || typeof command !== 'string') return undefined
  const found = writeIn(command)
  return found ? `rthk: ${agentType} só lê (recusado: ${found}). Para arquivo temporário use /tmp; o que precisa mudar no projeto, avise o orquestrador.` : undefined
}
