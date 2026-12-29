import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agent, Beat, Lead, Limit, Mission, Msg, Panel, Tokens, View } from '../types'
import { APPROVALS_FILE, approvalDenial, approvedItems, validApprovals } from './approval'
import type { ApprovalRecord } from './approval'
import { auditVerdict, mergeDenial, mergeExecution, mergeNumber } from './audit'
import { evaluate, limitLine } from './limits'
import { rethinkingSvg } from './card'
import { demoData } from './demo'
import { docsDenial } from './docs-guard'
import { evidenceDenial, normalize } from './evidence-guard'
import { BUDGET_FILE, budgetDenial, dependencyDenial, isOpen, parseBudget, parseFlow, spawnCount, taskIdOf } from './flow'
import { isGoverned, spawnDenial } from './governance'
import { advance, appendEvents, CURRENT_FILE, MISSIONS_DIR, parseCurrent, startOf } from './history'
import type { Event } from './history'
import {
  doneRecordDenial,
  doneTaskIds,
  fenceDenial,
  isWriteTool,
  isolationDenial,
  isWorktreeCwd,
  isWriter,
  parseTaskRecord,
  planFileDenial,
  taskRecordPath,
  worktreePath,
  writerDenial,
} from './isolation'
import { baseOf, collapse, commandHead, projectDenial, segments } from './project-guard'
import { readOnlyDenial } from './readonly'
import { REPORTING, resultBlock, safeCommand } from './result'
import { doneDenial, qaVerdict } from './verdict'
import { BLUE, GOLD, GOLD_HI, GREEN, RED } from './theme'
import { renderView } from './views'
import {
  addBeat,
  addMsg,
  fileOf,
  ago,
  elapsed,
  finish,
  isFailed,
  isLive,
  labelOf,
  opencodeAgent,
  MAIN,
  MISSION_FILE,
  nameOf,
  parseMission,
  pendingApprovals,
  progress,
  reconcile,
  resolve,
  shortModel,
  statusWord,
  summary,
  tokenLine,
  toolEnd,
  toolStart,
  tree,
  upsert,
  waitingOn,
} from './model'
import type { OpencodeRun } from './model'

const PANE = 'rethinking'
const TITLE = 'Rethinking'
const POLL_MS = 2000


const agentsAtom = atom({ plugin: 'rthk', key: 'agents' } as const, [] as Agent[])
const leadAtom = atom({ plugin: 'rthk', key: 'lead' } as const, { busy: false, tools: 0, lastAt: 0, startedAt: 0 } as Lead)
const msgsAtom = atom({ plugin: 'rthk', key: 'msgs' } as const, [] as Msg[])
const beatsAtom = atom({ plugin: 'rthk', key: 'beats' } as const, [] as Beat[])
const missionAtom = atom({ plugin: 'rthk', key: 'mission' } as const, null as Mission | null)
const selectedAtom = atom({ plugin: 'rthk', key: 'selected' } as const, null as string | null)
const tickAtom = atom({ plugin: 'rthk', key: 'tick' } as const, 0)
const limitsAtom = atom({ plugin: 'rthk', key: 'limits' } as const, [] as Limit[])
const tokensAtom = atom({ plugin: 'rthk', key: 'tokens' } as const, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } as Tokens)
const announcedAtom = atom({ plugin: 'rthk', key: 'announced' } as const, {} as Record<string, { band: number; resetsAt: string }>)
const auditsAtom = atom({ plugin: 'rthk', key: 'audits' } as const, {} as Record<string, string>)
const viewAtom = atom({ plugin: 'rthk', key: 'view' } as const, 'live' as View)
type PanelState = { carregando: boolean; erro: string | null; dados: Panel | null }
const panelAtom = atom({ plugin: 'rthk', key: 'panel' } as const, { carregando: false, erro: null, dados: null } as PanelState)

let lastStatus: string | undefined
let wasLive = 0
/** rthk spawns admitted and not yet seen in the engine's list: they hold a slot until they show up there. */
type Slot = { id?: string; writer: boolean; hasRecord: boolean }
const reserved = new Set<Slot>()
/** Admitted spawns not yet written to the history, so the budget sees them too. */
let unrecorded = 0
/** Agent type by id, so a failing tool hook can still enforce rules. */
const agentTypes = new Map<string, string>()
type LeadCwd = { root?: string; cwd?: string }
const leadCwds = new Map<string, LeadCwd>()
const proofSnapshots = new Map<string, { antes: string; worktree: boolean }>()
const PROOF_AGENTS = new Set(['rthk:reviewer', 'rthk:security'])
/** Checking the rules and taking the slot is one step: two spawns never count at the same time. */
let admitting: Promise<unknown> = Promise.resolve()

const oneAtATime = <T,>(work: () => Promise<T>): Promise<T> => {
  const run = admitting.then(work)
  admitting = run.catch(() => undefined)
  return run
}
/** History writes are read-then-write, so they take turns. */
let writing: Promise<unknown> = Promise.resolve()

const inTurn = (work: () => Promise<void>): Promise<void> => {
  const run = writing.then(work).catch(() => undefined)
  writing = run
  return run
}

/** A project path as the engine must read it: from the session root, which a shell `cd` does not move. */
const inProject = async ($: EngineInterface, path: string): Promise<string> => {
  const root = await $.session.root().catch(() => '')
  return root ? `${root}/${path}` : path
}

const appendTo = async ($: EngineInterface, id: string, events: Event[]) => {
  const file = `${MISSIONS_DIR}/${id}/events.jsonl`
  const before = await $.fs.read(await inProject($, file)).catch(() => '')
  await $.fs.write(await inProject($, file), appendEvents(typeof before === 'string' ? before : '', events, await $.clock.now()))
}

/** One fact about the current mission. Without a mission on disk, nothing is written. */
const record = ($: EngineInterface, event: Event) =>
  inTurn(async () => {
    const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
    if (current && (current.status === 'running' || current.status === 'blocked')) await appendTo($, current.id, [event])
  })

const readTaskRecord = async ($: EngineInterface, id: string) =>
  parseTaskRecord(await $.fs.read(await inProject($, taskRecordPath(id))).catch(() => null))

/** A mission.json mark done on a task that still has a pending worktree record is refused. */
const worktreeDoneDenial = async ($: EngineInterface, content: unknown): Promise<string | undefined> => {
  const ids = doneTaskIds(content)
  if (ids.length === 0) return undefined
  const records = new Map<string, unknown>()
  for (const id of ids) records.set(id, await $.fs.read(await inProject($, taskRecordPath(id))).catch(() => null))
  return doneRecordDenial(content, records)
}

/**
 * Every rule an rthk spawn is held to, read from disk at the moment of the spawn. Refused: the reason.
 * Admitted: the slot it took, and the worktree cwd when the task has a record of this mission.
 * No mission on disk means no order and no budget to hold it to.
 */
