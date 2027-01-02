// O texto da skill blast-radius precisa dizer que não altera arquivos e como citar evidência.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'

const read = () => readFileSync(join(PLUGIN_ROOT, 'skills/blast-radius/SKILL.md'), 'utf8')

describe('skill blast-radius', () => {
  test('nome e descrição dizem quando usar', () => {
    const head = read().split('---')[1]
    assert.match(head, /^name:\s*blast-radius$/m)
    assert.match(head, /^description:\s*.+/m)
  })
  test('não altera arquivos e pede evidência arquivo:linha e não verificado', () => {
    const text = read()
    assert.ok(text.includes('não altera arquivos'), 'falta "não altera arquivos"')
    assert.ok(text.includes('arquivo:linha'), 'falta "arquivo:linha"')
    assert.ok(text.includes('não verificado'), 'falta "não verificado"')
  })
})
