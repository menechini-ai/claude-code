#!/usr/bin/env node
// Checklist da missão: confere, sem chamar modelo, o que dá para medir nos
// arquivos de `.rethinking/` (mission.json, plan/spec-*.md, plan/review-*.md).
// Uso: node checklist.mjs [pasta=.rethinking] [--json]
//      node checklist.mjs --requisitos   (confere o ambiente e a higiene antes de começar a missão)
//      node checklist.mjs --custo [pasta]   (despachos previstos, calculados das tarefas da spec)
//      node checklist.mjs --verificacoes [CLAUDE.md]   (comandos da seção "Verificação" do projeto)
//      node checklist.mjs --licoes [termo...] [--json]   (lições das missões anteriores)
// Saída 0 se todo item aplicável passou, 1 se algum falhou, 2 se o uso estiver errado.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { checkEvidence, isProjectMissionDir } from './evidence.mjs'
import { gateProblems } from './dispatch.mjs'
import { proofProblems, parseProofs, specClosedByOther } from './proof.mjs'
import { checkHooks, checkMissionBranch, checkPlugin, checkWorktrees } from './health.mjs'
import { loadPolicy } from './policy.mjs'
import { isValidated, lessonId, readLessons, searchLessons, validateLesson } from './lessons.mjs'
import { rethinkingDir } from './root.mjs'

const MISSION_STATUS = ['running', 'done', 'partial', 'blocked']
const PHASES = ['spec', 'vermelho', 'verde', 'validacao', 'correcao', 'entrega']
const TASK_STATE = ['pending', 'running', 'done', 'blocked']
const DECISIONS = ['approved', 'rejected', 'adjusted']
const VERDICTS = ['PASS', 'FAIL-IMPL', 'FAIL-DESIGN', 'FAIL-SPEC']
const ATTENDED = ['sim', 'não', 'não verificado']
// Adjetivo não é prova: critério com estas palavras e sem número, comando ou texto exato é vago.
const VAGUE = /\b(melhor(es|ia|a|ar)?|adequad[oa]s?|robust[oa]s?|limp[oa]s?|bom|boa|boas|bons|rápid[oa]s?|intuitiv[oa]s?|elegante|amigável|flexível|escalável|claro|clara|simples|fácil|decente)\b/i
const MEASURABLE = /`[^`]+`|\d|"[^"]+"/
const MAX_CA_WORDS = 30
// Evidência concreta: arquivo:linha, comando entre crases, id de teste ou nome de arquivo.
const CONCRETE = /[\w./-]+:\d+|`[^`]+`|\bT\d+\b|[\w-]+\.(?:test\.)?(?:mjs|ts|tsx|js|md|json|ya?ml|sh)\b/

/** Texto de uma seção `## Título` até o próximo `##`. Vazio se não existir. */
function section(text, title) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().toLowerCase().startsWith(title.toLowerCase()))
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith('## '))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

