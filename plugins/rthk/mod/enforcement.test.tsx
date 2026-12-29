/** Dispatch enforcement, driven through the real hook: what the mod refuses, whatever the model says. */
import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const HISTORY = '.rethinking/missions/20261003180000'

type Run = { argv: string[]; init?: { cwd?: string; stdin?: string } }
type World = { disk: Map<string, string>; agents: { id: string; status: string; type: string; cwd?: string }[]; runs: Run[]; started: () => number; first: Promise<void>; hold: (path: string, calls: number[]) => () => void; finish: (id: string) => void; failClock: () => void; failAgentList: () => void; failRead: (path: string) => void; toolCalls: () => number }

const world = (
  on: any,
  files: Record<string, unknown> = {},
  clock = () => ({ value: NOW }),
  opts: {
    listSpawns?: boolean
    exitCode?: (argv: readonly string[], init?: { cwd?: string; stdin?: string }) => number
    stdout?: (argv: readonly string[], init?: { cwd?: string; stdin?: string }) => string
    processThrows?: (argv: readonly string[], init?: { cwd?: string; stdin?: string }) => boolean
    toolResult?: (e: { tool?: string; command?: string }) => unknown
    surfaces?: () => string[]
    writeThrows?: (path: string) => boolean
    onToast?: (e: unknown) => void
  } = {},
): World => {
  const disk = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))
  const agents: World['agents'] = []
  const runs: Run[] = []
  const unreadable = new Set<string>()
  const held: { path: string; calls: number[]; seen: number; gate: Promise<void> }[] = []
  const key = (p: string) => p.slice(p.lastIndexOf('.rethinking'))
  let n = 0
  let calls = 0
  let broken = false
  let listFails = false
  let listSpawns = opts.listSpawns ?? true
  let began = () => {}
  const first = new Promise<void>(r => (began = r))
  on('clock.every', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_$: unknown, e: unknown) => {
    opts.onToast?.(e)
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('clock.now', () => {
    if (broken) throw new Error('clock failed')
    return clock()
  })
  on('tool.call', (_$: unknown, e: { tool?: string; command?: string }) => {
    calls++
    return (opts.toolResult?.(e) as Record<string, unknown> | undefined) ?? { result: 'ok', text: 'ok' }
  })
  on('session.root', () => ({ value: '/proj' }))
  on('session.surfaces', () => ({ value: opts.surfaces?.() ?? ['terminal'] }))
  on('agent.list', () => {
    if (listFails) throw new Error('agent list failed')
    return { value: (listSpawns ? agents : []).map(a => ({ ...a, cwd: a.cwd ?? '/proj', description: a.id, name: a.id })) }
  })
  on('fs.list', (_$: unknown, e: { path: string }) => {
    const dir = `${key(e.path)}/`
    return { value: [...disk.keys()].filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/')).map(k => ({ name: k.slice(dir.length), kind: 'file' })) }
  })
  on('fs.read', async (_$: unknown, e: { path: string }) => {
    if (unreadable.has(key(e.path))) throw new Error('read failed')
    for (const h of held) if (key(e.path) === h.path && h.calls.includes(++h.seen)) await h.gate
    return { value: disk.get(key(e.path)) ?? '' }
  })
  on('turn.complete', () => ({ text: '' }))
  on('process.run', (_$: unknown, e: { argv: readonly string[]; init?: { cwd?: string; stdin?: string } }) => {
    runs.push({ argv: [...e.argv], init: e.init })
    if (opts.processThrows?.(e.argv, e.init)) throw new Error('process failed')
    const exitCode = opts.exitCode?.(e.argv, e.init) ?? 0
    const stdout = opts.stdout?.(e.argv, e.init) ?? ''
    return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (opts.writeThrows?.(e.path)) throw new Error('write failed')
    disk.set(key(e.path), e.text)
    return { value: undefined }
  })
  on('agent.spawn', (_$: unknown, e: { subagentType: string; cwd?: string; resume?: { agentId: string } }) => {
    const id = e.resume?.agentId ?? `g${++n}`
    agents.push({ id, status: 'running', type: e.subagentType, cwd: e.cwd })
    began()
    return { model: 'claude-haiku-5-5', agentId: id }
  })
  return {
    disk,
    agents,
    runs,
    first,
    started: () => agents.length,
    failRead: path => {
      unreadable.add(key(path))
    },
    hold: (path, calls) => {
      let open = () => {}
      held.push({ path, calls, seen: 0, gate: new Promise<void>(r => (open = r)) })
      return () => open()
    },
    finish: id => {
      agents.find(a => a.id === id)!.status = 'completed'
    },
    failClock: () => {
      broken = true
    },
    failAgentList: () => {
      listFails = true
    },
    toolCalls: () => calls,
  }
}

const spawn = async ($: any, description: string, type = 'rthk:developer') => {
  const r = await $.agent.spawn({ prompt: 'go', description, subagentType: type, tool_use_id: `${type}:${description}` })
  return JSON.stringify(r)
}

const mission = (over: Record<string, unknown> = {}) => ({ goal: 'g', status: 'running', tasks: [], ...over })
const waiting = [
  { id: '1', title: 'a', agent: 'developer', state: 'running' },
  { id: '2', title: 'b', agent: 'tester', state: 'pending', depends: ['1'] },
]
const M = '.rethinking/mission.json'

test('the third agent is refused and a slot opens again when one finishes', async ($, on) => {
  const w = world(on)
  await spawn($, 'a')
  await spawn($, 'b')
  expect(await spawn($, 'c')).toContain('máximo 2')
  w.finish('g1')
  expect(await spawn($, 'd')).toContain('agentId')
  expect(await spawn($, 'e')).toContain('máximo 2')
})

test('three dispatches at once never start more than two', async ($, on) => {
  const w = world(on)
  await Promise.all([spawn($, 'a'), spawn($, 'b'), spawn($, 'c')])
  expect(w.started()).toBe(2)
})

test('a slow mission read does not let a stale agent list through', async ($, on) => {
  const w = world(on, { [M]: mission() })
  const open = w.hold(M, [2, 3])
  const all = [spawn($, 'a'), spawn($, 'b'), spawn($, 'c')]
  // Release the slow reads only once the first agent is running; its own call is not awaited yet.
  await w.first
  for (let i = 0; i < 500; i++) await Promise.resolve()
  open()
  await Promise.all(all)
  expect(w.started()).toBe(2)
})

test('resuming a finished agent counts against the limit', async ($, on) => {
  const w = world(on)
  await spawn($, 'a')
  w.finish('g1')
  await spawn($, 'b')
  await spawn($, 'c')
  const r = await $.agent.spawn({ prompt: 'more', description: 'a', subagentType: 'rthk:developer', tool_use_id: 'r', resume: { agentId: 'g1' } } as never)
  expect(JSON.stringify(r)).toContain('máximo 2')
})

test('a blocked mission still holds dependencies', async ($, on) => {
  const w = world(on, { [M]: mission({ status: 'blocked', tasks: waiting }) })
  expect(await spawn($, '#2 b', 'rthk:tester')).toContain('depende de #1')
  expect(w.started()).toBe(0)
})

test('a waiting task cannot be started without its id by the agent it belongs to', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: waiting }) })
  expect(await spawn($, 'testar b', 'rthk:tester')).toContain('id da tarefa')
  expect(await spawn($, '[backend] #2 b')).toContain('id da tarefa')
  expect(await spawn($, 'revisar tudo', 'rthk:reviewer')).toContain('agentId')
  expect(w.started()).toBe(1)
})

