#!/usr/bin/env node
// Propõe quem despachar, sem modelo: cruza os arquivos da missão com os sinais e as lentes do `registry.json`.
// É consultivo: o lead decide, mas tirar um portão que um sinal exigiu pede aprovação do usuário.
// Uso: node dispatch.mjs [pasta=.rethinking] [--arquivos a,b] [--diff] [--json]
//   sem --arquivos nem --diff, os arquivos vêm das tarefas da spec mais nova.
// Saída 0 com o plano, 1 sem arquivos para analisar, 2 se o uso estiver errado.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { validApprovals } from './approval.mjs'
import { atomicWrite } from './atomic.mjs'
import { parsePerfil, parseSpec, RISCOS, riskRank } from './checklist.mjs'
import { rethinkingDir } from './root.mjs'

export const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SMALL = 2

/** `**` atravessa pastas, `*` fica dentro de um nome. */
export function globToRegex(glob) {
  const body = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((p) => (p === '**/' ? '(?:.*/)?' : p === '**' ? '.*' : p === '*' ? '[^/]*' : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return new RegExp(`^${body}$`, 'i')
}

const matches = (globs, file) => (globs ?? []).some((g) => globToRegex(g).test(file))
const union = (a, b) => [...new Set([...(a ?? []), ...(b ?? [])])]

/** O registro do plugin mais os sinais do projeto, que só acrescentam: nada do plugin é removido. */
export function loadRegistry(dir, root = PLUGIN_ROOT) {
  const registry = JSON.parse(readFileSync(join(root, 'registry.json'), 'utf8'))
  const local = join(dir, 'registry.local.json')
  if (!existsSync(local)) return registry
  for (const [name, s] of Object.entries(JSON.parse(readFileSync(local, 'utf8')).signals ?? {})) {
    const base = registry.signals[name]
    registry.signals[name] = { paths: union(base?.paths, s.paths), diff: union(base?.diff, s.diff), requires: union(base?.requires, s.requires) }
  }
  return registry
}

/**
 * O plano. `tasks` são `{ id, files }`; `added` é o texto novo do diff (vazio antes do código);
 * `perfil` vem da ficha. O risco alto da ficha e os sinais valem juntos: basta um deles.
 */
export function plan({ registry, tasks, added = '', perfil = null }) {
  const files = union(tasks.flatMap((t) => t.files), [])
  const signals = []
  for (const [name, s] of Object.entries(registry.signals)) {
    const file = files.find((f) => matches(s.paths, f))
    const pattern = (s.diff ?? []).find((p) => new RegExp(p, 'i').test(added))
    if (file || pattern) signals.push({ name, why: file ?? `diff: ${pattern}`, requires: s.requires, risk: s.risk })
  }
  if (riskRank(perfil?.risco) > 0) signals.push({ name: 'risco', why: `ficha com risco ${perfil.risco}`, requires: [], risk: perfil.risco })

  // O nível é o maior entre a ficha e os sinais; ele também exige portões.
  const level = Math.max(0, ...signals.map((s) => riskRank(s.risk)))
  for (const s of signals) {
    const rank = riskRank(s.risk)
    s.requires = union(s.requires, [...(rank >= riskRank('medio') ? ['qa'] : []), ...(rank >= riskRank('alto') ? ['security'] : []), ...(rank >= riskRank('critico') ? ['approval'] : [])])
  }
  const requires = new Set(signals.flatMap((s) => s.requires))
  const why = (gate) => signals.filter((s) => s.requires.includes(gate)).map((s) => `${s.name} (${s.why})`).join(', ')
  const lensesOf = (list) => Object.entries(registry.lenses).filter(([, l]) => list.some((f) => matches(l.paths, f))).map(([n]) => n).slice(0, 2)

  const full = files.length > SMALL || requires.has('design') || requires.has('docs') || signals.some((s) => s.name === 'ci')
  const selected = []
  const skipped = []
  const pick = (agent, reason, extra = {}) => selected.push({ agent, why: reason, ...extra })
  const skip = (agent, reason) => skipped.push({ agent, why: reason })

  if (full) {
    pick('architect', requires.has('design') ? why('design') : `${files.length} arquivos`)
    for (const t of tasks) pick('developer', t.files.join(', ') || 'sem arquivos listados', { task: t.id, lenses: lensesOf(t.files) })
    pick('tester', 'vermelho e validação')
    pick('reviewer', 'fluxo completo')
  } else {
    for (const a of ['architect', 'developer', 'tester', 'reviewer']) skip(a, `tarefa pequena (até ${SMALL} arquivos): o lead faz direto`)
  }
  if (requires.has('security')) pick('security', why('security'))
  else skip('security', 'nenhum sinal de autenticação, execução de comando ou CI, e risco abaixo de alto')
  if (requires.has('qa')) pick('qa', why('qa'))
  else skip('qa', 'risco baixo')
  if (requires.has('docs')) pick('docs', why('docs'))
  else skip('docs', 'sem sinal de interface pública')

  const overlaps = []
  for (const [i, a] of tasks.entries()) for (const b of tasks.slice(i + 1)) {
    const shared = a.files.filter((f) => b.files.includes(f))
    if (shared.length) overlaps.push({ tasks: [a.id, b.id], files: shared })
  }

  const gates = union(full ? ['spec', 'test', 'review', 'delivery'] : ['test'], [...requires])
  return { size: full ? 'full' : 'direct', risk: RISCOS[level], selected, skipped, gates, signals: signals.map(({ name, why, requires }) => ({ name, why, requires })), overlaps }
}

/** Tarefas da spec com os arquivos do trecho `arquivos: ...` de cada linha. */
export function specTasks(text) {
  const { tasks } = parseSpec(text)
  return tasks.map((t) => {
    const line = new RegExp(`^- \\[.\\]\\s*${t.id}\\..*$`, 'm').exec(text)?.[0] ?? ''
    const list = /arquivos:\s*([^—]*)/.exec(line)?.[1] ?? ''
    return { id: t.id, depends: t.depends, files: list.split(',').map((f) => f.trim().replace(/`/g, '')).filter(Boolean) }
  })
}

const git = (cwd, args) => {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 })
  } catch {
    return ''
  }
}
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean)
// Texto e teste citam os padrões sem executá-los: ficam fora dos sinais por conteúdo.
const NOT_CODE = /(\.md|\.test\.[\w]+|(^|\/)registry(\.local)?\.json)$/i

/** Arquivos e linhas novas desde a base (`develop`, ou HEAD), incluindo o que ainda não foi commitado. */
const BASES = ['develop', 'origin/develop', 'main', 'origin/main', 'master', 'origin/master', 'origin/HEAD']
const NO_BASE = 'sem branch base: crie ou busque develop/main (ou origin/HEAD) para comparar o diff'

export function changes(cwd) {
  // Sem base, o que já foi commitado some do diff e os portões passam em silêncio.
  // Com HEAD (ao menos um commit) e nenhuma base conhecida, avisa.
  const head = git(cwd, ['rev-parse', '--verify', 'HEAD']).trim()
  const resolved = BASES.reduce((found, ref) => found || git(cwd, ['merge-base', 'HEAD', ref]).trim(), '')
  const error = head && !resolved ? NO_BASE : undefined
  const base = resolved || 'HEAD'
  const untracked = lines(git(cwd, ['ls-files', '--others', '--exclude-standard'])).filter((f) => !f.startsWith('.rethinking/'))
  const files = union(lines(git(cwd, ['diff', '--name-only', base])), untracked)
  let added = ''
  let skip = false
  for (const line of git(cwd, ['diff', '-U0', base]).split('\n')) {
    if (line.startsWith('+++ ')) skip = NOT_CODE.test(line.slice(4))
    else if (!skip && line.startsWith('+')) added += `${line.slice(1)}\n`
  }
  for (const f of untracked.filter((f) => !NOT_CODE.test(f))) {
    try {
      added += readFileSync(join(cwd, f), 'utf8').slice(0, 200_000)
    } catch {}
  }
  return { files, added, error }
}

const newest = (dir, prefix) => {
  if (!existsSync(dir)) return null
  const name = readdirSync(dir).filter((f) => new RegExp(`^${prefix}-\\d{12}\\.md$`).test(f)).sort().pop()
  return name ? readFileSync(join(dir, name), 'utf8') : null
}

export function run(dir, { files = null, diff = false } = {}) {
  const planDir = join(dir, 'plan')
  const spec = newest(planDir, 'spec')
  const ficha = newest(planDir, 'ficha')
  let tasks = files ? [{ id: '1', depends: [], files }] : spec ? specTasks(spec) : []
  let added = ''
  if (diff) {
    const c = changes(dirname(resolve(dir)))
    if (c.error) return { error: c.error }
    added = c.added
    const known = new Set(tasks.flatMap((t) => t.files))
    const extra = c.files.filter((f) => !known.has(f))
    if (extra.length) tasks = [...tasks, { id: 'diff', depends: [], files: extra }]
  }
  if (!tasks.some((t) => t.files.length)) return null
  return plan({ registry: loadRegistry(dir), tasks, added, perfil: ficha ? parsePerfil(ficha) : null })
}

const WAIVER = 'dispensa-'

/**
 * Portões que os sinais do diff exigem e a missão ainda não cumpriu. A única dispensa é uma aprovação
 * do usuário com id `dispensa-<portão>` no mission.json.
 */
/** O último veredito do `qa` nesta missão, gravado pelo mod. */
function qaRefused(dir, mission, now = Date.now()) {
  const approvals = validApprovals(mission, now)
  if (approvals.some((a) => a?.decision === 'approved' && a.id === `${WAIVER}qa`)) return []
  try {
    const { id } = JSON.parse(readFileSync(join(dir, 'missions', 'current.json'), 'utf8'))
    const q = JSON.parse(readFileSync(join(dir, 'missions', String(id), 'qa.json'), 'utf8'))
    if (q.goal !== mission?.goal || q.verdict !== 'INSUFICIENTE') return []
  } catch {
    return []
  }
  return [`o qa julgou os testes INSUFICIENTES: corrija e despache o qa de novo, ou aprovação do usuário com id "${WAIVER}qa"`]
}

export function gateProblems(dir, mission, now = Date.now()) {
  const approvals = validApprovals(mission, now)
  const verdict = qaRefused(dir, mission, now)
  const root = dirname(resolve(dir))
  const { files, added, error } = changes(root)
  if (error) verdict.push(error)
  if (!files.length) return verdict
  const ficha = newest(join(dir, 'plan'), 'ficha')
  const p = plan({ registry: loadRegistry(dir), tasks: [{ id: 'diff', files }], added, perfil: ficha ? parsePerfil(ficha) : null })
  const waived = new Set(approvals.filter((a) => a?.decision === 'approved' && String(a.id).startsWith(WAIVER)).map((a) => a.id.slice(WAIVER.length)))
  const met = {
    security: (Array.isArray(mission?.tasks) ? mission.tasks : []).some((t) => t?.agent === 'security'),
    design: newest(join(dir, 'plan'), 'design') !== null,
    docs: files.some((f) => /\.md$/i.test(f)),
    qa: (Array.isArray(mission?.tasks) ? mission.tasks : []).some((t) => t?.agent === 'qa'),
    approval: approvals.some((a) => a?.id === 'critico' && a?.decision === 'approved'),
  }
  const because = (gate) => p.signals.filter((s) => s.requires.includes(gate)).map((s) => s.why).join(', ')
  const how = { security: 'falta a tarefa do agente security', design: 'falta o design em plan/', docs: 'nenhum .md mudou', qa: 'falta a tarefa do agente qa', approval: 'risco crítico pede aprovação do usuário com id "critico"' }
  return verdict.concat(Object.keys(met)
    // A aprovação do risco crítico não tem dispensa.
    .filter((gate) => p.gates.includes(gate) && !met[gate] && (gate === 'approval' || !waived.has(gate)))
    .map((gate) => `portão ${gate} exigido (${because(gate)}): ${how[gate]}${gate === 'approval' ? '' : `, ou aprovação do usuário com id "${WAIVER}${gate}"`}`))
}

function readCurrent(dir) {
  try {
    const { id } = JSON.parse(readFileSync(join(dir, 'missions', 'current.json'), 'utf8'))
    return /^\d{14}$/.test(id) && existsSync(join(dir, 'missions', id)) ? id : null
  } catch {
    return null
  }
}

function format(p) {
  const row = (s) => `- ${s.agent}${s.task ? ` (tarefa ${s.task})` : ''}${s.lenses?.length ? ` [${s.lenses.join(', ')}]` : ''}: ${s.why}`
  return [
    `Tamanho: ${p.size === 'full' ? 'fluxo completo' : 'direto'} · risco ${p.risk}`,
    'Despachar:',
    ...(p.selected.length ? p.selected.map(row) : ['- ninguém']),
    'Fica de fora:',
    ...p.skipped.map(row),
    `Portões: ${p.gates.join(', ')}`,
    ...p.overlaps.map((o) => `Mesmo arquivo, rode em ordem: tarefas ${o.tasks.join(' e ')} (${o.files.join(', ')})`),
  ].join('\n')
}

function main(argv) {
  const usage = () => {
    process.stderr.write('uso: node dispatch.mjs [pasta=.rethinking] [--arquivos a,b] [--diff] [--json]\n')
    return 2
  }
  let dir = null
  let files = null
  let diff = false
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') json = true
    else if (a === '--diff') diff = true
    else if (a === '--arquivos' && argv[i + 1]) files = argv[++i].split(',').map((f) => f.trim()).filter(Boolean)
    else if (a.startsWith('-') || dir) return usage()
    else dir = a
  }
  dir ??= rethinkingDir()
  const p = run(dir, { files, diff })
  if (p?.error) {
    process.stderr.write(`${p.error}\n`)
    return 1
  }
  if (!p) {
    process.stderr.write('nada para analisar: passe --arquivos, --diff ou tenha uma spec com "arquivos:" nas tarefas\n')
    return 1
  }
  if (existsSync(dir)) {
    const text = `${JSON.stringify(p, null, 2)}\n`
    atomicWrite(join(dir, 'dispatch.json'), text)
    // A cópia na pasta da missão é o registro de por que cada agente entrou ou ficou de fora.
    const id = readCurrent(dir)
    if (id) atomicWrite(join(dir, 'missions', id, 'dispatch.json'), text)
  }
  process.stdout.write(`${json ? JSON.stringify(p, null, 2) : format(p)}\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
