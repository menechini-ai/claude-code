#!/usr/bin/env node
// Confere a ESTRUTURA dos casos de eval (plugins/*/evals/<caso>/), sem chamar modelo
// e sem custo. Quem roda `claude plugin eval` é uma pessoa, à mão: o CI não usa credencial.
// Uso: node scripts/check-evals.mjs [pasta-dos-plugins=plugins]
// Saída 0 se tudo certo, 1 se algum caso estiver malformado, 2 se o uso estiver errado.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const PROMPT_KEYS = new Set([
  'schema_version', 'name', 'description', 'tags', 'plugins', 'runs', 'expected_outcome', 'model',
  'max_turns', 'timeout_seconds', 'allowed_tools', 'disallowed_tools', 'append_system_prompt', 'env',
])
const GRADER_TYPES = new Set(['regex', 'tool_used', 'tool_order', 'file_exists', 'llm', 'baseline'])
const GATED_TOOLS = ['Bash', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'PowerShell']
const MAX_RUNS = 3
const SKIP_DIRS = new Set(['results', 'mocks'])

/** Separa o frontmatter (`---` ... `---`) do corpo. Aceita só o YAML simples que os casos usam. */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return null
  const data = {}
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (!kv) continue
    let v = kv[2].trim()
    if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean)
    else if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1)
    data[kv[1]] = v
  }
  return { data, body: m[2].trim() }
}

const isTodo = (s) => /\bTODO\b/.test(s)

/**
 * Problemas de YAML que o `claude plugin eval` recusa e que o parser simples acima deixaria passar:
 * valor sem aspas com ": " dentro, e "---" no meio do cabeçalho (lido como fim dele).
 */
