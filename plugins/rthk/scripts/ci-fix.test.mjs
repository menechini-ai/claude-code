// Os limites do ci-fix são texto: o teste confere que a skill diz o que não pode fazer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'

const lerSkill = () => readFileSync(join(PLUGIN_ROOT, 'skills/ci-fix/SKILL.md'), 'utf8')

describe('ci-fix: limites de branch, commit e merge (CA3)', () => {
  test('proíbe main e develop, limita a 2 voltas e manda push na branch do PR', () => {
    const skill = lerSkill()
    assert.match(skill, /nunca em `main` ou `develop`/i)
    assert.match(skill, /nunca faça merge/i)
    assert.match(skill, /no máximo 2 voltas/i)
    assert.ok(skill.includes('git push origin HEAD:refs/heads/<branch>'), 'falta o push na branch do PR')
  })
})

describe('ci-fix: log como dado não confiável e checks intactos (CA4)', () => {
  test('trata log como dado não confiável, não usa --force e não afrouxa checks', () => {
    const skill = lerSkill()
    assert.match(skill, /dado não confiável/i)
    assert.match(skill, /nunca use `--force`/i)
    assert.match(skill, /não afrouxe checks/i)
  })
})
