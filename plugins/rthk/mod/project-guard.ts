/** `.rethinking/projects` and the policy in `.claude/rthk.json` belong to the lead: a subagent reads them and never writes them. */

import { writeIn } from './readonly'

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const PROJECTS = '.rethinking/projects'
const POLICY = '.claude/rthk.json'
/** Each run of `scripts/project.mjs` as the script of `node`, capturing node's flags, the path and the subcommand. */
const SCRIPT =
  /\bnode(?:\.exe["']?)?((?:[ \t]+-[^\s;&|]*)*)[ \t]+("[^"\n]*\bscripts[\\/]project\.mjs"|'[^'\n]*\bscripts[\\/]project\.mjs'|[^\s;&|"']*\bscripts[\\/]project\.mjs\b)(?:[ \t]+["']?([\w-]+))?/g
/** Each run of `scripts/integrate.mjs` as the script of `node`: only the worktree cycle is the lead's. */
const INTEGRATE =
  /\bnode(?:\.exe["']?)?((?:[ \t]+-[^\s;&|]*)*)[ \t]+("[^"\n]*\bscripts[\\/]integrate\.mjs"|'[^'\n]*\bscripts[\\/]integrate\.mjs'|[^\s;&|"']*\bscripts[\\/]integrate\.mjs\b)(?:[ \t]+["']?([\w-]+))?/g
/** With these, node only parses the script. */
const CHECK_ONLY = /[ \t](?:-c|--check)(?![\w-])/

/** The path is the plugin's own copy of the script. */
const OF_PLUGIN = /CLAUDE_PLUGIN_ROOT|rthk/
const WRITERS = new Set(['init', 'objetivo', 'objetivo-estado', 'foco', 'risco', 'risco-estado', 'decisao', 'entrega', 'delegar', 'delegacao-missao', 'delegacao-estado'])
const INTEGRATE_WRITERS = new Set(['criar', 'coletar', 'integrar'])

/** `//` and `/./` name the same place as `/`. */
const collapse = (text: string): string => text.replace(/\/(?:\.?\/)+/g, '/')

const isLeadOnly = (text: unknown): boolean => {
  if (typeof text !== 'string') return false
  const path = collapse(text.replace(/\\/g, '/'))
  return path.includes(PROJECTS) || path.includes(POLICY)
}

const writes = (tool: string, input: Record<string, unknown>): boolean => {
  if (TOOLS.has(tool)) return isLeadOnly(input.file_path ?? input.notebook_path)
  const command = input.command
  if (tool !== 'Bash' || typeof command !== 'string') return false
  if (isLeadOnly(command) && writeIn(command)) return true
  const collapsed = collapse(command)
  if ([...collapsed.matchAll(SCRIPT)].some(([, flags, path, subcommand]) => !CHECK_ONLY.test(flags!) && (subcommand ? WRITERS.has(subcommand) : OF_PLUGIN.test(path!)))) return true
  return [...collapsed.matchAll(INTEGRATE)].some(([, flags, , subcommand]) => !CHECK_ONLY.test(flags!) && !!subcommand && INTEGRATE_WRITERS.has(subcommand))
}

/** The refusal text when a subagent tries to write the project or the policy; the lead (no `agentId`) always passes. */
export const projectDenial = (agentId: string | undefined, tool: string, input: Record<string, unknown>): string | undefined =>
  agentId && writes(tool, input)
    ? `rthk: subagente não escreve em ${PROJECTS} nem em ${POLICY} (só lê: project.mjs mostrar ou politica). Informe ao orquestrador o que precisa mudar.`
    : undefined
