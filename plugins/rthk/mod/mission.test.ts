import { expect, test } from 'claude-code/testing'

import { validApprovals } from './approval'
import { parseMission } from './mission'

test('parseMission preserva id e scope longos e until de qualquer tipo', async () => {
  const delegationId = 'delegacao-com-id-maior-que-vinte-caracteres'
  const raw = {
    goal: 'g',
    approvals: [
      { id: 'dispensa-evidencia-CA1', action: 'dispensar', decision: 'approved', scope: delegationId },
      { id: 'dispensa-evidencia-CA2', action: 'dispensar', decision: 'approved', until: 12345 },
      { id: 'outra', action: 'x', decision: 'approved', until: { quando: 'nunca' } },
    ],
    delegationId,
  }
  const m = parseMission(JSON.stringify(raw))!
  expect(m.approvals.map(a => a.id)).toEqual(['dispensa-evidencia-CA1', 'dispensa-evidencia-CA2', 'outra'])
  expect(m.approvals[0]!.scope).toBe(delegationId)
  expect(m.approvals[1]!.until).toBe(12345)
  expect(m.approvals[2]!.until).toEqual({ quando: 'nunca' })
  expect(m.delegationId).toBe(delegationId)
  const now = Date.parse('2026-12-28T12:00:00Z')
  expect(validApprovals(m, now).map(a => a.id)).toContain('dispensa-evidencia-CA1')
  expect(validApprovals(m, now).map(a => a.id)).not.toContain('dispensa-evidencia-CA2')
  expect(validApprovals(m, now).map(a => a.id)).not.toContain('outra')
})
