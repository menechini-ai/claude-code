/** Dispatch enforcement, driven through the real hook: what the mod refuses, whatever the model says. */
import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const HISTORY = '.rethinking/missions/20261003180000'

type World = { disk: Map<string, string>; agents: { id: string; status: string; type: string; cwd?: string }[]; started: () => number; first: Promise<void>; hold: (path: string, calls: number[]) => () => void; finish: (id: string) => void; failClock: () => void; failAgentList: () => void; toolCalls: () => number }

const world = (on: any, files: Record<string, unknown> = {}, clock = () => ({ value: NOW }), opts: { listSpawns?: boolean } = {}): World => {
  const disk = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))
  const agents: World['agents'] = []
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
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.now', () => {
    if (broken) throw new Error('clock failed')
    return clock()
  })
  on('tool.call', () => {
    calls++
    return { result: 'ok', text: 'ok' }
  })
  on('session.root', () => ({ value: '/proj' }))
  on('agent.list', () => {
    if (listFails) throw new Error('agent list failed')
    return { value: (listSpawns ? agents : []).map(a => ({ ...a, cwd: a.cwd ?? '/proj', description: a.id, name: a.id })) }
  })
  on('fs.list', (_$: unknown, e: { path: string }) => {
    const dir = `${key(e.path)}/`
    return { value: [...disk.keys()].filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/')).map(k => ({ name: k.slice(dir.length), kind: 'file' })) }
  })
  on('fs.read', async (_$: unknown, e: { path: string }) => {
    for (const h of held) if (key(e.path) === h.path && h.calls.includes(++h.seen)) await h.gate
    return { value: disk.get(key(e.path)) ?? '' }
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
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
    first,
    started: () => agents.length,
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
