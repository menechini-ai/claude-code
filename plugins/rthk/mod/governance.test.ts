import { expect, test } from 'claude-code/testing'

import { spawnDenial, type SpawnCheck } from './governance'

const base: SpawnCheck = { type: 'rthk:developer', live: 0, limits: [], approvals: [], nowMs: 0 }
const deny = (over: Partial<SpawnCheck>) => spawnDenial({ ...base, ...over })

test('a third rthk agent is refused, unless the user approved more', async () => {
  expect(deny({ live: 1 })).toBe(undefined)
  expect(deny({ live: 2 })).toContain('máximo 2')
  const approvals = [{ id: 'paralelo', action: 'a', reason: '', impact: '', recommendation: '', decision: 'approved' as const }]
  expect(deny({ live: 2, approvals })).toBe(undefined)
  expect(deny({ live: 4, approvals })).toContain('máximo 4')
})

test('rthk agents run on Sonnet or Haiku, and security never on Haiku', async () => {
  expect(deny({ model: 'opus' })).toContain('só roda em Sonnet ou Haiku')
  expect(deny({ model: 'inherit', parentModel: 'claude-opus-5-6' })).toContain('só roda')
  expect(deny({ model: 'claude-sonnet-5-6' })).toBe(undefined)
  expect(deny({ type: 'rthk:security', model: 'haiku' })).toContain('rebaixado')
})

test('a full plan window stops new agents until it resets', async () => {
  const limits = [{ kind: 'five_hour', percentUsed: 96, resetsAt: new Date(1000).toISOString() }]
  expect(deny({ limits })).toContain('96%')
  expect(deny({ limits, nowMs: 2000 })).toBe(undefined)
  expect(deny({ limits: [{ kind: 'seven_day', percentUsed: 96 }] })).toBe(undefined)
})

test('agents of other plugins are left alone', async () => {
  expect(deny({ type: 'Explore', model: 'opus', live: 9 })).toBe(undefined)
})
