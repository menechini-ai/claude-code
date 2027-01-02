// O texto que o lead recebe precisa dizer o teto do opencode e manter o do Claude. Não mede se o modelo obedece.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { PLUGIN_ROOT } from './dispatch.mjs'

const read = (f) => readFileSync(join(PLUGIN_ROOT, f), 'utf8')

describe('limites de paralelismo', () => {
  test('T11: as três regras citam 10 tarefas no opencode', () => {
    for (const file of ['skills/run/SKILL.md', 'skills/run/references/opencode.md', 'skills/run/references/paralelo.md']) {
      assert.match(read(file), /10 tarefas no opencode/, file)
    }
  })

  test('T11: o Claude continua com 2 subagentes ao mesmo tempo', () => {
    assert.match(read('skills/run/SKILL.md'), /No máximo \*\*2 subagentes ao mesmo tempo\*\*/)
  })

  test('CA18: opencode.md e paralelo.md também afirmam o limite do Claude (2, ou 4 com paralelo)', () => {
    const opencode = read('skills/run/references/opencode.md')
    assert.match(opencode, /O opencode não conta nos 2 subagentes do Claude/)
    assert.match(opencode, /2 ao mesmo tempo, ou 4 com a aprovação `paralelo`/)

    const paralelo = read('skills/run/references/paralelo.md')
    assert.match(paralelo, /`--max` padrão é 2; com a aprovação `paralelo` em `approvals`, 4/)
  })
})
