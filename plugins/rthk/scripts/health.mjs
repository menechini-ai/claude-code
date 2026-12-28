// Diagnóstico de higiene do plugin e da missão, sem modelo e sem rede:
// worktrees órfãs, spec de outra branch, hooks desconectados e versão/entrada
// do plugin no marketplace.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const jsonFile = (file) => {
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (e) {
    return { error: e.code === 'ENOENT' ? 'arquivo ausente' : e.message }
  }
}

/** Worktrees em `.rethinking/wt/` sem tarefa viva (processo morto, resultado ausente ou já terminado) e sem registro de integração pendente. */
export function checkWorktrees(cwd, { isAlive = alive } = {}) {
  const wtDir = join(cwd, '.rethinking', 'wt')
  if (!existsSync(wtDir)) return { ok: true, detail: 'nenhuma worktree pendente' }
  let entries = []
  try {
    entries = readdirSync(wtDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch (e) {
    return { ok: false, detail: `não consegui ler ${wtDir}: ${e.message}` }
  }
  if (!entries.length) return { ok: true, detail: 'nenhuma worktree pendente' }
  const active = []
  const pending = []
  const orphans = []
  for (const id of entries) {
    const resultFile = join(cwd, '.rethinking', 'plan', `tarefa-${id}.resultado.json`)
    let result = null
    if (existsSync(resultFile)) {
      try {
        result = JSON.parse(readFileSync(resultFile, 'utf8'))
      } catch {}
    }
    const recordFile = join(cwd, '.rethinking', 'plan', `tarefa-${id}.wt.json`)
    if (result?.status === 'running' && isAlive(result.pid)) active.push(id)
    else if (existsSync(recordFile)) pending.push(id)
    else orphans.push(id)
  }
  if (orphans.length) {
    return {
      ok: false,
      detail: `worktree(s) órfã(s): ${orphans.join(', ')} — descarte com opencode.mjs --discard <id> e git worktree prune`,
    }
  }
  const partes = []
  if (active.length) partes.push(`worktree(s) ativa(s): ${active.join(', ')}`)
  if (pending.length) partes.push(`worktree(s) com integração pendente: ${pending.join(', ')}`)
  return { ok: true, detail: partes.join('; ') }
}

/** Compara a branch da spec mais nova com a branch atual. */
export function checkMissionBranch(cwd, currentBranch) {
  const plan = join(cwd, '.rethinking', 'plan')
  if (!existsSync(plan)) return { ok: true, detail: 'sem missão com spec registrada' }
  const stamp = readdirSync(plan)
    .map((f) => /^spec-(\d{12})\.md$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .pop()
  if (!stamp) return { ok: true, detail: 'sem spec com branch registrada' }
  const text = readFileSync(join(plan, `spec-${stamp}.md`), 'utf8')
  const branch = /^- Branch:\s*(\S+)/m.exec(text)?.[1] ?? ''
  if (!branch) return { ok: true, detail: `spec-${stamp}.md sem campo Branch` }
  if (!currentBranch) return { ok: true, detail: `spec é da branch ${branch}; branch atual indeterminada (HEAD solto?)` }
  if (branch === currentBranch) return { ok: true, detail: `spec e branch atual em ${branch}` }
  return {
    ok: false,
    detail: `a missão (spec-${stamp}.md) é da branch ${branch}, mas a atual é ${currentBranch}: confira se está retomando a missão certa`,
  }
}

const EXPECTED_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop']
const ROOT_REF = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"'\s]+)/g

/** Confere `hooks/hooks.json`: eventos esperados, módulo e scripts referenciados existem. */
export function checkHooks(pluginRoot) {
  const hooksDir = join(pluginRoot, 'hooks')
  const file = join(hooksDir, 'hooks.json')
  const read = jsonFile(file)
  if (read.error) return { ok: false, detail: `hooks.json: ${read.error}` }
  const data = read.value ?? {}
  const problems = []
  for (const event of EXPECTED_EVENTS) {
    const entries = data.hooks?.[event]
    if (!Array.isArray(entries) || entries.length === 0) problems.push(`evento ${event} sem hook`)
  }
  for (const mod of Array.isArray(data.modules) ? data.modules : []) {
    const target = resolve(hooksDir, String(mod))
    if (!existsSync(target)) problems.push(`módulo ausente: ${mod}`)
  }
  let refs = 0
  for (const entries of Object.values(data.hooks ?? {})) {
    for (const entry of Array.isArray(entries) ? entries : []) {
      for (const hook of Array.isArray(entry?.hooks) ? entry.hooks : []) {
        const cmd = String(hook?.command ?? '')
        for (const m of cmd.matchAll(ROOT_REF)) {
          refs++
          const target = join(pluginRoot, m[1])
          if (!existsSync(target)) problems.push(`script ausente: ${m[1]}`)
        }
      }
    }
  }
  if (problems.length) return { ok: false, detail: problems.join('; ') }
  return { ok: true, detail: `hooks.json: ${EXPECTED_EVENTS.length} eventos, ${refs} referência(s) ok` }
}

/** Confere plugin.json (versão) e a entrada correspondente no marketplace.json, quando presente. */
export function checkPlugin(pluginRoot) {
  const manifestFile = join(pluginRoot, '.claude-plugin', 'plugin.json')
  const manifest = jsonFile(manifestFile)
  if (manifest.error) return { ok: false, detail: `plugin.json: ${manifest.error}` }
  const { name, version } = manifest.value ?? {}
  if (!name || !version) return { ok: false, detail: 'plugin.json sem name ou version' }
  const marketplaceFile = resolve(pluginRoot, '..', '..', '.claude-plugin', 'marketplace.json')
  if (!existsSync(marketplaceFile)) return { ok: true, detail: `${name} v${version} (marketplace.json fora do checkout; não conferido)` }
  const market = jsonFile(marketplaceFile)
  if (market.error) return { ok: false, detail: `marketplace.json: ${market.error}` }
  const entries = Array.isArray(market.value?.plugins) ? market.value.plugins : []
  const entry = entries.find((p) => p?.name === name)
  if (!entry) return { ok: false, detail: `${name} não tem entrada em marketplace.json` }
  if (entry.version && entry.version !== version) return { ok: false, detail: `plugin.json v${version}, marketplace v${entry.version}` }
  const repoRoot = resolve(pluginRoot, '..', '..')
  const source = resolve(repoRoot, String(entry.source ?? ''))
  if (source !== resolve(pluginRoot)) return { ok: false, detail: `marketplace.json aponta ${name} para ${entry.source}, não para este plugin` }
  return { ok: true, detail: `${name} v${version}; entrada no marketplace confere${entry.version ? '' : ' (versão vem do plugin.json)'}` }
}
