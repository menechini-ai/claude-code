import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'

const read = (f) => readFileSync(join(PLUGIN_ROOT, f), 'utf8')

describe('skill correct', () => {
  test('aponta o playbook do projeto, exige evidência e só grava depois do sim', () => {
    const skill = read('skills/correct/SKILL.md')
    assert.match(skill, /\.claude\/rthk-playbook\.md/)
    assert.match(skill, /evidência/i)
    assert.match(skill, /só grave depois do sim/i)
  })
  test('confere o realpath do playbook e não lê nem grava link para fora da raiz', () => {
    const skill = read('skills/correct/SKILL.md')
    assert.match(skill, /realpath/)
    assert.match(skill, /fora da raiz/i)
    assert.match(skill, /não leia nem grave/i)
  })
  test('recusa qualquer link simbólico, com ls -ld em .claude e no playbook', () => {
    const skill = read('skills/correct/SKILL.md')
    assert.ok(skill.includes('`ls -ld .claude .claude/rthk-playbook.md`'), 'falta ls -ld em .claude e no playbook')
    assert.match(skill, /cada um em uma chamada própria/i)
    assert.match(skill, /qualquer link simbólico, para dentro ou para fora/i)
    assert.match(skill, /link[^.\n]*não é lido nem gravado/i)
  })
})
