import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('./integrate.mjs', import.meta.url))
const GOAL = 'duas rotas em paralelo'
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const gravar = (d, file, texto) => writeFileSync(join(d, file), texto)
const ler = (d, file) => readFileSync(join(d, file), 'utf8')
const commitar = (d, msg) => {
  git(d, 'add', '-A')
  git(d, 'commit', '-q', '-m', msg)
}

/** Repositório com `main` e uma feature um commit à frente, com missão corrente. */
const repo = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-integrate-'))
  dirs.push(d)
  git(d, 'init', '-q', '-b', 'main')
  git(d, 'config', 'user.name', 't')
  git(d, 'config', 'user.email', 't@t')
  git(d, 'config', 'commit.gpgsign', 'false')
  gravar(d, '.gitignore', '.rethinking/\n')
  gravar(d, 'a.txt', 'um\n')
  gravar(d, 'b.txt', 'dois\n')
  commitar(d, 'i')
  git(d, 'checkout', '-q', '-b', 'feature/x')
  gravar(d, 'so-feature.txt', 'feature\n')
  commitar(d, 'só na feature')
  mkdirSync(join(d, '.rethinking', 'plan'), { recursive: true })
  gravar(d, '.rethinking/mission.json', JSON.stringify({ goal: GOAL, status: 'running', tasks: [] }))
  return d
}

const rodar = (d, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: d, encoding: 'utf8' })

/** Saída esperada: exit 0 e uma linha JSON. */
const json = (d, ...args) => {
  const r = rodar(d, ...args)
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout.trim())
}

const wt = (d, id) => join(d, '.rethinking', 'wt', id)
const registro = (d, id) => join(d, '.rethinking', 'plan', `tarefa-${id}.wt.json`)
const patch = (d, id) => join(d, '.rethinking', 'plan', `tarefa-${id}.patch`)
const criar = (d, id, arquivos) => json(d, 'criar', id, '--arquivos', arquivos)
const integrar = (d, id, verificar = 'true') => json(d, 'integrar', id, '--verificar', verificar, '--mensagem', `tarefa ${id}`)

/** Cria a worktree, grava `escritas` nela e coleta o patch. */
const coletada = (d, id, arquivos, escritas) => {
  criar(d, id, arquivos)
  assert.ok(existsSync(wt(d, id)), `worktree ${id} não foi criada`)
  for (const [file, texto] of Object.entries(escritas)) gravar(wt(d, id), file, texto)
  return json(d, 'coletar', id)
}