export function yamlProblems(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return []
  const out = []
  for (const line of m[1].split(/\r?\n/)) {
    if (line.includes('---')) out.push(`linha com "---" dentro do cabeçalho (vira fim do cabeçalho): ${line.trim()}`)
    const kv = /^[A-Za-z_][\w-]*:\s+(.*)$/.exec(line)
    if (!kv) continue
    const v = kv[1].trim()
    const quoted = /^(['"]).*\1$/.test(v) || v.startsWith('[') || v.startsWith('{')
    if (!quoted && /:\s/.test(v)) out.push(`valor sem aspas com ": " dentro (ponha entre aspas): ${line.trim()}`)
  }
  return out
}

function compiles(pattern, flags = '') {
  try {
    new RegExp(pattern, flags)
    return true
  } catch {
    return false
  }
}

function checkGrader(file, label, problems) {
  const text = readFileSync(file, 'utf8')
  for (const y of yamlProblems(text)) problems.push(`${label}: ${y}`)
  const fm = parseFrontmatter(text)
  if (!fm) return problems.push(`${label}: sem frontmatter`)
  const { data, body } = fm
  if (!GRADER_TYPES.has(data.type)) return problems.push(`${label}: type inválido (${data.type})`)
  const need = (key) => {
    if (!data[key]) problems.push(`${label}: ${data.type} exige "${key}"`)
    return Boolean(data[key])
  }
  if (data.weight !== undefined && !(Number(data.weight) > 0)) problems.push(`${label}: weight deve ser um número positivo`)
  if (data.arm !== undefined && !['with-only', 'both'].includes(data.arm)) problems.push(`${label}: arm inválido (${data.arm})`)
  switch (data.type) {
    case 'regex':
      if (need('pattern') && !compiles(data.pattern, data.flags)) problems.push(`${label}: pattern não compila`)
      if (data.match && !/^(contains|not_contains|count:\d+)$/.test(data.match)) problems.push(`${label}: match inválido (${data.match})`)
      break
    case 'tool_used':
      need('tool')
      if (data.input_match && !compiles(data.input_match)) problems.push(`${label}: input_match não compila`)
      if (data.min !== undefined && data.max !== undefined && Number(data.min) > Number(data.max)) problems.push(`${label}: min maior que max`)
      break
    case 'tool_order':
      need('before')
      need('after')
      break
    case 'file_exists':
      need('path')
      break
    case 'llm':
      if (!body || isTodo(body)) problems.push(`${label}: rubrica vazia ou com TODO`)
      break
    case 'baseline':
      need('baseline_file')
      break
  }
}

export function checkCase(dir, label) {
  const problems = []
  const promptFile = join(dir, 'prompt.md')
  if (!existsSync(promptFile) && !existsSync(join(dir, 'case.yaml'))) return [`${label}: sem prompt.md nem case.yaml`]
  if (existsSync(promptFile)) {
    const text = readFileSync(promptFile, 'utf8')
    for (const y of yamlProblems(text)) problems.push(`${label}/prompt.md: ${y}`)
    const fm = parseFrontmatter(text)
    if (!fm) problems.push(`${label}/prompt.md: sem frontmatter`)
    else {
      const { data, body } = fm
      for (const k of Object.keys(data)) if (!PROMPT_KEYS.has(k)) problems.push(`${label}/prompt.md: chave desconhecida "${k}"`)
      if (!body || isTodo(body)) problems.push(`${label}/prompt.md: prompt vazio ou com TODO`)
      // Guardas de custo: eval gasta o limite do plano, então o gasto tem de estar explícito e pequeno.
      if (data.runs === undefined) problems.push(`${label}/prompt.md: defina "runs" (o padrão é 3 e triplica o gasto)`)
      else if (!(Number(data.runs) >= 1 && Number(data.runs) <= MAX_RUNS)) problems.push(`${label}/prompt.md: runs deve ficar entre 1 e ${MAX_RUNS}`)
      if (!data.model) problems.push(`${label}/prompt.md: defina "model" (haiku por padrão)`)
      const gated = (Array.isArray(data.allowed_tools) ? data.allowed_tools : []).filter((t) => GATED_TOOLS.some((g) => t === g || t.startsWith(`${g}(`)))
      if (gated.length) problems.push(`${label}/prompt.md: allowed_tools com ferramenta que exige concessão (${gated.join(', ')}): conceda na linha de comando, não no caso`)
    }
  }
  const gdir = join(dir, 'graders')
  const graders = existsSync(gdir) ? readdirSync(gdir).filter((f) => f.endsWith('.md')) : []
  if (!graders.length && !existsSync(join(dir, 'case.yaml'))) problems.push(`${label}: sem nenhum grader em graders/`)
  for (const g of graders) checkGrader(join(gdir, g), `${label}/graders/${g}`, problems)
  return problems
}

/** Confere todos os casos de `plugins/*\/evals/`. Devolve `{ cases, problems }`. */
export function checkSuites(pluginsDir) {
  const problems = []
  let cases = 0
  if (!existsSync(pluginsDir)) return { cases, problems: [`pasta não encontrada: ${pluginsDir}`] }
  for (const plugin of readdirSync(pluginsDir).sort()) {
    const evals = join(pluginsDir, plugin, 'evals')
    if (!existsSync(evals) || !statSync(evals).isDirectory()) continue
    for (const name of readdirSync(evals).sort()) {
      const dir = join(evals, name)
      if (name.startsWith('.') || SKIP_DIRS.has(name) || !statSync(dir).isDirectory()) continue
      cases++
      problems.push(...checkCase(dir, `${plugin}/evals/${name}`))
    }
  }
  return { cases, problems }
}

function main(argv) {
  if (argv.length > 1 || argv.some((a) => a.startsWith('-'))) {
    process.stderr.write('uso: node scripts/check-evals.mjs [pasta-dos-plugins=plugins]\n')
    return 2
  }
  const { cases, problems } = checkSuites(argv[0] ?? 'plugins')
  if (problems.length) {
    process.stderr.write(`${problems.map((p) => `- ${p}`).join('\n')}\n`)
    process.stderr.write(`${problems.length} problema(s) em ${cases} caso(s) de eval.\n`)
    return 1
  }
  process.stdout.write(`${cases} caso(s) de eval bem formados.\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
