/** `.rethinking/projects` belongs to the lead: a subagent reads it and never writes it. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const PROJECTS = '.rethinking/projects'
/** Each run of `scripts/project.mjs` as the script of `node`, capturing node's flags and the subcommand. */
const SCRIPT =
  /\bnode(?:\.exe["']?)?((?:[ \t]+-[^\s;&|]*)*)[ \t]+(?:"[^"\n]*\bscripts[\\/]project\.mjs"|'[^'\n]*\bscripts[\\/]project\.mjs'|[^\s;&|"']*\bscripts[\\/]project\.mjs\b)(?:[ \t]+["']?([\w-]+))?/g
/** With these, node only parses the script. */
const CHECK_ONLY = /[ \t](?:-c|--check)(?![\w-])/

const inProjects = (text: unknown): boolean => typeof text === 'string' && text.replace(/\\/g, '/').includes(PROJECTS)

const writes = (tool: string, input: Record<string, unknown>): boolean => {
  if (TOOLS.has(tool)) return inProjects(input.file_path ?? input.notebook_path)
  const command = input.command
  if (tool !== 'Bash' || typeof command !== 'string') return false
  if (inProjects(command) && writeIn(command)) return true
  return [...command.matchAll(SCRIPT)].some(([, flags, subcommand]) => !CHECK_ONLY.test(flags!) && subcommand !== 'mostrar')
}

/** The refusal text when a subagent tries to write the project; the lead (no `agentId`) always passes. */
export const projectDenial = (agentId: string | undefined, tool: string, input: Record<string, unknown>): string | undefined =>
  agentId && writes(tool, input)
    ? `rthk: subagente não escreve em ${PROJECTS} (só lê: project.mjs mostrar). Informe ao orquestrador o que precisa mudar no projeto.`
    : undefined