describe('integrate.mjs criar', () => {
  test('T3: a worktree tem o commit que só existe na feature e o registro guarda base, branch e arquivos', () => {
    const d = repo()
    criar(d, '1', 'a.txt,novo.txt')

    assert.equal(ler(wt(d, '1'), 'so-feature.txt'), 'feature\n')
    const r = JSON.parse(readFileSync(registro(d, '1'), 'utf8'))
    assert.equal(r.id, '1')
    assert.equal(r.goal, GOAL)
    assert.deepEqual(r.files, ['a.txt', 'novo.txt'])
    assert.equal(r.base, git(wt(d, '1'), 'rev-parse', 'HEAD'))
    assert.equal(r.branch, 'feature/x')
    assert.ok(r.at)
  })

  test('T4: recusa em branch protegida', () => {
    const d = repo()
    for (const branch of ['main', 'develop', 'master']) {
      git(d, 'checkout', '-q', ...(branch === 'main' ? [branch] : ['-b', branch]))
      const r = criar(d, '1', 'a.txt')
      assert.equal(r.ok, false, branch)
      assert.equal(existsSync(wt(d, '1')), false, branch)
      assert.equal(existsSync(registro(d, '1')), false, branch)
    }
  })

  test('T4: recusa worktree ou patch existente sem apagar nada', () => {
    const d = repo()
    criar(d, '1', 'a.txt')
    gravar(wt(d, '1'), 'a.txt', 'trabalho do agente\n')
    const antes = readFileSync(registro(d, '1'), 'utf8')

    assert.equal(criar(d, '1', 'a.txt').ok, false)
    assert.equal(ler(wt(d, '1'), 'a.txt'), 'trabalho do agente\n')
    assert.equal(readFileSync(registro(d, '1'), 'utf8'), antes)

    writeFileSync(patch(d, '2'), 'patch pendente\n')
    assert.equal(criar(d, '2', 'b.txt').ok, false)
    assert.equal(readFileSync(patch(d, '2'), 'utf8'), 'patch pendente\n')
    assert.equal(existsSync(wt(d, '2')), false)
  })

  test('T4: recusa arquivo compartilhado com outro registro, igual ou por glob', () => {
    const d = repo()
    mkdirSync(join(d, 'src'))
    gravar(d, 'src/c.js', 'c\n')
    commitar(d, 'src')
    criar(d, '1', 'a.txt,src/**')
    const antes = readFileSync(registro(d, '1'), 'utf8')

    for (const arquivos of ['a.txt', 'src/c.js']) {
      assert.equal(criar(d, '2', arquivos).ok, false, arquivos)
      assert.equal(existsSync(wt(d, '2')), false, arquivos)
      assert.equal(existsSync(registro(d, '2')), false, arquivos)
    }
    assert.equal(readFileSync(registro(d, '1'), 'utf8'), antes)
  })

  test('T4: recusa arquivo da tarefa sem commit, alterado ou novo', () => {
    const d = repo()
    gravar(d, 'a.txt', 'sem commit\n')
    gravar(d, 'novo.txt', 'novo sem commit\n')

    for (const arquivo of ['a.txt', 'novo.txt']) {
      assert.equal(criar(d, '1', arquivo).ok, false, arquivo)
      assert.equal(existsSync(wt(d, '1')), false, arquivo)
      assert.equal(existsSync(registro(d, '1')), false, arquivo)
    }
    assert.equal(ler(d, 'a.txt'), 'sem commit\n')
    assert.equal(ler(d, 'novo.txt'), 'novo sem commit\n')
  })
})

