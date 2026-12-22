import { expect, test } from 'claude-code/testing'

import { docsDenial, docsMayWrite } from './docs-guard'

test('docs may write Markdown and exactly .env.example', () => {
  for (const ok of ['README.md', '/p/docs/guia.MD', 'plugins/rthk/skills/run/references/pr.md', '.env.example', '/p/app/.env.example']) expect(docsMayWrite(ok)).toBe(true)
  for (const no of ['.env', '/p/.env', '.env.local', '.env.example.local', '.env.example.bak', 'src/a.ts', 'README.md.sh', 'notes.md/x', 'a/.ssh/id_rsa', '']) expect(docsMayWrite(no)).toBe(false)
})

test('only the docs agent writing is refused', () => {
  expect(docsDenial('rthk:docs', 'Write', 'src/a.ts')).toContain('só edita arquivos .md e .env.example')
  expect(docsDenial('rthk:docs', 'Edit', '/p/.env')).toContain('.env')
  expect(docsDenial('rthk:docs', 'Write', undefined)).toContain('sem caminho')
  expect(docsDenial('rthk:docs', 'Write', 'README.md')).toBeUndefined()
  expect(docsDenial('rthk:docs', 'Edit', '.env.example')).toBeUndefined()
  expect(docsDenial('rthk:docs', 'Read', 'src/a.ts')).toBeUndefined()
  expect(docsDenial('rthk:developer', 'Write', 'src/a.ts')).toBeUndefined()
  expect(docsDenial(undefined, 'Write', 'src/a.ts')).toBeUndefined()
})
