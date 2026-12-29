import { expect, test } from 'claude-code/testing'

import { doneDenial, qaVerdict } from './verdict'

const saved = JSON.stringify({ goal: 'g', verdict: 'INSUFICIENTE' })
const done = (over: object = {}) => JSON.stringify({ goal: 'g', status: 'done', ...over })

test('the last verdict of the answer is the one that counts', async () => {
  expect(qaVerdict('antes INSUFICIENTE, agora SUFICIENTE')).toBe('SUFICIENTE')
  expect(qaVerdict('falta CA7\nINSUFICIENTE')).toBe('INSUFICIENTE')
  expect(qaVerdict('não é suficiente')).toBe(undefined)
})

test('done is refused over an insufficient verdict unless the user waived it', async () => {
  expect(doneDenial(done(), saved)).toContain('não fecha como done')
  expect(doneDenial(done({ status: 'running' }), saved)).toBe(undefined)
  expect(doneDenial(done({ goal: 'outra' }), saved)).toBe(undefined)
  expect(doneDenial(done({ approvals: [{ id: 'dispensa-qa', decision: 'approved' }] }), saved)).toBe(undefined)
  expect(doneDenial(done({ approvals: [{ id: 'dispensa-qa' }] }), saved)).toContain('dispensa-qa')
  expect(doneDenial(done(), JSON.stringify({ goal: 'g', verdict: 'SUFICIENTE' }))).toBe(undefined)
})


test('dispensa vencida ou de outro escopo não fecha a missão', async () => {
  const waiver = (over: Record<string, unknown>) => done({ approvals: [{ id: 'dispensa-qa', action: 'dispensar', decision: 'approved', ...over }] })
  expect(doneDenial(waiver({ until: '2000-01-01T00:00:00.000Z' }), saved)).toContain('dispensa-qa')
  expect(doneDenial(waiver({ scope: 'outra-missão' }), saved)).toContain('dispensa-qa')
  expect(doneDenial(waiver({ scope: 'g' }), saved)).toBe(undefined)
  expect(doneDenial(waiver({ until: '2999-01-01T00:00:00.000Z' }), saved)).toBe(undefined)
  expect(doneDenial(waiver({ until: { inválida: true } }), saved)).toContain('dispensa-qa')
})