describe('integrate.mjs integrar', () => {
  test('T6: integrar 2 tarefas cria 2 commits, cada um só com os arquivos da sua tarefa', () => {
    const d = repo()
    coletada(d, '1', 'a.txt', { 'a.txt': 'tarefa 1\n' })
    coletada(d, '2', 'b.txt,c.txt', { 'b.txt': 'tarefa 2\n', 'c.txt': 'novo\n' })
    gravar(d, 'do-usuario.txt', 'em stage\n')
    git(d, 'add', 'do-usuario.txt')
    const antes = git(d, 'rev-parse', 'HEAD')

    for (const id of ['1', '2']) {
      const r = integrar(d, id)
      assert.equal(r.ok, true, r.reason)
    }

    assert.equal(git(d, 'rev-list', '--count', `${antes}..HEAD`), '2')
    const arquivos = (ref) => git(d, 'show', '--name-only', '--format=', ref).split('\n').sort()
    assert.deepEqual(arquivos('HEAD~1'), ['a.txt'])
    assert.deepEqual(arquivos('HEAD'), ['b.txt', 'c.txt'])
    assert.equal(git(d, 'diff', '--cached', '--name-only'), 'do-usuario.txt')
    for (const id of ['1', '2']) {
      for (const sobra of [wt(d, id), patch(d, id), registro(d, id)]) assert.equal(existsSync(sobra), false, sobra)
    }
  })

  test('T7: verificação que falha mantém HEAD, restaura os arquivos e preserva patch e worktree', () => {
    const d = repo()
    coletada(d, '1', 'a.txt,c.txt', { 'a.txt': 'mudou\n', 'c.txt': 'novo\n' })
    const antes = git(d, 'rev-parse', 'HEAD')

    const r = integrar(d, '1', 'false')

    assert.equal(r.ok, false)
    assert.equal(r.comando, 'false')
    assert.ok(r.reason)
    assert.ok(r.patch)
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(ler(d, 'a.txt'), 'um\n')
    assert.equal(existsSync(join(d, 'c.txt')), false)
    for (const fica of [wt(d, '1'), patch(d, '1'), registro(d, '1')]) assert.equal(existsSync(fica), true, fica)
  })

  /** Recusado: nada muda na árvore nem no histórico, e o patch fica. */
  const intacto = (d, antes) => {
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(ler(d, 'a.txt'), 'um\n')
    assert.equal(existsSync(patch(d, '1')), true)
    assert.equal(existsSync(wt(d, '1')), true)
  }
  const pronta = (escritas = { 'a.txt': 'mudou\n' }) => {
    const d = repo()
    coletada(d, '1', 'a.txt', escritas)
    return [d, git(d, 'rev-parse', 'HEAD')]
  }

  test('T8: recusa sem --verificar', () => {
    const [d, antes] = pronta()
    const r = rodar(d, 'integrar', '1', '--mensagem', 'tarefa 1')

    assert.ok([0, 2].includes(r.status), r.stderr)
    if (r.status === 0) assert.equal(JSON.parse(r.stdout.trim()).ok, false)
    intacto(d, antes)
  })

  test('T8: recusa em branch protegida', () => {
    const [d, antes] = pronta()
    git(d, 'checkout', '-q', '-b', 'develop')

    assert.equal(integrar(d, '1').ok, false)
    intacto(d, antes)
  })

  test('T8: recusa arquivo fora da lista', () => {
    const [d, antes] = pronta({ 'a.txt': 'mudou\n', 'fora.txt': 'fora\n' })
    const r = integrar(d, '1')

    assert.equal(r.ok, false)
    assert.match(r.reason, /fora\.txt/)
    assert.equal(existsSync(join(d, 'fora.txt')), false)
    intacto(d, antes)
  })

  test('T8: recusa git push na verificação sem rodar o comando', () => {
    const [d, antes] = pronta()
    const r = integrar(d, '1', 'touch rodou.txt && git push origin HEAD')

    assert.equal(r.ok, false)
    assert.match(r.reason, /push/)
    assert.equal(existsSync(join(d, 'rodou.txt')), false)
    intacto(d, antes)
  })
})

import { chmodSync } from 'node:fs'
import { delegate } from './opencode.mjs'

