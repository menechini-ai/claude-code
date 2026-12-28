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
