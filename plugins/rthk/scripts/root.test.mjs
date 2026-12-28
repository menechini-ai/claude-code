import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { projectRoot } from './root.mjs'

const d = mkdtempSync(join(tmpdir(), 'rthk-root-'))
after(() => rmSync(d, { recursive: true, force: true }))
const plan = join(d, '.rethinking', 'plan')
mkdirSync(join(plan, '.rethinking'), { recursive: true }) // a pasta perdida que o defeito criava
mkdirSync(join(d, 'src', 'x'), { recursive: true })
writeFileSync(join(d, '.rethinking', 'mission.json'), JSON.stringify({ goal: 'g', status: 'running', tasks: [] }))
const script = (name) => fileURLToPath(new URL(name, import.meta.url))

describe('raiz do projeto depois de um cd', () => {
  test('de dentro de .rethinking ou de uma subpasta volta à raiz', () => {
    for (const cwd of [d, plan, join(plan, '.rethinking'), join(d, 'src', 'x')]) assert.equal(projectRoot(cwd), d)
  })
  test('sem .rethinking em lugar nenhum fica onde está', () => {
    const other = mkdtempSync(join(tmpdir(), 'rthk-none-'))
    assert.equal(projectRoot(other), other)
    rmSync(other, { recursive: true, force: true })
  })
  test('o status de dentro de plan/ acha a missão', () => {
    const r = spawnSync(process.execPath, [script('./status.mjs')], { cwd: plan, encoding: 'utf8' })
    assert.match(r.stdout, /Missão: g/)
  })
  test('o hook lê a missão da raiz', () => {
    const input = JSON.stringify({ hook_event_name: 'SessionStart', cwd: plan })
    const r = spawnSync(process.execPath, [script('./sync.mjs')], { input, encoding: 'utf8' })
    assert.match(r.stdout, /g/)
  })
})
