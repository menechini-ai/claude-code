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
})
