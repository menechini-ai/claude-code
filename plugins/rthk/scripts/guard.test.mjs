import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check, parse } from './guard.mjs'

const on = (branch) => () => branch
const blocked = (cmd, branch) => assert.notEqual(check(cmd, '/repo', on(branch)), null, `deveria bloquear: ${cmd} em ${branch}`)
const allowed = (cmd, branch) => assert.equal(check(cmd, '/repo', on(branch)), null, `deveria permitir: ${cmd} em ${branch}`)

describe('parse', () => {
  test('separa segmentos e remove aspas', () => {
    assert.deepEqual(parse('cd x && git commit -m "a; b" | cat'), [['cd', 'x'], ['git', 'commit', '-m', 'a; b'], ['cat']])
  })
  test('aspas vazias contam como token', () => {
    assert.deepEqual(parse('git push origin ""'), [['git', 'push', 'origin', '']])
  })
})

describe('commit, merge e afins', () => {
  for (const b of ['main', 'develop']) {
    for (const sub of ['commit -m x', 'merge feature/a', 'cherry-pick abc', 'revert abc', 'am p.patch']) {
      test(`bloqueia git ${sub} em ${b}`, () => blocked(`git ${sub}`, b))
    }
  }
  test('permite commit numa feature', () => allowed('git commit -m x', 'feature/mission-control'))
  test('permite commit em HEAD solto', () => allowed('git commit -m x', ''))
  test('mensagem de commit que cita push não vira falso positivo', () => {
    allowed('git commit -m "docs: git push origin main"', 'feature/a')
  })
})

describe('push', () => {
  test('bloqueia push explícito para main e develop', () => {
    blocked('git push origin main', 'feature/a')
    blocked('git push origin develop', 'feature/a')
    blocked('git push -u origin HEAD:main', 'feature/a')
    blocked('git push origin +feature/a:refs/heads/develop', 'feature/a')
    blocked('git push origin --delete main', 'feature/a')
    blocked('git push origin "main"', 'feature/a')
  })
  test('bloqueia push sem refspec estando em branch protegida', () => {
    blocked('git push', 'develop')
    blocked('git push origin', 'main')
    blocked('git push origin HEAD', 'develop')
  })
  test('bloqueia --all e --mirror', () => {
    blocked('git push --all origin', 'feature/a')
    blocked('git push --mirror', 'feature/a')
  })
  test('permite push de feature', () => {
    allowed('git push -u origin feature/gitflow-plugin', 'feature/gitflow-plugin')
    allowed('git push', 'feature/a')
    allowed('git push origin HEAD', 'feature/a')
    allowed('git push origin feature/main-menu', 'feature/a')
  })
})

describe('pull', () => {
  test('exige --ff-only em branch protegida', () => {
    blocked('git pull origin develop', 'develop')
    allowed('git pull --ff-only origin develop', 'develop')
    allowed('git pull', 'feature/a')
  })
})

describe('gh pr merge', () => {
  test('sempre bloqueado', () => {
    blocked('gh pr merge 5 --squash', 'feature/a')
    blocked('cd x && gh pr merge', 'feature/a')
  })
  test('outros comandos gh passam', () => {
    allowed('gh pr create --base develop', 'feature/a')
    allowed('gh pr list', 'main')
  })
})

describe('formas indiretas', () => {
  test('git -C usa a pasta indicada', () => {
    const seen = []
    check('git -C /outro commit -m x', '/repo', (d) => (seen.push(d), 'develop'))
    assert.deepEqual(seen, ['/outro'])
    assert.notEqual(check('git -C /outro commit -m x', '/repo', on('main')), null)
  })
  test('cd anterior muda a pasta', () => {
    const seen = []
    check('cd /outro && git commit -m x', '/repo', (d) => (seen.push(d), 'feature/a'))
    assert.deepEqual(seen, ['/outro'])
  })
  test('opções globais antes do subcomando', () => {
    blocked('git -c user.name=x --no-pager commit -m x', 'main')
  })
  test('variável de ambiente e wrappers antes do git', () => {
    blocked('GIT_AUTHOR_NAME=x git commit -m x', 'main')
    blocked('sudo git push origin main', 'feature/a')
  })
  test('bash -c e subshell', () => {
    blocked('bash -c "git commit -m x"', 'main')
    blocked('echo $(git push origin main)', 'feature/a')
  })
  test('comandos que não são git passam', () => {
    allowed('ls -la && echo main', 'main')
  })
})

describe('script de ponta a ponta', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gitflow-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' })
  git('init', '-q', '-b', 'develop')

  const script = fileURLToPath(new URL('./guard.mjs', import.meta.url))
  const run = (command, tool_name = 'Bash') =>
    spawnSync('node', [script], { input: JSON.stringify({ tool_name, tool_input: { command }, cwd: dir }), encoding: 'utf8' })

  test('sai com 2 e explica no stderr ao commitar em develop', () => {
    const r = run('git commit -m x')
    assert.equal(r.status, 2)
    assert.match(r.stderr, /gitflow: bloqueado/)
  })
  test('sai com 0 numa feature', () => {
    git('checkout', '-q', '-b', 'feature/x')
    assert.equal(run('git commit -m x').status, 0)
  })
  test('ignora outras ferramentas', () => {
    assert.equal(run('git push origin main', 'Read').status, 0)
  })
  test('entrada inválida sai com 1 (não bloqueia)', () => {
    const r = spawnSync('node', [script], { input: 'não é json', encoding: 'utf8' })
    assert.equal(r.status, 1)
  })
})
