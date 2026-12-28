import { expect, test } from 'claude-code/testing'

import type { Approval, Mission } from '../types'

import { validApprovals } from './approval'

const NOW = Date.parse('2026-12-28T12:00:00Z')
const PAST = '2020-01-01T00:00:00.000Z'
const FUTURE = '2026-12-29T00:00:00.000Z'

type ScopedApproval = Approval & { scope?: string; until?: string }
type TestMission = Omit<Mission, 'approvals'> & { approvals: ScopedApproval[]; delegationId?: string }

const approval = (over: Partial<ScopedApproval> = {}): ScopedApproval => ({
  id: 'paralelo',
  action: 'rodar em paralelo',
  reason: 'r',
  impact: 'i',
  recommendation: 'x',
  decision: 'approved',
  ...over,
})

const mission = (approvals: ScopedApproval[], over: Partial<TestMission> = {}): TestMission => ({
  goal: 'g',
  status: 'running',
  tasks: [],
  approvals,
  ...over,
})

const ids = (list: { id: string }[]) => list.map(a => a.id)

test('aprovação sem validade nem alcance continua valendo', async () => {
  const a = approval({ id: 'paralelo' })
  expect(validApprovals(mission([a]), NOW)).toEqual([a])
})

test('until vencido não libera paralelo, dispensa nem orçamento', async () => {
  for (const id of ['paralelo', 'dispensa-evidencia-CA1', 'orcamento', 'orcamento-2']) {
    expect(ids(validApprovals(mission([approval({ id, until: PAST })]), NOW))).toEqual([])
    expect(ids(validApprovals(mission([approval({ id, until: FUTURE })]), NOW))).toEqual([id])
  }
})

test('scope de outra missão não libera; o goal ou a delegação libera', async () => {
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'outra-missao' })]), NOW))).toEqual([])
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'g' })]), NOW))).toEqual(['paralelo'])
  const delegated = mission([approval({ id: 'paralelo', scope: 'd1' })], { delegationId: 'd1' })
  expect(ids(validApprovals(delegated, NOW))).toEqual(['paralelo'])
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'd1' })]), NOW))).toEqual([])
})

test('a validade e o alcance valem para as três aprovações juntas', async () => {
  const approvals = [
    approval({ id: 'paralelo', until: PAST }),
    approval({ id: 'dispensa-evidencia-CA1', scope: 'outra-missao' }),
    approval({ id: 'orcamento', until: PAST }),
  ]
  expect(ids(validApprovals(mission(approvals), NOW))).toEqual([])
})