describe('integrate.mjs: correções de revisão', () => {
  const pronta = (escritas = { 'a.txt': 'mudou\n' }) => {
    const d = repo()
    coletada(d, '1', 'a.txt', escritas)
    return [d, git(d, 'rev-parse', 'HEAD')]
  }
  const intacto = (d, antes) => {
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(ler(d, 'a.txt'), 'um\n')
    assert.equal(existsSync(patch(d, '1')), true)
    assert.equal(existsSync(wt(d, '1')), true)
  }
  test('T-R5: recusa se a verificação trocar a branch ou mudar o HEAD, sem commitar', () => {
    const [d, antes] = pronta()
    const r = integrar(d, '1', 'git checkout -q -b outra')
    assert.equal(r.ok, false)
    assert.equal(git(d, 'rev-parse', '--abbrev-ref', 'HEAD'), 'outra')
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)

    const [d2, antes2] = pronta()
    const r2 = integrar(d2, '1', 'git commit -q -am desvio')
    assert.equal(r2.ok, false)
    assert.equal(git(d2, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature/x')
    assert.notEqual(git(d2, 'rev-parse', 'HEAD'), antes2)
    assert.equal(git(d2, 'log', '-1', '--format=%s'), 'desvio')
  })

  test('recusa git push com opções antes do subcomando (tokenizador)', () => {
    for (const cmd of ['git -C . push origin HEAD', 'git -c a.b=c push origin HEAD']) {
      const [d, antes] = pronta()
      const r = integrar(d, '1', `touch rodou.txt && ${cmd}`)
      assert.equal(r.ok, false, cmd)
      assert.match(r.reason, /push/)
      assert.equal(existsSync(join(d, 'rodou.txt')), false, cmd)
      intacto(d, antes)
    }
  })

  test('normaliza ./ // e \\ em criar, na interseção e nos arquivos sem commit', () => {
    const d = repo()
    mkdirSync(join(d, 'src'))
    gravar(d, 'src/c.js', 'c\n')
    commitar(d, 'src')
    const r = criar(d, '1', './src\\c.js')
    assert.equal(r.ok, true, r.reason)
    assert.deepEqual(JSON.parse(readFileSync(registro(d, '1'), 'utf8')).files, ['src/c.js'])
    const r2 = criar(d, '2', 'src//c.js')
    assert.equal(r2.ok, false)
    assert.match(r2.reason, /comum/)

    const d2 = repo()
    gravar(d2, 'a.txt', 'sem commit\n')
    const r3 = criar(d2, '1', './a.txt')
    assert.equal(r3.ok, false)
    assert.match(r3.reason, /sem commit/)
  })

  test('recusa arquivo sem commit com acento (sujos com -z)', () => {
    const d = repo()
    git(d, 'config', 'core.quotepath', 'true')
    gravar(d, 'novoç.txt', 'sem commit\n')
    const r = criar(d, '1', 'novoç.txt')
    assert.equal(r.ok, false)
    assert.match(r.reason, /sem commit/)
  })

  test('delegate passa goal e arquivos ao registro e integrar funciona', async () => {
    const d = repo()
    const task = join(d, '.rethinking', 'plan', 'tarefa-9.md')
    gravar(d, '.rethinking/plan/tarefa-9.md', 'faça x\narquivos: a.txt\n')
    const bin = join(d, 'oc-fake')
    writeFileSync(bin, '#!/bin/sh\necho mudou > a.txt\necho \'{"type":"tool_use"}\'\necho \'{"type":"text","part":{"text":"feito"}}\'\n')
    chmodSync(bin, 0o755)

    const del = await delegate({ file: task, id: '9', root: d, bin })
    assert.equal(del.fallback, false, del.reason)
    const rec = JSON.parse(readFileSync(registro(d, '9'), 'utf8'))
    assert.equal(rec.goal, GOAL)
    assert.deepEqual(rec.files, ['a.txt'])

    const r = integrar(d, '9')
    assert.equal(r.ok, true, r.reason)
    assert.equal(ler(d, 'a.txt'), 'mudou\n')
  })

  test('recusas trazem proximo com git apply -R quando aplicado e --discard', () => {
    const [d, antes] = pronta()
    git(d, 'apply', '--binary', patch(d, '1'))
    const r = integrar(d, '1')
    assert.equal(r.ok, false)
    assert.match(r.reason, /mudança local/)
    assert.match(r.proximo, /git apply -R/)
    assert.ok(r.proximo.includes(patch(d, '1')))
    assert.match(r.proximo, /opencode\.mjs.*--discard 1/)
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)

    const [d2] = pronta()
    git(d2, 'checkout', '-q', '-b', 'develop')
    const r2 = integrar(d2, '1')
    assert.equal(r2.ok, false)
    assert.match(r2.proximo, /opencode\.mjs.*--discard 1/)
  })
})

