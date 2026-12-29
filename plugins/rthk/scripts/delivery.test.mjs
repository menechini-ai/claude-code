import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { relatorios } from './delivery.mjs'

const PROJECT = fileURLToPath(new URL('./project.mjs', import.meta.url))
const PROOF = fileURLToPath(new URL('./proof.mjs', import.meta.url))
const GOAL = 'Entregar o relatório da missão'
const STAMP = '20260101090000'
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const git = (root, ...args) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

const node = (root, script, ...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' })
  assert.equal(r.status, 0, `${args.join(' ')}: ${r.stdout}${r.stderr}`)
  return r.stdout
}

const gravarJson = (file, valor) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(valor, null, 2))
}

const specDe = () => [
  '# Spec: relatório',
  '',
  '- Status: confirmada pelo usuário',
  '',
  '## Critérios de aceitação',
  '- CA1 (C1): o relatório traz as seções.',
  '- CA2 (C2): o relatório aponta o não verificado.',
  '',
  '## Provas',
  '- CA1 [unidade]: `node --test app.test.mjs`',
  '- CA2 [navegador]: não verificado: sem navegador',
  '',
].join('\n')

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-delivery-'))
  dirs.push(root)
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'app.js'), 'export const ok = true\n')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base')
  node(root, PROJECT, 'init', '--nome', 'Portal')
  node(root, PROJECT, 'objetivo', 'Publicar relatório', '--pronto', 'markdown gravado')
  node(root, PROJECT, 'risco', 'prazo curto', '--nivel', 'alto')
  node(root, PROJECT, 'decisao', 'usar log como fonte', '--origem', 'reunião de design')
  node(root, PROJECT, 'entrega', 'relatório pronto', '--evidencia', 'delivery.test.mjs')

  const dir = join(root, '.rethinking')
  const missao = join(dir, 'missions', STAMP)
  const commitAt = git(root, 'log', '-1', '--format=%cI')
  const fim = Date.parse(commitAt)
  mkdirSync(missao, { recursive: true })
  mkdirSync(join(dir, 'plan'), { recursive: true })
  gravarJson(join(dir, 'mission.json'), { goal: GOAL, status: 'done', tasks: [] })
  gravarJson(join(dir, 'missions', 'current.json'), { id: STAMP, goal: GOAL, status: 'done', tasks: {}, decided: [] })
  gravarJson(join(missao, 'mission.json'), { goal: GOAL, status: 'done', tasks: [] })
  writeFileSync(join(dir, 'plan', `spec-${STAMP}.md`), specDe())
  writeFileSync(
    join(missao, 'events.jsonl'),
    [
      { at: new Date(fim - 60_000).toISOString(), type: 'mission', goal: GOAL, status: 'running' },
      { at: new Date(fim + 60_000).toISOString(), type: 'status', from: 'running', to: 'done' },
    ].map((e) => `${JSON.stringify(e)}\n`).join(''),
  )
  const registro = spawnSync(process.execPath, [PROOF, 'registrar'], {
    cwd: root,
    input: JSON.stringify({ kind: 'command', command: 'node --test app.test.mjs', ok: true, origin: 'lead' }),
    encoding: 'utf8',
  })
  assert.equal(registro.status, 0, registro.stderr)
  gravarJson(join(missao, 'resultados', 't1.json'), {
    id: 't1',
    agent: 'rthk:developer',
    result: {
      status: 'done',
      files: ['app.js'],
      tests: [{ command: 'node --test app.test.mjs', result: 'ok' }],
      decisions: ['usar log como fonte'],
      risks: [],
      unverified: ['teste manual no navegador'],
    },
  })
  const projeto = JSON.parse(readFileSync(join(dir, 'projects', 'current.json'), 'utf8')).id
  return { dir, missao, projeto }
}

