import { expect, test } from 'claude-code/testing'

import { budgetDenial, dependencyDenial, spawnCount } from './flow'

const mission = {
  goal: 'g',
  status: 'running',
  tasks: [
    { id: '1', state: 'running' },
    { id: '2', state: 'pending', depends: ['1'] },
  ],
}
const budget = { goal: 'g', despachos: 3, teto: 7 }

test('a task waits for what it depends on', async () => {
  expect(dependencyDenial('rthk:developer', '#2 criar', mission)).toContain('depende de #1')
  expect(dependencyDenial('rthk:developer', '#1 criar', mission)).toBe(undefined)
  expect(dependencyDenial('rthk:developer', 'criar', mission)).toContain('id da tarefa')
  expect(dependencyDenial('rthk:developer', '#9 criar', mission)).toContain('não existe')
  expect(dependencyDenial('rthk:reviewer', 'revisar tudo', mission)).toBe(undefined)
  expect(dependencyDenial('Explore', '#2 x', mission)).toBe(undefined)
  expect(dependencyDenial('rthk:developer', '#2 criar', { ...mission, status: 'done' })).toBe(undefined)
})

test('dispatches stop at the ceiling until the user approves more', async () => {
  expect(budgetDenial('rthk:developer', 6, budget, mission)).toBe(undefined)
  expect(budgetDenial('rthk:developer', 7, budget, mission)).toContain('"orcamento"')
  const more = { ...mission, approvals: [{ id: 'orcamento', decision: 'approved' }] }
  expect(budgetDenial('rthk:developer', 10, budget, more)).toBe(undefined)
  expect(budgetDenial('rthk:developer', 11, budget, more)).toContain('"orcamento-2"')
  expect(budgetDenial('rthk:developer', 99, { ...budget, goal: 'outra' }, mission)).toBe(undefined)
  expect(spawnCount('{"type":"spawn"}\n{"type":"deny"}\n{"type":"spawn"}\n')).toBe(2)
})
