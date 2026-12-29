import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { format, load, summarize } from './report.mjs'

const events = [
  { at: '2026-01-01T00:00:00Z', type: 'mission', goal: 'g', status: 'running' },
  { at: '2026-01-01T00:00:01Z', type: 'spawn', agent: 'rthk:developer', id: 'a1', task: 'criar endpoint' },
  { at: '2026-01-01T00:00:02Z', type: 'deny', agent: 'rthk:developer', reason: 'máximo 2' },
  { at: '2026-01-01T00:01:00Z', type: 'done', agent: 'rthk:developer', status: 'completed', ms: 59000 },
  { at: '2026-01-01T00:01:01Z', type: 'usage', model: 'sonnet', id: 'a1', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
  { at: '2026-01-01T00:01:02Z', type: 'usage', model: 'sonnet', input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
  { at: '2026-01-01T00:02:00Z', type: 'status', from: 'running', to: 'done' },
]

describe('relatório da missão', () => {
  test('soma tokens por modelo e conta despachos e recusas', () => {
    const s = summarize(events)
    assert.equal(s.status, 'done')
    assert.equal(s.ms, 120000)
    assert.deepEqual(s.agents['rthk:developer'], { spawns: 1, failed: 0, denied: 1, ms: 59000, output: 2, tasks: ['criar endpoint'] })
    assert.equal(s.models.sonnet.output, 4)
  })

  test('lê a missão atual e todas, ignorando linha quebrada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rthk-report-'))
    for (const id of ['20260101000000', '20260102000000']) {
      mkdirSync(join(dir, 'missions', id), { recursive: true })
      writeFileSync(join(dir, 'missions', id, 'events.jsonl'), `${events.map((e) => JSON.stringify(e)).join('\n')}\nquebrada\n`)
    }
    assert.equal(load(dir).length, 1)
    assert.equal(load(dir)[0].id, '20260102000000')
    assert.equal(load(dir, '*').length, 2)
    assert.match(format(load(dir)[0]), /Recusa: máximo 2/)
  })

  test('conta violation como recusa no resumo e no relatório', () => {
    const s = summarize([
      { at: '2026-01-01T00:00:00Z', type: 'mission', goal: 'g', status: 'running' },
      { at: '2026-01-01T00:00:01Z', type: 'spawn', agent: 'rthk:developer', id: 'a1' },
      { at: '2026-01-01T00:00:02Z', type: 'violation', agent: 'rthk:developer', tool: 'Bash', reason: 'comando proibido' },
    ])
    assert.equal(s.agents['rthk:developer'].denied, 1)
    assert.deepEqual(s.denials, ['comando proibido'])
    assert.match(format({ id: '20260101000000', ...s }), /Recusa: comando proibido/)
  })
})