/** Lê os `CA` e os `T` de uma spec no formato de `references/spec.md`. */
export function parseSpec(text) {
  const cas = []
  for (const line of section(text, 'Critérios de aceitação').split('\n')) {
    const m = /^- (CA\d+)\b(.*)$/.exec(line.trim())
    if (m) cas.push({ id: m[1], text: m[2], hasCommand: /`[^`]+`/.test(m[2]) })
  }
  const tests = []
  for (const line of section(text, 'Testes planejados').split('\n')) {
    const m = /^- (T\d+)\s*\(([^)]*)\)/.exec(line.trim())
    if (m) tests.push({ id: m[1], covers: m[2].split(/[,\s]+/).filter(Boolean) })
  }
  const status = /^- Status:\s*(.+)$/m.exec(text)?.[1].trim() ?? ''
  const tasks = []
  for (const line of section(text, 'Tarefas').split('\n')) {
    const m = /^- \[.\]\s*(\d+)\./.exec(line.trim())
    if (!m) continue
    const dep = /depende de:\s*([^—]*)/.exec(line)?.[1] ?? ''
    tasks.push({
      id: m[1],
      depends: dep.match(/\d+/g) ?? [],
      delivery: /entrega:\s*(\S.*)$/.exec(line)?.[1].trim() ?? '',
    })
  }
  return { cas, tests, status, tasks }
}

/** Lê o veredito e a tabela de critérios de uma revisão no formato de `references/review.md`. */
export function parseReview(text) {
  const verdict = /^- Veredito:\s*(\S+)/m.exec(text)?.[1] ?? null
  const rows = []
  for (const line of section(text, 'Critérios de aceitação').split('\n')) {
    if (!line.trim().startsWith('|')) continue
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
    if (/^CA\d+$/.test(cells[0])) rows.push({ id: cells[0], attended: cells[1] ?? '', evidence: cells[2] ?? '' })
  }
  const level = []
  for (const line of section(text, 'Nível').split('\n')) {
    const m = /^- (N[1-5])\s*:\s*(sim|não)\b\s*(?:[—-]\s*(.*))?$/.exec(line.trim())
    if (m) level.push({ id: m[1], answer: m[2], evidence: (m[3] ?? '').trim() })
  }
  return { verdict, rows, level }
}

/** Resultado de um item: `total` verificações, `problems` as que falharam. */
const result = (total, problems) => ({ total, problems })

export function checkSpec(spec, perfil = null) {
  const problems = []
  let total = 1
  if (perfil?.tipo === 'fix') {
    total++
    if (!spec.tests.length) problems.push('tipo fix exige ao menos um teste T que reproduz o defeito antes da correção')
  }
  if (!spec.cas.length) problems.push('a spec não tem nenhum critério CA')
  const ids = new Set(spec.cas.map((c) => c.id))
  for (const ca of spec.cas) {
    total++
    const covered = spec.tests.some((t) => t.covers.includes(ca.id))
    if (!covered && !ca.hasCommand) problems.push(`${ca.id} não tem teste T nem comando entre crases`)
    total++
    const body = ca.text.replace(/^\s*\([^)]*\):?/, '').trim()
    const words = body.split(/\s+/).filter(Boolean).length
    if (words > MAX_CA_WORDS) problems.push(`${ca.id} tem ${words} palavras (máximo ${MAX_CA_WORDS}): divida em critérios menores`)
    total++
    const vague = VAGUE.exec(body)
    if (vague && !MEASURABLE.test(body)) problems.push(`${ca.id} é vago ("${vague[0]}"): diga um número, um comando entre crases ou um texto exato entre aspas`)
  }
  for (const t of spec.tests) {
    total++
    const missing = t.covers.filter((c) => !ids.has(c))
    if (!t.covers.length) problems.push(`${t.id} não aponta para nenhum CA`)
    else if (missing.length) problems.push(`${t.id} aponta para CA inexistente: ${missing.join(', ')}`)
  }
  return result(total, problems)
}

export function checkMission(m, perfil = null) {
  const problems = []
  let total = 0
  const rule = (ok, msg) => {
    total++
    if (!ok) problems.push(msg)
  }
  const filled = (v) => typeof v === 'string' && v.trim() !== ''
  rule(filled(m.goal) && m.goal.length <= 160 && !m.goal.includes('\n'), 'goal deve ser uma frase de até 160 caracteres')
  if (m.notas !== undefined) {
    rule(Array.isArray(m.notas) && m.notas.every((n) => Number.isFinite(n) && n >= 0 && n <= 100), 'notas deve ser uma lista de números de 0 a 100')
    rule(!Array.isArray(m.notas) || m.notas.length <= 3, 'notas com mais de 3 entradas: passou do limite de 2 voltas de correção')
  }
  if (m.phase !== undefined) rule(PHASES.includes(m.phase), `phase inválida: ${m.phase}`)
  rule(MISSION_STATUS.includes(m.status), `status inválido: ${m.status}`)
  rule(Array.isArray(m.tasks), 'tasks não é uma lista')
  const tasks = Array.isArray(m.tasks) ? m.tasks : []
  const ids = new Set(tasks.map((t) => t?.id))
  rule(ids.size === tasks.length, 'ids de tarefa repetidos')
  for (const t of tasks) {
    rule(filled(t?.id) && filled(t?.title) && filled(t?.agent), `tarefa ${t?.id ?? '?'} sem id, title ou agent`)
    rule(TASK_STATE.includes(t?.state), `tarefa ${t?.id}: state inválido (${t?.state})`)
    const deps = Array.isArray(t?.depends) ? t.depends : []
    rule(deps.every((d) => ids.has(d) && d !== t.id), `tarefa ${t?.id}: depends aponta para tarefa inexistente ou para si mesma`)
  }
  for (const a of Array.isArray(m.approvals) ? m.approvals : []) {
    rule(filled(a?.id) && filled(a?.action), `aprovação ${a?.id ?? '?'} sem id ou action`)
    rule(a?.decision === undefined || DECISIONS.includes(a.decision), `aprovação ${a?.id}: decision inválida (${a?.decision})`)
  }
  if (riskRank(perfil?.risco) >= riskRank('alto')) rule(tasks.some((t) => t?.agent === 'security'), 'risco alto exige uma tarefa do agente security')
  if (m.verificacoes !== undefined) {
    const list = Array.isArray(m.verificacoes) ? m.verificacoes : []
    rule(Array.isArray(m.verificacoes), 'verificacoes deve ser uma lista')
    for (const [i, v] of list.entries()) rule(filled(v?.comando) && ['ok', 'falhou'].includes(v?.resultado), `verificacoes[${i}] precisa de comando e resultado (ok ou falhou)`)
  }
  if (m.status === 'done' && perfil && !SEM_CODIGO.includes(perfil.tipo)) {
    const list = Array.isArray(m.verificacoes) ? m.verificacoes : []
    rule(list.length > 0, 'status done sem verificacoes: rode os comandos da seção Verificação do projeto e registre o resultado')
    rule(list.every((v) => v?.resultado === 'ok'), 'status done com verificação que falhou')
  }
  if (m.status === 'blocked' || m.status === 'partial') {
    const list = Array.isArray(m.pendencias) ? m.pendencias : []
    rule(list.length > 0, `status ${m.status} sem pendencias: diga o que falta`)
    for (const [i, p] of list.entries()) rule(filled(p?.acao) && filled(p?.comando), `pendencias[${i}] sem acao ou comando pronto`)
  }
  if (m.status === 'done') {
    rule(tasks.every((t) => t?.state === 'done'), 'status done, mas há tarefa que não está done')
    rule(filled(m.result), 'status done sem result')
  }
  return result(total, problems)
}

export function checkReview(spec, review) {
  const problems = []
  let total = 1
  if (!VERDICTS.includes(review.verdict)) problems.push(`veredito inválido: ${review.verdict}`)
  const byId = new Map(review.rows.map((r) => [r.id, r]))
  for (const ca of spec.cas) {
    total++
    const row = byId.get(ca.id)
    if (!row) problems.push(`${ca.id} não está na tabela da revisão`)
    else if (!ATTENDED.includes(row.attended)) problems.push(`${ca.id}: "atendido" inválido (${row.attended})`)
    else if (row.attended === 'sim' && (row.evidence === '' || row.evidence === '-')) problems.push(`${ca.id} marcado sim sem evidência`)
    else if (row.attended === 'sim' && !CONCRETE.test(row.evidence)) problems.push(`${ca.id}: evidência vaga ("${row.evidence}"): use arquivo:linha, comando entre crases, id de teste ou nome de arquivo`)
  }
  if (review.verdict === 'PASS') {
    total++
    const notYes = spec.cas.filter((ca) => byId.get(ca.id)?.attended !== 'sim')
    if (notYes.length) problems.push(`PASS com CA que não está sim: ${notYes.map((c) => c.id).join(', ')}`)
    total++
    if (!spec.status.startsWith('confirmada')) problems.push(`PASS com spec que não está confirmada pelo usuário (Status: ${spec.status || 'ausente'})`)
    total++
    const answered = new Map(review.level.map((l) => [l.id, l]))
    const gaps = ['N1', 'N2', 'N3', 'N4', 'N5'].filter((id) => answered.get(id)?.answer !== 'sim' || !answered.get(id).evidence)
    if (gaps.length) problems.push(`PASS sem teste do nível completo (cada N1 a N5 precisa de sim com evidência): ${gaps.join(', ')}`)
  }
  return result(total, problems)
}

export function checkSeams(spec) {
  const needed = new Set(spec.tasks.flatMap((t) => t.depends))
  const problems = []
  let total = 0
  for (const t of spec.tasks.filter((t) => needed.has(t.id))) {
    total++
    if (!t.delivery) problems.push(`tarefa ${t.id} alimenta outra, mas não diz "entrega:" (arquivo ou interface que passa adiante)`)
  }
  return result(total, problems)
}

const FICHA_SECTIONS = ['Objetivo', 'Para quem usa', 'O que conta como pronto', 'Restrições', 'Fora de escopo', 'Referências', 'Perfil da missão']
const TIPOS = ['feature', 'fix', 'docs', 'refactor', 'prompt']
export const RISCOS = ['baixo', 'medio', 'alto', 'critico']
/** Posição do nível na escala; valor desconhecido conta como baixo. */
export const riskRank = (risco) => Math.max(0, RISCOS.indexOf(risco))
// Missão cujo resultado não é código executável: não exige verificações de comando.
const SEM_CODIGO = ['docs', 'prompt']

/** Lê `- Tipo:` e `- Risco:` da seção "Perfil da missão" da ficha. Valor ausente vira ''. */
export function parsePerfil(text) {
  const body = section(text, 'Perfil da missão')
  const pick = (name) => new RegExp(`^- ${name}:\\s*(\\S+)`, 'mi').exec(body)?.[1].toLowerCase() ?? ''
  // "médio" e "crítico" valem com ou sem acento.
  return { tipo: pick('Tipo'), risco: pick('Risco').normalize('NFD').replace(/\p{M}/gu, '') }
}

export function checkFicha(text) {
  const problems = []
  for (const title of FICHA_SECTIONS) {
    if (!section(text, title).trim()) problems.push(`ficha sem a seção "${title}" ou com ela vazia`)
  }
  const perfil = parsePerfil(text)
  if (!TIPOS.includes(perfil.tipo)) problems.push(`Perfil da missão: Tipo deve ser ${TIPOS.join(', ')} (veio "${perfil.tipo}")`)
  if (!RISCOS.includes(perfil.risco)) problems.push(`Perfil da missão: Risco deve ser um de ${RISCOS.join(', ')} (veio "${perfil.risco}")`)
  return result(FICHA_SECTIONS.length + 2, problems)
}

export function checkRequests(m) {
  const list = Array.isArray(m.requests) ? m.requests : []
  const problems = []
  if (!list.length) problems.push('requests vazio: liste cada pedido do usuário e onde foi atendido')
  list.forEach((r, i) => {
    const ok = typeof r?.pedido === 'string' && r.pedido.trim() && typeof r?.onde === 'string' && r.onde.trim()
    if (!ok) problems.push(`requests[${i}] sem pedido ou onde`)
  })
  return result(Math.max(list.length, 1), problems)
}

/** Carimbos (AAAAMMDDHHmm) dos arquivos `<prefixo>-<carimbo>.md` da pasta, do mais novo ao mais velho. */
function stamps(dir, prefix) {
  if (!existsSync(dir)) return []
  const re = new RegExp(`^${prefix}-(\\d{12})\\.md$`)
  return readdirSync(dir)
    .map((f) => re.exec(f)?.[1])
    .filter(Boolean)
    .sort()
    .reverse()
}

const readJson = (file) => {
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (e) {
    return { error: e.message }
  }
}

/** Itens do checklist. `points` somam 100; item sem material para conferir fica fora da nota. */
export function run(dir, { evidence = true } = {}) {
  const items = []
  const add = (id, points, na, res) => items.push({ id, points, ...(na ? { na } : { total: res.total, problems: res.problems }) })

  const plan = join(dir, 'plan')
  const specStamp = stamps(plan, 'spec')[0]
  const specText = specStamp ? readFileSync(join(plan, `spec-${specStamp}.md`), 'utf8') : null
  const spec = specText ? parseSpec(specText) : null
  const fichaStamp = stamps(plan, 'ficha')[0]
  const fichaText = fichaStamp && readFileSync(join(plan, `ficha-${fichaStamp}.md`), 'utf8')
  const perfil = fichaText ? parsePerfil(fichaText) : null
  const missionFile = join(dir, 'mission.json')
  const mission = existsSync(missionFile) ? readJson(missionFile) : null
  const m = mission?.value
  const hasProject = isProjectMissionDir(dir) && existsSync(join(dir, 'projects', 'current.json'))
  let specResult = spec ? checkSpec(spec, perfil) : null
  if (spec && hasProject && !specClosedByOther(dir, m, specText)) {
    const provados = new Set(parseProofs(specText).map((p) => p.id))
    const semProva = spec.cas.filter((ca) => !provados.has(ca.id)).map((ca) => `${ca.id} sem linha em ## Provas`)
    if (semProva.length) {
      specResult.total += semProva.length
      specResult.problems.push(...semProva)
    }
  }
  add('spec-ligacoes', 20, spec ? null : 'sem spec em plan/', specResult)

  add('ficha-completa', 10, fichaStamp ? null : 'sem ficha em plan/ (tarefa pequena não leva)', fichaStamp ? checkFicha(fichaText) : null)

  const seams = spec ? checkSeams(spec) : null
  add('costuras', 10, seams?.total ? null : 'nenhuma tarefa alimenta outra', seams?.total ? seams : null)

  let missionItem
  if (!mission) missionItem = { id: 'missao-valida', points: 15, na: 'sem mission.json' }
  else if (mission.error) missionItem = { id: 'missao-valida', points: 15, total: 1, problems: [`mission.json não é JSON válido: ${mission.error}`] }
  else missionItem = { id: 'missao-valida', points: 15, ...checkMission(m, perfil) }
  items.push(missionItem)

  const reviewFile = specStamp && join(plan, `review-${specStamp}.md`)
  const hasReview = reviewFile && existsSync(reviewFile)
  add('revisao-evidencia', 25, spec && hasReview ? null : 'sem revisão com o carimbo da spec', spec && hasReview ? checkReview(spec, parseReview(readFileSync(reviewFile, 'utf8'))) : null)

  // Os sinais do diff valem mais que o risco que a própria missão declarou.
  if (m?.status === 'done' && isProjectMissionDir(dir)) {
    const problems = [...gateProblems(dir, m), ...(hasProject ? proofProblems(dir, m) : [])]
    missionItem.total += 1 + problems.length
    missionItem.problems.push(...problems)
  }

  const finished = m && ['done', 'partial'].includes(m.status)
  add('pedidos-mapeados', 20, finished ? null : 'missão ainda não terminou', finished ? checkRequests(m) : null)

  // O atestado entra em `missao-valida` (o digest é calculado sobre os itens sem ele).
  if (evidence) {
    const coreItems = items.map((i) => ({ ...i, ...(i.problems ? { problems: [...i.problems] } : {}) }))
    const ev = checkEvidence(dir, m, coreItems)
    if (!ev.na && missionItem.total !== undefined) {
      missionItem.total += ev.total
      missionItem.problems.push(...ev.problems)
    }
  }

  const applicable = items.filter((i) => !i.na)
  const earned = applicable.reduce((s, i) => s + i.points * ((i.total - i.problems.length) / i.total), 0)
  const max = applicable.reduce((s, i) => s + i.points, 0)
  // Corrija pelo que mais pesa: pontos perdidos por item, do maior para o menor.
  const ordem = applicable
    .filter((i) => i.problems.length)
    .map((i) => ({ id: i.id, perdidos: Math.round(i.points * Math.min(1, i.problems.length / i.total) * 10) / 10 }))
    .sort((a, b) => b.perdidos - a.perdidos)
  return { items, nota: max ? Math.round((earned / max) * 100) : null, aplicaveis: applicable.length, ok: applicable.every((i) => !i.problems.length), ordem }
}

/**
 * Custo previsto de uma missão, calculado das tarefas da spec (não digitado):
 * Sonnet = architect + developer (2 por tarefa de código: testes vermelhos e depois o código) + reviewer
 * (+ qa com risco medio ou mais, + security com alto ou mais);
 * Haiku = 1 tester por tarefa de código (fase vermelha) + 1 tester de validação.
 * Missão `docs` ou `prompt` não tem fase vermelha. O teto soma a folga das 2 voltas de correção, cada uma com
 * developer, tester, reviewer e os portões que o risco chama.
 */
export function estimateCost(spec, perfil = null, tetoMax = Infinity) {
  const tasks = spec.tasks.length
  const red = ['docs', 'prompt'].includes(perfil?.tipo) ? 0 : tasks
  const rank = riskRank(perfil?.risco)
  const gates = (rank >= riskRank('medio') ? 1 : 0) + (rank >= riskRank('alto') ? 1 : 0)
  const sonnet = 1 + tasks + red + 1 + gates
  const haiku = red + 1
  const total = sonnet + haiku
  const teto = Math.min(total + CORRECTION_ROUNDS * (3 + gates), tetoMax)
  // O aviso olha o tamanho da missão, como antes: a fase vermelha do developer não a torna maior.
  const aviso = total - red > 8 ? ' Passa de 8 despachos sem contar os testes vermelhos: recomende dividir a missão.' : ''
  return { total, sonnet, haiku, teto, linha: `Despachos previstos: ${total} (${sonnet} Sonnet, ${haiku} Haiku); teto: ${teto}; em paralelo: até 2; voltas de correção: até ${CORRECTION_ROUNDS}.${aviso}` }
}

const CORRECTION_ROUNDS = 2

/** O teto que o mod cobra: fica fora do mission.json para não depender de o lead copiar o número. */
export function saveBudget(dir, cost) {
  let goal
  try {
    goal = JSON.parse(readFileSync(join(dir, 'mission.json'), 'utf8')).goal
  } catch {
    return false
  }
  if (typeof goal !== 'string') return false
  writeFileSync(join(dir, 'budget.json'), JSON.stringify({ goal, despachos: cost.total, teto: cost.teto }))
  return true
}

/** Comandos entre crases da seção "Verificação" de um CLAUDE.md ou README. */
export function listVerifications(text) {
  const cmds = []
  for (const line of section(text, 'Verificação').split('\n')) {
    const m = /^- `([^`]+)`/.exec(line.trim())
    if (m) cmds.push(m[1])
  }
  return cmds
}

const TESTED_NODE = 22
const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultExec = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return { status: r.error ? 127 : r.status, stdout: (r.stdout ?? '').trim() }
}

/**
 * Requisitos de ambiente e higiene. `required`: se falhar, a missão não deve começar.
 * Os demais são avisos: a missão segue, mas com a limitação dita em `detail`.
 */
export function checkRequirements({ nodeVersion = process.versions.node, exec = defaultExec, cwd = process.cwd(), pluginRoot = PLUGIN_ROOT } = {}) {
  const items = []
  const add = (id, required, ok, detail) => items.push({ id, required, ok, detail })
  const major = Number(nodeVersion.split('.')[0])
  add('node', false, major >= TESTED_NODE, major >= TESTED_NODE ? `Node ${nodeVersion}` : `Node ${nodeVersion}: o checklist e o guarda só foram testados no Node ${TESTED_NODE} ou superior`)
  const git = exec('git', ['--version'])
  add('git', true, git.status === 0, git.status === 0 ? git.stdout : 'git não encontrado no PATH')
  const inside = git.status === 0 && exec('git', ['rev-parse', '--is-inside-work-tree']).stdout === 'true'
  add('repositorio', true, inside, inside ? 'dentro de um repositório Git' : 'esta pasta não é um repositório Git')
  const branch = inside ? exec('git', ['branch', '--show-current']).stdout : ''
  const protectedBranch = ['main', 'develop'].includes(branch)
  add('branch', true, inside && !protectedBranch, protectedBranch ? `branch ${branch} é protegida: crie uma feature/* saída de develop` : `branch ${branch || '(HEAD solto)'}`)
  const ignored = inside && exec('git', ['check-ignore', '-q', '.rethinking/']).status === 0
  add('rethinking-ignorado', false, ignored, ignored ? '.rethinking/ está no .gitignore' : '.rethinking/ não está no .gitignore: o estado da missão pode ser commitado por engano')
  const leaks = exec('gitleaks', ['version'])
  add('gitleaks', false, leaks.status === 0, leaks.status === 0 ? `gitleaks ${leaks.stdout}` : 'gitleaks ausente: o agente security marca "não verificado: segredos"')
  const gh = exec('gh', ['--version'])
  add('gh', false, gh.status === 0, gh.status === 0 ? gh.stdout.split('\n')[0] : 'gh ausente: a missão funciona, mas o PR terá de ser aberto à mão')
  const worktrees = checkWorktrees(cwd)
  add('worktrees', false, worktrees.ok, worktrees.detail)
  const missionBranch = checkMissionBranch(cwd, branch)
  add('mission-branch', false, missionBranch.ok, missionBranch.detail)
  const hooks = checkHooks(pluginRoot)
  add('hooks', false, hooks.ok, hooks.detail)
  const plugin = checkPlugin(pluginRoot)
  add('plugin', false, plugin.ok, plugin.detail)
  return { items, ok: items.every((i) => i.ok || !i.required) }
}

function formatRequirements(r) {
  const lines = r.items.map((i) => `[${i.ok ? 'ok' : i.required ? 'falhou' : 'aviso'}] ${i.id}${i.required ? '' : ' (opcional)'}: ${i.detail}`)
  lines.push(r.ok ? 'Requisitos obrigatórios atendidos.' : 'Requisito obrigatório faltando: não comece a missão.')
  return lines.join('\n')
}

function format(r) {
  const out = r.items.map((i) => {
    if (i.na) return `[--] ${i.id} (${i.points}): não se aplica (${i.na})`
    if (!i.problems.length) return `[ok] ${i.id} (${i.points}): ${i.total} verificações passaram`
    return [`[falhou] ${i.id} (${i.points}): ${i.problems.length} de ${i.total}`, ...i.problems.map((p) => `    - ${p}`)].join('\n')
  })
  out.push(r.nota === null ? 'Nota do checklist: sem itens aplicáveis ainda' : `Nota do checklist: ${r.nota}/100 (${r.aplicaveis} de ${r.items.length} itens aplicáveis)`)
  if (r.ordem.length) out.push(`Corrija primeiro: ${r.ordem.map((o) => `${o.id} (-${o.perdidos})`).join(', ')}`)
  return out.join('\n')
}

function main(argv) {
  const json = argv.includes('--json')
  if (argv.includes('--validar')) {
    const id = argv[argv.indexOf('--validar') + 1] ?? ''
    const at = argv.indexOf('--evidencia')
    const evidencia = at === -1 ? '' : (argv[at + 1] ?? '')
    if (!/^[0-9a-f]{8}$/.test(id) || !CONCRETE.test(evidencia)) {
      process.stderr.write('uso: node checklist.mjs --validar <id> --evidencia "<arquivo:linha, `comando`, teste T ou nome de arquivo>"\n')
      return 2
    }
    const hit = validateLesson(rethinkingDir(), id, evidencia)
    process.stdout.write(hit ? `validada: ${hit.texto}\n` : `nenhuma lição com id ${id}\n`)
    return hit ? 0 : 1
  }
  if (argv.includes('--licoes')) {
    const query = argv.filter((a) => a !== '--licoes' && a !== '--json').join(' ')
    const all = readLessons(rethinkingDir())
    const hits = searchLessons(all, query)
    if (json) process.stdout.write(`${JSON.stringify(hits, null, 2)}\n`)
    else if (!all.length) process.stdout.write('nenhuma lição registrada ainda em .rethinking/licoes.jsonl\n')
    else if (!hits.length) process.stdout.write(`nenhuma lição encontrada para "${query}"\n`)
    else {
      const lines = hits.map((l) => `[${l.tipo ?? 'licao'}] ${l.texto}${l.missao ? ` (missão: ${l.missao})` : ''} · ${isValidated(l) ? `validada: ${l.evidencia}` : 'candidata'} ${lessonId(l)}`)
      process.stdout.write(`${lines.join('\n')}\n`)
    }
    return hits.length ? 0 : 1
  }
  if (argv.includes('--verificacoes')) {
    const file = argv.find((a) => !a.startsWith('-')) ?? 'CLAUDE.md'
    if (!existsSync(file)) {
      process.stderr.write(`arquivo não encontrado: ${file}\n`)
      return 2
    }
    const cmds = listVerifications(readFileSync(file, 'utf8'))
    process.stdout.write(`${json ? JSON.stringify(cmds, null, 2) : cmds.length ? cmds.join('\n') : 'nenhum comando na seção Verificação'}\n`)
    return cmds.length ? 0 : 1
  }
  if (argv.includes('--custo')) {
    const dir = argv.find((a) => !a.startsWith('-')) ?? rethinkingDir()
    const specStamp = stamps(join(dir, 'plan'), 'spec')[0]
    if (!specStamp) {
      process.stderr.write(`sem spec em ${join(dir, 'plan')}: o custo vem das tarefas da spec\n`)
      return 2
    }
    const fichaStamp = stamps(join(dir, 'plan'), 'ficha')[0]
    const perfil = fichaStamp ? parsePerfil(readFileSync(join(dir, 'plan', `ficha-${fichaStamp}.md`), 'utf8')) : null
    const mission = readJson(join(dir, 'mission.json')).value
    let tetoMax = Infinity
    if (typeof mission?.delegationId === 'string' && mission.delegationId) {
      const policy = loadPolicy(dir)
      for (const aviso of policy.avisos) process.stderr.write(`rthk: ${aviso}\n`)
      if (policy.dispatchesDeclarado) tetoMax = policy.dispatches
    }
    const cost = estimateCost(parseSpec(readFileSync(join(dir, 'plan', `spec-${specStamp}.md`), 'utf8')), perfil, tetoMax)
    process.stdout.write(`${json ? JSON.stringify(cost, null, 2) : cost.linha}\n`)
    try {
      if (!saveBudget(dir, cost)) process.stderr.write('teto não salvo: sem mission.json com objetivo. O mod não vai cobrar o orçamento.\n')
    } catch (error) {
      // A linha já saiu; a falha em gravar é dita e o comando falha, porque o teto não vai valer.
      process.stderr.write(`teto NÃO salvo (${error.code ?? error.message}): o mod não vai cobrar o orçamento. Grave em ${join(dir, 'budget.json')} antes de despachar.\n`)
      return 1
    }
    return 0
  }
  if (argv.includes('--requisitos')) {
    const r = checkRequirements()
    process.stdout.write(`${json ? JSON.stringify(r, null, 2) : formatRequirements(r)}\n`)
    return r.ok ? 0 : 1
  }
  const args = argv.filter((a) => a !== '--json')
  if (args.some((a) => a.startsWith('-')) || args.length > 1) {
    process.stderr.write('uso: node checklist.mjs [pasta=.rethinking] [--json]\n')
    return 2
  }
  const dir = args[0] ?? rethinkingDir()
  if (!existsSync(dir)) {
    process.stderr.write(`pasta não encontrada: ${dir}\n`)
    return 2
  }
  const r = run(dir)
  process.stdout.write(`${json ? JSON.stringify(r, null, 2) : format(r)}\n`)
  return r.ok ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
