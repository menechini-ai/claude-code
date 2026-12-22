import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { evaluate, mergeDevelop } from './merge-develop.mjs'

const pr = { number: 7, state: 'OPEN', isDraft: false, baseRefName: 'develop', headRefOid: 'abc123', author: { login: 'eu' }, isCrossRepository: false }
const ok = { pr, me: 'eu', checks: [{ name: 'lint', bucket: 'pass' }, { name: 'sec', bucket: 'skipping' }], verdict: { verdict: 'PASS', headSha: 'abc123' } }

describe('evaluate', () => {
  test('tudo certo libera', () => assert.equal(evaluate(ok), ''))
  test('main nunca é automático', () => assert.match(evaluate({ ...ok, pr: { ...pr, baseRefName: 'main' } }), /main é sempre manual/))
  test('outras bases também não', () => assert.match(evaluate({ ...ok, pr: { ...pr, baseRefName: 'release' } }), /só develop/))
  test('fechado, rascunho e fork', () => {
    assert.match(evaluate({ ...ok, pr: { ...pr, state: 'MERGED' } }), /não está aberto/)
    assert.match(evaluate({ ...ok, pr: { ...pr, isDraft: true } }), /rascunho/)
    assert.match(evaluate({ ...ok, pr: { ...pr, isCrossRepository: true } }), /fork/)
  })
  test('autor diferente de quem está logado', () => assert.match(evaluate({ ...ok, me: 'outro' }), /autor do PR/))
  test('sem veredito, FAIL ou SHA velho', () => {
    assert.match(evaluate({ ...ok, verdict: null }), /sem veredito PASS/)
    assert.match(evaluate({ ...ok, verdict: { verdict: 'FAIL', headSha: 'abc123' } }), /sem veredito PASS/)
    assert.match(evaluate({ ...ok, verdict: { verdict: 'PASS', headSha: 'velho' } }), /mudou depois da auditoria/)
  })
  test('CI sem checks, pendente ou falho', () => {
    assert.match(evaluate({ ...ok, checks: [] }), /não tem checks/)
    assert.match(evaluate({ ...ok, checks: [{ name: 'lint', bucket: 'pending' }] }), /lint \(pending\)/)
    assert.match(evaluate({ ...ok, checks: [{ name: 'validate', bucket: 'fail' }] }), /validate \(fail\)/)
  })
})

describe('mergeDevelop com gh falso', () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-md-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  const log = join(root, 'gh.log')
  // O gh falso grava cada chamada em gh.log e responde só o que o script pergunta.
  const gh = (viewJson, checksJson = '[{"name":"lint","bucket":"pass"}]') => {
    const p = join(root, 'gh')
    writeFileSync(p, `#!/bin/sh\necho "$@" >> "${log}"\ncase "$1 $2" in\n"pr view") echo '${viewJson}';;\n"api user") echo eu;;\n"pr checks") echo '${checksJson}';;\n"pr merge") exit 0;;\nesac\n`)
    chmodSync(p, 0o755)
    return p
  }
  const verdict = (v) => writeFileSync(join(root, '.rethinking', 'plan', 'pr-audit-7.json'), JSON.stringify(v))
  const view = (over = {}) => JSON.stringify({ ...pr, ...over })
  const mergeCalls = () => readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('pr merge'))

  test('faz o merge com --merge quando tudo passa', () => {
    verdict({ verdict: 'PASS', headSha: 'abc123' })
    const r = mergeDevelop('7', { root, bin: gh(view()) })
    assert.deepEqual(r, { ok: true, pr: '7', reason: '' })
    assert.deepEqual(mergeCalls(), ['pr merge 7 --merge'])
  })
  test('base main: não chega a chamar o merge', () => {
    verdict({ verdict: 'PASS', headSha: 'abc123' })
    rmSync(log, { force: true })
    const r = mergeDevelop('7', { root, bin: gh(view({ baseRefName: 'main' })) })
    assert.equal(r.ok, false)
    assert.match(r.reason, /main é sempre manual/)
    assert.deepEqual(mergeCalls(), [])
  })
  test('sem arquivo de veredito: recusa', () => {
    rmSync(join(root, '.rethinking', 'plan', 'pr-audit-7.json'))
    assert.match(mergeDevelop('7', { root, bin: gh(view()) }).reason, /sem veredito PASS/)
  })
  test('gh ausente: recusa sem quebrar', () => assert.match(mergeDevelop('7', { root, bin: join(root, 'nao-existe') }).reason, /não consegui ler o PR/))
})
