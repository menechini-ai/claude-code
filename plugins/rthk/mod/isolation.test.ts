import { expect, test } from 'claude-code/testing'

import { fenceDenial, isolationDenial, planFileDenial } from './isolation'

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

test('the fence also covers MultiEdit and NotebookEdit', async () => {
  expect(typeof fenceDenial(WT, 'MultiEdit', { file_path: '/proj/src/a.js', edits: [] })).toBe('string')
  expect(typeof fenceDenial(WT, 'NotebookEdit', { notebook_path: '/proj/notas.ipynb' })).toBe('string')
  expect(fenceDenial(WT, 'MultiEdit', { file_path: `${WT}/src/a.js`, edits: [] })).toBe(undefined)
  expect(fenceDenial(WT, 'NotebookEdit', { notebook_path: `${WT}/notas.ipynb` })).toBe(undefined)
})

test('a subagent cannot write the worktree records or patches of a task', async () => {
  const files = [
    '/proj/.rethinking/plan/tarefa-1.wt.json',
    '.rethinking/plan/tarefa-abc.patch',
    '/proj/.rethinking/./plan/tarefa-2.wt.json',
    'C:\\proj\\.rethinking\\plan\\tarefa-2.patch',
  ]
  for (const tool of ['Edit', 'Write']) {
    for (const file_path of files) {
      expect([tool, file_path, typeof planFileDenial('a1', tool, { file_path })]).toEqual([tool, file_path, 'string'])
      expect([tool, file_path, planFileDenial(undefined, tool, { file_path })]).toEqual([tool, file_path, undefined])
    }
  }
  expect(planFileDenial('a1', 'Write', { file_path: '/proj/.rethinking/plan/tarefa-1.resultado.json' })).toBe(undefined)
  expect(planFileDenial('a1', 'Write', { file_path: '/proj/src/a.js' })).toBe(undefined)
  expect(planFileDenial('a1', 'Read', { file_path: '/proj/.rethinking/plan/tarefa-1.wt.json' })).toBe(undefined)
})
