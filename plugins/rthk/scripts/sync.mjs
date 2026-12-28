#!/usr/bin/env node
// Mantém o `.rethinking/mission.json` em dia sem depender de o usuário pedir.
// Roda como hook de comando (SessionStart, UserPromptSubmit, PostToolUse, Stop) e lê o evento do stdin.
//  - SessionStart: mostra a missão em andamento, ou lembra de usar o enxame em tarefa grande.
//  - PostToolUse (Agent): um subagente rthk terminou; a missão fica "pendente de sincronizar".
//  - PostToolUse (Write em mission.json): compara com a versão anterior (tarefas, fase, status),
//    roda o checklist e libera a pendência.
//  - Stop: com a pendência aberta, não deixa o turno acabar sem regravar o mission.json.
// Falha do próprio hook nunca bloqueia o trabalho (sai 0 sem saída).
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { atomicWrite } from './atomic.mjs'
import { run } from './checklist.mjs'
import { gateProblems } from './dispatch.mjs'
import { isValidated, lessonsDigest, readLessons, recordLessons } from './lessons.mjs'
import { rethinkingDir } from './root.mjs'

export const PHASES = ['spec', 'vermelho', 'verde', 'validacao', 'correcao', 'entrega']
const MISSION_PATH = /(^|[\\/])\.rethinking[\\/]mission\.json$/
const STATES = ['pending', 'running', 'done', 'blocked']

const NUDGE =
  'rthk: tarefa grande (mais de 2 arquivos, interface pública, dados ou CI) segue o fluxo do skill rthk:run, com os agentes rthk:architect, developer, tester, reviewer e security, sem esperar o usuário pedir. ' +
  'Tarefa pequena é feita direto. Com missão, mantenha .rethinking/mission.json (Write, arquivo inteiro) a cada fase, tarefa ou status que mudar.'

const REGRA =
  'Toda vez que uma tarefa, a fase ou o status mudar (e quando um subagente terminar), regrave .rethinking/mission.json inteiro com Write: state de cada tarefa, "phase" (' +
  PHASES.join(' | ') +
  ') e "status". O hook confere o resultado e roda o checklist.'

const statePath = (dir) => join(dir, '.sync.json')

function readJson(file) {
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (e) {
    return e.code === 'ENOENT' ? null : { error: e.message }
  }
}

const loadState = (dir) => readJson(statePath(dir))?.value ?? { pending: null, last: null }

const saveState = (dir, state) => atomicWrite(statePath(dir), `${JSON.stringify(state)}\n`)

/** O que importa de um mission.json para comparar com a versão anterior. */
export function snapshot(m) {
  const tasks = {}
  for (const t of Array.isArray(m?.tasks) ? m.tasks : []) tasks[String(t?.id)] = { state: t?.state, title: t?.title }
  return { status: m?.status, phase: m?.phase ?? null, tasks }
}

/** Mudanças entre dois snapshots, em frases curtas. */
export function diff(prev, next) {
  if (!prev) return [`missão registrada: status ${next.status}${next.phase ? `, fase ${next.phase}` : ''}, ${Object.keys(next.tasks).length} tarefas`]
  const out = []
  if (prev.status !== next.status) out.push(`status ${prev.status} → ${next.status}`)
  if (prev.phase !== next.phase) out.push(`fase ${prev.phase ?? '(nenhuma)'} → ${next.phase ?? '(nenhuma)'}`)
  for (const [id, t] of Object.entries(next.tasks)) {
    const before = prev.tasks[id]
    if (!before) out.push(`tarefa ${id} nova (${t.state})`)
    else if (before.state !== t.state) out.push(`tarefa ${id} ${before.state} → ${t.state}`)
  }
  for (const id of Object.keys(prev.tasks)) if (!next.tasks[id]) out.push(`tarefa ${id} removida`)
  return out
}

