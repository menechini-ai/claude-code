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
  test('continuação de linha com barra invertida não quebra o comando', () => {
    assert.deepEqual(parse('git \\\npush origin main'), [['git', 'push', 'origin', 'main']])
    assert.deepEqual(parse('git \\\r\ncommit -m x'), [['git', 'commit', '-m', 'x']])
  })
  test('aspas ANSI-C ($\'...\') e $"" são reconhecidas', () => {
    assert.deepEqual(parse("git push origin $'main'"), [['git', 'push', 'origin', 'main']])
    assert.deepEqual(parse('git push origin $"main"'), [['git', 'push', 'origin', 'main']])
    assert.deepEqual(parse("git commit -m $'a b'"), [['git', 'commit', '-m', 'a b']])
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
    const colado = []
    check('git -C/outro commit -m x', '/repo', (d) => (colado.push(d), 'develop'))
    assert.deepEqual(colado, ['/outro'])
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

describe('evasões hostis e controles', () => {
  const hostile = [
    ['continuação de linha no commit', 'git \\\ncommit -m x', 'main'],
    ['continuação de linha no push', 'git \\\npush origin main', 'feature/a'],
    ['aspas ANSI no push', "git push origin $'main'", 'feature/a'],
    ['sudo com usuário', 'sudo -u root git push origin main', 'feature/a'],
    ['sudo com ambiente', 'sudo -E -u root git commit -m x', 'main'],
    ['sudo depois de --', 'sudo -- git push origin main', 'feature/a'],
    ['env -S', 'env -S "git push origin main"', 'feature/a'],
    ['env assignment + -S', "env FOO=1 -S 'git commit -m x'", 'main'],
    ['env depois de --', 'env -- git commit -m x', 'main'],
    ['eval com aspas simples', "eval 'git push origin main'", 'feature/a'],
    ['eval com aspas duplas', 'eval "git commit -m x"', 'main'],
    ['bash -lc', "bash -lc 'git push origin main'", 'feature/a'],
    ['sh -ec', "sh -ec 'git commit -m x'", 'main'],
    ['bash aninhado', `bash -c 'bash -lc "git commit -m x"'`, 'main'],
    ['echo para shell', 'echo "git commit -m x" | bash', 'main'],
    ['printf para shell', "printf 'git push origin main' | sh", 'feature/a'],
    ['printf %s para shell', "printf '%s' 'git push origin main' | sh", 'feature/a'],
    ['timeout na frente', 'timeout 5 git push origin main', 'feature/a'],
    ['command + timeout', 'command timeout 5 git push origin main', 'feature/a'],
    ['time na frente', 'time git push origin develop', 'feature/a'],
    ['xargs', 'xargs -n 1 git push origin main', 'feature/a'],
    ['xargs depois de pipe', 'echo x | xargs -I {} git commit -m x', 'main'],
    ['alias git via -c', 'git -c alias.c=commit c -m x', 'main'],
    ['alias git que chama shell', 'git -c "alias.p=!git push origin main" p', 'feature/a'],
    ['caminho absoluto do git', '/usr/bin/git push origin main', 'feature/a'],
    ['caminho absoluto do bash', "/bin/bash -c 'git commit -m x'", 'main'],
    ['gh com --repo antes', 'gh -R owner/repo pr merge 9', 'feature/a'],
    ['gh com --repo=x antes', 'gh --repo=owner/repo pr merge 9', 'feature/a'],
    ['gh pr merge com edição', 'gh -R owner/repo pr merge 9 --squash', 'feature/a'],
    ['ANSI-C hex no refspec', "git push origin $'\\x6dain'", 'feature/a'],
    ['ANSI-C hex no comando', "$'\\x67it' push origin main", 'feature/a'],
    ['ANSI-C octal', "git push origin $'\\155ain'", 'feature/a'],
    ['ANSI-C unicode', "git push origin $'\\u006dain'", 'feature/a'],
    ['ANSI-C hex duplo', "git push origin $'\\x6d\\x61in'", 'feature/a'],
    ['alias -c colado', 'git -calias.c=commit c -m x', 'main'],
    ['env -iS', "env -iS 'git push origin main'", 'feature/a'],
    ['env -S colado', "env -S'git push origin main'", 'feature/a'],
    ['env -iS commit', "env -iS 'git commit -m x'", 'main'],
    ['sudo com opções coladas', 'sudo -Eu root git push origin main', 'feature/a'],
    ['printf com %s', "printf 'git push origin %s' main | sh", 'feature/a'],
    ['printf com dois %s', "printf '%s %s' git 'push origin main' | sh", 'feature/a'],
    ['herestring no bash', "bash <<< 'git push origin main'", 'feature/a'],
    ['herestring colado', "sh <<<'git commit -m x'", 'main'],
    ['find -exec', 'find . -name x -exec git push origin main \\;', 'feature/a'],
    ['find -exec sh -c', "find . -exec sh -c 'git commit -m x' \\;", 'main'],
    ['find -execdir', 'find . -execdir git push origin develop +', 'feature/a'],
    ['su -c', "su -c 'git push origin main'", 'feature/a'],
    ['su com usuário antes de -c', "su - root -c 'git commit -m x'", 'main'],
    ['doas', 'doas -u root git push origin main', 'feature/a'],
    ['setsid', 'setsid git push origin main', 'feature/a'],
    ['watch', 'watch -n 5 git push origin main', 'feature/a'],
    ['watch com aspas', "watch 'git commit -m x'", 'main'],
    ['stdbuf', 'stdbuf -oL git commit -m x', 'main'],
    ['builtin', 'builtin cd /outro && git commit -m x', 'main'],
    ['switch para main e commit', 'git switch main && git commit -m x', 'feature/a'],
    ['switch para develop e push', 'git switch develop; git push', 'feature/a'],
    ['checkout para main e commit', 'git checkout main && git commit -m x', 'feature/a'],
    ['checkout -b main e commit', 'git checkout -b main && git commit -m x', 'feature/a'],
    ['checkout -Bmain colado', 'git checkout -Bmain && git commit -m x', 'feature/a'],
    ['switch -c main e commit', 'git switch -c main && git commit -m x', 'feature/a'],
    ['switch com -C e commit', 'git -C /outro switch main && git -C /outro commit -m x', 'feature/a'],
  ]
  for (const [name, cmd, branch] of hostile) {
    test(`bloqueia: ${name}`, () => blocked(cmd, branch))
  }
  const controls = [
    ['echo citando push', 'echo "git push origin main"', 'main'],
    ['printf sem pipe', "printf 'git push origin main\\n'", 'main'],
    ['alias git de leitura', 'git -c alias.lg=log lg --oneline', 'main'],
    ['alias de commit em feature', 'git -c alias.co=commit co -m x', 'feature/a'],
    ['sudo na feature', 'sudo -u root git status', 'main'],
    ['env -S inofensivo', "env -S 'echo ok'", 'main'],
    ['bash -lc inofensivo', "bash -lc 'echo ok'", 'main'],
    ['timeout inofensivo', 'timeout 5 git status', 'main'],
    ['gh -R em leitura', 'gh -R owner/repo pr view 9', 'main'],
    ['xargs inofensivo', 'xargs -n 1 echo', 'main'],
    ['git status com caminho absoluto', '/usr/bin/git status', 'main'],
    ['aspas ANSI em texto comum', "echo $'a b'", 'main'],
    ['ANSI-C no comando git status', "$'\\x67it' status", 'main'],
    ['git -C colado em leitura', 'git -C/outro status', 'main'],
    ['switch para feature e commit', 'git switch feature/x && git commit -m x', 'feature/a'],
    ['switch sozinho para main', 'git switch main', 'feature/a'],
    ['checkout de arquivo a partir de main', 'git checkout main -- app.txt && git commit -m x', 'feature/a'],
    ['switch --detach', 'git switch --detach main && git commit -m x', 'feature/a'],
    ['printf feature para sh', "printf 'git push origin %s' feature/x | sh", 'feature/a'],
    ['printf com %%', "printf '100%% ok' | sh", 'main'],
    ['herestring inofensivo', "bash <<< 'echo ok'", 'main'],
    ['find -exec inofensivo', 'find . -exec echo {} \\;', 'main'],
    ['su -c inofensivo', "su -c 'echo ok'", 'main'],
    ['doas leitura', 'doas git status', 'main'],
    ['watch leitura', 'watch -n 5 git status', 'main'],
    ['stdbuf leitura', 'stdbuf -oL git status', 'main'],
    ['env -iS inofensivo', "env -iS 'echo ok'", 'main'],
    ['sudo -Eu leitura', 'sudo -Eu root git status', 'main'],
  ]
  for (const [name, cmd, branch] of controls) {
    test(`permite: ${name}`, () => allowed(cmd, branch))
  }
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
