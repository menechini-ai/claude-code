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
import { withLock } from './lock.mjs'
import { projectDigest } from './project.mjs'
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

/** Lê, transforma com `fn` e regrava o estado sob a mesma trava. Devolve o estado gravado. */
function updateState(dir, fn) {
  const file = statePath(dir)
  return withLock(file, () => {
    const state = fn(loadState(dir))
    atomicWrite(file, `${JSON.stringify(state)}\n`)
    return state
  })
}

/** O bloco do projeto a anexar no início da sessão; vazio sem projeto. */
function projectContext(dir) {
  try {
    const digest = projectDigest(dir)
    return digest && `\nrthk: há um projeto. Antes de despachar agente para retomar trabalho do projeto, confirme com o usuário o que retomar; pedidos novos seguem normais.\n${digest}`
  } catch {
    // O motivo fica fora do contexto: a mensagem de erro pode repetir o conteúdo do arquivo.
    return '\nrthk: projeto ilegível; rode node "${CLAUDE_PLUGIN_ROOT}/scripts/project.mjs" mostrar para ver o motivo.'
  }
}

/** Só a pendência marcada depois de `inicio` sobrevive: a anterior o Write já cobriu. */
export const keptPending = (pending, inicio) => (pending?.at > inicio ? pending : null)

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
const OPENCODE_CMD = /(?:^|[\n;&|(])\s*node\s+["']?[^\s"']*scripts[\\/]opencode\.mjs/
// Corpo de heredoc é texto, não comando: sai antes de procurar invocações.
const HEREDOC = /(?<!<)<<-?[ \t]*(["']?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\t*\2(?=\n|$)/g

/** Cada chamada de opencode.mjs no comando: modo e id da tarefa. */
function invocations(command) {
  const code = command.replace(/\\\n/g, ' ').replace(HEREDOC, '$3')
  const parts = code.split(new RegExp(`(?=${OPENCODE_CMD.source})`)).filter((p) => OPENCODE_CMD.test(p))
  return parts.map((p) => {
    // Os argumentos vão até o próximo separador de comando.
    const args = p.replace(OPENCODE_CMD, '').split(/[;&|\n)]/)[0]
    const flag = /--(apply|discard|status)\b(?:\s+["']?([\w.-]+))?/.exec(args)
    // Com uma chamada só, o arquivo da tarefa pode estar numa variável definida antes.
    const file = /tarefa-([\w.-]+)\.md/.exec(parts.length === 1 ? code : args)
    return { mode: flag?.[1] ?? 'run', id: flag?.[2] ?? file?.[1] ?? '<id>' }
  })
}

/** As linhas do stdout que são objetos JSON; o resto é ruído. */
function jsonLines(response) {
  const text = String(typeof response === 'string' ? response : (response?.stdout ?? ''))
  return text.split('\n').flatMap((line) => {
    try {
      const value = JSON.parse(line.trim())
      return value && typeof value === 'object' ? [value] : []
    } catch {
      return []
    }
  })
}

/** Frase sobre o resultado `r` de uma invocação; `pending` diz se o lead precisa atualizar a missão. */
function reportOpencode({ mode, id }, r, background) {
  const status = `node "\${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --status ${id}`
  const descartar = `Rode node "\${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --discard ${id} antes de passar a tarefa ao rthk:developer; o patch fica guardado em .rethinking/plan/arquivo/.`
  const aviso = r?.aviso ? ` Aviso: ${r.aviso}.` : ''
  // Em segundo plano o Bash devolve só "iniciado": o opencode ainda roda, então não há resultado nem pendência.
  if (mode === 'run' && background) {
    return { text: `o opencode roda em segundo plano (tarefa ${id}). Não passe a tarefa ao rthk:developer nem rode o opencode de novo: espere o aviso de término, depois leia o resultado com ${status} (ou .rethinking/plan/tarefa-${id}.resultado.json) e siga o passo 3 de references/opencode.md.` }
  }
  if (mode === 'status') {
    const st = r?.status
    if (st === 'running') return { text: `o opencode ainda está rodando a tarefa ${id}. Espere; não passe ao rthk:developer.` }
    if (st === 'none') return { text: `não há resultado do opencode para a tarefa ${id}. Ele não rodou: rode opencode.mjs ou passe ao rthk:developer.` }
    if (r?.fallback) return { text: `o opencode não entregou a tarefa ${id} (${r.reason ?? st}). ${descartar} Registre o ruling e atualize o mission.json.` }
  }
  if (!r && mode !== 'run' && mode !== 'status') {
    return { pending: true, text: `não há resultado legível do --${mode} da tarefa ${id}: confira o git diff e rode ${status}.` }
  }
  if (mode === 'apply') {
    return { pending: true, text: r.ok ? `tarefa ${id}: O patch foi aplicado na árvore principal: rode o tester e confira o git diff.${aviso}` : `tarefa ${id}: O apply falhou (${r.reason ?? 'saída ilegível'}): ${descartar}${aviso}` }
  }
  if (mode === 'discard') {
    return { pending: true, text: r.ok ? `tarefa ${id}: worktree e patch descartados.${aviso}` : `tarefa ${id}: O --discard falhou (${r.reason ?? 'saída ilegível'}).${aviso}` }
  }
  if (!r) return { pending: true, text: `a saída do opencode não é o JSON esperado (provável corte pelo timeout do Bash). Antes de refazer, rode ${status}: se ele ainda roda, espere; se terminou, use o resultado; só com "fallback: true" ou "perdido" passe a tarefa ao rthk:developer.` }
  if (r.fallback) {
    const antes = /já existe/i.test(String(r.reason ?? '')) ? ` ${descartar}` : ''
    return { pending: true, text: `o opencode falhou (${r.reason}).${antes} Passe esta tarefa agora ao agente rthk:developer (Claude), com o mesmo arquivo de tarefa, e registre o ruling "opencode falhou: ${r.reason}".` }
  }
  return { pending: true, text: `o opencode terminou a tarefa ${r.id} numa worktree (${(r.files ?? []).join(', ') || 'nenhum arquivo'}). Confira se são só os arquivos permitidos; se estiver certo, rode node "\${CLAUDE_PLUGIN_ROOT}/scripts/opencode.mjs" --apply ${r.id}, senão --discard ${r.id} e passe a tarefa ao rthk:developer.${aviso}` }
}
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

/** Chaves `id|at` das aprovações aprovadas que citam spec ou design (palavra inteira, ou id começando por `spec`). */
const SPEC_APPROVAL = /\b(?:spec|design)\b/i
const specApprovalKeys = (m) =>
  (Array.isArray(m?.approvals) ? m.approvals : [])
    .filter((a) => a?.decision === 'approved' && (SPEC_APPROVAL.test(String(a?.action ?? '')) || /^spec/i.test(String(a?.id ?? ''))))
    .map((a) => `${a.id}|${a.at ?? ''}`)

/** Avisos sobre o que passou a valer desde o último registro. Nunca despacha nada. */
function warnings(dir, m, state) {
  const out = []
  const spec = approvedSpec(dir)
  let saved = null
  if (spec) {
    const keys = specApprovalKeys(m)
    const prev = state.spec
    if (prev && prev.name === spec.name) {
      // Estado antigo sem chaves só rebasa quando aparece uma aprovação nova.
      const prevKeys = Array.isArray(prev.approvals) ? prev.approvals : keys
      if (keys.some((k) => !prevKeys.includes(k))) saved = { name: spec.name, sha: spec.sha, approvals: keys }
      else {
        saved = { ...prev, approvals: prevKeys }
        if (prev.sha !== spec.sha) out.push('A spec ou o design mudou depois da aprovação: peça a aprovação de novo.')
      }
    } else saved = { name: spec.name, sha: spec.sha, approvals: keys }
  }
  if (m.status === 'running') for (const p of gateProblems(dir, m)) out.push(`Atenção: ${p}.`)
  return { out, spec: saved }
}

function onWrite(dir) {
  const inicio = Date.now()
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
  updateState(dir, (s) => ({ ...s, pending: keptPending(s.pending, inicio), last: next, spec }))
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
    const start = (text) => context(`${withLessons(text)}${projectContext(dir)}`)
    if (!live) return start(NUDGE)
    const running = (Array.isArray(mission.tasks) ? mission.tasks : []).filter((t) => t?.state === 'running')
    const retomada = running.length
      ? `devolva a tarefa ${running.map((t) => t.id).join(', ')} a "pending" e mantenha a worktree`
      : 'confira o git status e as worktrees em .rethinking/wt'
    const crashed = loadState(dir).clean === false ? ` A sessão anterior terminou sem fechar o estado (queda?): ${retomada} antes de retomar.` : ''
    return start(`rthk: há missão em andamento.${crashed} ${summarize(mission)} Retome pelo skill rthk:run (passo 0b), sem despachar agente antes de o usuário decidir. ${REGRA}`)
  }

  if (event === 'UserPromptSubmit') {
    const state = loadState(dir)
    if (state.pending) return context(`rthk: o subagente ${state.pending.agent} terminou e o mission.json ainda não foi regravado. Atualize-o antes de seguir. ${REGRA}`)
    return live ? context(`rthk: ${summarize(mission)}`) : null
  }

  if (event === 'PostToolUse') {
    if (live) updateState(dir, (s) => ({ ...s, clean: false }))
    // Em segundo plano o Agent volta no lançamento: quem avisa o término é o SubagentStop.
    if (wasSubagent(input) && input.tool_response?.status === 'async_launched') return null
    if (wasSubagent(input)) {
      const agent = subagentType(input) || 'subagente'
      // Fora de uma missão, só agentes do rthk contam; dentro de uma, qualquer subagente.
      if (!live && !agent.startsWith('rthk:')) return null
      updateState(dir, (s) => ({ ...s, pending: { agent, at: Date.now() } }))
      return context(`rthk: o subagente ${agent} terminou. Agora atualize .rethinking/mission.json (Write, arquivo inteiro): state da tarefa dele, "phase" e "status". ${live ? '' : 'Ainda não há missão ativa: crie o arquivo com goal, status running e as tarefas. '}O turno não fecha antes disso.`)
    }
    const calls = input.tool_name === 'Bash' ? invocations(String(input.tool_input?.command ?? '')) : []
    if (calls.length) {
      const results = jsonLines(input.tool_response)
      const background = input.tool_input?.run_in_background === true
      const reports = calls.map((call, i) => {
        // Uma invocação e um JSON casam direto; senão, pelo id e pela ordem. Faltando JSON de um id, não dá para saber de quem é.
        if (calls.length === 1 && results.length === 1) return reportOpencode(call, results[0], background)
        const same = results.filter((j) => String(j.id) === call.id)
        const twins = calls.filter((c) => c.id === call.id)
        return reportOpencode(call, same.length < twins.length ? undefined : same[calls.slice(0, i).filter((c) => c.id === call.id).length], background)
      })
      const text = `rthk: ${reports.map((r) => r.text).join(' ')}`
      if (!reports.some((r) => r.pending)) return context(text)
      updateState(dir, (s) => ({ ...s, pending: { agent: 'opencode', at: Date.now() } }))
      return context(`${text} Depois atualize .rethinking/mission.json (Write, arquivo inteiro): state da tarefa, "phase" e "status".`)
    }
    if (input.tool_name === 'Write' && MISSION_PATH.test(String(input.tool_input?.file_path ?? ''))) {
      return context(onWrite(dir))
    }
    return null
  }

  if (event === 'SubagentStop') {
    const agent = String(input.agent_type ?? '')
    // Só anota: a saída deste evento iria para o subagente, e quem atualiza a missão é o lead.
    if (agent.startsWith('rthk:')) updateState(dir, (s) => ({ ...s, pending: { agent, at: Date.now() } }))
    return null
  }

  if (event === 'Stop') {
    let state = loadState(dir)
    if (!state.pending && live) state = updateState(dir, (s) => (s.pending ? s : { ...s, clean: true }))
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
