import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'
import { score } from './selection.mjs'

const cases = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'selection-cases.json'), 'utf8'))

describe('escolha de agentes', () => {
  test('nos casos do plugin, não falta nem sobra ninguém', () => {
    const r = score(cases)
    assert.deepEqual(r.rows.filter((x) => x.missing.length || x.extra.length), [])
  })

  test('a métrica conta quem faltou e quem sobrou', () => {
    const r = score([{ name: 'x', files: ['a.js'], risco: 'medio', expected: ['security'] }])
    assert.equal(r.accuracy, 0)
    assert.equal(r.extra, 1)
  })
})
