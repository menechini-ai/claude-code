// O agente security e a skill security-review seguem o playbook base e o do projeto.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'
import { buildAgent } from './opencode-agents.mjs'

const read = (f) => readFileSync(join(PLUGIN_ROOT, f), 'utf8')

describe('playbook na revisão de segurança', () => {
  test('o agente security do opencode embute o playbook base como referência', () => {
    assert.match(buildAgent('security'), /## Referência skills\/security-review\/references\/playbook\.md/)
  })
  test('a skill security-review cita o playbook do projeto e só acrescenta checagens', () => {
    const skill = read('skills/security-review/SKILL.md')
    assert.match(skill, /\.claude\/rthk-playbook\.md/)
    assert.match(skill, /só acrescenta checagens/)
  })
  test('a skill security-review confere o realpath do playbook do projeto e não lê nem grava fora da raiz', () => {
    const skill = read('skills/security-review/SKILL.md')
    assert.match(skill, /realpath/)
    assert.match(skill, /fora da raiz/i)
    assert.match(skill, /não leia nem grave/i)
  })
  test('a skill security-review recusa qualquer link simbólico, com ls -ld em .claude e no playbook', () => {
    const skill = read('skills/security-review/SKILL.md')
    assert.ok(skill.includes('`ls -ld .claude .claude/rthk-playbook.md`'), 'falta ls -ld em .claude e no playbook')
    assert.match(skill, /cada um numa chamada de `Bash` própria/i)
    assert.match(skill, /qualquer link simbólico, para dentro ou para fora/i)
    assert.match(skill, /link[^.\n]*não é lido nem gravado/i)
  })
})
