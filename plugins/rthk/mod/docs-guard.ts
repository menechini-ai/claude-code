/** Which files the `rthk:docs` agent may write: Markdown, and the one environment file `.env.example`. */

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
export const DOCS_AGENT = 'rthk:docs'

/** True for `*.md` and exactly `.env.example` (never `.env`, `.env.local`, `.env.example.local`...). */
export const docsMayWrite = (path: string): boolean => {
  const base = path.replace(/\\/g, '/').split('/').pop() ?? ''
  return base === '.env.example' || /^[^/]+\.md$/i.test(base)
}

/** The refusal text when the docs agent tries to write somewhere it may not; undefined to let the call through. */
export const docsDenial = (agentType: string | undefined, tool: string, path: unknown): string | undefined => {
  if (agentType !== DOCS_AGENT || !TOOLS.has(tool)) return undefined
  const p = typeof path === 'string' ? path : ''
  if (p && docsMayWrite(p)) return undefined
  return `rthk:docs só edita arquivos .md e .env.example (recusado: ${p || 'sem caminho'}). Avise o orquestrador em vez de tentar outro arquivo.`
}
