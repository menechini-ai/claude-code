import { expect, test } from 'claude-code/testing'

import { opencodeAgent, fileOf, waitingOn, parseMission, pendingApprovals, progress, finish, labelOf, peakConcurrency, reconcile, resolve, summary, toolEnd, toolStart, tree, upsert } from './model'

const T = 1_000_000

test('tree nests agents under whoever spawned them', async () => {
  let list = upsert([], 'a', T, { label: 'research', type: 'Explore' })
  list = upsert(list, 'b', T + 10, { label: 'build', type: 'general-purpose' })
  list = upsert(list, 'c', T + 20, { label: 'sub', type: 'Explore', parentId: 'b' })
  const rows = tree(list)
  expect(rows.map(r => `${r.depth}:${r.agent.id}`)).toEqual(['0:a', '0:b', '1:c'])
  expect(rows[0]!.last).toBe(false)
  expect(rows[2]!.trail).toEqual([false])
})

test('tool calls set what an agent is doing, unknown loops get a row', async () => {
  let list = toolStart([], 'w1', 'Read', labelOf('Read', { file_path: '/x/y/app.ts' }), T)
  expect(list[0]!.doing).toBe('reading app.ts')
  expect(list[0]!.busy).toBe(true)
  list = toolEnd(list, 'w1', false, T + 5)
  expect(list[0]!.errors).toBe(1)
  expect(list[0]!.busy).toBe(false)
})

test('reconcile marks finished agents once and keeps names', async () => {
  const start = upsert([], 'a', T, { label: 'research' })
  const one = reconcile(start, [{ id: 'a', description: 'research', type: 'Explore', status: 'completed', name: 'scout' }], T + 9000)
  expect(one.finished.length).toBe(1)
  expect(one.agents[0]!.name).toBe('scout')
  expect(one.agents[0]!.endedAt).toBe(T + 9000)
  const two = reconcile(one.agents, [{ id: 'a', description: 'research', type: 'Explore', status: 'completed' }], T + 12000)
  expect(two.finished.length).toBe(0)
})

test('summary counts live/done/failed and peak parallelism', async () => {
  let list = upsert([], 'a', T, {})
  list = upsert(list, 'b', T + 10, {})
  list = upsert(list, 'c', T + 30, {})
  list = finish(list, 'a', 'completed', T + 20)
  list = finish(list, 'c', 'failed', T + 40)
  const s = summary(list, T + 50)
  expect([s.live, s.done, s.failed]).toEqual([1, 1, 1])
  expect(peakConcurrency(list, T + 50)).toBe(2)
})

test('resolve maps names and the lead', async () => {
  const list = upsert([], 'id9', T, { name: 'researcher' })
  expect(resolve(list, 'researcher')).toBe('id9')
  expect(resolve(list, 'team-lead')).toBe('main')
})

test('mission file: parse, progress and pending approvals', async () => {
  expect(parseMission('not json')).toBe(null)
  expect(parseMission('{"tasks":[]}')).toBe(null)
  const m = parseMission(
    JSON.stringify({
      goal: 'Corrigir login',
      status: 'running',
      tasks: [{ title: 'a', state: 'done' }, { title: 'b', state: 'weird' }],
      approvals: [{ action: 'push', decision: 'approved' }, { action: 'deploy', reason: 'r', impact: 'i', recommendation: 'x' }],
    }),
  )!
  expect(m.tasks[1]!.state).toBe('pending')
  expect(progress(m, 10)).toEqual({ done: 1, total: 2, bar: '█████░░░░░' })
  expect(pendingApprovals(m).map(a => a.action)).toEqual(['deploy'])
})

test('mission file: the panel ignores the orchestrator-only rulings field', async () => {
  const m = parseMission(JSON.stringify({ goal: 'g', status: 'blocked', tasks: [{ title: 'a', state: 'running' }], rulings: ['x — y — custo se errado: z'] }))!
  expect(m.status).toBe('blocked')
  expect(m.tasks).toHaveLength(1)
  expect('rulings' in m).toBe(false)
})

test('dependencies hold a task back and edits record files once', async () => {
  const m = parseMission(JSON.stringify({ goal: 'g', tasks: [{ id: '1', title: 'a', state: 'running' }, { id: '2', title: 'b', depends: ['1', 'x'] }] }))!
  expect(waitingOn(m, m.tasks[1]!)).toEqual(['1', 'x'])
  expect(fileOf('Read', { file_path: '/a' })).toBe(undefined)
  let list = toolStart([], 'w', 'Edit', 'editing a', T, fileOf('Edit', { file_path: '/p/a.ts' }))
  list = toolStart(list, 'w', 'Edit', 'editing a', T + 1, '/p/a.ts')
  expect(list[0]!.files).toEqual(['/p/a.ts'])
})

test('opencode task shows as an agent row: running, done, failed and stale', () => {
  const at = 1_000_000
  const run = opencodeAgent({ id: '3', agent: 'developer', model: 'x/y', at, timeoutS: 600, status: 'running' }, at + 5000)!
  expect(run.id).toBe('opencode-3')
  expect(run.patch.type).toBe('rthk:developer')
  expect(run.patch.via).toBe('opencode')
  expect(run.patch.label).toBe('tarefa 3')
  expect(opencodeAgent({ id: '3', at, status: 'running' }, at, 'Spec pesquisa web')!.patch.label).toBe('Spec pesquisa web')
  expect(run.patch.status).toBe('running')
  expect(run.patch.startedAt).toBe(at)
  const done = opencodeAgent({ id: '3', agent: 'tester', at, endedAt: at + 9000, status: 'done', ok: true, fallback: false, tools: 27, files: ['a.ts'], text: 'feito' }, at + 20000)!
  expect(done.patch.status).toBe('completed')
  expect(done.patch.endedAt).toBe(at + 9000)
  expect(done.patch.files).toEqual(['a.ts'])
  expect(done.patch.tools).toBe(27)
  expect(done.patch.result).toBe('feito')
  const failed = opencodeAgent({ id: '3', at, endedAt: at + 1, status: 'done', ok: false, fallback: true, reason: '429/limite: x' }, at + 20000)!
  expect(failed.patch.status).toBe('failed')
  expect(failed.patch.result).toBe('429/limite: x')
  const stale = opencodeAgent({ id: '3', at, timeoutS: 60, status: 'running' }, at + 200_000)!
  expect(stale.patch.status).toBe('failed')
  // Died without writing: it ended when its time ran out, the same at every read.
  expect(stale.patch.endedAt).toBe(at + 120_000)
  expect(opencodeAgent({ id: '3', at, timeoutS: 60, status: 'running' }, at + 900_000)!.patch.endedAt).toBe(at + 120_000)
  expect(opencodeAgent({ id: '3' } as never, at)).toBeNull()
})

test('T18: opencode task carries the tool log in patch, strings only', async () => {
  const at = 1_000_000
  const run = opencodeAgent({ id: '7', at, status: 'done', ok: true, fallback: false, log: ['read a.ts', 'shell npm test', 42, null, { x: 1 }] } as never, at + 1000)!
  expect(run.patch.log).toEqual(['read a.ts', 'shell npm test'])
  expect(opencodeAgent({ id: '7', at, status: 'done', ok: true }, at + 1000)!.patch.log).toBeUndefined()
})