test('depends written as a single value is still enforced', async ($, on) => {
  world(on, { [M]: mission({ tasks: [waiting[0], { ...waiting[1], depends: '1' }] }) })
  expect(await spawn($, '#2 b', 'rthk:tester')).toContain('depende de #1')
})

test('an unreadable mission.json refuses rthk agents with a reason, not the others', async ($, on) => {
  const w = world(on, { [M]: '{ "goal": "g", ' })
  expect(await spawn($, 'a')).toContain('mission.json inválido')
  expect(await spawn($, 'a', 'Explore')).toContain('agentId')
  expect(w.started()).toBe(1)
})

test('the budget counts dispatches even before the mission history exists', async ($, on) => {
  const w = world(on, { [M]: mission(), '.rethinking/budget.json': { goal: 'g', despachos: 1, teto: 1 } })
  await spawn($, 'a')
  w.finish('g1')
  expect(await spawn($, 'b')).toContain('orçamento')
})

test('concurrent dispatches cannot overshoot the budget', async ($, on) => {
  const w = world(on, {
    [M]: mission(),
    '.rethinking/budget.json': { goal: 'g', despachos: 1, teto: 1 },
    '.rethinking/missions/current.json': { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
    [`${HISTORY}/events.jsonl`]: '',
  })
  await Promise.all([spawn($, 'a'), spawn($, 'b')])
  expect(w.started()).toBe(1)
})

test('without a budget file there is no ceiling (short path, documented)', async ($, on) => {
  const w = world(on, { [M]: mission() })
  for (let i = 0; i < 12; i++) {
    await spawn($, `t${i}`)
    w.finish(`g${i + 1}`)
  }
  expect(w.started()).toBe(12)
})

test('a failure inside the gate refuses an rthk agent instead of letting it through', async ($, on) => {
  const w = world(on, {}, () => {
    throw new Error('clock failed')
  })
  expect(await spawn($, 'a')).toContain('não foi possível conferir')
  expect(w.started()).toBe(0)
})

// Found in a real run: a shell `cd` moved the working directory and every relative read missed.
test('the rules hold after the lead changes directory', async ($, on) => {
  const read: string[] = []
  const files = new Map([['/proj/.rethinking/mission.json', JSON.stringify(mission({ tasks: waiting }))]])
  on('clock.every', () => ({ value: undefined }) as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('session.root', () => ({ value: '/proj' }) as never)
  // Like the engine after `cd .rethinking/plan`: only the absolute path finds the file.
  on('fs.read', ((_$: unknown, e: { path: string }) => {
    read.push(e.path)
    return { value: files.get(e.path) ?? '' }
  }) as never)
  on('fs.write', (() => ({ value: undefined })) as never)
  on('agent.spawn', (() => ({ model: 'claude-haiku-5-5', agentId: 'z1' })) as never)
  expect(await spawn($, '#2 b', 'rthk:tester')).toContain('depende de #1')
  expect(read.every(p => p.startsWith('/proj/'))).toBe(true)
})

test('a failing tool hook refuses an rthk reviewer but lets the lead and an Explore agent through', async ($, on) => {
  const w = world(on)
  const reviewer = JSON.parse(await spawn($, 'revisar', 'rthk:reviewer'))
  const explorer = JSON.parse(await spawn($, 'explorar', 'Explore'))
  w.failClock()

  const refused = await $.tool.call({ tool: 'Write', agentId: reviewer.agentId, file_path: '/p/README.md', content: 'x' } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)

  const lead = await $.tool.call({ tool: 'Write', file_path: '/p/README.md', content: 'x' } as never)
  expect((lead as { deny?: string }).deny).toBeUndefined()
  const other = await $.tool.call({ tool: 'Write', agentId: explorer.agentId, file_path: '/p/README.md', content: 'x' } as never)
  expect((other as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(2)
})

test('a failing tool hook refuses an rthk tester already in the engine agent list', async ($, on) => {
  const w = world(on)
  w.agents.push({ id: 't1', status: 'running', type: 'rthk:tester' })
  await $.command.run({ command: 'rthk', args: '' } as never)
  w.failClock()

  const refused = await $.tool.call({ tool: 'Write', agentId: 't1', file_path: '/p/README.md', content: 'x' } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
})

test('a subagent cannot write the project files, the lead can', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  const write = { tool: 'Write', file_path: '/proj/.rethinking/projects/current.json', content: 'x' }

  const refused = await $.tool.call({ ...write, agentId: developer.agentId } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)

  const lead = await $.tool.call(write as never)
  expect((lead as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('a subagent cannot write .claude/rthk.json, the lead can', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  const write = { tool: 'Write', file_path: '/proj/.claude/rthk.json', content: 'x' }

  const refused = await $.tool.call({ ...write, agentId: developer.agentId } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)

  const lead = await $.tool.call(write as never)
  expect((lead as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

const writers = [
  { id: '1', title: 'a', agent: 'developer', state: 'pending' },
  { id: '2', title: 'b', agent: 'developer', state: 'pending' },
  { id: '3', title: 'c', agent: 'docs', state: 'pending' },
]
const recordPath = (id: string) => `.rethinking/plan/tarefa-${id}.wt.json`
const worktree = (id: string, goal = 'g') => ({ id, goal, files: [`src/${id}.js`], base: 'abc1234', branch: 'feature/x', at: NOW })

test('a task with a worktree of this mission runs in it, a leftover of another mission is ignored', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: writers }), [recordPath('2')]: worktree('2'), [recordPath('3')]: worktree('3', 'missão anterior') })
  await spawn($, '#3 c', 'rthk:docs')
  expect(w.agents[0]!.cwd).toBe(undefined)
  w.finish('g1')
  await spawn($, '#2 b')
  expect(w.agents[1]!.cwd).toBe('/proj/.rethinking/wt/2')
})

test('an agent in a worktree cannot write outside it', async ($, on) => {
  const w = world(on)
  w.agents.push({ id: 'd1', status: 'running', type: 'rthk:developer', cwd: '/proj/.rethinking/wt/1' })
  const call = async (tool: string, file_path: string) => ((await $.tool.call({ tool, agentId: 'd1', file_path, content: 'x' } as never)) as { deny?: string }).deny

  for (const tool of ['Edit', 'Write']) {
    expect(await call(tool, '/proj/src/a.js')).toBeTruthy()
    expect(await call(tool, '/proj/.rethinking/wt/2/src/a.js')).toBeTruthy()
  }
  expect(w.toolCalls()).toBe(0)
  expect(await call('Write', '/proj/.rethinking/wt/1/src/a.js')).toBe(undefined)
  expect(await call('Write', '/tmp/rascunho.txt')).toBe(undefined)
  expect(w.toolCalls()).toBe(2)
})

test('an rthk agent cannot be dispatched with the native worktree isolation', async ($, on) => {
  const w = world(on)
  const call = async (subagent_type: string) => ((await $.tool.call({ tool: 'Agent', subagent_type, isolation: 'worktree', description: 'a', prompt: 'go' } as never)) as { deny?: string }).deny

  expect(await call('rthk:developer')).toContain('criar')
  expect(w.toolCalls()).toBe(0)
  expect(await call('Explore')).toBe(undefined)
})

test('with a writer alive in a worktree, a writer without one is refused', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: writers }), [recordPath('1')]: worktree('1') })
  await spawn($, '#1 a')
  expect(await spawn($, '#2 b')).toContain('"deny"')
  expect(w.started()).toBe(1)
  expect(await spawn($, 'revisar', 'rthk:reviewer')).toContain('agentId')
})

test('a writer with a worktree is refused while a writer without one is alive', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: writers }), [recordPath('2')]: worktree('2') })
  await spawn($, '#1 a')
  expect(await spawn($, '#2 b')).toContain('"deny"')
  expect(w.started()).toBe(1)
})