const admit = ($: EngineInterface, e: { subagentType: string; description: string; model?: string; parentModel: string }) =>
  oneAtATime(async (): Promise<{ refused: string } | { slot: Slot; cwd?: string }> => {
    const text = await $.fs.read(await inProject($, MISSION_PATH)).catch(() => null)
    const mission = parseFlow(text)
    if (typeof text === 'string' && text.trim() && !mission) return { refused: 'rthk: mission.json inválido, então não dá para conferir dependência nem orçamento. Reescreva o arquivo inteiro com Write.' }
    const waiting = dependencyDenial(e.subagentType, e.description, mission)
    if (waiting) return { refused: waiting }
    // Bring the history up to date first: without it there is nowhere to count, or record, this dispatch.
    const m = typeof text === 'string' ? parseMission(text) : null
    if (m) await keep($, text as string, m)
    const at = await $.clock.now()
    const approvals = isOpen(mission) ? validApprovals(m, at) : []
    const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
    const events = current && current.goal === mission?.goal ? await $.fs.read(await inProject($, `${MISSIONS_DIR}/${current.id}/events.jsonl`)).catch(() => '') : ''
    const spent = budgetDenial(e.subagentType, spawnCount(events) + unrecorded, parseBudget(await $.fs.read(await inProject($, BUDGET_FILE)).catch(() => null)), mission ? { ...mission, approvals } : mission)
    if (spent) return { refused: spent }
    const limits = await read($, limitsAtom)
    const listed = await $.agent.list().catch(() => [])
    for (const slot of reserved) if (slot.id && listed.some(a => a.id === slot.id)) reserved.delete(slot)
    const live = listed.filter(a => isGoverned(a.type) && isLive(a.status)).length + reserved.size
    const refused = spawnDenial({ type: e.subagentType, model: e.model, parentModel: e.parentModel, live, limits, approvals, nowMs: at })
    if (refused) return { refused }
    const id = taskIdOf(e.description)
    const goal = typeof mission?.goal === 'string' ? mission.goal : undefined
    const record = id !== undefined && goal !== undefined ? await readTaskRecord($, id) : null
    const matched = record && record.id === id && record.goal === goal ? record : null
    const writer = isWriter(e.subagentType)
    const hasRecord = matched !== null
    if (writer) {
      const liveWriters = [
        ...(listed as { type?: string; status?: string; cwd?: string }[])
          .filter(a => isLive(String(a.status)) && isWriter(a.type))
          .map(a => ({ hasRecord: isWorktreeCwd(a.cwd) })),
        ...[...reserved].filter(s => s.writer).map(s => ({ hasRecord: s.hasRecord })),
      ]
      const blocked = writerDenial(e.subagentType, hasRecord, liveWriters)
      if (blocked) return { refused: blocked }
    }
    let cwd: string | undefined
    if (matched && id !== undefined) {
      const root = await $.session.root().catch(() => '')
      if (root) cwd = worktreePath(root, id)
    }
    const slot: Slot = { writer, hasRecord }
    reserved.add(slot)
    unrecorded++
    return { slot, ...(cwd ? { cwd } : {}) }
  })

/** Saves the agent's structured result for `scripts/result-check.mjs`; a missing block is saved as null. */
const report = ($: EngineInterface, id: string, agent: string, answer: string) =>
  inTurn(async () => {
    const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
    if (!current || !/^[\w-]+$/.test(id)) return
    await $.fs.write(await inProject($, `${MISSIONS_DIR}/${current.id}/resultados/${id}.json`), JSON.stringify({ id, agent, result: resultBlock(answer) }, null, 2))
    const verdict = agent === 'rthk:qa' ? qaVerdict(answer) : undefined
    if (verdict) await $.fs.write(await inProject($, `${MISSIONS_DIR}/${current.id}/qa.json`), JSON.stringify({ goal: current.goal, verdict }))
  })

/** Copies mission.json into the mission's own folder and records what changed. */
const keep = ($: EngineInterface, text: string, m: Mission) =>
  inTurn(async () => {
    const prev = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
    const { current, events } = advance(prev, m, await $.clock.now())
    if (!events.length) return
    await $.fs.write(await inProject($, `${MISSIONS_DIR}/${current.id}/mission.json`), text)
    await appendTo($, current.id, events)
    await $.fs.write(await inProject($, CURRENT_FILE), JSON.stringify(current))
  })

const beat = async ($: EngineInterface, who: string, kind: Beat['kind'], text: string) => {
  const at = await $.clock.now()
  await update($, beatsAtom, list => addBeat(list, { at, who, kind, text }))
}

/** "◇ rethinking 3 live · 5 done" while anything has run this session. */
const pushStatus = async ($: EngineInterface) => {
  const agents = await read($, agentsAtom)
  const now = await $.clock.now()
  const s = summary(agents, now)
  const text = agents.length
    ? `◇ rethinking ${s.live ? `${s.live} live · ` : ''}${s.done} done${s.failed ? ` · ${s.failed} failed` : ''}`
    : undefined
  if (s.live === 0 && wasLive > 0 && agents.length > 1) {
    $.ui.toast(`Rethinking stood down: ${agents.length} agents, ${s.tools} tool calls, ${s.first !== undefined && s.last !== undefined ? elapsed(s.last - s.first) : ''} wall. /rthk`, {
      timeoutMs: 7000,
    })
  }
  wasLive = s.live
  if (text === lastStatus) return
  lastStatus = text
  $.ui.status(text)
}

const MISSION_PATH = '.rethinking/mission.json'
const CWD_TOKENS = new Set(['cd', 'pushd', 'popd', 'chdir'])

const normalizeCwd = (from: string | undefined, path: string): string | undefined => {
  if (!path || path.startsWith('-') || path.startsWith('~') || /[$`*?[\]{}]/.test(path)) return undefined
  const raw = path.replace(/\\/g, '/')
  if (/^[A-Za-z]:\//.test(raw)) return undefined
  const start = raw.startsWith('/') ? '' : from
  if (start === undefined) return undefined
  const out: string[] = []
  for (const part of `${start}/${raw}`.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return `/${out.join('/')}`
}

const cwdState = async ($: EngineInterface): Promise<LeadCwd> => {
  let key = ''
  try {
    const id = await $.session.id()
    if (typeof id === 'string' && id) key = id
  } catch {}
  if (!key) key = await $.session.root().catch(() => '')
  if (!key) return {}
  let state = leadCwds.get(key)
  if (!state) {
    state = {}
    leadCwds.set(key, state)
  }
  return state
}

const syncLeadRoot = async ($: EngineInterface, state: LeadCwd): Promise<void> => {
  const root = await $.session.root().catch(() => '')
  const norm = root ? normalizeCwd(undefined, root) : undefined
  if (!norm) {
    state.root = undefined
    state.cwd = undefined
  } else if (state.root !== norm) {
    state.root = norm
    state.cwd = norm
  }
}

const cwdEffect = (command: string, from: string | undefined): { changed: boolean; next?: string } => {
  let cwd = from
  let changed = false
  let unknown = false
  for (const tokens of segments(collapse(command))) {
    const { head } = commandHead(tokens)
    if (head === 'eval' || head === 'source' || head === '.' || /[$`]/.test(head)) {
      changed = true
      unknown = true
      cwd = undefined
      continue
    }
    const at = tokens.findIndex(t => CWD_TOKENS.has(baseOf(t).toLowerCase()))
    if (at === -1) continue
    changed = true
    const simple = tokens.length === 2 && at === 0 && baseOf(tokens[0]!).toLowerCase() === 'cd'
    if (!simple) {
      unknown = true
      cwd = undefined
      continue
    }
    const arg = tokens[1]!
    const absolute = arg.startsWith('/') || arg.startsWith('\\')
    const next = normalizeCwd(absolute ? undefined : cwd, arg)
    if (next === undefined) {
      unknown = true
      cwd = undefined
    } else {
      cwd = next
      unknown = false
    }
  }
  return { changed, ...(unknown || cwd === undefined ? {} : { next: cwd }) }
}

const ranInBackground = (ran: unknown): boolean => {
  const res = ran && typeof ran === 'object' ? (ran as { result?: unknown }).result : undefined
  const candidates = [res, ran].filter(v => v && typeof v === 'object') as Record<string, unknown>[]
  for (const o of candidates) {
    if (typeof o.backgroundTaskId === 'string' && o.backgroundTaskId) return true
    if (typeof o.backgroundCwdHint === 'string' && o.backgroundCwdHint) return true
    if (o.timedOutAfterMs != null) return true
    if (Object.entries(o).some(([k, v]) => k.startsWith('backgrounded') && v === true)) return true
  }
  return false
}

