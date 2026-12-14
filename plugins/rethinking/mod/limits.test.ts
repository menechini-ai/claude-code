import { expect, test } from 'claude-code/testing'

import { evaluate, limitLine, onPace } from './limits'

const H = 3_600_000
const NOW = Date.parse('2026-12-13T12:00:00Z')
const reset = (hours: number) => new Date(NOW + hours * H).toISOString()

test('below the first band nothing is announced', async () => {
  const r = evaluate([{ kind: 'five_hour', percentUsed: 50, resetsAt: reset(2) }], {}, NOW)
  expect(r.crossings).toEqual([])
  expect(r.announced.five_hour).toEqual({ band: 0, resetsAt: reset(2) })
})

test('a burst past 90% announces once, then stays quiet until the next band', async () => {
  const limit = { kind: 'five_hour', percentUsed: 92, resetsAt: reset(4.5) }
  const first = evaluate([limit], {}, NOW)
  expect(first.crossings.map(c => c.threshold)).toEqual([90])
  expect(first.crossings[0]!.message).toContain('Aviso automático do plugin rethinking')
  const again = evaluate([limit], first.announced, NOW)
  expect(again.crossings).toEqual([])
  const next = evaluate([{ ...limit, percentUsed: 96 }], first.announced, NOW)
  expect(next.crossings.map(c => c.threshold)).toEqual([95])
})

test('only the highest band crossed is announced', async () => {
  const r = evaluate([{ kind: 'five_hour', percentUsed: 97, resetsAt: reset(4.5) }], {}, NOW)
  expect(r.crossings.map(c => c.threshold)).toEqual([95])
})

test('a new reset time re-arms the bands', async () => {
  const prev = { five_hour: { band: 95, resetsAt: reset(1) } }
  const r = evaluate([{ kind: 'five_hour', percentUsed: 91, resetsAt: reset(5) }], prev, NOW)
  expect(r.crossings.map(c => c.threshold)).toEqual([90])
})

test('a window on pace to reset first is paced, not announced', async () => {
  const limit = { kind: 'five_hour', percentUsed: 91, resetsAt: reset(0.1) }
  expect(onPace({ ...limit, nowMs: NOW })).toBe(true)
  const r = evaluate([limit], {}, NOW)
  expect(r.crossings).toEqual([])
  expect(r.paced.map(c => c.threshold)).toEqual([90])
  expect(r.announced.five_hour!.band).toBe(0)
})

test('the exhausted band always warns, never recommends extra usage, and says to stop', async () => {
  const r = evaluate([{ kind: 'five_hour', percentUsed: 100, resetsAt: reset(0.1) }], {}, NOW)
  expect(r.crossings.map(c => c.threshold)).toEqual([100])
  const text = r.crossings[0]!.message
  expect(text).toContain('não ative uso extra')
  expect(text).toContain('blocked')
})

test('seven-day window has its own bands and unknown kinds are ignored', async () => {
  const r = evaluate(
    [
      { kind: 'seven_day', percentUsed: 96, resetsAt: reset(60) },
      { kind: 'spend_limit', percentUsed: 120 },
    ],
    {},
    NOW,
  )
  expect(r.crossings.map(c => `${c.kind}:${c.threshold}`)).toEqual(['seven_day:95'])
})

test('limit line for the pane header', async () => {
  expect(limitLine([{ kind: 'five_hour', percentUsed: 42.4 }, { kind: 'seven_day', percentUsed: 10 }])).toEqual({ text: '5h 42% · 7d 10%', level: 'ok' })
  expect(limitLine([{ kind: 'five_hour', percentUsed: 93 }]).level).toBe('warn')
  expect(limitLine([{ kind: 'five_hour', percentUsed: 100 }]).level).toBe('full')
  expect(limitLine([])).toEqual({ text: '', level: 'ok' })
})
