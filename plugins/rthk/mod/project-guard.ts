/** `.rethinking/projects` belongs to the lead: a subagent reads it and never writes it. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const PROJECTS = '.rethinking/projects'
/** Each run of `scripts/project.mjs` as the script of `node`, capturing node's flags, the path and the subcommand. */
const SCRIPT =
  /\bnode(?:\.exe["']?)?((?:[ \t]+-[^\s;&|]*)*)[ \t]+("[^"\n]*\bscripts[\\/]project\.mjs"|'[^'\n]*\bscripts[\\/]project\.mjs'|[^\s;&|"']*\bscripts[\\/]project\.mjs\b)(?:[ \t]+["']?([\w-]+))?/g
/** With these, node only parses the script. */
const CHECK_ONLY = /[ \t](?:-c|--check)(?![\w-])/

/** The path is the plugin's own copy of the script. */
const OF_PLUGIN = /CLAUDE_PLUGIN_ROOT|rthk/
const WRITERS = new Set(['init', 'objetivo', 'objetivo-estado', 'foco', 'risco', 'risco-estado', 'decisao', 'entrega'])

/** `//` and `/./` name the same place as `/`. */
const collapse = (text: string): string => text.replace(/\/(?:\.?\/)+/g, '/')

const inProjects = (text: unknown): boolean => typeof text === 'string' && collapse(text.replace(/\\/g, '/')).includes(PROJECTS)

const writes = (tool: string, input: Record<string, unknown>): boolean => {
  if (TOOLS.has(tool)) return inProjects(input.file_path ?? input.notebook_path)
  const command = input.command
  if (tool !== 'Bash' || typeof command !== 'string') return false
  if (inProjects(command) && writeIn(command)) return true
  return [...collapse(command).matchAll(SCRIPT)].some(
    ([, flags, path, subcommand]) => !CHECK_ONLY.test(flags!) && (subcommand ? WRITERS.has(subcommand) : OF_PLUGIN.test(path!)),
  )
}

/** The refusal text when a subagent tries to write the project; the lead (no `agentId`) always passes. */
export const projectDenial = (agentId: string | undefined, tool: string, input: Record<string, unknown>): string | undefined =>
  agentId && writes(tool, input)
    ? `rthk: subagente não escreve em ${PROJECTS} (só lê: project.mjs mostrar). Informe ao orquestrador o que precisa mudar no projeto.`
    : undefined