/** Runs `proof.mjs` for the mod; any failure is ignored so the rule fails closed on its own. */
const runProof = async ($: EngineInterface, args: string[], stdin: string): Promise<{ exitCode: number; stdout?: string } | undefined> => {
  try {
    const root = await $.session.root().catch(() => '')
    if (!root) return undefined
    return await $.process.run(['node', `${$.plugin.root}/scripts/proof.mjs`, ...args], { stdin, cwd: root })
  } catch {
    return undefined
  }
}

/** Runs `panel.mjs` for the Mission Control views; one read at a time, shared by concurrent presses. */
let panelReading: Promise<void> | null = null
const loadPanel = async ($: EngineInterface): Promise<void> => {
  if (panelReading) return panelReading
  const run = (async () => {
    await update($, panelAtom, p => ({ ...p, carregando: true, erro: null }))
    let next: PanelState
    try {
      const root = await $.session.root().catch(() => '')
      if (!root) throw new Error('sem raiz de sessão')
      const ran = await $.process.run(['node', `${$.plugin.root}/scripts/panel.mjs`], { cwd: root })
      if (!ran || ran.exitCode !== 0) {
        const detail = typeof ran?.stderr === 'string' && ran.stderr.trim() ? ran.stderr.trim() : `saída ${ran?.exitCode ?? '?'}`
        next = { carregando: false, erro: detail, dados: null }
      } else if (ran.isStdoutTruncated) {
        next = { carregando: false, erro: 'saída truncada', dados: null }
      } else {
        const text = typeof ran.stdout === 'string' ? ran.stdout : ''
        next = { carregando: false, erro: null, dados: JSON.parse(text) as Panel }
      }
    } catch (err) {
      next = { carregando: false, erro: err instanceof Error ? err.message : String(err), dados: null }
    }
    await update($, panelAtom, () => next)
    await update($, tickAtom, n => n + 1)
  })()
  panelReading = run
  try {
    await run
  } finally {
    if (panelReading === run) panelReading = null
  }
}

const openView = async ($: EngineInterface, view: View): Promise<void> => {
  const prev = await read($, viewAtom)
  await update($, viewAtom, () => view)
  if (view === 'live') return
  if (prev !== 'live' && prev !== view) {
    const panel = await read($, panelAtom)
    if (panel.dados && !panel.erro) return
  }
  await loadPanel($)
}

const snapshotHash = async ($: EngineInterface): Promise<string> => {
  const ran = await runProof($, ['snapshot'], '')
  if (!ran || ran.exitCode !== 0) return ''
  const text = typeof ran.stdout === 'string' ? ran.stdout.trim() : ''
  return !text || /[\r\n]/.test(text) ? '' : text
}

const activeForProof = async ($: EngineInterface): Promise<boolean> => {
  const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
  if (!current || (current.status !== 'running' && current.status !== 'blocked')) return false
  const text = await $.fs.read(await inProject($, MISSION_PATH)).catch(() => null)
  const mission = typeof text === 'string' ? parseMission(text) : null
  return !mission || mission.goal === current.goal
}

const registerCommandProof = async ($: EngineInterface, command: string, ok: boolean, origin: string, antes: string) => {
  if (!(await activeForProof($))) return
  await runProof($, ['registrar'], JSON.stringify({ kind: 'command', command, ok, origin, antes }))
}

const registerTurnProof = async ($: EngineInterface, kind: 'review' | 'security', answer: string, antes: string) => {
  await runProof($, ['registrar'], JSON.stringify({ kind, answer, antes }))
}

const proofConferirDenial = async ($: EngineInterface, content: unknown): Promise<string | undefined> => {
  if (typeof content !== 'string') return undefined
  let status: unknown
  try {
    status = (JSON.parse(content) as { status?: unknown }).status
  } catch {
    return undefined
  }
  if (status !== 'done') return undefined
  const project = await $.fs.read(await inProject($, '.rethinking/projects/current.json')).catch(() => '')
  if (typeof project !== 'string' || !project.trim()) return undefined
  const ran = await runProof($, ['conferir'], content)
  if (ran && ran.exitCode === 0) return undefined
  return ran
    ? 'rthk: a missão não fecha como done: há critério sem prova na evidência da missão. Rode /rthk:verify, corrija o que falta ou peça ao usuário a dispensa do critério.'
    : 'rthk: não foi possível conferir as provas da missão no fechamento. Tente de novo; se repetir, rode /rthk:doctor.'
}

const mergeCheck = async ($: EngineInterface, command: string): Promise<string | undefined> => {
  const number = mergeNumber(command)
  const file = number ? `.rethinking/plan/pr-audit-${number}.json` : ''
  const text = file ? await $.fs.read(await inProject($, file)).catch(() => null) : null
  const denied = mergeDenial(command, typeof text === 'string' ? text : null, await read($, auditsAtom))
  if (denied) return denied
  if (number === undefined) return undefined
  const state = await cwdState($)
  await syncLeadRoot($, state)
  if (state.root === undefined || state.cwd !== state.root) {
    return 'rthk: o merge só roda com o lead na raiz do projeto; o diretório atual é outro ou desconhecido. Volte para a raiz e rode de novo.'
  }
  return undefined
}

/** Content a Write or Edit would leave in a file, so the mission rules can be checked before it runs. */
const editedContent = async ($: EngineInterface, tool: string, input: Record<string, unknown>): Promise<unknown> => {
  if (tool === 'Write') return input.content
  if (tool !== 'Edit' && tool !== 'MultiEdit') return undefined
  const before = await $.fs.read(await inProject($, MISSION_PATH)).catch(() => null)
  if (typeof before !== 'string') return undefined
  const edits = tool === 'MultiEdit' && Array.isArray(input.edits) ? (input.edits as { old_string?: unknown; new_string?: unknown; replace_all?: unknown }[]) : [input]
  let content = before
  for (const edit of edits) {
    const from = edit?.old_string
    const to = edit?.new_string
    if (typeof from !== 'string' || typeof to !== 'string') return undefined
    if (edit.replace_all === true) content = content.split(from).join(to)
    else {
      const at = content.indexOf(from)
      if (at === -1) return undefined
      content = content.slice(0, at) + to + content.slice(at + from.length)
    }
  }
  return content
}

/** The path is collapsed first, so `./` or `../` cannot step around the mission rules. */
const isMissionWrite = (tool: string, input: Record<string, unknown>): boolean =>
  isWriteTool(tool) && MISSION_FILE.test(normalize(String(input.file_path ?? '')))

/** The model could fill these itself, so a call that brings them never runs. */
const prefilledDenial = (tool: string, input: Record<string, unknown>): string | undefined =>
  tool === 'AskUserQuestion' && [input.answers, input.annotations].some(v => v && Object.keys(v).length > 0)
    ? 'rthk: AskUserQuestion não aceita answers nem annotations na entrada; quem responde é o usuário, na tela.'
    : undefined

const approvalCheck = async ($: EngineInterface, content: unknown): Promise<string | undefined> => {
  const before = await $.fs.read(await inProject($, MISSION_PATH)).catch(() => null)
  const log = await $.fs.read(await inProject($, APPROVALS_FILE)).catch(() => '')
  const records = String(log).split('\n').flatMap(line => {
    try {
      const record = JSON.parse(line) as ApprovalRecord | null
      return record ? [record] : []
    } catch {
      return []
    }
  })
  return approvalDenial(content, before, records)
}