/** Resumo de uma linha: objetivo, status, fase e tarefas por estado. */
export function summarize(m) {
  const tasks = Array.isArray(m?.tasks) ? m.tasks : []
  const counts = STATES.map((s) => `${tasks.filter((t) => t?.state === s).length} ${s}`).join(', ')
  const open = (Array.isArray(m?.approvals) ? m.approvals : []).filter((a) => !a?.decision)
  return `Missão "${m?.goal}": status ${m?.status}${m?.phase ? `, fase ${m.phase}` : ''}; tarefas: ${counts}${open.length ? `; decisão pendente: ${open[0].action}` : ''}.`
}

const wasSubagent = (input) => input.tool_name === 'Agent' || input.tool_name === 'Task'
// Só o comando que roda o script (node .../scripts/opencode.mjs), não qualquer Bash que cite o caminho (grep, edição).
const OPENCODE_CMD = /(?:^|[;&|(]\s*)node\s+["']?[^\s"']*scripts[\\/]opencode\.mjs/
const subagentType = (input) => String(input.tool_input?.subagent_type ?? '')

/** Hash da spec e do design mais novos, só quando a spec está aprovada. */
function approvedSpec(dir) {
  const plan = join(dir, 'plan')
  if (!existsSync(plan)) return null
  const names = readdirSync(plan).sort()
  const spec = names.filter((f) => /^spec-\d{12}\.md$/.test(f)).pop()
  if (!spec) return null
  const text = readFileSync(join(plan, spec), 'utf8')
  if (!/^- Status:\s*confirmada/m.test(text)) return null
  const design = names.filter((f) => /^design-\d{12}\.md$/.test(f)).pop()
  const sha = createHash('sha256').update(text).update(design ? readFileSync(join(plan, design), 'utf8') : '').digest('hex')
  return { name: spec, sha }
}

/** Avisos sobre o que passou a valer desde o último registro. Nunca despacha nada. */
function warnings(dir, m, state) {
  const out = []
  const spec = approvedSpec(dir)
  if (spec && state.spec?.name === spec.name && state.spec.sha !== spec.sha) out.push('A spec ou o design mudou depois da aprovação: peça a aprovação de novo.')
  if (m.status === 'running') for (const p of gateProblems(dir, m)) out.push(`Atenção: ${p}.`)
  return { out, spec: spec && state.spec?.name === spec.name ? state.spec : spec }
}

function onWrite(dir) {
  const file = join(dir, 'mission.json')
  const read = readJson(file)
  const state = loadState(dir)
  if (!read || read.error) {
    return `mission.json inválido ou ausente depois do Write${read?.error ? ` (${read.error})` : ''}. Regrave o arquivo inteiro como JSON válido.`
  }
  const m = read.value
  const next = snapshot(m)
  const changes = diff(state.last, next)
  const lines = [`rthk: mission.json atualizado. ${summarize(m)}`]
  if (changes.length) lines.push(`Mudou: ${changes.join('; ')}.`)
  else lines.push('Nada mudou desde o último registro (estado das tarefas, fase e status iguais).')
  if (m.phase !== undefined && !PHASES.includes(m.phase)) lines.push(`phase inválida: ${m.phase} (use ${PHASES.join(', ')}).`)
  if (!m.phase) lines.push(`Falta "phase" (${PHASES.join(' | ')}).`)
  if (existsSync(dir)) {
    try {
      const r = run(dir)
      const failing = r.items.filter((i) => !i.na && i.problems.length)
      lines.push(r.nota === null ? 'Checklist: sem itens aplicáveis ainda.' : `Checklist: ${r.nota}/100.`)
      for (const i of failing) lines.push(`- ${i.id}: ${i.problems.slice(0, 3).join(' | ')}`)
    } catch (e) {
      lines.push(`Checklist não rodou: ${e.message}`)
    }
  }
  if (m && ['done', 'partial'].includes(m.status)) {
    try {
      const l = recordLessons(dir, m)
      if (l.added) lines.push(`Lições: ${l.added} nova(s) em .rethinking/licoes.jsonl (total ${l.total}); consulte com checklist.mjs --licoes.`)
    } catch (e) {
      lines.push(`Lições não registradas: ${e.message}`)
    }
  }
  let spec = state.spec ?? null
  try {
    const w = warnings(dir, m, state)
    lines.push(...w.out)
    spec = w.spec
  } catch (e) {
    lines.push(`Avisos não calculados: ${e.message}`)
  }
  saveState(dir, { ...state, pending: null, last: next, spec })
  return lines.join('\n')
}

/**
 * Decide a resposta do hook. `input` é o JSON do evento; `cwd` vem dele.
 * Devolve o objeto a imprimir como JSON, ou null para não dizer nada.
 */
export function handle(input) {
  const dir = rethinkingDir(input.cwd ?? process.cwd())
  const event = input.hook_event_name
  const read = readJson(join(dir, 'mission.json'))
  const mission = read?.value
  const live = mission && ['running', 'blocked'].includes(mission.status)
  const context = (text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })
  const withLessons = (text) => {
    const lessons = readLessons(dir)
    const valid = lessons.filter(isValidated)
    const waiting = lessons.length - valid.length
    const notes = [
      valid.length ? `Lições validadas de missões anteriores (consulta: checklist.mjs --licoes [termo]): ${lessonsDigest(valid)}.` : '',
      waiting ? `${waiting} lição(ões) candidata(s), sem validação: veja com checklist.mjs --licoes; só o usuário decide validar.` : '',
    ].filter(Boolean)
    return [text, ...notes].join(' ')
  }

  if (event === 'SessionStart') {
    if (!live) return context(withLessons(NUDGE))
    const crashed = loadState(dir).clean === false ? ' A sessão anterior terminou sem fechar o estado (queda?): confira o git status e as worktrees em .rethinking/wt antes de retomar.' : ''
    return context(withLessons(`rthk: há missão em andamento.${crashed} ${summarize(mission)} Retome pelo skill rthk:run (passo 0b), sem despachar agente antes de o usuário decidir. ${REGRA}`))
  }

  if (event === 'UserPromptSubmit') {
    const state = loadState(dir)
    if (state.pending) return context(`rthk: o subagente ${state.pending.agent} terminou e o mission.json ainda não foi regravado. Atualize-o antes de seguir. ${REGRA}`)
    return live ? context(`rthk: ${summarize(mission)}`) : null
  }

  if (event === 'PostToolUse') {
    if (live) saveState(dir, { ...loadState(dir), clean: false })
    // Em segundo plano o Agent volta no lançamento: quem avisa o término é o SubagentStop.
    if (wasSubagent(input) && input.tool_response?.status === 'async_launched') return null
    if (wasSubagent(input)) {
      const agent = subagentType(input) || 'subagente'
      // Fora de uma missão, só agentes do rthk contam; dentro de uma, qualquer subagente.
      if (!live && !agent.startsWith('rthk:')) return null
      const state = loadState(dir)
      saveState(dir, { ...state, pending: { agent, at: Date.now() } })
      return context(`rthk: o subagente ${agent} terminou. Agora atualize .rethinking/mission.json (Write, arquivo inteiro): state da tarefa dele, "phase" e "status". ${live ? '' : 'Ainda não há missão ativa: crie o arquivo com goal, status running e as tarefas. '}O turno não fecha antes disso.`)
    }
    if (input.tool_name === 'Bash' && OPENCODE_CMD.test(String(input.tool_input?.command ?? ''))) {
      const cmd = String(input.tool_input?.command ?? '')
      let r = null
      try {
        const out = input.tool_response
        r = JSON.parse(String(typeof out === 'string' ? out : (out?.stdout ?? '')).trim().split('\n').pop())
      } catch {}
      const taskId = /tarefa-([\w.-]+)\.md/.exec(cmd)?.[1] ?? '<id>'
      const status = `node "\${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --status ${taskId}`
      // Em segundo plano o Bash devolve só "iniciado": o opencode ainda roda, então não há resultado nem pendência.
      if (input.tool_input?.run_in_background === true && !/--(apply|discard|status)\b/.test(cmd)) {
        return context(`rthk: o opencode roda em segundo plano (tarefa ${taskId}). Não passe a tarefa ao rthk:developer nem rode o opencode de novo: espere o aviso de término, depois leia o resultado com ${status} (ou .rethinking/plan/tarefa-${taskId}.resultado.json) e siga o passo 3 de references/opencode.md.`)
      }
      if (/--status\b/.test(cmd)) {
        const st = r?.status
        if (st === 'running') return context(`rthk: o opencode ainda está rodando a tarefa ${taskId}. Espere; não passe ao rthk:developer.`)
        if (st === 'none') return context(`rthk: não há resultado do opencode para a tarefa ${taskId}. Ele não rodou: rode opencode.mjs ou passe ao rthk:developer.`)
        if (r?.fallback) return context(`rthk: o opencode não entregou a tarefa ${taskId} (${r.reason ?? st}). Passe agora ao rthk:developer, registre o ruling e atualize o mission.json.`)
      }
      const state = loadState(dir)
      saveState(dir, { ...state, pending: { agent: 'opencode', at: Date.now() } })
      if (/--(apply|discard)\b/.test(cmd)) {
        const done = r?.ok ? 'O patch foi aplicado na árvore principal: rode o tester e confira o git diff.' : `O apply falhou (${r?.reason ?? 'saída ilegível'}): passe a tarefa ao rthk:developer.`
        return context(`rthk: ${done} Depois atualize .rethinking/mission.json (Write, arquivo inteiro): state da tarefa, "phase" e "status".`)
      }
      const sync = 'Depois atualize .rethinking/mission.json (Write, arquivo inteiro): state da tarefa, "phase" e "status".'
      if (!r) return context(`rthk: a saída do opencode não é o JSON esperado (provável corte pelo timeout do Bash). Antes de refazer, rode ${status}: se ele ainda roda, espere; se terminou, use o resultado; só com "fallback: true" ou "perdido" passe a tarefa ao rthk:developer. ${sync}`)
      if (r.fallback) return context(`rthk: o opencode falhou (${r.reason}). Passe esta tarefa agora ao agente rthk:developer (Claude), com o mesmo arquivo de tarefa, e registre o ruling "opencode falhou: ${r.reason}". ${sync}`)
      return context(`rthk: o opencode terminou a tarefa ${r.id} numa worktree (${(r.files ?? []).join(', ') || 'nenhum arquivo'}). Confira se são só os arquivos permitidos; se estiver certo, rode node "\${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --apply ${r.id}, senão --discard ${r.id} e passe a tarefa ao rthk:developer. ${sync}`)
    }
    if (input.tool_name === 'Write' && MISSION_PATH.test(String(input.tool_input?.file_path ?? ''))) {
      return context(onWrite(dir))
    }
    return null
  }

  if (event === 'SubagentStop') {
    const agent = String(input.agent_type ?? '')
    // Só anota: a saída deste evento iria para o subagente, e quem atualiza a missão é o lead.
    if (agent.startsWith('rthk:')) saveState(dir, { ...loadState(dir), pending: { agent, at: Date.now() } })
    return null
  }

  if (event === 'Stop') {
    const state = loadState(dir)
    if (!state.pending && live) saveState(dir, { ...state, clean: true })
    if (state.pending && !input.stop_hook_active) {
      return { decision: 'block', reason: `rthk: o subagente ${state.pending.agent} terminou e o mission.json não foi atualizado. Regrave .rethinking/mission.json inteiro (Write) com o state das tarefas, "phase" e "status", e depois conclua.` }
    }
    return null
  }

  return null
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const out = handle(JSON.parse(raw))
  if (out) process.stdout.write(`${JSON.stringify(out)}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Um hook de lembrete que quebra não pode travar o trabalho: erro vira aviso no stderr e sai 0.
  main().catch((e) => {
    console.error(`rthk sync: ${e.message}`)
  })
}
