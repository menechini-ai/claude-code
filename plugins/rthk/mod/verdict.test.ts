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