/**
 * Saves what the user answered on screen; without a screen, nothing is saved. An answer that could not be
 * saved approves nothing, so the user and the history are told, outside `inTurn` because `record` takes a turn.
 */
const recordApprovals = async ($: EngineInterface, result: unknown) => {
  let lost: string | undefined
  await inTurn(async () => {
    try {
      const items = approvedItems(result)
      if (!items.length || !(await $.session.surfaces()).length) return
      // Sem arquivo ou com JSON quebrado, não há goal; o texto cru é o que approvalDenial compara.
      const goal = await inProject($, MISSION_PATH)
        .then(path => $.fs.read(path))
        .then(text => (JSON.parse(String(text)) as { goal?: string } | null)?.goal)
        .catch(() => undefined)
      if (goal === undefined) {
        lost = `rthk: a sua resposta não foi registrada: não há missão com goal em ${MISSION_PATH}; a aprovação não vale. Grave o mission.json sem \`decision\` e pergunte de novo.`
        return
      }
      const file = await inProject($, APPROVALS_FILE)
      const before = String(await $.fs.read(file).catch(() => ''))
      const at = await $.clock.now()
      const added = items.map(({ line, answer }) => `${JSON.stringify({ at, goal, line, answer } satisfies ApprovalRecord)}\n`)
      await $.fs.write(file, before + added.join(''))
    } catch {
      lost = `rthk: não foi possível gravar a sua resposta em ${APPROVALS_FILE}; a aprovação não vale. Pergunte de novo.`
    }
  })
  if (!lost) return
  $.ui.toast(lost)
  await record($, { type: 'violation', agent: 'lead', tool: 'AskUserQuestion', reason: lost })
}

/**
 * Reads `.rethinking/mission.json` from disk. The Write hook only sees the lead's own Write, so a file
 * changed any other way (Edit, a script, another session, a restart) never reached the pane. A missing or
 * malformed file keeps the last good mission.
 */
const syncMission = async ($: EngineInterface) => {
  const text = await $.fs.read(await inProject($, MISSION_PATH)).catch(() => null)
  const m = typeof text === 'string' ? parseMission(text) : null
  if (!m) return
  await keep($, text as string, m)
  if (JSON.stringify(await read($, missionAtom)) === JSON.stringify(m)) return
  await update($, missionAtom, () => m)
  await update($, tickAtom, n => n + 1)
}

const PLAN_DIR = '.rethinking/plan'

/** How long a failed opencode try that no mission task carries (a retry under a new id) stays on the pane. */
const ORPHAN_FAILURE_MS = 5 * 60_000

/**
 * Shows each opencode task as an agent row (`opencode:developer`, like `rthk:architect`). opencode runs as a
 * process behind `scripts/opencode.mjs`, so the engine does not list it: the script's result file is the source.
 * Only the current mission's runs are drawn; result files of earlier missions stay on disk, unread by the pane.
 */
const syncOpencode = async ($: EngineInterface) => {
  const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
  if (!current) return
  const start = startOf(current.id)
  const tasks = (await read($, missionAtom))?.tasks ?? []
  const now = await $.clock.now()
  // A failed try is settled when its task is done, or, with no task of that id, once it is old news.
  const settled = (id: string, endedAt: number) => {
    const task = tasks.find(t => t.id === id)
    return task ? task.state === 'done' : now - endedAt > ORPHAN_FAILURE_MS
  }
  // Before drawing: task ids repeat across missions, so a new row would inherit the old one's files and result.
  // A settled failed opencode attempt also leaves the pane.
  await update($, agentsAtom, list => {
    const next = list.filter(a => {
      if (!a.id.startsWith('opencode-')) return true
      if (a.startedAt < start) return false
      const id = a.id.slice('opencode-'.length)
      return !(isFailed(a.status) && settled(id, a.endedAt ?? now))
    })
    return JSON.stringify(next) === JSON.stringify(list) ? list : next
  })
  const entries = await $.fs.list(await inProject($, PLAN_DIR)).catch(() => [])
  for (const e of entries) {
    if (!/^tarefa-[\w.-]+\.resultado\.json$/.test(e.name)) continue
    const text = await $.fs.read(await inProject($, `${PLAN_DIR}/${e.name}`)).catch(() => null)
    let raw: OpencodeRun | null = null
    try {
      raw = typeof text === 'string' ? (JSON.parse(text) as OpencodeRun) : null
    } catch {}
    const task = raw ? tasks.find(t => t.id === raw?.id) : undefined
    const row = raw && raw.at >= start && opencodeAgent(raw, now, task?.title)
    if (!row) continue
    if (raw && row.patch.status === 'failed' && settled(raw.id ?? '', row.patch.endedAt ?? now)) continue
    const seen: { before?: Agent } = {}
    const agents = await update($, agentsAtom, cur => {
      seen.before = cur.find(a => a.id === row.id)
      const next = upsert(cur, row.id, now, row.patch)
      return JSON.stringify(next) === JSON.stringify(cur) ? cur : next
    })
    const after = agents.find(a => a.id === row.id)
    const before = seen.before
    if (!after) continue
    const who = after.name || after.label
    if (!before) await beat($, who, 'spawn', `${after.label}${after.model ? ` · ${after.model}` : ''}`)
    if ((!before || isLive(before.status)) && !isLive(after.status)) {
      await beat($, who, isFailed(after.status) ? 'fail' : 'done', `${statusWord(after.status)} in ${elapsed((after.endedAt ?? now) - after.startedAt)}, ${after.files?.length ?? 0} arquivo(s)`)
    }
  }
}

/** One read of `$.agent.list()` folded into the tree; redraws only when something moved. */
const poll = async ($: EngineInterface) => {
  const now = await $.clock.now()
  const listed = await $.agent.list().catch(() => [])
  // Reconcile inside `update`: it hands over the current list and retries on a version miss, so a
  // tool call recorded by a hook while this poll runs is merged, never overwritten by a stale copy.
  let finished: Agent[] = []
  const agents = await update($, agentsAtom, current => {
    const r = reconcile(current, listed, now)
    finished = r.finished
    return JSON.stringify(r.agents) === JSON.stringify(current) ? current : r.agents
  })
  for (const a of finished) if (isGoverned(a.type)) await record($, { type: 'done', agent: a.type, id: a.id, status: a.status, ms: now - a.startedAt })
  for (const a of finished) await beat($, a.name || a.label, isFailed(a.status) ? 'fail' : 'done', `${statusWord(a.status)} in ${elapsed(now - a.startedAt)}, ${a.tools} tool calls`)
  await syncMission($).catch(() => undefined)
  await syncOpencode($).catch(() => undefined)
  if (agents.some(a => isLive(a.status))) await update($, tickAtom, n => n + 1)
  await pushStatus($)
}

