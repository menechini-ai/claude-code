// O texto que o lead recebe precisa dizer o que o mod cobra. Não mede se o modelo obedece.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'

const read = (f) => readFileSync(join(PLUGIN_ROOT, f), 'utf8')

describe('instruções e regras do mod', () => {
  test('a skill run diz o limite que o mod aplica', () => {
    const max = /MAX_LIVE = (\d+)/.exec(read('mod/governance.ts'))[1]
    assert.match(read('skills/run/SKILL.md'), new RegExp(`No máximo \\*\\*${max} subagentes ao mesmo tempo`))
  })
  test('a skill run diz o formato do id e o nome da aprovação de orçamento', () => {
    const skill = read('skills/run/SKILL.md')
    assert.match(skill, /#2 \[backend\]/)
    assert.match(skill, /approval `orcamento`/)
  })
})