test('two writers with their own worktrees run together', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: writers }), [recordPath('1')]: worktree('1'), [recordPath('3')]: worktree('3') })
  await spawn($, '#1 a')
  await spawn($, '#3 c', 'rthk:docs')
  expect(w.started()).toBe(2)
})

test('a task with a pending worktree cannot be written as done', async ($, on) => {
  const w = world(on, { [recordPath('1')]: worktree('1') })
  const write = async (first: string, second: string) => {
    const content = JSON.stringify(mission({ tasks: [{ ...writers[0], state: first }, { ...writers[1], state: second }] }))
    return ((await $.tool.call({ tool: 'Write', file_path: `/proj/${M}`, content } as never)) as { deny?: string }).deny
  }

  expect(await write('done', 'pending')).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
  expect(await write('running', 'done')).toBe(undefined)
  expect(w.toolCalls()).toBe(1)
})

const PANE_PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }
const stampOf = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14)
const closedMission = (taskState: string) => mission({ goal: 'Pesquisa', tasks: [{ id: '7', title: 'Spec pesquisa web', state: taskState }] })
const panelFiles = (taskState: string) => ({
  [M]: closedMission(taskState),
  '.rethinking/missions/current.json': { id: stampOf(NOW - 10_000), goal: 'Pesquisa', status: 'running', tasks: { '7': taskState }, decided: [] },
  '.rethinking/plan/tarefa-7.resultado.json': { id: '7', agent: 'developer', tools: 27, at: NOW - 4000, endedAt: NOW, status: 'done', ok: false, fallback: true, files: ['src/a.ts'], text: 'falhou' },
})
const mountPanel = ($: any) =>
  $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PANE_PROPS, viewport: { columns: 72, rows: 60 } })

test('the panel hides an opencode failure whose task is already done', async ($, on) => {
  world(on, panelFiles('done'))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).not.toContain('[opencode]')
  expect(drawn).not.toContain('falhou: fallback para o developer')
  expect(drawn).not.toContain('27×')
  await ui.unmount()
})

test('the panel shows a failed opencode task in another state and drops the row when the task becomes done', async ($, on) => {
  const w = world(on, panelFiles('running'))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  const shown = JSON.stringify(await ui.drawn())
  expect(shown).toContain('[opencode]')
  expect(shown).toContain('27×')
  w.disk.set(M, JSON.stringify(closedMission('done')))
  await ui.press({ key: 'refresh' })
  const after = JSON.stringify(await ui.drawn())
  expect(after).not.toContain('[opencode]')
  expect(after).not.toContain('27×')
  await ui.unmount()
})

const orphanFiles = (endedAt: number) => ({
  ...panelFiles('running'),
  '.rethinking/missions/current.json': { id: stampOf(NOW - 3_600_000), goal: 'Pesquisa', status: 'running', tasks: { '7': 'running' }, decided: [] },
  '.rethinking/plan/tarefa-7.resultado.json': { id: 'q1', agent: 'developer', tools: 27, at: endedAt - 4000, endedAt, status: 'done', ok: false, fallback: true },
})

test('the panel drops an old opencode failure that no mission task carries', async ($, on) => {
  world(on, orphanFiles(NOW - 6 * 60_000))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).not.toContain('[opencode]')
  await ui.unmount()
})

test('the panel still shows a fresh opencode failure that no mission task carries', async ($, on) => {
  world(on, orphanFiles(NOW - 60_000))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).toContain('[opencode]')
  await ui.unmount()
})

test('a drawn opencode failure with no task of its id leaves the panel once it is old', async ($, on) => {
  let now = NOW
  world(on, orphanFiles(NOW - 60_000), () => ({ value: now }))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).toContain('[opencode]')
  now = NOW + 5 * 60_000
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).not.toContain('[opencode]')
  await ui.unmount()
})

test('an old opencode failure stays while the task of its id is not done', async ($, on) => {
  world(on, panelFiles('running'), () => ({ value: NOW + 6 * 60_000 }))
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).toContain('[opencode]')
  await ui.unmount()
})

test('a reserved writer with a worktree refuses a second writer before the first appears in the list', async ($, on) => {
  const w = world(on, { [M]: mission({ tasks: writers }), [recordPath('1')]: worktree('1') }, undefined, { listSpawns: false })
  expect(await spawn($, '#1 a')).toContain('agentId')
  expect(await spawn($, '#2 b')).toContain('"deny"')
  expect(w.started()).toBe(1)
})

