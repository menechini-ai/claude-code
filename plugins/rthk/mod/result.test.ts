import { expect, test } from 'claude-code/testing'

import { tokenLine } from './format'
import { resultBlock, safeCommand } from './result'

test('the last valid block wins and anything else is ignored', async () => {
  const answer = 'fiz\n```json\n{"status":"partial"}\n```\ndepois\n```json\n{"status":"done","files":["a"]}\n```'
  expect(resultBlock(answer)?.status).toBe('done')
  expect(resultBlock('```json\n{"status":"ótimo"}\n```')).toBe(null)
  expect(resultBlock('sem bloco')).toBe(null)
})

test('credentials are masked before a command is written down', async () => {
  // Built from pieces so the secret scanner does not read a token in this file. Both values are made up.
  const bearer = ['abc', '123def'].join('')
  const github = ['ghp', 'a'.repeat(20)].join('_')
  const text = safeCommand(`curl -H "Authorization: Bearer ${bearer}" TOKEN=xyz ${github}`)
  expect(text.includes(bearer)).toBe(false)
  expect(text.includes('xyz')).toBe(false)
  expect(text.includes('ghp_aaaa')).toBe(false)
})

test('the token line stays hidden until something was measured', async () => {
  expect(tokenLine({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe('')
  expect(tokenLine({ input: 500, output: 1500, cacheRead: 80_000, cacheWrite: 700 })).toBe('entrada 1k · saída 2k · cache lido 80k')
})
