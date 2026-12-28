import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { commandFailed } from './e2e-status.mjs'

describe('falha de comando', () => {
  test('é falha mesmo quando a saída do script veio junto', () => {
    assert.equal(commandFailed('Shell command failed for pattern "!`x`": [stderr]\nPróximo passo: despachar #2'), true)
    assert.equal(commandFailed('Shell command permission check failed for pattern'), true)
    assert.equal(commandFailed('Próximo passo: despachar #2'), false)
  })
})