describe('integrate.mjs: correção 2', () => {
  const pronta = (escritas = { 'a.txt': 'mudou\n' }) => {
    const d = repo()
    coletada(d, '1', 'a.txt', escritas)
    return [d, git(d, 'rev-parse', 'HEAD')]
  }
  const intacto = (d, antes) => {
    assert.equal(git(d, 'rev-parse', 'HEAD'), antes)
    assert.equal(ler(d, 'a.txt'), 'um\n')
    assert.equal(existsSync(patch(d, '1')), true)
    assert.equal(existsSync(wt(d, '1')), true)
  }

  test('recusa git push por regra conservadora em formas indiretas e com opções', () => {
    const comandos = ['git -C . push origin HEAD', 'git -c a=b push origin HEAD', 'bash -c "git push origin HEAD"', 'git -c alias.p=push p', 'echo "$(git push)"']
    for (const cmd of comandos) {
      const [d, antes] = pronta()
      const r = integrar(d, '1', cmd)
      assert.equal(r.ok, false, cmd)
      assert.match(r.reason, /push/, cmd)
      intacto(d, antes)
    }
  })

  test('verificação que troca branch ou muda HEAD diz que o patch continua aplicado e manda reverter sem descartar', () => {
    for (const cmd of ['git checkout -q -b outra', 'git commit -q -am desvio']) {
      const [d] = pronta()
      const r = integrar(d, '1', cmd)
      assert.equal(r.ok, false, cmd)
      assert.match(r.reason, /continua aplicado/, cmd)
      assert.equal(r.proximo, `git apply -R --binary "${patch(d, '1')}"`, cmd)
      assert.doesNotMatch(r.proximo, /discard/, cmd)
    }
  })

  test('recusas de criar, coletar e integrar trazem proximo com o caminho absoluto de opencode.mjs', () => {
    const abs = fileURLToPath(new URL('./opencode.mjs', import.meta.url))

    const d = repo()
    git(d, 'checkout', '-q', 'main')
    const r = criar(d, '1', 'a.txt')
    assert.equal(r.ok, false)
    assert.match(r.proximo, /--discard 1/)
    assert.ok(r.proximo.includes(abs), r.proximo)
    assert.doesNotMatch(r.proximo, /CLAUDE_PLUGIN_ROOT/)

    const d2 = repo()
    const c = json(d2, 'coletar', '9')
    assert.equal(c.ok, false)
    assert.match(c.proximo, /--discard 9/)
    assert.ok(c.proximo.includes(abs), c.proximo)
    assert.doesNotMatch(c.proximo, /CLAUDE_PLUGIN_ROOT/)

    const d3 = repo()
    coletada(d3, '1', 'a.txt', { 'a.txt': 'mudou\n' })
    git(d3, 'checkout', '-q', '-b', 'develop')
    const i = integrar(d3, '1')
    assert.equal(i.ok, false)
    assert.match(i.proximo, /--discard 1/)
    assert.ok(i.proximo.includes(abs), i.proximo)
    assert.doesNotMatch(i.proximo, /CLAUDE_PLUGIN_ROOT/)
  })
})

describe('integrate.mjs: integrar recusa branch protegida com registro nascido nela', () => {
  test('T8: recusa em main, develop e master com patch coletado e registro apontando a própria branch', () => {
    for (const branch of ['main', 'develop', 'master']) {
      const d = repo()
      coletada(d, '1', 'a.txt', { 'a.txt': 'mudou\n' })
      git(d, 'checkout', '-q', ...(branch === 'main' ? [branch] : ['-b', branch, 'main']))
      const rec = JSON.parse(readFileSync(registro(d, '1'), 'utf8'))
      rec.branch = branch
      writeFileSync(registro(d, '1'), JSON.stringify(rec))
      const antes = git(d, 'rev-parse', 'HEAD')

      const r = integrar(d, '1')

      assert.equal(r.ok, false, branch)
      assert.match(r.reason, /protegida/, branch)
      assert.equal(git(d, 'rev-parse', 'HEAD'), antes, branch)
      assert.equal(ler(d, 'a.txt'), 'um\n', branch)
      assert.equal(existsSync(join(d, 'so-feature.txt')), false, branch)
      assert.equal(existsSync(patch(d, '1')), true, branch)
      assert.equal(existsSync(wt(d, '1')), true, branch)
    }
  })
})
