// Gera, em tempo de execução, os agentes do opencode a partir dos agentes e skills do próprio plugin.
// Tudo vem de ${CLAUDE_PLUGIN_ROOT} (agents/ e skills/), então funciona em qualquer máquina sem config global do opencode.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const AGENT_PREFIX = 'rthk-'
export const DEFAULT_AGENT = 'developer'

/** Separa o frontmatter simples (chave: valor e listas `- item`) do corpo. */
export function parseMd(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text)
  if (!m) return { meta: {}, body: text.trim() }
  const meta = {}
  let key = ''
  for (const line of m[1].split('\n')) {
    const item = /^\s+-\s+(.+)$/.exec(line)
    const kv = /^([\w-]+):\s*(.*)$/.exec(line)
    if (item && key) (meta[key] ??= []).push(item[1].trim())
    else if (kv) meta[(key = kv[1])] = kv[2].trim() || []
  }
  return { meta, body: m[2].trim() }
}

/** Ferramentas do Claude Code viram permissões do opencode. O que não está na lista é negado. */
export function permissions(tools) {
  const has = (...names) => names.some((n) => tools.includes(n))
  const p = (on) => (on ? 'allow' : 'deny')
  return { edit: p(has('Edit', 'Write')), bash: p(has('Bash')), webfetch: p(has('WebFetch', 'WebSearch')) }
}

export function listAgents(root = PLUGIN_ROOT) {
  const dir = join(root, 'agents')
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort() : []
}

const REF = /skills\/([\w-]+)\/references\/([\w.-]+\.md)/g
const LOCAL_REF = /(?<![\w/])references\/([\w.-]+\.md)/g

/** Arquivos de referência que o texto cita (caminho do plugin, ou `references/x.md` dentro de uma skill). */
export function refsIn(text, skill) {
  const found = new Set([...text.matchAll(REF)].map((m) => `skills/${m[1]}/references/${m[2]}`))
  if (skill) for (const m of text.matchAll(LOCAL_REF)) found.add(`skills/${skill}/references/${m[1]}`)
  return [...found]
}

/** Texto do agente do opencode: papel + skills + referências citadas. A worktree não tem o plugin, então tudo vai embutido. */
export function buildAgent(name, root = PLUGIN_ROOT) {
  const { meta, body } = parseMd(readFileSync(join(root, 'agents', `${name}.md`), 'utf8'))
  const tools = String(meta.tools ?? '').split(',').map((t) => t.trim()).filter(Boolean)
  const skills = [meta.skills ?? []].flat().map((s) => s.replace(/^rthk:/, ''))
  const parts = [body]
  const refs = new Set(refsIn(body))
  for (const s of skills) {
    const f = join(root, 'skills', s, 'SKILL.md')
    if (!existsSync(f)) continue
    const text = parseMd(readFileSync(f, 'utf8')).body
    parts.push(`## Skill ${s}\n\n${text}`)
    for (const r of refsIn(text, s)) refs.add(r)
  }
  for (const r of [...refs].sort()) {
    if (existsSync(join(root, r))) parts.push(`## Referência ${r}\n\n${readFileSync(join(root, r), 'utf8').trim()}`)
  }
  parts.push(`Os caminhos \`skills/...\` e \`scripts/...\` citados acima são do plugin rthk, em \`${root}\` (não existem no projeto). O texto das skills e referências já está acima; para rodar um script do plugin, use o caminho absoluto.`)
  const perm = permissions(tools)
  const fm = ['---', `description: ${meta.description ?? name}`, 'mode: all', 'permission:', ...Object.entries(perm).map(([k, v]) => `  ${k}: ${v}`), '---']
  return `${fm.join('\n')}\n\n${parts.join('\n\n')}\n`
}

/** Grava `.opencode/agents/rthk-<nome>.md` em `dir` (a worktree). Devolve os nomes gravados. */
export function installAgents(dir, root = PLUGIN_ROOT) {
  const out = join(dir, '.opencode', 'agents')
  mkdirSync(out, { recursive: true })
  const names = listAgents(root)
  for (const n of names) writeFileSync(join(out, `${AGENT_PREFIX}${n}.md`), buildAgent(n, root))
  return names
}