describe('delivery.mjs: relatórios de entrega', () => {
  test('CA17: relatorios grava o relatório da missão e do projeto com as seis seções', () => {
    const ctx = repo()
    const relatorioMissao = join(ctx.missao, 'relatorio.md')
    const relatorioProjeto = join(ctx.dir, 'projects', ctx.projeto, 'relatorio.md')

    const caminhos = relatorios(ctx.dir, { missao: STAMP })

    assert.ok(Array.isArray(caminhos), 'devolve os caminhos gravados')
    const resolvidos = caminhos.map((p) => {
      const achado = [resolve(p), resolve(ctx.dir, p)].find((c) => existsSync(c))
      assert.ok(achado, `arquivo retornado não existe: ${p}`)
      return achado
    })
    assert.equal(resolvidos.length, 2)
    assert.ok(resolvidos.includes(resolve(relatorioMissao)), 'caminho do relatório da missão')
    assert.ok(resolvidos.includes(resolve(relatorioProjeto)), 'caminho do relatório do projeto')
    assert.ok(existsSync(relatorioProjeto))

    const texto = readFileSync(relatorioMissao, 'utf8')
    for (const secao of ['Objetivo', 'Critérios e evidências', 'Arquivos e commits', 'Decisões', 'Riscos', 'Não verificado']) {
      assert.match(texto, new RegExp(`^#{1,6}\\s+${secao}\\b`, 'm'), secao)
    }
    assert.match(texto, /Entregar o relatório da missão/)
    assert.match(texto, /\bCA1\b/)
    assert.match(texto, /\bCA2\b/)
    assert.match(texto, /app\.js/)
    assert.match(texto, /usar log como fonte/)
    assert.match(texto, /prazo curto/)
    assert.match(texto, /teste manual no navegador/)
    assert.ok(readFileSync(relatorioProjeto, 'utf8').trim().length > 0)
  })

  test('CA17: relatorios lista a evidência de cada CA com comando, data e resultado', () => {
    const ctx = repo()
    relatorios(ctx.dir, { missao: STAMP })
    const textoRelatorio = readFileSync(join(ctx.missao, 'relatorio.md'), 'utf8')
    assert.match(textoRelatorio, /^\s+- Comando: node --test app\.test\.mjs$/m)
    assert.match(textoRelatorio, /^\s+- Data: \d{4}-\d{2}-\d{2}T\S+$/m)
    assert.match(textoRelatorio, /^\s+- Resultado: ok$/m)
  })

  test('CA17: relatorios recusa missão com path traversal sem gravar nada', () => {
    const ctx = repo()
    const alvo = resolve(ctx.dir, 'missions', '../../fora-m17')
    assert.throws(() => relatorios(ctx.dir, { missao: '../../fora-m17' }), /missão inválida/)
    assert.equal(existsSync(alvo), false)
    assert.equal(existsSync(join(ctx.dir, 'projects', ctx.projeto, 'relatorio.md')), false)
  })

  test('CA17: relatorios recusa id de missão inválido lido do estado sem gravar nada', () => {
    const ctx = repo()
    const alvo = resolve(ctx.dir, 'missions', '../../fora-m17')
    gravarJson(join(ctx.dir, 'missions', 'current.json'), {
      id: '../../fora-m17',
      goal: GOAL,
      status: 'done',
      tasks: {},
      decided: [],
    })
    assert.throws(() => relatorios(ctx.dir), /missão inválida/)
    assert.equal(existsSync(alvo), false)
    assert.equal(existsSync(join(ctx.dir, 'projects', ctx.projeto, 'relatorio.md')), false)
  })

  test('CA17: relatorios escapa <, [, ] e ! do texto do estado no Markdown', () => {
    const ctx = repo()
    gravarJson(join(ctx.dir, 'mission.json'), {
      goal: 'Entregar <script>alert(1)</script> [link](http://x) ![img](http://x)',
      status: 'done',
      tasks: [],
    })
    relatorios(ctx.dir, { missao: STAMP })
    const texto = readFileSync(join(ctx.missao, 'relatorio.md'), 'utf8')
    assert.match(texto, /Entregar/)
    assert.ok(!texto.includes('<script>'), 'tag HTML não deve aparecer crua')
    assert.ok(!texto.includes('[link]('), 'link Markdown não deve aparecer cru')
    assert.ok(!texto.includes('![img]('), 'imagem Markdown não deve aparecer crua')
  })

  test('achado 2: relatorios escapa barra invertida, bidi e status malicioso do estado', () => {
    const ctx = repo()
    const malicioso = {
      goal: '\\[x\\](http://mal) \u202E fim',
      status: 'done\n## Falso [status](http://mal) <b>\u202E',
      tasks: [],
    }
    gravarJson(join(ctx.dir, 'mission.json'), malicioso)
    gravarJson(join(ctx.missao, 'mission.json'), malicioso)
    relatorios(ctx.dir, { missao: STAMP })
    const texto = readFileSync(join(ctx.missao, 'relatorio.md'), 'utf8')
    assert.ok(!/(^|[^\\])(\\\\)*\[x/.test(texto), '\\[x\\](http://mal) não pode virar link ativo')
    assert.ok(!texto.includes('\u202E'), 'caractere bidi não deve aparecer no relatório')
    assert.ok(!/^#{1,6}\s+Falso/m.test(texto), 'título vindo do status não deve virar seção')
    assert.ok(!texto.includes('<b>'), 'tag no status não deve aparecer crua')
    assert.ok(!texto.includes('[status]('), 'link no status não deve aparecer cru')
    assert.match(texto, /^- Estado: done \S/m)
  })

  test('achado 5: relatorios falha sem missão e sem projeto', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-delivery-vazio-'))
    dirs.push(root)
    const dir = join(root, '.rethinking')
    mkdirSync(dir, { recursive: true })
    assert.throws(() => relatorios(dir), /sem missão e sem projeto/)
    assert.equal(existsSync(join(dir, 'missions')), false)
    assert.equal(existsSync(join(dir, 'projects')), false)
  })

  test('achado 5: relatorios com --missao antiga grava só o relatório da missão', () => {
    const ctx = repo()
    const antiga = '20250101090000'
    mkdirSync(join(ctx.dir, 'missions', antiga), { recursive: true })
    gravarJson(join(ctx.dir, 'missions', antiga, 'mission.json'), {
      goal: 'entrega antiga',
      status: 'done',
      tasks: [],
    })
    const caminhos = relatorios(ctx.dir, { missao: antiga })
    assert.equal(caminhos.length, 1)
    assert.ok(caminhos[0].includes(join('missions', antiga, 'relatorio.md')))
    assert.equal(existsSync(join(ctx.missao, 'relatorio.md')), false)
    assert.equal(existsSync(join(ctx.dir, 'projects', ctx.projeto, 'relatorio.md')), false)
  })
})
