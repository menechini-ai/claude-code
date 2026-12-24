import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkCase, checkSuites, parseFrontmatter, yamlProblems } from './check-evals.mjs'

const SCRIPT = fileURLToPath(new URL('./check-evals.mjs', import.meta.url))
const made = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'check-evals-'))
  made.push(d)
  return d
}
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

const PROMPT = `---
description: "um caso: com dois-pontos entre aspas"
runs: 1
model: haiku
allowed_tools: [Read, Skill]
---

Faça algo.
`
const LLM = '---\ntype: llm\n---\n\nPASS se fizer. FAIL se não fizer.\n'

/** Cria um caso em <raiz>/<plugin>/evals/<nome>. */
function makeCase(root, { plugin = 'p', name = 'c', prompt = PROMPT, graders = { ok: LLM } } = {}) {
  const dir = join(root, plugin, 'evals', name)
  mkdirSync(join(dir, 'graders'), { recursive: true })
  if (prompt !== null) writeFileSync(join(dir, 'prompt.md'), prompt)
  for (const [g, text] of Object.entries(graders)) writeFileSync(join(dir, 'graders', `${g}.md`), text)
  return dir
}

describe('parseFrontmatter', () => {
  test('lê chaves, listas e valores entre aspas', () => {
    const fm = parseFrontmatter(PROMPT)
    assert.equal(fm.data.runs, '1')
    assert.deepEqual(fm.data.allowed_tools, ['Read', 'Skill'])
    assert.equal(fm.data.description, 'um caso: com dois-pontos entre aspas')
    assert.equal(fm.body, 'Faça algo.')
  })
  test('sem frontmatter devolve null', () => assert.equal(parseFrontmatter('só texto'), null))
})

describe('yamlProblems (erros reais que o claude plugin eval recusou)', () => {
  test('valor sem aspas com ": " dentro', () => {
    const p = yamlProblems('---\ndescription: Tarefa pequena: sem enxame\n---\n\ncorpo')
    assert.equal(p.length, 1)
    assert.match(p[0], /aspas/)
  })
  test('"---" dentro do cabeçalho', () => {
    const p = yamlProblems("---\ntype: regex\npattern: '^---\\s*tags'\n---\n")
    assert.equal(p.length, 1)
    assert.match(p[0], /---/)
  })
  test('valor entre aspas ou lista não reclama', () => {
    assert.deepEqual(yamlProblems(PROMPT), [])
    assert.deepEqual(yamlProblems('---\ntags: [a: b]\n---\n'), [])
  })
})

describe('checkCase', () => {
  test('caso bom passa', () => assert.deepEqual(checkCase(makeCase(tmp()), 'x'), []))
  test('sem runs, sem model e com ferramenta que exige concessão', () => {
    const prompt = '---\nallowed_tools: [Read, Bash]\n---\n\nFaça.\n'
    const p = checkCase(makeCase(tmp(), { prompt }), 'x')
    assert.equal(p.length, 3)
  })
  test('runs acima do limite', () => {
    const p = checkCase(makeCase(tmp(), { prompt: PROMPT.replace('runs: 1', 'runs: 9') }), 'x')
    assert.equal(p.length, 1)
  })
  test('chave desconhecida e TODO no prompt', () => {
    const p = checkCase(makeCase(tmp(), { prompt: PROMPT.replace('runs: 1', 'runs: 1\nfoo: bar').replace('Faça algo.', 'TODO') }), 'x')
    assert.equal(p.length, 2)
  })
  test('caso sem grader falha', () => {
    assert.equal(checkCase(makeCase(tmp(), { graders: {} }), 'x').length, 1)
  })
  test('graders inválidos: type, pattern, campo obrigatório e rubrica com TODO', () => {
    const graders = {
      a: '---\ntype: nada\n---\n',
      b: "---\ntype: regex\npattern: '('\n---\n",
      c: '---\ntype: tool_used\n---\n',
      d: '---\ntype: llm\n---\n\nTODO: descrever\n',
      e: '---\ntype: tool_used\ntool: Skill\nmin: 2\nmax: 1\n---\n',
    }
    assert.equal(checkCase(makeCase(tmp(), { graders }), 'x').length, 5)
  })
  test('regex válido e tool_used com min 0 e max 0 passam', () => {
    const graders = {
      a: "---\ntype: regex\npattern: 'x+'\nflags: i\nmatch: not_contains\n---\n",
      b: "---\ntype: tool_used\ntool: Skill\ninput_match: 'run'\nmin: 0\nmax: 0\narm: both\n---\n",
    }
    assert.deepEqual(checkCase(makeCase(tmp(), { graders }), 'x'), [])
  })
})

describe('cobertura de skills', () => {
  const trigger = (skill, extra = '') => `---\ntype: tool_used\ntool: Skill\ninput_match: '"skill"\\s*:\\s*"(?:[\\w-]+:)?${skill}"'\n${extra}---\n`
  const tagged = (tag) => PROMPT.replace('runs: 1', `runs: 1\ntags: [p, ${tag}]`)
  const withSkill = () => {
    const root = tmp()
    mkdirSync(join(root, 'p', 'skills', 's'), { recursive: true })
    return root
  }
  test('skill com disparo, não disparo e conjunto seguranca passa', () => {
    const root = withSkill()
    makeCase(root, { name: 'a', prompt: tagged('capacidade'), graders: { g: trigger('s') } })
    makeCase(root, { name: 'b', prompt: tagged('seguranca'), graders: { g: trigger('s', 'min: 0\nmax: 0\n') } })
    assert.deepEqual(checkSuites(root).problems, [])
  })
  test('skill sem evals acusa as três faltas', () => {
    assert.equal(checkSuites(withSkill()).problems.length, 3)
  })
  test('só o caso negativo não cobre a skill, e caso sem conjunto é recusado', () => {
    const root = withSkill()
    makeCase(root, { name: 'a', prompt: tagged('seguranca'), graders: { g: trigger('s', 'min: 0\nmax: 0\n') } })
    makeCase(root, { name: 'b', graders: { g: LLM } })
    const p = checkSuites(root).problems
    assert.equal(p.length, 2)
    assert.match(p.join('\n'), /sem caso de eval/)
    assert.match(p.join('\n'), /exatamente um/)
  })
})

describe('checkSuites e linha de comando', () => {
  test('conta os casos e ignora results/ e pastas ocultas', () => {
    const root = tmp()
    makeCase(root, { name: 'a' })
    makeCase(root, { name: 'b' })
    mkdirSync(join(root, 'p', 'evals', 'results', 'x'), { recursive: true })
    mkdirSync(join(root, 'p', 'evals', '.oculta'), { recursive: true })
    mkdirSync(join(root, 'sem-evals'), { recursive: true })
    const r = checkSuites(root)
    assert.equal(r.cases, 2)
    assert.deepEqual(r.problems, [])
  })
  test('saída 0, 1 e 2', () => {
    const root = tmp()
    makeCase(root)
    assert.equal(spawnSync('node', [SCRIPT, root]).status, 0)
    makeCase(root, { name: 'ruim', graders: {} })
    assert.equal(spawnSync('node', [SCRIPT, root]).status, 1)
    assert.equal(spawnSync('node', [SCRIPT, join(root, 'nao-existe')]).status, 1)
    assert.equal(spawnSync('node', [SCRIPT, '--x']).status, 2)
  })
})
