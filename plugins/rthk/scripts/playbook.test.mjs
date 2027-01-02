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
})
