import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { buildAgent, installAgents, listAgents, parseMd, permissions, refsIn } from './opencode-agents.mjs'
import { delegate, pickAgent } from './opencode.mjs'

describe('agentes do opencode', () => {
  test('parseMd lê chaves e listas', () => {
    const { meta, body } = parseMd('---\nname: x\ntools: Read, Bash\nskills:\n  - rthk:a\n  - rthk:b\n---\n\ncorpo\n')
    assert.deepEqual(meta, { name: 'x', tools: 'Read, Bash', skills: ['rthk:a', 'rthk:b'] })
    assert.equal(body, 'corpo')
  })
  test('permissões vêm das ferramentas', () => {
    assert.deepEqual(permissions(['Read', 'Glob']), { edit: 'deny', bash: 'deny', webfetch: 'deny' })
    assert.deepEqual(permissions(['Edit', 'Bash']), { edit: 'allow', bash: 'allow', webfetch: 'deny' })
    assert.equal(permissions(['WebSearch']).webfetch, 'allow')
  })
  test('todo agente do plugin vira agente do opencode com as skills embutidas', () => {
    const names = listAgents()
    assert.deepEqual(names, ['architect', 'developer', 'docs', 'pr-audit', 'qa', 'reviewer', 'search', 'security', 'tester'])
    for (const n of names) assert.match(buildAgent(n), /^---\ndescription: .+\nmode: all\npermission:\n/)
    assert.match(buildAgent('developer'), /## Skill simplify/)
    assert.match(buildAgent('reviewer'), /edit: deny\n {2}bash: deny/)
    assert.match(buildAgent('developer'), /edit: allow\n {2}bash: allow/)
  })
  test('refsIn acha referência por caminho do plugin e por caminho local da skill', () => {
    assert.deepEqual(refsIn('veja `skills/run/references/nivel.md`'), ['skills/run/references/nivel.md'])
    assert.deepEqual(refsIn('leia `references/anti-slop.md` desta skill', 'change-sweep'), ['skills/change-sweep/references/anti-slop.md'])
    assert.deepEqual(refsIn('references/x.md sem skill'), [])
  })
  test('referências citadas vão embutidas (a worktree não tem o plugin)', () => {
    assert.match(buildAgent('reviewer'), /## Referência skills\/run\/references\/nivel\.md/)
    assert.match(buildAgent('reviewer'), /## Referência skills\/change-sweep\/references\/anti-slop\.md/)
    assert.match(buildAgent('architect'), /## Referência skills\/run\/references\/spec\.md/)
    assert.match(buildAgent('security'), /## Referência skills\/security-review\/references\/checklist\.md/)
    assert.match(buildAgent('tester'), /em `\/.+\/rthk`/)
  })
  test('pickAgent: flag, linha da tarefa, padrão e nome inválido', () => {
    assert.equal(pickAgent('agente: tester\nfaça', undefined), 'tester')
    assert.equal(pickAgent('agente: tester', 'reviewer'), 'reviewer')
    assert.equal(pickAgent('sem linha', undefined), 'developer')
    assert.equal(pickAgent('agente: ../x', undefined), 'developer')
  })
})

describe('delegate com agente', () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-ag-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  const sh = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' })
  sh('init', '-q', '-b', 'feature/x')
  writeFileSync(join(root, 'a.txt'), 'um\n')
  sh('add', '.')
  sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i')
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  const task = join(root, '.rethinking', 'plan', 'tarefa-1.md')
  writeFileSync(task, 'agente: tester\nrode os testes')
  const bin = join(root, 'oc')
  writeFileSync(bin, `#!/bin/sh\necho "$@" | grep -o -- '--agent [a-z-]*' > ../agent.txt\ntest -f .opencode/agents/rthk-tester.md || exit 9\necho novo > b.txt\necho '{"type":"tool_use"}'\necho '{"type":"text","part":{"text":"feito"}}'\n`)
  chmodSync(bin, 0o755)

  test('passa --agent, instala os agentes na worktree e não os põe no patch', async () => {
    const r = await delegate({ file: task, id: '1', root, bin })
    assert.equal(r.fallback, false, r.reason)
    assert.equal(r.agent, 'tester')
    assert.deepEqual(r.files, ['b.txt'])
    assert.equal(readFileSync(join(root, '.rethinking', 'wt', 'agent.txt'), 'utf8').trim(), '--agent rthk-tester')
    assert.equal(existsSync(join(root, '.opencode')), false)
  })
  test('installAgents grava um arquivo por agente', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-in-'))
    assert.equal(installAgents(d).length, 9)
    assert.equal(existsSync(join(d, '.opencode', 'agents', 'rthk-security.md')), true)
    rmSync(d, { recursive: true, force: true })
  })
})
