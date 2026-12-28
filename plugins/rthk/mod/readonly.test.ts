import { expect, test } from 'claude-code/testing'

import { readOnlyDenial, writeIn } from './readonly'

test('the usual ways of writing are refused', async () => {
  for (const c of ['echo x > src/a.js', 'cat a >> b', 'rm -rf dist', 'sed -i s/a/b/ f', 'git commit -m x', 'cd x && git checkout .', 'npm install lodash', 'ls | tee out.txt'])
    expect(writeIn(c) === undefined).toBe(false)
})

test('reading, testing and scratch files go through', async () => {
  for (const c of ['node --test', 'git diff develop...HEAD', 'grep -n "a > b" src/a.js', 'npm test 2>&1 | head', 'node --test > /tmp/out.txt', 'ls >/dev/null', 'rm /tmp/x', 'npm ci', 'npx eslint .', 'node -e "const f = () => 1"'])
    expect(writeIn(c)).toBe(undefined)
})

test('only the read-only agents are held to it', async () => {
  expect(readOnlyDenial('rthk:tester', 'Bash', 'rm a')).toContain('só lê')
  expect(readOnlyDenial('rthk:developer', 'Bash', 'rm a')).toBe(undefined)
  expect(readOnlyDenial(undefined, 'Bash', 'rm a')).toBe(undefined)
})