test('Edit on mission.json cannot mark a task done while its worktree record is pending', async ($, on) => {
  const tasks = [{ ...writers[0], state: 'running' }, writers[1]]
  const w = world(on, { [M]: mission({ tasks }), [recordPath('1')]: worktree('1') })
  const denied = await $.tool.call({ tool: 'Edit', file_path: `/proj/${M}`, old_string: '"state":"running"', new_string: '"state":"done"' } as never)
  expect((denied as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
  const allowed = await $.tool.call({ tool: 'Edit', file_path: `/proj/${M}`, old_string: '"title":"b"', new_string: '"title":"bb"' } as never)
  expect((allowed as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('when agent.list fails, Edit and Write by an rthk agent are refused and the lead still writes', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  w.failAgentList()
  for (const tool of ['Edit', 'Write']) {
    const refused = await $.tool.call({ tool, agentId: developer.agentId, file_path: '/proj/README.md', content: 'x' } as never)
    expect((refused as { deny?: string }).deny).toBeTruthy()
  }
  expect(w.toolCalls()).toBe(0)
  const lead = await $.tool.call({ tool: 'Write', file_path: '/proj/README.md', content: 'x' } as never)
  expect((lead as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('the worktree fence also covers MultiEdit and NotebookEdit', async ($, on) => {
  const w = world(on)
  w.agents.push({ id: 'd1', status: 'running', type: 'rthk:developer', cwd: '/proj/.rethinking/wt/1' })
  const call = async (tool: string, input: Record<string, unknown>) => ((await $.tool.call({ tool, agentId: 'd1', ...input } as never)) as { deny?: string }).deny

  expect(await call('MultiEdit', { file_path: '/proj/src/a.js', edits: [] })).toBeTruthy()
  expect(await call('NotebookEdit', { notebook_path: '/proj/notas.ipynb' })).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
  expect(await call('MultiEdit', { file_path: '/proj/.rethinking/wt/1/src/a.js', edits: [] })).toBeUndefined()
  expect(await call('NotebookEdit', { notebook_path: '/proj/.rethinking/wt/1/notas.ipynb' })).toBeUndefined()
  expect(w.toolCalls()).toBe(2)
})

test('a subagent cannot write the worktree records or patches of a task, the lead can', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  for (const file_path of ['/proj/.rethinking/plan/tarefa-1.wt.json', '/proj/.rethinking/plan/tarefa-1.patch']) {
    for (const tool of ['Edit', 'Write']) {
      const refused = await $.tool.call({ tool, agentId: developer.agentId, file_path, content: 'x' } as never)
      expect((refused as { deny?: string }).deny).toBeTruthy()
    }
  }
  expect(w.toolCalls()).toBe(0)
  const lead = await $.tool.call({ tool: 'Write', file_path: '/proj/.rethinking/plan/tarefa-1.wt.json', content: '{}' } as never)
  expect((lead as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

const CURRENT_MISSION = '.rethinking/missions/current.json'
const EVENTS = `${HISTORY}/events.jsonl`
const PROJETO = '.rethinking/projects/current.json'
const PR_SHA = '0123456789abcdef0123456789abcdef01234567'
const prAudit = (n: number, sha = PR_SHA) => ({
  [`.rethinking/plan/pr-audit-${n}.json`]: { verdict: 'PASS', headSha: sha, findings: [] },
})
const mergeCmd = (n: number | '' = 7) => `node plugins/rthk/scripts/merge-develop.mjs ${n}`.trim()
const eventsOf = (w: World) =>
  (w.disk.get(EVENTS) ?? '')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l) as Record<string, unknown>)
const activeMission = () => ({
  [M]: mission(),
  [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
  [EVENTS]: '',
})

test('CA7: o mod registra Bash visto fora de worktree e ignora worktree e background', async ($, on) => {
  const w = world(on, activeMission())
  const registrars = () => w.runs.filter(r => r.argv.includes('registrar'))
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(1)
  const call = registrars()[0]!
  expect(call.argv[0]).toBe('node')
  expect(call.argv[1]).toMatch(/scripts\/proof\.mjs$/)
  expect(call.argv[2]).toBe('registrar')
  expect(call.init?.cwd).toBe('/proj')
  expect(JSON.parse(call.init?.stdin ?? '{}')).toMatchObject({ kind: 'command', command: 'node --test', ok: true })
  expect(w.runs.filter(r => r.argv.includes('snapshot')).length).toBe(1)

  const tester = JSON.parse(await spawn($, 'testar', 'rthk:tester'))
  await $.tool.call({ tool: 'Bash', agentId: tester.agentId, command: 'node --test' } as never)
  expect(registrars().length).toBe(2)

  w.agents.push({ id: 'w1', status: 'running', type: 'rthk:developer', cwd: '/proj/.rethinking/wt/1' })
  await $.tool.call({ tool: 'Bash', agentId: 'w1', command: 'node --test' } as never)
  await $.tool.call({ tool: 'Bash', command: 'node --test', run_in_background: true } as never)
  expect(registrars().length).toBe(2)
})

test('CA10: Write ou Edit com done é recusado quando proof.mjs conferir sai com 1', async ($, on) => {
  let proofCode = 1
  const w = world(
    on,
    {
      [M]: mission(),
      [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
      [PROJETO]: { id: 'p-20261003-ab12' },
    },
    undefined,
    { exitCode: argv => (argv.includes('conferir') ? proofCode : 0) },
  )
  const done = mission({ status: 'done' })
  const write = async () =>
    ((await $.tool.call({ tool: 'Write', file_path: `/proj/${M}`, content: JSON.stringify(done) } as never)) as { deny?: string }).deny

  expect(await write()).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
  const conferir = w.runs.filter(r => r.argv.includes('conferir'))
  expect(conferir.length).toBe(1)
  expect(conferir[0]!.init?.cwd).toBe('/proj')
  expect(JSON.parse(conferir[0]!.init?.stdin ?? '{}').status).toBe('done')

  const edited = await $.tool.call({ tool: 'Edit', file_path: `/proj/${M}`, old_string: '"status":"running"', new_string: '"status":"done"' } as never)
  expect((edited as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(0)

  proofCode = 0
  expect(await write()).toBe(undefined)
  expect(w.toolCalls()).toBe(1)
})

test('CA9: sem projects/current.json, Write com done passa e conferir não roda', async ($, on) => {
  const w = world(
    on,
    {
      [M]: mission(),
      [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
      [EVENTS]: '',
    },
    undefined,
    { exitCode: argv => (argv.includes('conferir') ? 1 : 0) },
  )
  const done = mission({ status: 'done' })
  const result = await $.tool.call({ tool: 'Write', file_path: `/proj/${M}`, content: JSON.stringify(done) } as never)
  expect((result as { deny?: string }).deny).toBeUndefined()
  expect(w.runs.filter(r => r.argv.includes('conferir')).length).toBe(0)
  expect(w.toolCalls()).toBe(1)
})

test('CA10: erro de process.run ao conferir done em projeto recusa', async ($, on) => {
  const w = world(
    on,
    {
      [M]: mission(),
      [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
      [PROJETO]: { id: 'p-20261003-ab12' },
    },
    undefined,
    { processThrows: argv => argv.includes('conferir') },
  )
  const done = mission({ status: 'done' })
  const result = await $.tool.call({ tool: 'Write', file_path: `/proj/${M}`, content: JSON.stringify(done) } as never)
  expect((result as { deny?: string }).deny).toBeTruthy()
  expect(w.runs.filter(r => r.argv.includes('conferir')).length).toBe(1)
  expect(w.toolCalls()).toBe(0)
})

test('CRITICO: Bash com isError true envia ok false ao proof.mjs registrar', async ($, on) => {
  const w = world(on, activeMission(), undefined, {
    toolResult: () => ({ isError: true, result: 'error', text: 'comando falhou' }),
  })
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  const registrars = w.runs.filter(r => r.argv.includes('registrar'))
  expect(registrars.length).toBe(1)
  expect(JSON.parse(registrars[0]!.init?.stdin ?? '{}')).toMatchObject({ kind: 'command', command: 'node --test', ok: false })
})

test('CA12: escrita em evidence.jsonl e proof.mjs registrar são recusadas para lead e subagente', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  const evidence = '/proj/.rethinking/missions/20261003180000/evidence.jsonl'
  const call = async (tool: string, agentId: string | undefined, input: Record<string, unknown>) =>
    ((await $.tool.call({ tool, ...(agentId ? { agentId } : {}), ...input } as never)) as { deny?: string }).deny || ''

  for (const agentId of [undefined, developer.agentId]) {
    expect(await call('Write', agentId, { file_path: evidence, content: '{}' })).toBeTruthy()
    expect(await call('Edit', agentId, { file_path: evidence, old_string: 'a', new_string: 'b' })).toBeTruthy()
    expect(await call('Bash', agentId, { command: `echo x >> ${evidence}` })).toBeTruthy()
    expect(await call('Bash', agentId, { command: 'node plugins/rthk/scripts/proof.mjs registrar' })).toBeTruthy()
  }
  expect(w.toolCalls()).toBe(0)

  expect(await call('Bash', undefined, { command: 'node plugins/rthk/scripts/proof.mjs status' })).toBe('')
  expect(await call('Bash', developer.agentId, { command: `cat ${evidence}` })).toBe('')
  expect(w.toolCalls()).toBe(2)
})

test('CA12: com o hook falhando, escrever evidence.jsonl é recusado para lead e subagente', async ($, on) => {
  const w = world(on)
  const developer = JSON.parse(await spawn($, 'a'))
  w.failClock()
  const evidence = '/proj/.rethinking/missions/20261003180000/evidence.jsonl'
  const call = async (tool: string, agentId: string | undefined, input: Record<string, unknown>) =>
    ((await $.tool.call({ tool, ...(agentId ? { agentId } : {}), ...input } as never)) as { deny?: string }).deny || ''

  for (const agentId of [undefined, developer.agentId]) {
    expect(await call('Write', agentId, { file_path: evidence, content: '{}' })).toBeTruthy()
    expect(await call('Bash', agentId, { command: `echo x >> ${evidence}` })).toBeTruthy()
  }
  expect(w.toolCalls()).toBe(0)
})

test('CA16: recusa de despacho e de ferramenta grava violation com agent, tool e reason', async ($, on) => {
  const w = world(on, {
    [M]: mission(),
    [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
    [EVENTS]: '',
  })
  await spawn($, 'a')
  await spawn($, 'b')
  expect(await spawn($, 'c')).toContain('máximo 2')
  w.finish('g1')
  const tester = JSON.parse(await spawn($, 'testar', 'rthk:tester'))
  const refused = await $.tool.call({ tool: 'Bash', agentId: tester.agentId, command: 'echo x > a.js' } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()

  const events = eventsOf(w)
  const dispatch = events.find(e => e.type === 'violation' && String(e.reason).includes('máximo 2'))
  expect(dispatch).toBeTruthy()
  expect(dispatch!.agent).toBe('rthk:developer')
  expect(typeof dispatch!.tool).toBe('string')
  expect(String(dispatch!.tool).length).toBeGreaterThan(0)

  const tool = events.find(e => e.type === 'violation' && e.tool === 'Bash')
  expect(tool).toBeTruthy()
  expect(String(tool!.reason)).toContain('só lê')
  expect(typeof tool!.agent).toBe('string')
})

test('CA18: merge-develop é recusado sem PASS visto do pr-audit para o headSha', async ($, on) => {
  const w = world(on, { ...prAudit(7), ...prAudit(8, 'ffffffffffffffffffffffffffffffffffffffff') })
  const denied = async (n: number | '' = 7) =>
    ((await $.tool.call({ tool: 'Bash', command: mergeCmd(n) } as never)) as { deny?: string }).deny

  expect(await denied(7)).toBeTruthy()
  expect(await denied(8)).toBeTruthy()
  expect(await denied('')).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
})

test('CA18: PASS de rthk:developer não libera o merge', async ($, on) => {
  const sha = '2222222222222222222222222222222222222222'
  const w = world(on, { ...prAudit(11, sha) })
  const dev = JSON.parse(await spawn($, 'implementar', 'rthk:developer'))
  await $.turn.complete({ agentId: dev.agentId, answer: `PASS\nSHA: ${sha}\n` } as never)
  const denied = ((await $.tool.call({ tool: 'Bash', command: mergeCmd(11) } as never)) as { deny?: string }).deny
  expect(denied).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
})

test('CA18: PASS seguido de FAIL no mesmo SHA recusa o merge', async ($, on) => {
  const sha = '3333333333333333333333333333333333333333'
  const w = world(on, { ...prAudit(12, sha) })
  const audit = JSON.parse(await spawn($, 'auditar', 'rthk:pr-audit'))
  await $.turn.complete({ agentId: audit.agentId, answer: `PASS\nSHA: ${sha}\n` } as never)
  await $.turn.complete({ agentId: audit.agentId, answer: `FAIL\nSHA: ${sha}\n` } as never)
  const denied = ((await $.tool.call({ tool: 'Bash', command: mergeCmd(12) } as never)) as { deny?: string }).deny
  expect(denied).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
})

test('CA19: PASS visto do pr-audit libera o merge; falha de conferência recusa inclusive do lead', async ($, on) => {
  const w = world(on, { ...prAudit(7) })
  const audit = JSON.parse(await spawn($, 'auditar', 'rthk:pr-audit'))
  await $.turn.complete({ agentId: audit.agentId, answer: `PASS\nSHA: ${PR_SHA}\n` } as never)

  const allowed = await $.tool.call({ tool: 'Bash', command: mergeCmd(7) } as never)
  expect((allowed as { deny?: string }).deny).toBe(undefined)
  expect(w.toolCalls()).toBe(1)

  w.failRead('/proj/.rethinking/plan/pr-audit-7.json')
  const refused = await $.tool.call({ tool: 'Bash', command: mergeCmd(7) } as never)
  expect((refused as { deny?: string }).deny).toBeTruthy()
  expect(w.toolCalls()).toBe(1)
})

test('D7: executar o merge fora da forma única é recusado e ler o arquivo passa', async ($, on) => {
  const w = world(on, { ...prAudit(7) })
  const audit = JSON.parse(await spawn($, 'auditar', 'rthk:pr-audit'))
  await $.turn.complete({ agentId: audit.agentId, answer: `PASS\nSHA: ${PR_SHA}\n` } as never)
  const denied = async (command: string) =>
    ((await $.tool.call({ tool: 'Bash', command } as never)) as { deny?: string }).deny

  expect(await denied('cd plugins/rthk/scripts && node merge-develop.mjs 7')).toBeTruthy()
  expect(await denied('node plugins/rthk/scripts/merge-develop.mjs 7 && echo ok')).toBeTruthy()
  expect(await denied('node "${CLAUDE_PLUGIN_ROOT}"/scripts/merge-develop.mjs 7 && echo ok')).toBeTruthy()
  expect(await denied('cat plugins/rthk/scripts/merge-develop.mjs')).toBe(undefined)
  expect(w.toolCalls()).toBe(1)
})

test('D7: quando o hook falha, o .catch recusa executar o merge e deixa ler o arquivo', async ($, on) => {
  const w = world(on)
  w.failClock()
  const denied = await $.tool.call({ tool: 'Bash', command: 'bash -c \'node plugins/rthk/scripts/merge-develop.mjs 7\'' } as never)
  expect((denied as { deny?: string }).deny).toBeTruthy()
  const cat = await $.tool.call({ tool: 'Bash', command: 'cat plugins/rthk/scripts/merge-develop.mjs' } as never)
  expect((cat as { deny?: string }).deny).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('CA14: aprovação paralelo vencida não libera quatro agentes', async ($, on) => {
  const w = world(on, {
    [M]: mission({ approvals: [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', until: '2000-01-01T00:00:00.000Z' }] }),
  })
  await spawn($, 'a')
  await spawn($, 'b')
  expect(await spawn($, 'c')).toContain('máximo 2')
  expect(w.started()).toBe(2)
})

test('CA14: aprovação paralelo de outra missão não libera quatro agentes', async ($, on) => {
  const w = world(on, {
    [M]: mission({ approvals: [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', scope: 'outra-missão' }] }),
  })
  await spawn($, 'a')
  await spawn($, 'b')
  expect(await spawn($, 'c')).toContain('máximo 2')
  expect(w.started()).toBe(2)
})

test('CA14: aprovação orcamento vencida não eleva o teto de despachos', async ($, on) => {
  const w = world(on, {
    [M]: mission({ approvals: [{ id: 'orcamento', action: 'mais despachos', decision: 'approved', until: '2000-01-01T00:00:00.000Z' }] }),
    '.rethinking/budget.json': { goal: 'g', despachos: 1, teto: 1 },
    [CURRENT_MISSION]: { id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] },
    [EVENTS]: '',
  })
  await spawn($, 'a')
  w.finish('g1')
  expect(await spawn($, 'b')).toContain('orçamento')
  expect(w.started()).toBe(1)
})

test('CA14: aprovação paralelo válida ainda libera quatro agentes', async ($, on) => {
  const w = world(on, {
    [M]: mission({ approvals: [{ id: 'paralelo', action: 'rodar em paralelo', decision: 'approved', until: '2999-01-01T00:00:00.000Z' }] }),
  })
  for (const d of ['a', 'b', 'c', 'd']) await spawn($, d)
  expect(w.started()).toBe(4)
  expect(await spawn($, 'e')).toContain('máximo 4')
})

test('Bash do lead fora da raiz ou com cd não é registrado até voltar', async ($, on) => {
  const w = world(on, activeMission(), undefined, { stdout: argv => (argv.includes('snapshot') ? 'hash123' : '') })
  const registrars = () => w.runs.filter(r => r.argv.includes('registrar'))
  await $.tool.call({ tool: 'Bash', command: 'cd sub' } as never)
  expect(registrars().length).toBe(0)
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(0)
  await $.tool.call({ tool: 'Bash', command: 'cd $ALVO' } as never)
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(0)
  await $.tool.call({ tool: 'Bash', command: 'cd /proj' } as never)
  await $.tool.call({ tool: 'Bash', command: "eval 'cd sub'" } as never)
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(0)
  await $.tool.call({ tool: 'Bash', command: 'cd /proj' } as never)
  await $.tool.call({ tool: 'Bash', command: '$CD sub' } as never)
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(0)
  await $.tool.call({ tool: 'Bash', command: 'cd /proj' } as never)
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(registrars().length).toBe(1)
})

test('Bash cujo resultado indica segundo plano não é registrado', async ($, on) => {
  const w = world(on, activeMission(), undefined, {
    stdout: argv => (argv.includes('snapshot') ? 'hash123' : ''),
    toolResult: () => ({ result: { backgroundTaskId: 'bg1' }, text: 'ok' }),
  })
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(w.runs.filter(r => r.argv.includes('registrar')).length).toBe(0)
})

test('Bash envia o snapshot tirado antes do comando como antes', async ($, on) => {
  const order: string[] = []
  const w = world(on, activeMission(), undefined, {
    stdout: argv => {
      const kind = argv.includes('snapshot') ? 'snapshot' : argv.includes('registrar') ? 'registrar' : 'other'
      order.push(kind)
      return argv.includes('snapshot') ? 'hash-abc\n' : ''
    },
    toolResult: () => {
      order.push('tool')
      return { result: 'ok', text: 'ok' }
    },
  })
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  expect(order).toEqual(['snapshot', 'tool', 'registrar'])
  const registrar = w.runs.find(r => r.argv.includes('registrar'))!
  expect(JSON.parse(registrar.init?.stdin ?? '{}').antes).toBe('hash-abc')
})

test('snapshot com falha ou vazio envia antes vazio', async ($, on) => {
  const w = world(on, activeMission(), undefined, {
    stdout: argv => (argv.includes('snapshot') ? 'hash-abc' : ''),
    exitCode: argv => (argv.includes('snapshot') ? 1 : 0),
  })
  await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
  const registrar = w.runs.find(r => r.argv.includes('registrar'))!
  expect(JSON.parse(registrar.init?.stdin ?? '{}').antes).toBe('')
})

test('revisor e security guardam o snapshot do despacho e o enviam ao registrar', async ($, on) => {
  const w = world(on, activeMission(), undefined, { stdout: argv => (argv.includes('snapshot') ? 'snap-turn\n' : '') })
  for (const [type, kind] of [['rthk:reviewer', 'review'], ['rthk:security', 'security']] as const) {
    const agent = JSON.parse(await spawn($, `revisar ${kind}`, type))
    await $.turn.complete({ agentId: agent.agentId, answer: 'CA1 | sim' } as never)
    const registrar = w.runs.filter(r => r.argv.includes('registrar')).at(-1)!
    expect(JSON.parse(registrar.init?.stdin ?? '{}')).toMatchObject({ kind, antes: 'snap-turn' })
  }
})

test('veredito de revisor em worktree é ignorado', async ($, on) => {
  const w = world(
    on,
    {
      ...activeMission(),
      [M]: mission({ tasks: [{ id: 'r', title: 'revisar', agent: 'reviewer', state: 'running' }] }),
      [recordPath('r')]: worktree('r'),
    },
    undefined,
    { stdout: argv => (argv.includes('snapshot') ? 'snap-wt' : '') },
  )
  const reviewer = JSON.parse(await spawn($, '#r revisar', 'rthk:reviewer'))
  expect(w.runs.filter(r => r.argv.includes('snapshot')).length).toBe(0)
  await $.turn.complete({ agentId: reviewer.agentId, answer: 'CA1 | sim' } as never)
  expect(w.runs.filter(r => r.argv.includes('registrar')).length).toBe(0)
})

test('reason do violation passa por safeCommand', async ($, on) => {
  const secret = ['ghp', 'a'.repeat(20)].join('_')
  const w = world(on, activeMission(), undefined, {
    toolResult: e => (String(e.command).includes('token=segredo123') ? { deny: 'negado token=segredo123' } : { result: 'ok', text: 'ok' }),
  })
  const tester = JSON.parse(await spawn($, 'testar', 'rthk:tester'))
  await $.tool.call({ tool: 'Bash', agentId: tester.agentId, command: `git push https://${secret}@github.com/x/y.git` } as never)
  await $.tool.call({ tool: 'Bash', command: 'echo token=segredo123' } as never)
  const violations = eventsOf(w).filter(e => e.type === 'violation')
  expect(violations.length).toBeGreaterThanOrEqual(2)
  for (const v of violations) {
    expect(String(v.reason)).not.toContain(secret)
    expect(String(v.reason)).not.toContain('segredo123')
  }
  expect(violations.some(v => String(v.reason).includes('***'))).toBe(true)
})

test('merge é recusado se o cwd do lead não for a raiz ou for desconhecido', async ($, on) => {
  const w = world(on, { ...prAudit(7) })
  const audit = JSON.parse(await spawn($, 'auditar', 'rthk:pr-audit'))
  await $.turn.complete({ agentId: audit.agentId, answer: `PASS\nSHA: ${PR_SHA}\n` } as never)
  const denied = async (command: string) =>
    ((await $.tool.call({ tool: 'Bash', command } as never)) as { deny?: string }).deny

  expect(await denied('node plugins/rthk/scripts/merge-develop.mjs 7')).toBe(undefined)
  await denied('cd sub')
  expect(await denied('node plugins/rthk/scripts/merge-develop.mjs 7')).toBeTruthy()
  await denied('cd /proj')
  expect(await denied('node plugins/rthk/scripts/merge-develop.mjs 7')).toBe(undefined)
  await denied('{ cd sub; }')
  expect(await denied('node plugins/rthk/scripts/merge-develop.mjs 7')).toBeTruthy()
})

test('cd dentro de bloco ou condição torna o cwd do lead desconhecido', async ($, on) => {
  const w = world(on, activeMission(), undefined, { stdout: argv => (argv.includes('snapshot') ? 'hash123' : '') })
  const registrars = () => w.runs.filter(r => r.argv.includes('registrar'))
  for (const command of ['{ cd sub; }', 'if x; then cd sub; fi']) {
    await $.tool.call({ tool: 'Bash', command: 'cd /proj' } as never)
    await $.tool.call({ tool: 'Bash', command } as never)
    await $.tool.call({ tool: 'Bash', command: 'node --test' } as never)
    expect(registrars().length).toBe(0)
  }
})

test('achado do security em worktree é registrado; só o veredito de revisão é ignorado', async ($, on) => {
  const w = world(
    on,
    {
      ...activeMission(),
      [M]: mission({
        tasks: [
          { id: 'r', title: 'revisar', agent: 'reviewer', state: 'running' },
          { id: 's', title: 'segurança', agent: 'security', state: 'running' },
        ],
      }),
      [recordPath('r')]: worktree('r'),
      [recordPath('s')]: worktree('s'),
    },
    undefined,
    { stdout: argv => (argv.includes('snapshot') ? 'snap-wt' : '') },
  )
  const reviewer = JSON.parse(await spawn($, '#r revisar', 'rthk:reviewer'))
  const security = JSON.parse(await spawn($, '#s segurança', 'rthk:security'))
  await $.turn.complete({ agentId: reviewer.agentId, answer: 'CA1 | sim' } as never)
  expect(w.runs.filter(r => r.argv.includes('registrar')).length).toBe(0)
  await $.turn.complete({ agentId: security.agentId, answer: '[CRITICO|alta] src/a.ts — falha' } as never)
  const registrars = w.runs.filter(r => r.argv.includes('registrar'))
  expect(registrars.length).toBe(1)
  expect(JSON.parse(registrars[0]!.init?.stdin ?? '{}')).toMatchObject({ kind: 'security' })
})

const APPROVALS = '.rethinking/approvals.jsonl'
const LINE_A = '[a1] Aprovar a spec'
const LINE_P = '[paralelo] rodar 3 tarefas juntas (libera: até 4 agentes rthk ao mesmo tempo)'
const questionOf = (...lines: string[]) => [...lines, 'Aprovar?'].join('\n')
const OPTIONS = [
  { label: 'Aprovar', description: 'Libera o que está nas linhas' },
  { label: 'Rejeitar', description: 'Não libera' },
  { label: 'Ajustar', description: 'Não libera; diga o que mudar' },
]
const askInput = (question: string, options = OPTIONS) => ({ tool: 'AskUserQuestion', questions: [{ question, header: 'Aprovação', multiSelect: false, options }] })
const answered = (question: string, answer = 'Aprovar', over: Record<string, unknown> = {}, options = OPTIONS) => ({
  result: { questions: askInput(question, options).questions, answers: { [question]: answer }, ...over },
  text: 'ok',
})
const a1 = { id: 'a1', action: 'Aprovar a spec' }
const par = { id: 'paralelo', action: 'rodar 3 tarefas juntas' }
const approving = (decision: string, ...items: Record<string, unknown>[]) => JSON.stringify(mission({ approvals: items.map(a => ({ ...a, decision })) }))
const denyOf = async ($: any, call: Record<string, unknown>) => ((await $.tool.call(call as never)) as { deny?: string }).deny
const writeApproved = ($: any, items: Record<string, unknown>[] = [a1], over: Record<string, unknown> = {}) =>
  denyOf($, { tool: 'Write', file_path: `/proj/${M}`, content: approving('approved', ...items), ...over })

const askWorld = (on: any, surfaces?: () => string[]) => {
  const reply: { next?: Record<string, unknown> } = {}
  const w = world(on, { [M]: approving('pending', a1, par) }, undefined, {
    toolResult: e => (e.tool === 'AskUserQuestion' ? reply.next : undefined),
    surfaces,
  })
  return { w, reply }
}

test('CA1: sem resposta registrada, Write, Edit e MultiEdit com approved são recusados, com a pergunta exata', async ($, on) => {
  const { w } = askWorld(on)
  const developer = JSON.parse(await spawn($, 'a'))
  const edit = { old_string: '"decision":"pending"', new_string: '"decision":"approved"' }
  expect(await writeApproved($)).toContain(questionOf(LINE_A))
  expect(await writeApproved($, [a1], { agentId: developer.agentId })).toContain(questionOf(LINE_A))
  expect(await writeApproved($, [a1], { file_path: '/proj/.rethinking/./mission.json' })).toContain(questionOf(LINE_A))
  expect(await writeApproved($, [a1], { file_path: '/proj/.rethinking/plan/../mission.json' })).toContain(questionOf(LINE_A))
  expect(await denyOf($, { tool: 'Edit', file_path: `/proj/${M}`, ...edit })).toContain(questionOf(LINE_A))
  expect(await denyOf($, { tool: 'MultiEdit', file_path: `/proj/${M}`, edits: [edit] })).toContain(questionOf(LINE_A))
  expect(w.toolCalls()).toBe(0)
})

test('CA2: Aprovar na pergunta canônica libera exatamente os ids listados', async ($, on) => {
  const { w, reply } = askWorld(on)
  const question = questionOf(LINE_A, LINE_P)
  reply.next = answered(question)
  expect(await denyOf($, askInput(question))).toBeUndefined()
  const records = (w.disk.get(APPROVALS) ?? '').trim().split('\n').map(l => JSON.parse(l))
  expect(records).toEqual([
    { at: NOW, goal: 'g', line: LINE_A, answer: 'Aprovar' },
    { at: NOW, goal: 'g', line: LINE_P, answer: 'Aprovar' },
  ])
  expect(await writeApproved($, [a1, par])).toBeUndefined()
  expect(await writeApproved($, [a1, par, { id: 'critico', action: 'apagar tudo' }])).toContain('[critico]')
})

test('CA2: sem missão no disco, a resposta não é registrada', async ($, on) => {
  const question = questionOf(LINE_A)
  const w = world(on, {}, undefined, { toolResult: () => answered(question) })
  await $.tool.call(askInput(question) as never)
  expect(w.disk.get(APPROVALS)).toBe(undefined)
})

test('resposta sem missão com goal no disco avisa o usuário que não foi registrada', async ($, on) => {
  const toasts: string[] = []
  const question = questionOf(LINE_A)
  const w = world(on, {}, undefined, { toolResult: () => answered(question), onToast: e => toasts.push(JSON.stringify(e)) })
  await $.tool.call(askInput(question) as never)
  w.disk.set(M, '{"status":"running"}')
  await $.tool.call(askInput(question) as never)
  expect(toasts.filter(t => t.includes('não foi registrada')).length).toBe(2)
  expect(w.disk.get(APPROVALS)).toBe(undefined)
})

test('CA4: AskUserQuestion com answers ou annotations na entrada é recusado antes de rodar', async ($, on) => {
  const { w } = askWorld(on)
  const question = questionOf(LINE_A)
  expect(await denyOf($, { ...askInput(question), answers: { [question]: 'Aprovar' } })).toContain('answers')
  expect(await denyOf($, { ...askInput(question), annotations: { [question]: { notes: 'x' } } })).toContain('answers')
  expect(w.toolCalls()).toBe(0)
  expect(await denyOf($, { ...askInput(question), answers: {}, annotations: {} })).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('CA4: com o hook falhando, pergunta pré-preenchida e escrita em mission.json são recusadas', async ($, on) => {
  const { w } = askWorld(on)
  w.failClock()
  const question = questionOf(LINE_A)
  expect(await denyOf($, { ...askInput(question), answers: { [question]: 'Aprovar' } })).toBeTruthy()
  expect(await writeApproved($)).toBeTruthy()
  expect(await denyOf($, { tool: 'Edit', file_path: `/proj/${M}`, old_string: 'pending', new_string: 'approved' })).toBeTruthy()
  expect(w.toolCalls()).toBe(0)
  expect(await denyOf($, askInput(question))).toBeUndefined()
  expect(w.toolCalls()).toBe(1)
})

test('CA5: resposta que não conta não libera a aprovação', async ($, on) => {
  let surfaces = ['terminal']
  const { reply } = askWorld(on, () => surfaces)
  const question = questionOf(LINE_A)
  const other = OPTIONS.slice(0, 2)
  const cases: [string, Record<string, unknown>, Record<string, unknown>?][] = [
    ['afkTimeoutMs', answered(question, 'Aprovar', { afkTimeoutMs: 60_000 })],
    ['followUp', answered(question, 'Aprovar', { followUp: 'x' })],
    ['response', answered(question, 'Aprovar', { response: 'x' })],
    ['Rejeitar', answered(question, 'Rejeitar')],
    ['Ajustar', answered(question, 'Ajustar')],
    ['outras opções', answered(question, 'Aprovar', {}, other)],
    ['isError', { ...answered(question), isError: true }],
    ['deny', { deny: 'não' }],
    ['subagente', answered(question), { agentId: 'x1' }],
  ]
  for (const [name, result, over] of cases) {
    reply.next = result
    await $.tool.call({ ...askInput(question), ...over } as never)
    expect({ name, refused: Boolean(await writeApproved($)) }).toEqual({ name, refused: true })
  }
  surfaces = []
  reply.next = answered(question)
  await $.tool.call(askInput(question) as never)
  expect(await writeApproved($)).toContain('Sem tela')
})

test('CA5: a última resposta vale: Rejeitar depois de Aprovar volta a recusar', async ($, on) => {
  const { reply } = askWorld(on)
  const question = questionOf(LINE_A)
  reply.next = answered(question)
  await $.tool.call(askInput(question) as never)
  expect(await writeApproved($)).toBeUndefined()
  reply.next = answered(question, 'Rejeitar')
  await $.tool.call(askInput(question) as never)
  expect(await writeApproved($)).toBeTruthy()
})

test('o painel manda responder na pergunta da tela, não no chat', async ($, on) => {
  world(on, { [M]: mission({ approvals: [{ id: 'a1', action: 'Aprovar a spec', reason: 'r', impact: 'i', recommendation: 'x' }] }) })
  const ui = await mountPanel($)
  await ui.press({ key: 'refresh' })
  const out = JSON.stringify(await ui.drawn())
  expect(out).toContain('pergunta na tela')
  expect(out).not.toContain('Responda no chat')
  await ui.unmount()
})

test('falha ao gravar o registro da aprovação aparece para o usuário e no histórico', async ($, on) => {
  const toasts: string[] = []
  const question = questionOf(LINE_A)
  const w = world(on, { [M]: approving('pending', a1), [CURRENT_MISSION]: activeMission()[CURRENT_MISSION], [EVENTS]: '' }, undefined, {
    toolResult: () => answered(question),
    writeThrows: path => path.endsWith('approvals.jsonl'),
    onToast: e => toasts.push(JSON.stringify(e)),
  })
  await $.tool.call(askInput(question) as never)
  expect(toasts.join()).toContain('não foi possível gravar a sua resposta')
  expect(eventsOf(w)).toContainEqual(expect.objectContaining({ type: 'violation', tool: 'AskUserQuestion' }))
})

test('CA7: o que já está approved no disco passa sem registro na mesma missão, e não em outra', async ($, on) => {
  const w = world(on, { [M]: approving('approved', a1) })
  const write = { tool: 'Write', file_path: `/proj/${M}` }
  expect(await denyOf($, { ...write, content: approving('approved', a1) })).toBeUndefined()
  expect(await denyOf($, { tool: 'Edit', file_path: `/proj/${M}`, old_string: '"status":"running"', new_string: '"status":"blocked"' })).toBeUndefined()
  expect(w.toolCalls()).toBe(2)
  const other = JSON.stringify({ ...JSON.parse(approving('approved', a1)), goal: 'outro' })
  expect(await denyOf($, { ...write, content: other })).toContain(questionOf(LINE_A))
  expect(w.toolCalls()).toBe(2)
  expect(w.disk.get(APPROVALS)).toBe(undefined)
})

test('CA2: depois de Aprovar na pergunta, o Edit de pending para approved passa', async ($, on) => {
  const question = questionOf(LINE_A)
  const w = world(on, { [M]: approving('pending', a1) }, undefined, {
    toolResult: e => (e.tool === 'AskUserQuestion' ? answered(question) : undefined),
  })
  const edit = { tool: 'Edit', file_path: `/proj/${M}`, old_string: '"decision":"pending"', new_string: '"decision":"approved"' }
  expect(await denyOf($, edit)).toContain(question)
  expect(await denyOf($, askInput(question))).toBeUndefined()
  expect(await denyOf($, edit)).toBeUndefined()
  expect(w.toolCalls()).toBe(2)
})