/** Fills the pane with sample data. */
const loadDemo = async ($: EngineInterface) => {
  const { agents, mission } = demoData(await $.clock.now())
  await update($, agentsAtom, () => agents)
  await update($, missionAtom, () => mission)
  await update($, viewAtom, () => 'live')
  await update($, tickAtom, n => n + 1)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'rthk', description: 'Rethinking (use /rthk demo para exemplo): live map of subagents and agent teams, who is doing what, who spawned whom, who is talking' })
    const now = await $.clock.now()
    await update($, leadAtom, l => (l.startedAt ? l : { ...l, startedAt: now, lastAt: now }))
    $.clock.every(POLL_MS, () => void poll($).catch(() => undefined))
    return next(e)
  })

  on('command.run', { command: 'rthk' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: TITLE })
    if (String((e as { args?: string }).args ?? '').trim() === 'demo') {
      await loadDemo($)
      return { text: 'Rethinking demo: dados de exemplo, nada real rodou.' }
    }
    await poll($).catch(() => undefined)
    const agents = await read($, agentsAtom)
    const s = summary(agents, await $.clock.now())
    return { text: agents.length ? `Rethinking open: ${s.live} live, ${s.done} done, ${s.failed} failed.` : 'Rethinking open. No agents yet this session.' }
  })

  // A spawn: who launched it, what it runs as, on which model.
  on('agent.spawn', async ($, e, next) => {
    const governed = !e.fork && isGoverned(e.subagentType)
    let slot: Slot | undefined
    let cwd: string | undefined
    if (governed) {
      const gate = await admit($, e)
      if ('refused' in gate) {
        await beat($, e.name || e.description, 'deny', gate.refused)
        await record($, { type: 'violation', agent: e.subagentType, tool: 'Agent', reason: safeCommand(gate.refused) })
        return { deny: gate.refused }
      }
      slot = gate.slot
      cwd = gate.cwd
    }
    let reviewSnapshot: { antes: string; worktree: boolean } | undefined
    if (PROOF_AGENTS.has(e.subagentType)) {
      const worktree = isWorktreeCwd(cwd)
      reviewSnapshot = { antes: worktree ? '' : await snapshotHash($), worktree }
    }
    let r: Awaited<ReturnType<typeof next>> | undefined
    try {
      r = await next(cwd ? ({ ...e, cwd } as typeof e) : e)
    } finally {
      if (slot) {
        const started = r && r.deny === undefined ? r : undefined
        if (started?.agentId) slot.id = started.agentId
        else reserved.delete(slot)
        await oneAtATime(async () => {
          if (started) await record($, { type: 'spawn', agent: e.subagentType, id: started.agentId, model: started.model, task: e.description })
          unrecorded--
        })
      }
    }
    const now = await $.clock.now()
    if (r.deny !== undefined) {
      await beat($, e.name || e.description, 'deny', `spawn refused: ${r.deny}`)
      await record($, { type: 'violation', agent: e.subagentType, tool: 'Agent', reason: safeCommand(String(r.deny)) })
      return r
    }
    if (r.agentId) {
      const id = r.agentId
      if (reviewSnapshot) proofSnapshots.set(id, reviewSnapshot)
      agentTypes.set(id, e.fork ? 'fork' : e.subagentType)
      await update($, agentsAtom, list =>
        upsert(list, id, now, {
          label: e.description,
          type: e.fork ? 'fork' : e.subagentType,
          ...(e.name ? { name: e.name } : {}),
          ...(e.parentAgentId ? { parentId: e.parentAgentId } : {}),
          model: r.model,
          bg: e.background,
          toolUseId: e.tool_use_id,
          status: 'running',
          startedAt: now,
        }),
      )
      const agents = await read($, agentsAtom)
      const by = e.parentAgentId ? nameOf(agents, e.parentAgentId) : 'lead'
      await beat($, e.name || e.description, 'spawn', `spawned by ${by} as ${e.fork ? 'fork' : e.subagentType}${r.model ? ` on ${shortModel(r.model)}` : ''}`)
      await pushStatus($)
    }
    return r
    // A gate that fails must not open: an rthk agent is refused out loud, anything else goes on.
  }).catch(($, e, next) => (!e.fork && isGoverned(e.subagentType) ? { deny: 'rthk: não foi possível conferir as regras deste despacho. Tente de novo; se repetir, rode /rthk:doctor.' } : next(e)))

  // Every tool call, in whichever loop: what each agent is doing right now.
  on('tool.call', async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>
    const who = e.agentId
    const now = await $.clock.now()
    const command = typeof input.command === 'string' ? input.command : ''
    // The docs agent is held to Markdown and .env.example, read-only agents cannot write through Bash,
    // no subagent writes the project files, and an rthk worktree agent only edits inside it or in /tmp.
    const type = who ? (await read($, agentsAtom)).find(a => a.id === who)?.type : undefined
    let listedAgent: { id: string; cwd?: string; type?: string } | undefined
    let listDenial: string | undefined
    if (who && (isWriteTool(e.tool) || e.tool === 'Bash')) {
      try {
        listedAgent = ((await $.agent.list()) as { id: string; cwd?: string; type?: string }[]).find(a => a.id === who)
      } catch {
        if (isWriteTool(e.tool) && isGoverned(type ?? agentTypes.get(who) ?? '')) {
          listDenial = 'rthk: não foi possível conferir a cerca da worktree. Tente de novo; se repetir, rode /rthk:doctor.'
        }
      }
    }
    const agentType = type ?? (who ? agentTypes.get(who) : undefined) ?? listedAgent?.type
    const agentName = who ? (agentType ?? who) : 'lead'
    let refused =
      listDenial ??
      evidenceDenial(e.tool, input) ??
      prefilledDenial(e.tool, input) ??
      docsDenial(type, e.tool, input.file_path ?? input.notebook_path) ??
      readOnlyDenial(type, e.tool, command) ??
      fenceDenial(listedAgent?.cwd, e.tool, input) ??
      isolationDenial(e.tool, input) ??
      planFileDenial(who, e.tool, input) ??
      projectDenial(who, e.tool, input)
    if (!refused && e.tool === 'Bash') refused = await mergeCheck($, command)
    if (!refused && isMissionWrite(e.tool, input)) {
      const content = await editedContent($, e.tool, input)
      refused = (await worktreeDoneDenial($, content)) ?? (await approvalCheck($, content))
      if (!refused && !who) {
        const current = parseCurrent(await $.fs.read(await inProject($, CURRENT_FILE)).catch(() => null))
        if (current) refused = doneDenial(content, await $.fs.read(await inProject($, `${MISSIONS_DIR}/${current.id}/qa.json`)).catch(() => null))
      }
      if (!refused) refused = await proofConferirDenial($, content)
    }
    if (refused) {
      await record($, { type: 'violation', agent: agentName, tool: e.tool, reason: safeCommand(refused) })
      await beat($, nameOf(await read($, agentsAtom), who ?? ''), 'deny', refused)
      return { deny: refused } as never
    }
    const isBash = e.tool === 'Bash'
    const backgroundInput = isBash && input.run_in_background === true
    let leadState: LeadCwd | undefined
    let cwdChange: { changed: boolean; next?: string } | undefined
    let proofCandidate = false
    if (isBash && !backgroundInput) {
      if (!who) {
        leadState = await cwdState($)
        await syncLeadRoot($, leadState)
        cwdChange = cwdEffect(command, leadState.cwd)
        proofCandidate = leadState.root !== undefined && leadState.cwd === leadState.root && !cwdChange.changed
      } else if (isGoverned(agentType ?? '') && listedAgent !== undefined && !isWorktreeCwd(listedAgent.cwd)) {
        proofCandidate = true
      }
    }
    let antes = ''
    if (proofCandidate && (await activeForProof($))) antes = await snapshotHash($)
    let cwdSettled = false
    const doing = labelOf(e.tool, input)
    if (who) await update($, agentsAtom, list => toolStart(list, who, e.tool, doing, now, fileOf(e.tool, input)))
    else await update($, leadAtom, l => ({ ...l, doing, doingTool: e.tool, busy: true, tools: l.tools + 1, lastAt: now }))
    let ok = false
    let handed = ''
    try {
      const ran = await next(e)
      if (leadState && cwdChange?.changed) {
        cwdSettled = true
        if (ran.deny === undefined) leadState.cwd = ran.isError === true ? undefined : cwdChange.next
      }
      handed = String((ran as { text?: string }).text ?? '')
      ok = ran.deny === undefined && ran.isError !== true
      if (ran.deny !== undefined) await record($, { type: 'violation', agent: agentName, tool: e.tool, reason: safeCommand(String(ran.deny)) })
      if (ok && !who && e.tool === 'AskUserQuestion') await recordApprovals($, (ran as { result?: unknown }).result)
      // What an rthk agent really ran, so its report can be checked against it.
      if (who && e.tool === 'Bash' && type && isGoverned(type)) await record($, { type: 'command', id: who, command: safeCommand(command), ok })
      if (isBash && !backgroundInput && !ranInBackground(ran) && proofCandidate && ran.deny === undefined) {
        const origin = who ? (agentType ?? who) : 'lead'
        await registerCommandProof($, command, ok, origin, antes)
      }
      if (ok && !who && e.tool === 'Write' && isMissionWrite(e.tool, input)) {
        // Only the lead writes the mission file; a subagent can never approve its own action.
        const m = parseMission(String(input.content ?? ''))
        if (m) {
          await keep($, String(input.content), m)
          await update($, missionAtom, () => m)
          await update($, tickAtom, n => n + 1)
        }
      }
      return ran
    } finally {
      if (!cwdSettled && leadState && cwdChange?.changed) leadState.cwd = undefined
      const end = await $.clock.now()
      if (who) {
        await update($, agentsAtom, list => toolEnd(list, who, ok, end))
        if (!ok) {
          const agents = await read($, agentsAtom)
          await beat($, nameOf(agents, who), 'fail', `${doing} failed`)
        }
      } else await update($, leadAtom, l => ({ ...l, busy: false, lastAt: end }))
      // A foreground Agent call returning means that agent is finished.
      if (e.tool === 'Agent') {
        const agents = await read($, agentsAtom)
        const a = agents.find(x => x.toolUseId === e.tool_use_id)
        if (a && !a.bg && isLive(a.status)) {
          if (isGoverned(a.type)) await record($, { type: 'done', agent: a.type, id: a.id, status: ok ? 'completed' : 'failed', ms: end - a.startedAt })
          await update($, agentsAtom, list => finish(list, a.id, ok ? 'completed' : 'failed', end).map(x => (x.id === a.id && handed ? { ...x, result: handed.replace(/\n{3,}/g, '\n\n').slice(0, 1500) } : x)))
          await beat($, a.name || a.label, ok ? 'done' : 'fail', `${ok ? 'done' : 'failed'} in ${elapsed(end - a.startedAt)}, ${a.tools} tool calls`)
          await pushStatus($)
        }
      }
    }
  }).catch(async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>
    const blocked = evidenceDenial(e.tool, input)
    if (blocked) return { deny: blocked } as never
    if (!next.called) {
      const prefilled = prefilledDenial(e.tool, input)
      if (prefilled) return { deny: prefilled } as never
      if (isMissionWrite(e.tool, input)) return { deny: 'rthk: não foi possível conferir as aprovações desta escrita em mission.json. Tente de novo; se repetir, rode /rthk:doctor.' } as never
    }
    const command = typeof input.command === 'string' ? input.command : ''
    if (e.tool === 'Bash' && mergeExecution(command)) {
      return { deny: 'rthk: não foi possível conferir o PASS do rthk:pr-audit para este merge; recusado.' } as never
    }
    if (next.called || !e.agentId) return next(e)
    const type = agentTypes.get(e.agentId) ?? (await $.agent.list().catch(() => [])).find(a => a.id === e.agentId)?.type
    return type && isGoverned(type) ? ({ deny: 'rthk: não foi possível conferir as regras desta ferramenta. Tente de novo; se repetir, rode /rthk:doctor.' } as never) : next(e)
  })

  // Messages between agents, as they leave.
  on('session.send', async ($, e, next) => {
    const r = await next(e)
    if (r.isDelivered) {
      const at = await $.clock.now()
      const agents = await read($, agentsAtom)
      const from = e.agentId ?? MAIN
      const to = resolve(agents, e.to)
      await update($, msgsAtom, list => addMsg(list, { at, from, to, text: e.text }))
      await beat($, nameOf(agents, from), 'msg', `→ ${nameOf(agents, to)}: ${e.text.replace(/\s+/g, ' ')}`)
    }
    return r
  }).catch(($, e, next) => next(e))

  // Teammates in their own panes write to the team inbox; this process never saw them send.
  on('session.receive', async ($, e, next) => {
    const r = await next(e)
    const o = e.origin as { teammate?: string; isVerified?: boolean }
    if (typeof o.teammate === 'string' && o.isVerified === false) {
      const at = await $.clock.now()
      const agents = await read($, agentsAtom)
      const from = resolve(agents, o.teammate)
      const to = e.agentId ?? MAIN
      await update($, msgsAtom, list => addMsg(list, { at, from, to, text: e.text }))
      await beat($, o.teammate, 'msg', `→ ${nameOf(agents, to)}: ${e.text.replace(/\s+/g, ' ')}`)
    }
    return r
  }).catch(($, e, next) => next(e))

  // The plan's rate-limit windows: shown in the pane, and announced to the model once per band.
  on('session.measure', async ($, e, next) => {
    if (!e.changed.includes('rateLimits')) return next(e)
    await update($, limitsAtom, () => e.rateLimits)
    const prev = await read($, announcedAtom)
    const { announced, crossings } = evaluate(e.rateLimits, prev, await $.clock.now())
    if (crossings.length === 0) {
      await update($, announcedAtom, () => announced)
      await update($, tickAtom, n => n + 1)
      return next(e)
    }
    const text = crossings.map(c => c.message).join('\n\n')
    const sent = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).then(
      r => r.deny === undefined,
      () => false,
    )
    // A refused append leaves the bands unannounced, so the next measurement retries.
    if (sent) {
      await update($, announcedAtom, () => announced)
      for (const c of crossings) await beat($, 'plano', 'deny', `limite ${c.kind === 'five_hour' ? '5h' : '7d'} em ${Math.round(c.percentUsed)}%`)
    }
    await update($, tickAtom, n => n + 1)
    return next(e)
  })

  // /clear and /resume start a new conversation without a session.start, so the bands re-arm here.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') await update($, announcedAtom, () => ({}))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    // An agent that ends before the list ever showed it gives its slot back here.
    for (const slot of reserved) if (id && slot.id === id) reserved.delete(slot)
    const out = e.usage?.output_tokens ?? 0
    const type = id ? ((await read($, agentsAtom)).find(a => a.id === id)?.type ?? agentTypes.get(id)) : undefined
    const answer = String((e as { answer?: unknown }).answer ?? '')
    if (id && type && REPORTING.has(type)) await report($, id, type, answer)
    if (id && type === 'rthk:pr-audit') {
      const verdict = auditVerdict(answer)
      if (verdict) await update($, auditsAtom, list => ({ ...list, [verdict.sha]: verdict.verdict }))
    }
    if (id && (type === 'rthk:reviewer' || type === 'rthk:security')) {
      const snap = proofSnapshots.get(id)
      proofSnapshots.delete(id)
      const listed = (await $.agent.list().catch(() => undefined)) as { id: string; cwd?: string }[] | undefined
      const listedCwd = listed?.find(a => a.id === id)?.cwd
      const worktree = snap ? snap.worktree || isWorktreeCwd(listedCwd) : listed === undefined ? true : isWorktreeCwd(listedCwd)
      if (type === 'rthk:security' || !worktree) await registerTurnProof($, type === 'rthk:reviewer' ? 'review' : 'security', answer, snap?.antes ?? '')
    }
    const u = e.usage
    if (u) await update($, tokensAtom, t => ({ input: t.input + u.input_tokens, output: t.output + u.output_tokens, cacheRead: t.cacheRead + u.cache_read_input_tokens, cacheWrite: t.cacheWrite + u.cache_creation_input_tokens }))
    if (u) await record($, { type: 'usage', id: id ?? 'main', model: u.model, input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens })
    if (id && out) {
      const now = await $.clock.now()
      await update($, agentsAtom, list => {
        const a = list.find(x => x.id === id)
        return a ? upsert(list, id, now, { outTokens: a.outTokens + out }) : list
      })
    }
    if (!id) await update($, leadAtom, l => ({ ...l, busy: false, doing: undefined }))
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    await read($, tickAtom)
    const now = await $.clock.now()
    const agents = await read($, agentsAtom)
    const lead = await read($, leadAtom)
    const msgs = await read($, msgsAtom)
    const beats = await read($, beatsAtom)
    const mission = await read($, missionAtom)
    const selected = await read($, selectedAtom)
    const limits = await read($, limitsAtom)
    const view = await read($, viewAtom)
    const panel = await read($, panelAtom)
    const clear = () => {
      void (async () => {
        const live = (await read($, agentsAtom)).filter(a => isLive(a.status))
        await update($, agentsAtom, () => live)
        await update($, msgsAtom, () => [])
        await update($, beatsAtom, () => [])
        await update($, missionAtom, m => (m && m.status === 'running' ? m : null))
        await pushStatus($)
      })()
    }
    const controls = (
      <Box key="controls" gap={2} flexWrap="wrap">
        <Button key="refresh" label="refresh" hotkey="r" onPress={() => void poll($).catch(() => undefined)} />
        <Button key="clear" label="clear finished" hotkey="c" onPress={clear} />
      </Box>
    )
    const nav = (
      <Box key="views" gap={1} flexWrap="wrap">
        {([
          ['projetos', 'p'],
          ['agentes', 'a'],
          ['missoes', 'm'],
          ['execucao', 'e'],
          ['governanca', 'g'],
          ['entrega', 't'],
        ] as const).map(([name, key]) => (
          <Button key={`view-${name}`} label={name} hotkey={key} onPress={() => void openView($, name)} />
        ))}
      </Box>
    )
    const s = summary(agents, now)
    const width = Math.max(36, (e.props.bodyColumns || 60) - 2)

    if (view !== 'live') {
      const back = () => void update($, viewAtom, () => 'live')
      return (
        <Box flexDirection="column" gap={1}>
          {renderView({ Box, Text, Button, voltar: back }, view, {
            carregando: panel.carregando,
            erro: panel.erro,
            dados: panel.dados,
            goal: mission?.goal,
            now,
            agentesAtivos: agents,
            voltar: back,
          }, width)}
          {nav}
          <Box key="view-controls" paddingX={1}>
            <Button key="refresh" label="refresh" hotkey="r" onPress={() => void loadPanel($)} />
          </Box>
        </Box>
      )
    }

    if (e.surface !== 'terminal') {
      const { Svg } = $.ui.resolve(e)
      const card = rethinkingSvg({ now, agents, lead, msgs, beats })
      const alt = `Rethinking: ${s.live} live, ${s.done} done, ${s.failed} failed agents. ${tree(agents)
        .slice(0, 8)
        .map(r => `${r.agent.name || r.agent.label} (${statusWord(r.agent.status)}${r.agent.doing ? `, ${r.agent.doing}` : ''})`)
        .join('; ')}`
      return (
        <Box flexDirection="column" gap={1}>
          <Svg key="rethinking" source={card.source} alt={alt} width={card.width} height={card.height} />
          {nav}
          {controls}
        </Box>
      )
    }

    // Terminal: one rounded card per agent, fanned out from the lead (mission-control look).
    const rows = tree(agents)
    const tone = (a: Agent) => (isLive(a.status) ? BLUE : isFailed(a.status) ? RED : GREEN)
    const wall = s.first !== undefined ? elapsed((s.live ? now : (s.last ?? now)) - s.first) : '0s'
    const shown = rows.slice(0, 12)
    // Four checkpoints per agent as badges joined by a wavy line: spawned, used tools, wrote output, finished.
    const WAVE = '#c2693f'
    const track = (a: Agent) => {
      const live = isLive(a.status)
      const wrote = a.outTokens > 0 || !live
      const badge = (ok: boolean, c: string) => (ok ? { g: '✓', c } : { g: '·', c: undefined })
      return [
        { g: '▫', c: GREEN },
        badge(a.tools > 0, GREEN),
        badge(wrote, GREEN),
        live ? { g: '●', c: BLUE } : isFailed(a.status) ? { g: '✗', c: RED } : { g: '✓', c: GREEN },
      ]
    }
    const TRACK_W = 15
    const prefix = (i: number, depth: number) => {
      const after = shown.slice(i + 1).some(x => x.depth === 0)
      const rail = after ? '│' : ' '
      const pad = ' '.repeat(2 * depth)
      const top = `${depth ? rail : '│'} ${pad}`
      const elbow = depth ? `${rail} ${' '.repeat(2 * depth - 2)}╰─` : `${after ? '├' : '╰'}─`
      const low = `${rail} ${pad}`
      return [top, elbow, low, low].join('\n')
    }

    const problems = beats.filter(b => b.kind === 'fail' || b.kind === 'deny')
    const picked = selected ? agents.find(x => x.id === selected) : undefined
    if (picked) {
      const a = picked
      const live = isLive(a.status)
      const mix = Object.entries(a.mix).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(' · ')
      const lines = (a.result ?? '').split('\n').slice(0, 14)
      return (
        <Box flexDirection="column" paddingX={1}>
          <Box justifyContent="space-between">
            <Text>
              <Text color={tone(a)}>{'◌ '}</Text>
              <Text bold>{(a.name || a.label).slice(0, width - 14)}</Text>
            </Text>
            <Text color={tone(a)}>{live ? 'ao vivo' : statusWord(a.status)}</Text>
          </Box>
          <Text dimColor>{`${a.type}${a.model ? ` · ${shortModel(a.model)}` : ''} · ${elapsed((a.endedAt ?? now) - a.startedAt)} · ${a.tools} chamadas${a.errors ? ` · ${a.errors} erros` : ''}`}</Text>
          {mix !== '' && <Text dimColor>{mix.slice(0, width - 2)}</Text>}
          <Text bold>{'\nO QUE FEZ'}</Text>
          {(a.log ?? []).length === 0 && <Text dimColor>{'  nada registrado'}</Text>}
          {(a.log ?? []).slice(-15).map((l, i) => (
            <Text key={`l${i}`} dimColor>{`  ${l.slice(0, width - 4)}`}</Text>
          ))}
          <Text bold>{'\nARQUIVOS ALTERADOS'}</Text>
          {(a.files ?? []).length === 0 && <Text dimColor>{'  nenhum'}</Text>}
          {(a.files ?? []).slice(0, 12).map((f, i) => (
            <Text key={`f${i}`} color={GOLD_HI}>{`  ${f.slice(-(width - 4))}`}</Text>
          ))}
          {(a.files ?? []).length > 0 && <Text dimColor>{'  conteúdo: git diff -- <arquivo>'}</Text>}
          <Text bold>{'\nRESULTADO'}</Text>
          {lines.length === 0 || lines[0] === '' ? <Text dimColor>{live ? '  ainda trabalhando' : '  sem texto de retorno'}</Text> : lines.map((l, i) => <Text key={`r${i}`}>{`  ${l.slice(0, width - 4)}`}</Text>)}
          <Box marginTop={1}>
            <Button key="back" label="voltar" hotkey="b" onPress={() => void update($, selectedAtom, () => null)} />
          </Box>
        </Box>
      )
    }
    const pend = pendingApprovals(mission)
    const prog = progress(mission, 16)
    const mark = { done: '✓', running: '●', blocked: '✗', pending: '·' } as const
    const markColor = { done: GREEN, running: BLUE, blocked: RED, pending: undefined } as const

    const lim = limitLine(limits)
    const spent = await read($, tokensAtom)
    const spentLine = tokenLine(spent)
    return (
      <Box flexDirection="column" paddingX={1}>
        {lim.text !== '' && (
          <Text>
            <Text dimColor>{'LIMITE DO PLANO  '}</Text>
            <Text color={lim.level === 'full' ? RED : lim.level === 'warn' ? GOLD_HI : undefined} bold={lim.level !== 'ok'}>{lim.text}</Text>
          </Text>
        )}
        {spentLine !== '' && <Text dimColor>{`TOKENS  ${spentLine}`}</Text>}
        {mission && (
          <Box flexDirection="column" marginBottom={1}>
            <Box justifyContent="space-between">
              <Text bold>{`MISSÃO  ${mission.goal.slice(0, Math.max(10, width - 24))}`}</Text>
              <Text color={mission.status === 'blocked' ? RED : mission.status === 'running' ? BLUE : GREEN} bold>
                {{ running: 'em andamento', done: 'concluída', partial: 'parcial', blocked: 'bloqueada' }[mission.status]}
              </Text>
            </Box>
            {prog.total > 0 && (
              <Text>
                <Text color={GREEN}>{prog.bar}</Text>
                <Text dimColor>{`  ${prog.done}/${prog.total} tarefas`}</Text>
              </Text>
            )}
            {mission.tasks.slice(0, 10).map(t => {
              const wait = t.state === 'pending' ? waitingOn(mission, t) : []
              return (
                <Text key={`t${t.id}`}>
                  <Text color={markColor[t.state]} dimColor={t.state === 'pending'}>{`${wait.length ? '⧗' : t.state === 'pending' ? '○' : mark[t.state]} `}</Text>
                  <Text dimColor={t.state === 'done' || wait.length > 0}>{t.title.slice(0, Math.max(10, width - 34))}</Text>
                  {t.agent && <Text dimColor>{`  ${t.agent}`}</Text>}
                  {wait.length > 0 && <Text color={GOLD_HI}>{`  aguarda ${wait.join(',')}`}</Text>}
                </Text>
              )
            })}
            {mission.tasks.length > 10 && <Text dimColor>{`  + ${mission.tasks.length - 10} tarefas`}</Text>}
            {pend.map(a => (
              <Box key={`ap${a.id}`} borderStyle="double" borderColor={GOLD_HI} paddingX={1} flexDirection="column" marginTop={1}>
                <Text color={GOLD_HI} bold>DECISÃO NECESSÁRIA</Text>
                <Text>{`Ação: ${a.action}`}</Text>
                <Text dimColor>{`Motivo: ${a.reason}`}</Text>
                <Text dimColor>{`Impacto: ${a.impact}`}</Text>
                <Text>{`Recomendação: ${a.recommendation}`}</Text>
                <Text dimColor>Responda na pergunta na tela: aprovar, rejeitar ou ajustar.</Text>
              </Box>
            ))}
            {mission.result && pend.length === 0 && (
              <Text>
                <Text bold>Resultado  </Text>
                <Text dimColor>{mission.result.slice(0, Math.max(10, width * 2))}</Text>
              </Text>
            )}
          </Box>
        )}
        <Box justifyContent="space-between">
          <Text>
            <Text color={GOLD_HI}>{'◷ '}</Text>
            <Text bold>{wall}</Text>
            <Text dimColor>{`   ${agents.length} agentes · ${s.tools + lead.tools} chamadas · pico ${s.peak} em paralelo`}</Text>
          </Text>
          {s.live ? <Text color={BLUE} bold>{`${s.live} ao vivo`}</Text> : <Text dimColor>{agents.length ? 'terminou' : 'parado'}</Text>}
        </Box>
        <Text>
          <Text color={lead.busy ? BLUE : GOLD_HI} bold>{'✺ '}</Text>
          <Text bold>Lead</Text>
          <Text color={lead.busy ? BLUE : undefined} dimColor={!lead.busy}>{`  ${(lead.doing ?? 'esperando você').slice(0, width - 10)}`}</Text>
        </Text>
        {rows.length === 0 && <Text dimColor>{'  Nenhum agente ainda. Eles aparecem aqui ao vivo.'}</Text>}
        {shown.map((r, i) => {
          const a = r.agent
          const nm = a.name || a.label
          const live = isLive(a.status)
          const right = live ? elapsed(now - a.startedAt) : statusWord(a.status)
          const doing = a.doing ? (live ? a.doing : `último: ${a.doing}`) : live ? 'pensando' : a.label !== nm ? a.label : ''
          const inner = width - 4 - 2 * r.depth
          const nameMax = Math.max(8, inner - TRACK_W - 3)
          return (
            <Box key={a.id}>
              <Text dimColor>{prefix(i, r.depth)}</Text>
              <Box flexGrow={1} borderStyle="round" borderColor={live ? BLUE : isFailed(a.status) ? RED : undefined} paddingX={1} flexDirection="column">
                <Box justifyContent="space-between">
                  <Text>
                    <Text color={tone(a)}>{'◌ '}</Text>
                    <Text bold>{nm.slice(0, a.via ? Math.max(4, nameMax - a.via.length - 3) : nameMax)}</Text>
                    {a.via && <Text color={GOLD_HI}>{` [${a.via}]`}</Text>}
                  </Text>
                  <Text>
                    {track(a).map((t, k) => (
                      <Text key={`t${k}`}>
                        <Text color={t.c} dimColor={!t.c} bold={k === 3}>{k === 0 ? t.g : `[${t.g}]`}</Text>
                        {k < 3 && <Text color={WAVE}>{'∿'}</Text>}
                      </Text>
                    ))}
                  </Text>
                </Box>
                <Box justifyContent="space-between">
                  <Text color={live && a.busy ? BLUE : undefined} dimColor={!(live && a.busy)}>{`${a.type === 'general-purpose' ? 'general' : a.type} · ${doing}`.slice(0, Math.max(8, inner - 14))}</Text>
                  <Text color={tone(a)}>{`${a.tools}× ${right}`}</Text>
                </Box>
              </Box>
            </Box>
          )
        })}
        {rows.length > shown.length && <Text dimColor>{`  + ${rows.length - shown.length} agentes`}</Text>}

        {problems.length > 0 && (
          <Box flexDirection="column">
            <Text dimColor bold>PROBLEMAS</Text>
            {problems
              .slice(-3)
              .reverse()
              .map((b, i) => (
                <Text key={`b${i}`}>
                  <Text color={b.kind === 'fail' || b.kind === 'deny' ? RED : b.kind === 'spawn' ? BLUE : b.kind === 'msg' ? GOLD_HI : GOLD}>{'▍'}</Text>
                  <Text bold>{` ${b.who.slice(0, 18)}`}</Text>
                  <Text dimColor>{` ${b.text.slice(0, Math.max(10, width - b.who.length - 10))}  ${ago(now - b.at)}`}</Text>
                </Text>
              ))}
          </Box>
        )}
        {shown.length > 0 && (
          <Box key="open" gap={1} flexWrap="wrap">
            <Text dimColor>detalhes:</Text>
            {shown.slice(0, 9).map((r, i) => (
              <Button key={`open-${r.agent.id}`} label={`${i + 1} ${(r.agent.name || r.agent.label).slice(0, 14)}`} hotkey={String(i + 1)} onPress={() => void update($, selectedAtom, () => r.agent.id)} />
            ))}
          </Box>
        )}
        {nav}
        {controls}
      </Box>
    )
  })
}
