import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const RUN = { command: 'rthk', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }
const PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }

const baseline = (on: (name: string, handler: unknown) => void) => {
  on('clock.every', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
}

// Guard: a failure in the panel's own bookkeeping after the tool ran must not run the tool again.
test('a panel failure after a tool call does not run the tool twice', async ($, on) => {
  let ran = 0
  let broken = false
  baseline(on as never)
  on('clock.now', (() => {
    if (broken) throw new Error('clock failed')
    return { value: NOW }
  }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'a1' }) as never)
  on('tool.call', () => {
    ran++
    broken = true
    return { result: 'ok', text: 'done' }
  })

  await $.agent.spawn({ prompt: 'go', description: 'Work', subagentType: 'Explore', tool_use_id: 'tu1' } as never)
  await $.tool.call({ tool: 'Agent', tool_use_id: 'tu1', agentId: undefined } as never)
  expect(ran).toBe(1)
})

// Guard: a poll overlapping a tool call must keep that call's count.
test('a poll keeps a tool call recorded while it was running', async ($, on) => {
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [{ id: 'a1', description: 'Work', type: 'Explore', status: 'running', name: 'worker' }] }) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)

  await $.command.run(RUN as never)
  await Promise.all([$.command.run(RUN as never), $.tool.call({ tool: 'Read', agentId: 'a1', file_path: '/x' } as never)])
  const ui = await $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('1 chamadas')
  await ui.unmount()
})

// Guard: the docs agent is refused outside *.md and .env.example, and the call never reaches the tool.
test('the docs agent cannot write outside Markdown and .env.example', async ($, on) => {
  let reached = 0
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'd1' }) as never)
  on('tool.call', () => {
    reached++
    return { result: 'ok', text: 'ok' }
  })

  await $.agent.spawn({ prompt: 'go', description: 'Docs', subagentType: 'rthk:docs', tool_use_id: 'tu9' } as never)
  const refused = await $.tool.call({ tool: 'Write', agentId: 'd1', file_path: '/p/.env', content: 'X=1' } as never)
  expect(JSON.stringify(refused)).toContain('só edita arquivos .md e .env.example')
  const refusedSrc = await $.tool.call({ tool: 'Edit', agentId: 'd1', file_path: '/p/src/a.ts' } as never)
  expect(JSON.stringify(refusedSrc)).toContain('recusado')
  await $.tool.call({ tool: 'Write', agentId: 'd1', file_path: '/p/README.md', content: '# x' } as never)
  await $.tool.call({ tool: 'Edit', agentId: 'd1', file_path: '/p/.env.example' } as never)
  await $.tool.call({ tool: 'Write', file_path: '/p/src/a.ts', content: 'x' } as never)
  // README.md and .env.example (docs agent) plus src/a.ts (lead, no agentId): the two refusals never reached the tool.
  expect(reached).toBe(3)
})

// The limit is enforced by the mod, and what happened is kept per mission on disk.
test('a third rthk agent is refused and the mission history records it', async ($, on) => {
  const disk = new Map<string, string>()
  const key = (path: string) => path.slice(path.indexOf('.rethinking'))
  let started = 0
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: Array.from({ length: started }, (_, i) => ({ id: `a${i}`, description: 'w', type: 'rthk:developer', status: 'running' })) }) as never)
  on('agent.spawn', () => ({ model: 'claude-sonnet-5-6', agentId: `a${started++}` }) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  // An empty answer stands for a missing file: the mod reads it as "nothing there yet".
  on('fs.read', ((_: unknown, e: { path: string }) => ({ value: disk.get(key(e.path)) ?? '' })) as never)
  on('fs.write', ((_: unknown, e: { path: string; text: string }) => {
    disk.set(key(e.path), e.text)
    return { value: undefined }
  }) as never)

  const mission = { goal: 'Missão A', status: 'running', tasks: [], approvals: [] }
  await $.tool.call({ tool: 'Write', file_path: '/p/.rethinking/mission.json', content: JSON.stringify(mission) } as never)
  const spawn = () => $.agent.spawn({ prompt: 'go', description: 'Work', subagentType: 'rthk:developer', tool_use_id: 'tu' } as never)
  await spawn()
  await spawn()
  const third = await spawn()
  expect(JSON.stringify(third)).toContain('máximo 2')
  expect(started).toBe(2)

  const log = () => [...disk].find(([path]) => path.endsWith('events.jsonl'))![1].trim().split('\n').map(l => JSON.parse(l))
  expect(log().map(e => e.type)).toEqual(['mission', 'spawn', 'spawn', 'violation'])
  const violation = log().find(e => e.type === 'violation')
  expect(violation).toMatchObject({ agent: 'rthk:developer', reason: expect.stringContaining('máximo 2') })
  expect(typeof violation.tool).toBe('string')

  // What the agent ran and what it reported are both kept, for result-check.mjs to compare.
  await $.tool.call({ tool: 'Bash', agentId: 'a0', command: 'node --test' } as never)
  await $.turn.complete({ agentId: 'a0', answer: 'feito\n```json\n{"status":"done","files":[],"tests":[],"unverified":[]}\n```' } as never)
  expect(log().find(e => e.type === 'command')).toMatchObject({ id: 'a0', command: 'node --test', ok: true })
  const saved = JSON.parse([...disk].find(([path]) => path.endsWith('resultados/a0.json'))![1])
  expect(saved.agent).toBe('rthk:developer')
  expect(saved.result.status).toBe('done')
})

test('a task waits for its dependency and the mission stops at its budget', async ($, on) => {
  const disk = new Map<string, string>([
    ['.rethinking/mission.json', JSON.stringify({ goal: 'g', status: 'running', tasks: [{ id: '1', state: 'running' }, { id: '2', state: 'pending', depends: ['1'] }] })],
    ['.rethinking/budget.json', JSON.stringify({ goal: 'g', despachos: 1, teto: 1 })],
    ['.rethinking/missions/current.json', JSON.stringify({ id: '20261003180000', goal: 'g', status: 'running', tasks: {}, decided: [] })],
  ])
  const key = (path: string) => path.slice(path.indexOf('.rethinking'))
  let started = 0
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('fs.read', (($: unknown, e: { path: string }) => ({ value: disk.get(key(e.path)) ?? '' })) as never)
  on('fs.write', (($: unknown, e: { path: string; text: string }) => {
    disk.set(key(e.path), e.text)
    return { value: undefined }
  }) as never)
  on('agent.spawn', (() => ({ model: 'claude-haiku-5-5', agentId: `x${++started}` })) as never)

  const spawn = (description: string) => $.agent.spawn({ prompt: 'go', description, subagentType: 'rthk:developer', tool_use_id: description } as never)
  expect(JSON.stringify(await spawn('#2 depois'))).toContain('depende de #1')
  await spawn('#1 primeiro')
  expect(JSON.stringify(await spawn('#1 de novo'))).toContain('orçamento da missão estourado')
  expect(started).toBe(1)
})

test('a read-only agent cannot write through Bash', async ($, on) => {
  let reached = 0
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 't1' }) as never)
  on('tool.call', () => {
    reached++
    return { result: 'ok', text: 'ok' }
  })

  await $.agent.spawn({ prompt: 'go', description: 'Test', subagentType: 'rthk:tester', tool_use_id: 'tu2' } as never)
  const refused = await $.tool.call({ tool: 'Bash', agentId: 't1', command: 'echo x > a.js' } as never)
  expect(JSON.stringify(refused)).toContain('só lê')
  await $.tool.call({ tool: 'Bash', agentId: 't1', command: 'node --test' } as never)
  expect(reached).toBe(1)
})
