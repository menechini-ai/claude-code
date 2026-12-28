import { expect, test } from 'claude-code/testing'

import { resultBlock, safeCommand } from './result'

test('the last valid block wins and anything else is ignored', async () => {
  const answer = 'fiz\n```json\n{"status":"partial"}\n```\ndepois\n```json\n{"status":"done","files":["a"]}\n```'
  expect(resultBlock(answer)?.status).toBe('done')
  expect(resultBlock('```json\n{"status":"ótimo"}\n```')).toBe(null)
  expect(resultBlock('sem bloco')).toBe(null)
})

test('credentials are masked before a command is written down', async () => {
  const text = safeCommand('curl -H "Authorization: Bearer abc123def" TOKEN=xyz ghp_aaaaaaaaaaaaaaaaaaaa')
  expect(text.includes('abc123def')).toBe(false)
  expect(text.includes('xyz')).toBe(false)
  expect(text.includes('ghp_aaaa')).toBe(false)
})
