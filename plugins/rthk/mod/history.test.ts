import { expect, test } from 'claude-code/testing'

import { advance, appendEvents, parseCurrent } from './history'

const mission = (goal: string, state: 'running' | 'done') => ({ goal, status: 'running' as const, approvals: [], tasks: [{ id: '1', title: 't', agent: 'developer', state }] })

test('the same goal keeps its folder and records only what changed', async () => {
  const first = advance(null, mission('A', 'running'), 0)
  expect(first.events.map(e => e.type)).toEqual(['mission', 'task'])
  const next = advance(parseCurrent(JSON.stringify(first.current)), mission('A', 'done'), 60_000)
  expect(next.current.id).toBe(first.current.id)
  expect(next.events.map(e => e.type)).toEqual(['task'])
  expect(advance(next.current, mission('A', 'done'), 90_000).events.length).toBe(0)
})

test('a new goal gets a new folder', async () => {
  const first = advance(null, mission('A', 'done'), 0)
  const second = advance(first.current, mission('B', 'running'), 60_000)
  expect(second.current.id === first.current.id).toBe(false)
})

test('events are appended as one JSON line each', async () => {
  const text = appendEvents('', [{ type: 'spawn' }, { type: 'deny' }], 0)
  expect(text.trim().split('\n').length).toBe(2)
  expect(JSON.parse(text.split('\n')[0]!).type).toBe('spawn')
})

test('a broken current.json is ignored', async () => {
  expect(parseCurrent('{')).toBe(null)
  expect(parseCurrent(JSON.stringify({ id: '../x', goal: 'a' }))).toBe(null)
})

test('o evento approval grava ação, decisão, alcance, validade e at', async () => {
  const approval = {
    id: 'paralelo',
    action: 'rodar em paralelo',
    reason: 'r',
    impact: 'i',
    recommendation: 'x',
    decision: 'approved' as const,
    scope: 'g',
    until: '2026-12-29T00:00:00.000Z',
  }
  const m = { goal: 'g', status: 'running' as const, tasks: [], approvals: [approval] }
  const at = Date.parse('2026-12-28T12:00:00Z')
  const { events } = advance(null, m, at)
  const event = events.find(e => e.type === 'approval')
  expect(event).toEqual({ type: 'approval', approval: 'paralelo', action: 'rodar em paralelo', decision: 'approved', scope: 'g', until: '2026-12-29T00:00:00.000Z' })
  const line = JSON.parse(appendEvents('', [event!], at).trim())
  expect(line.at).toBe('2026-12-28T12:00:00.000Z')
  expect(line.action).toBe('rodar em paralelo')
  expect(line.scope).toBe('g')
  expect(line.until).toBe('2026-12-29T00:00:00.000Z')
})
