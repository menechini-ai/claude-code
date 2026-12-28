import { expect, test } from 'claude-code/testing'

import { fenceDenial, isolationDenial } from './isolation'

const WT = '/proj/.rethinking/wt/1'

test('an agent in a worktree only edits inside it or in /tmp', async () => {
  for (const tool of ['Edit', 'Write']) {
    for (const file_path of ['/proj/src/a.js', '/proj/.rethinking/wt/10/a.js', `${WT}/../../../src/a.js`, '/tmp/../proj/src/a.js']) {
      expect([tool, file_path, typeof fenceDenial(WT, tool, { file_path })]).toEqual([tool, file_path, 'string'])
    }
    for (const file_path of [`${WT}/src/a.js`, '/tmp/rascunho.txt']) {
      expect([tool, file_path, fenceDenial(WT, tool, { file_path })]).toEqual([tool, file_path, undefined])
    }
  }
})

test('outside a worktree, and for reading, nothing is fenced', async () => {
  expect(fenceDenial('/proj', 'Write', { file_path: '/proj/src/a.js' })).toBe(undefined)
  expect(fenceDenial(undefined, 'Write', { file_path: '/proj/src/a.js' })).toBe(undefined)
  expect(fenceDenial(WT, 'Read', { file_path: '/proj/src/a.js' })).toBe(undefined)
})

test('native worktree isolation is refused for rthk agents, pointing to criar', async () => {
  expect(isolationDenial('Agent', { subagent_type: 'rthk:developer', isolation: 'worktree' })).toContain('criar')
  expect(isolationDenial('Agent', { subagent_type: 'Explore', isolation: 'worktree' })).toBe(undefined)
  expect(isolationDenial('Agent', { subagent_type: 'rthk:developer' })).toBe(undefined)
})
