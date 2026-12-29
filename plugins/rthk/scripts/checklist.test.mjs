import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { attest } from './attest.mjs'
import { checkFicha, checkRequirements, estimateCost, listVerifications, parsePerfil, checkMission, checkRequests, checkReview, checkSeams, checkSpec, parseReview, parseSpec, run, saveBudget } from './checklist.mjs'

const SCRIPT = fileURLToPath(new URL('./checklist.mjs', import.meta.url))
const PROJECT = fileURLToPath(new URL('./project.mjs', import.meta.url))
const PROOF = fileURLToPath(new URL('./proof.mjs', import.meta.url))
const made = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-checklist-'))
  made.push(d)
  mkdirSync(join(d, 'plan'))
  return d
}
const projectTmp = () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-checklist-projeto-'))
  made.push(root)
  const dir = join(root, '.rethinking')
  mkdirSync(join(dir, 'plan'), { recursive: true })
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'app.txt'), 'base\n')
  const git = (...args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  }
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base')
  const init = spawnSync(process.execPath, [PROJECT, 'init', '--nome', 'x'], { cwd: root, encoding: 'utf8' })
  assert.equal(init.status, 0, init.stderr)
  return { root, dir }
}
const currentMission = (dir, m, id = '20261217090000') => {
  const folder = join(dir, 'missions', id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(dir, 'missions', 'current.json'),
    JSON.stringify({ id, goal: m.goal, status: m.status, tasks: Object.fromEntries(m.tasks.map((t) => [t.id, t.state])), decided: [] }),
  )
  writeFileSync(join(folder, 'mission.json'), JSON.stringify(m))
}
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

const SPEC = `# Spec: x

- Status: confirmada pelo usuário

## Requisitos
- R1: algo

## Critérios de aceitação
- CA1 (C1): faz a coisa
- CA2 (C2): doc existe, conferir com \`test -f README.md\`
- CA3 (C3): outra coisa

## Testes planejados (fase vermelha)
- T1 (CA1): a.test.mjs, verifica a coisa, falha hoje
- T2 (CA3, CA1): b.test.mjs, verifica outra

## Tarefas
- [ ] 1. passo — arquivos: a — entrega: a.mjs exporta f
- [ ] 2. outro — arquivos: b — depende de: 1
`

const LEVEL = ['N1', 'N2', 'N3', 'N4', 'N5'].map((n) => `- ${n}: sim — evidência ${n}`)
const review = (verdict, rows, level = LEVEL) => `# Revisão: x

- Veredito: ${verdict}

## Critérios de aceitação
| CA | Atendido | Evidência |
| --- | --- | --- |
${rows.join('\n')}

## Nível
${level.join('\n')}

## Achados
nenhum
`

const mission = (over = {}) => ({
  goal: 'g',
  status: 'running',
  tasks: [{ id: '1', title: 't', agent: 'developer', state: 'done' }],
  ...over,
})

describe('parseSpec', () => {
  test('lê CA, T e o comando entre crases', () => {
    const s = parseSpec(SPEC)
    assert.deepEqual(s.cas.map((c) => c.id), ['CA1', 'CA2', 'CA3'])
    assert.equal(s.cas[1].hasCommand, true)
    assert.equal(s.cas[0].hasCommand, false)
    assert.deepEqual(s.tests, [
      { id: 'T1', covers: ['CA1'] },
      { id: 'T2', covers: ['CA3', 'CA1'] },
    ])
  })
})

describe('checkSpec', () => {
  test('spec ligada passa', () => assert.deepEqual(checkSpec(parseSpec(SPEC)).problems, []))
  test('CA sem teste e sem comando falha', () => {
    const r = checkSpec(parseSpec(SPEC.replace('- T2 (CA3, CA1)', '- T2 (CA1)')))
    assert.deepEqual(r.problems, ['CA3 não tem teste T nem comando entre crases'])
  })
  test('T que aponta para CA inexistente falha', () => {
    const r = checkSpec(parseSpec(SPEC.replace('T1 (CA1)', 'T1 (CA9)')))
    assert.ok(r.problems.some((p) => p.includes('CA9')))
  })
  test('spec sem CA falha', () => {
    assert.equal(checkSpec(parseSpec('# Spec\n')).problems.length, 1)
  })
})

describe('checkMission', () => {
  test('missão válida passa', () => assert.deepEqual(checkMission(mission()).problems, []))
  test('status e state inválidos falham', () => {
    const r = checkMission(mission({ status: 'x', tasks: [{ id: '1', title: 't', agent: 'a', state: 'y' }] }))
    assert.equal(r.problems.length, 2)
  })
  test('depends para tarefa inexistente falha', () => {
    const r = checkMission(mission({ tasks: [{ id: '1', title: 't', agent: 'a', state: 'pending', depends: ['9'] }] }))
    assert.equal(r.problems.length, 1)
  })
  test('done com tarefa pendente e sem result falha', () => {
    const r = checkMission(mission({ status: 'done', tasks: [{ id: '1', title: 't', agent: 'a', state: 'pending' }] }))
    assert.equal(r.problems.length, 2)
  })
  test('decision inválida falha', () => {
    const r = checkMission(mission({ approvals: [{ id: 'a1', action: 'x', decision: 'talvez' }] }))
    assert.equal(r.problems.length, 1)
  })
})

describe('checkReview', () => {
  const spec = parseSpec(SPEC)
  const rows = ['| CA1 | sim | a.test.mjs:3 |', '| CA2 | sim | `test -f README.md` |', '| CA3 | sim | b.test.mjs:9 |']
  test('PASS com evidência em todos passa', () => {
    assert.deepEqual(checkReview(spec, parseReview(review('PASS', rows))).problems, [])
  })
  test('sim sem evidência falha', () => {
    const r = checkReview(spec, parseReview(review('FAIL-IMPL', ['| CA1 | sim | - |', rows[1], rows[2]])))
    assert.deepEqual(r.problems, ['CA1 marcado sim sem evidência'])
  })
  test('CA ausente da tabela falha', () => {
    const r = checkReview(spec, parseReview(review('FAIL-IMPL', [rows[0], rows[1]])))
    assert.deepEqual(r.problems, ['CA3 não está na tabela da revisão'])
  })
  test('PASS com CA não verificado falha', () => {
    const r = checkReview(spec, parseReview(review('PASS', [rows[0], rows[1], '| CA3 | não verificado | sem tempo |'])))
    assert.ok(r.problems.some((p) => p.startsWith('PASS com CA')))
  })
  test('veredito inválido falha', () => {
    assert.ok(checkReview(spec, parseReview(review('OK', rows))).problems[0].startsWith('veredito inválido'))
  })
})

describe('nível, spec confirmada e costuras', () => {
  const spec = parseSpec(SPEC)
  const rows = ['| CA1 | sim | a:1 |', '| CA2 | sim | `cmd` |', '| CA3 | sim | b:2 |']
  test('PASS sem a seção Nível falha', () => {
    const r = checkReview(spec, parseReview(review('PASS', rows, [])))
    assert.ok(r.problems[0].startsWith('PASS sem teste do nível'))
  })
  test('PASS com N3 em não falha', () => {
    const level = LEVEL.map((l) => (l.startsWith('- N3') ? '- N3: não — falta README' : l))
    assert.ok(checkReview(spec, parseReview(review('PASS', rows, level))).problems[0].includes('N3'))
  })
  test('PASS com spec em rascunho falha', () => {
    const draft = parseSpec(SPEC.replace('confirmada pelo usuário', 'rascunho'))
    assert.ok(checkReview(draft, parseReview(review('PASS', rows))).problems[0].includes('não está confirmada'))
  })
  test('FAIL não exige o teste do nível', () => {
    assert.deepEqual(checkReview(spec, parseReview(review('FAIL-IMPL', rows, []))).problems, [])
  })
  test('tarefa que alimenta outra precisa de entrega', () => {
    assert.deepEqual(checkSeams(spec).problems, [])
    const bad = parseSpec(SPEC.replace(' — entrega: a.mjs exporta f', ''))
    assert.equal(checkSeams(bad).problems.length, 1)
  })
  test('sem dependência, costuras não se aplica', () => {
    assert.equal(checkSeams(parseSpec(SPEC.replace(' — depende de: 1', ''))).total, 0)
  })
})

describe('ficha, goal, notas e pendências', () => {
  const ficha = (skip) =>
    ['Objetivo', 'Para quem usa', 'O que conta como pronto', 'Restrições', 'Fora de escopo', 'Referências', 'Perfil da missão']
      .map((t) => (t === skip ? `## ${t}\n` : `## ${t}\n${t === 'Perfil da missão' ? '- Tipo: feature\n- Risco: baixo' : 'algo'}\n`))
      .join('\n')
  test('ficha completa passa e seção vazia falha', () => {
    assert.deepEqual(checkFicha(ficha()).problems, [])
    assert.equal(checkFicha(ficha('Restrições')).problems.length, 1)
  })
  test('goal com mais de 160 caracteres ou em duas linhas falha', () => {
    assert.equal(checkMission(mission({ goal: 'x'.repeat(161) })).problems.length, 1)
    assert.equal(checkMission(mission({ goal: 'a\nb' })).problems.length, 1)
  })
  test('notas fora de 0 a 100 ou com mais de 3 entradas falham', () => {
    assert.deepEqual(checkMission(mission({ notas: [60, 80, 95] })).problems, [])
    assert.equal(checkMission(mission({ notas: [60, 101] })).problems.length, 1)
    assert.equal(checkMission(mission({ notas: [1, 2, 3, 4] })).problems.length, 1)
  })
  test('blocked e partial exigem pendências com comando pronto', () => {
    assert.equal(checkMission(mission({ status: 'blocked' })).problems.length, 1)
    assert.equal(checkMission(mission({ status: 'partial', pendencias: [{ acao: 'x' }] })).problems.length, 1)
    assert.deepEqual(checkMission(mission({ status: 'blocked', pendencias: [{ acao: 'x', comando: 'y' }] })).problems, [])
  })
})

describe('critério vago, evidência vaga e ordem de correção', () => {
  const spec = (ca) => parseSpec(SPEC.replace('- CA1 (C1): faz a coisa', `- CA1 (C1): ${ca}`))
  test('adjetivo sem número, comando nem texto exato é vago', () => {
    const r = checkSpec(spec('o código fica mais limpo e robusto'))
    assert.ok(r.problems.some((p) => p.startsWith('CA1 é vago')))
  })
  test('adjetivo com número, comando ou texto exato passa', () => {
    for (const ca of ['o código fica mais limpo, com 0 erros do `oxlint`', 'a mensagem "melhor" aparece no resultado', 'a resposta é mais rápida: abaixo de 200 ms'])
      assert.deepEqual(checkSpec(spec(ca)).problems, [], ca)
  })
  test('critério com mais de 30 palavras falha', () => {
    const r = checkSpec(spec(Array.from({ length: 31 }, (_, i) => `palavra${i}`).join(' ')))
    assert.ok(r.problems.some((p) => p.includes('31 palavras')))
  })
  test('critério com exatamente 30 palavras passa', () => {
    assert.deepEqual(checkSpec(spec(Array.from({ length: 30 }, (_, i) => `palavra${i}`).join(' '))).problems, [])
  })
  test('evidência vaga falha; arquivo:linha, comando, T e arquivo passam', () => {
    const base = parseSpec(SPEC)
    const rows = (e1) => [`| CA1 | sim | ${e1} |`, '| CA2 | sim | `cmd` |', '| CA3 | sim | b.test.mjs:9 |']
    for (const ok of ['a.test.mjs:3', '`node --test`', 'T1', 'README.md'])
      assert.deepEqual(checkReview(base, parseReview(review('PASS', rows(ok)))).problems, [], ok)
    for (const bad of ['ok', 'verificado', 'está certo'])
      assert.ok(checkReview(base, parseReview(review('PASS', rows(bad)))).problems[0].includes('evidência vaga'), bad)
  })
  test('ordem de correção vai do item que mais pesa ao que menos pesa', () => {
    const d = tmp()
    writeFileSync(join(d, 'plan', 'spec-202612170900.md'), SPEC.replace('- T2 (CA3, CA1)', '- T2 (CA1)'))
    writeFileSync(join(d, 'mission.json'), JSON.stringify(mission({ goal: '' })))
    const r = run(d)
    assert.deepEqual(r.ordem.map((o) => o.id).sort(), ['missao-valida', 'spec-ligacoes'])
    assert.ok(r.ordem[0].perdidos > r.ordem[1].perdidos, 'o item que mais pesa vem primeiro')
    assert.deepEqual(r.ordem.map((o) => o.perdidos), r.ordem.map((o) => o.perdidos).sort((a, b) => b - a))
  })
  test('sem falhas, a ordem é vazia', () => assert.deepEqual(run(tmp()).ordem, []))
})

describe('exemplos de calibração (travam a nota do checklist)', () => {
  const example = (name) => run(fileURLToPath(new URL(`../examples/${name}`, import.meta.url)))
  test('missao-boa tira 100, passa em todos os itens e não tem o que corrigir', () => {
    const r = example('missao-boa')
    assert.equal(r.nota, 100)
    assert.equal(r.ok, true)
    assert.equal(r.aplicaveis, 6)
    assert.deepEqual(r.ordem, [])
  })
  test('missao-ruim reprova nos seis itens e a nota fica fixa em 24', () => {
    const r = example('missao-ruim')
    assert.equal(r.ok, false)
    assert.equal(r.aplicaveis, 6)
    assert.equal(r.items.filter((i) => i.problems?.length).length, 6)
    assert.equal(r.nota, 24, 'se mudou de propósito, atualize este número e o examples/README.md')
    assert.equal(r.ordem[0].id, 'revisao-evidencia')
  })
  test('a missao-ruim mostra cada regra nova: vago, longo, evidência vaga, nível e notas', () => {
    const text = JSON.stringify(example('missao-ruim').items)
    for (const trecho of ['é vago', 'palavras (máximo', 'evidência vaga', 'teste do nível', 'notas com mais de 3'])
      assert.ok(text.includes(trecho), trecho)
  })
})

describe('perfil da missão, custo calculado e verificações', () => {
  const FICHA = (tipo, risco) => `## Perfil da missão\n- Tipo: ${tipo}\n- Risco: ${risco}\n`
  test('parsePerfil lê tipo e risco, em minúsculas', () => {
    assert.deepEqual(parsePerfil(FICHA('Fix', 'ALTO')), { tipo: 'fix', risco: 'alto' })
    assert.deepEqual(parsePerfil('sem seção'), { tipo: '', risco: '' })
  })
  test('ficha com tipo ou risco fora da lista falha', () => {
    const base = ['Objetivo', 'Para quem usa', 'O que conta como pronto', 'Restrições', 'Fora de escopo', 'Referências'].map((t) => `## ${t}\nalgo\n`).join('\n')
    assert.deepEqual(checkFicha(`${base}\n${FICHA('feature', 'baixo')}`).problems, [])
    assert.equal(checkFicha(`${base}\n${FICHA('milagre', 'baixo')}`).problems.length, 1)
    assert.deepEqual(checkFicha(`${base}\n${FICHA('feature', 'médio')}`).problems, [], 'com ou sem acento')
    assert.equal(checkFicha(`${base}\n${FICHA('feature', 'enorme')}`).problems.length, 1)
    assert.equal(checkFicha(base).problems.length, 3, 'seção ausente + tipo + risco')
  })
  test('tipo fix exige teste T; os outros tipos não', () => {
    const semT = parseSpec(SPEC.replace(/- T1 .*\n/, '').replace(/- T2 .*\n/, ''))
    assert.ok(checkSpec(semT, { tipo: 'fix', risco: 'baixo' }).problems.some((p) => p.startsWith('tipo fix exige')))
    assert.ok(!checkSpec(semT, { tipo: 'docs', risco: 'baixo' }).problems.some((p) => p.startsWith('tipo fix')))
  })
  test('risco alto exige tarefa do agente security', () => {
    const sem = mission()
    const com = mission({ tasks: [...sem.tasks, { id: '2', title: 's', agent: 'security', state: 'done' }] })
    assert.ok(checkMission(sem, { tipo: 'feature', risco: 'alto' }).problems.some((p) => p.includes('security')))
    assert.deepEqual(checkMission(com, { tipo: 'feature', risco: 'alto' }).problems, [])
    assert.deepEqual(checkMission(sem, { tipo: 'feature', risco: 'baixo' }).problems, [])
  })
  test('done exige verificações ok, exceto em docs e prompt', () => {
    const done = (extra = {}) => mission({ status: 'done', result: 'ok', ...extra })
    const feat = { tipo: 'feature', risco: 'baixo' }
    assert.ok(checkMission(done(), feat).problems.some((p) => p.includes('sem verificacoes')))
    assert.deepEqual(checkMission(done({ verificacoes: [{ comando: 'node --test', resultado: 'ok' }] }), feat).problems, [])
    assert.ok(checkMission(done({ verificacoes: [{ comando: 'node --test', resultado: 'falhou' }] }), feat).problems.some((p) => p.includes('falhou')))
    assert.deepEqual(checkMission(done(), { tipo: 'docs', risco: 'baixo' }).problems, [])
    assert.deepEqual(checkMission(done(), null).problems, [], 'sem ficha (tarefa pequena) não exige')
  })
  test('verificações com formato inválido falham', () => {
    assert.equal(checkMission(mission({ verificacoes: [{ comando: '', resultado: 'ok' }] })).problems.length, 1)
    assert.equal(checkMission(mission({ verificacoes: [{ comando: 'x', resultado: 'talvez' }] })).problems.length, 1)
  })
  test('custo é calculado das tarefas da spec', () => {
    const spec = parseSpec(SPEC) // 2 tarefas
    const baixo = estimateCost(spec, { tipo: 'feature', risco: 'baixo' })
    assert.deepEqual([baixo.total, baixo.sonnet, baixo.haiku], [9, 6, 3])
    assert.equal(baixo.linha, 'Despachos previstos: 9 (6 Sonnet, 3 Haiku); teto: 15; em paralelo: até 2; voltas de correção: até 2.')
    assert.equal(estimateCost(spec, { tipo: 'feature', risco: 'medio' }).sonnet, 7, 'risco médio soma o qa')
    assert.equal(estimateCost(spec, { tipo: 'feature', risco: 'alto' }).sonnet, 8, 'risco alto soma o qa e o security')
    const grande = parseSpec(`${SPEC}\n- [ ] 3. c\n- [ ] 4. d\n- [ ] 5. e\n`)
    assert.match(estimateCost(grande).linha, /dividir a missão/)
  })
  test('listVerifications lê os comandos da seção Verificação', () => {
    const md = '# P\n\n## Verificação\n\n- `claude plugin validate .`: ok\n- `node --test x`: testes\n- texto sem comando\n\n## Outra\n- `nao-entra`\n'
    assert.deepEqual(listVerifications(md), ['claude plugin validate .', 'node --test x'])
    assert.deepEqual(listVerifications('sem seção'), [])
  })
  test('--custo e --verificacoes na linha de comando', () => {
    const d = tmp()
    assert.equal(spawnSync('node', [SCRIPT, '--custo', d]).status, 2, 'sem spec')
    writeFileSync(join(d, 'plan', 'spec-202612170900.md'), SPEC)
    const r = spawnSync('node', [SCRIPT, '--custo', d], { encoding: 'utf8' })
    assert.equal(r.status, 0)
    assert.match(r.stdout, /^Despachos previstos: 9 \(6 Sonnet, 3 Haiku\)/)
    const md = join(d, 'CLAUDE.md')
    writeFileSync(md, '## Verificação\n- `node --test`: x\n')
    const v = spawnSync('node', [SCRIPT, '--verificacoes', md], { encoding: 'utf8' })
    assert.equal(v.stdout.trim(), 'node --test')
    assert.equal(spawnSync('node', [SCRIPT, '--verificacoes', join(d, 'nao.md')]).status, 2)
  })
})

describe('checkRequirements', () => {
  const fake = (over = {}) => (cmd, args) => {
    const key = [cmd, ...args].join(' ')
    const table = {
      'git --version': { status: 0, stdout: 'git version 2.50' },
      'git rev-parse --is-inside-work-tree': { status: 0, stdout: 'true' },
      'git branch --show-current': { status: 0, stdout: 'feature/x' },
      'git check-ignore -q .rethinking/': { status: 0, stdout: '' },
      'gitleaks version': { status: 0, stdout: '8.30.1' },
      'gh --version': { status: 0, stdout: 'gh version 2.1\nmais' },
      ...over,
    }
    return table[key] ?? { status: 127, stdout: '' }
  }
  const by = (r, id) => r.items.find((i) => i.id === id)
  test('ambiente completo passa sem avisos', () => {
    const r = checkRequirements({ nodeVersion: '22.1.0', exec: fake(), cwd: tmp() })
    assert.equal(r.ok, true)
    assert.ok(r.items.every((i) => i.ok))
    for (const id of ['worktrees', 'mission-branch', 'hooks', 'plugin']) assert.ok(by(r, id)?.ok, id)
  })
  test('git ausente e branch protegida são obrigatórios', () => {
    assert.equal(checkRequirements({ exec: fake({ 'git --version': { status: 127, stdout: '' } }), cwd: tmp() }).ok, false)
    const r = checkRequirements({ exec: fake({ 'git branch --show-current': { status: 0, stdout: 'develop' } }), cwd: tmp() })
    assert.equal(r.ok, false)
    assert.equal(by(r, 'branch').ok, false)
  })
  test('fora de repositório reprova', () => {
    const r = checkRequirements({ exec: fake({ 'git rev-parse --is-inside-work-tree': { status: 128, stdout: '' } }), cwd: tmp() })
    assert.equal(by(r, 'repositorio').ok, false)
    assert.equal(r.ok, false)
  })
  test('gitleaks, gh, .gitignore e Node antigo são só avisos', () => {
    const none = { status: 127, stdout: '' }
    const r = checkRequirements({
      nodeVersion: '18.0.0',
      exec: fake({ 'gitleaks version': none, 'gh --version': none, 'git check-ignore -q .rethinking/': { status: 1, stdout: '' } }),
      cwd: tmp(),
    })
    assert.equal(r.ok, true)
    for (const id of ['node', 'gitleaks', 'gh', 'rethinking-ignorado']) assert.equal(by(r, id).ok, false, id)
  })
  test('worktree órfã, spec de outra branch e plugin quebrado são avisos', () => {
    const cwd = tmp()
    mkdirSync(join(cwd, '.rethinking', 'wt', '1'), { recursive: true })
    mkdirSync(join(cwd, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(cwd, '.rethinking', 'plan', 'spec-202601010900.md'), '# Spec\n\n- Branch: feature/outra\n')
    const r = checkRequirements({ exec: fake({ 'git branch --show-current': { status: 0, stdout: 'feature/atual' } }), cwd, pluginRoot: tmp() })
    assert.equal(r.ok, true, 'tudo isso é opcional')
    for (const id of ['worktrees', 'mission-branch', 'hooks', 'plugin']) assert.equal(by(r, id).ok, false, id)
    assert.match(by(r, 'worktrees').detail, /órfã.*1/)
    assert.match(by(r, 'mission-branch').detail, /feature\/outra.*feature\/atual/)
  })
  test('--requisitos na linha de comando responde com 0 ou 1', () => {
    const r = spawnSync('node', [SCRIPT, '--requisitos'], { encoding: 'utf8' })
    assert.ok([0, 1].includes(r.status))
    assert.match(r.stdout, /\[(ok|falhou|aviso)\] git/)
  })
})

describe('checkRequests', () => {
  test('lista preenchida passa', () => {
    assert.deepEqual(checkRequests({ requests: [{ pedido: 'a', onde: 'b' }] }).problems, [])
  })
  test('vazio e item sem onde falham', () => {
    assert.equal(checkRequests({}).problems.length, 1)
    assert.equal(checkRequests({ requests: [{ pedido: 'a', onde: '' }] }).problems.length, 1)
  })
})

describe('run e linha de comando', () => {
  test('pasta vazia: nada aplicável, sem nota', () => {
    const r = run(tmp())
    assert.equal(r.nota, null)
    assert.equal(r.ok, true)
  })
  test('missão completa e coerente dá 100', () => {
    const d = tmp()
    writeFileSync(join(d, 'plan', 'spec-202612170900.md'), SPEC)
    writeFileSync(
      join(d, 'plan', 'review-202612170900.md'),
      review('PASS', ['| CA1 | sim | a:1 |', '| CA2 | sim | `cmd` |', '| CA3 | sim | b:2 |']),
    )
    writeFileSync(
      join(d, 'mission.json'),
      JSON.stringify(mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'arquivo:1' }] })),
    )
    const r = run(d)
    assert.equal(r.nota, 100)
    assert.equal(r.ok, true)
  })
  test('usa a spec de carimbo mais novo', () => {
    const d = tmp()
    writeFileSync(join(d, 'plan', 'spec-202612170900.md'), SPEC)
    writeFileSync(join(d, 'plan', 'spec-202612171000.md'), '# Spec nova\n')
    assert.equal(run(d).items[0].problems.length, 1)
  })
  test('mission.json quebrado falha o item sem derrubar o script', () => {
    const d = tmp()
    writeFileSync(join(d, 'mission.json'), '{ nao e json')
    const r = run(d)
    assert.equal(r.ok, false)
    assert.equal(r.items.find((i) => i.id === 'missao-valida').problems.length, 1)
  })
  test('saída 1 quando falha, 0 quando passa, 2 em uso errado', () => {
    const d = tmp()
    assert.equal(spawnSync('node', [SCRIPT, d]).status, 0)
    writeFileSync(join(d, 'mission.json'), '{}')
    assert.equal(spawnSync('node', [SCRIPT, d]).status, 1)
    assert.equal(spawnSync('node', [SCRIPT, join(d, 'nao-existe')]).status, 2)
    assert.equal(spawnSync('node', [SCRIPT, '--x']).status, 2)
  })
})

describe('orçamento gravado pelo --custo', () => {
  test('grava o teto com o objetivo da missão; sem mission.json não grava', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-bg-'))
    assert.equal(saveBudget(d, { total: 7, teto: 11 }), false)
    writeFileSync(join(d, 'mission.json'), JSON.stringify({ goal: 'g' }))
    assert.equal(saveBudget(d, { total: 7, teto: 11 }), true)
    assert.deepEqual(JSON.parse(readFileSync(join(d, 'budget.json'), 'utf8')), { goal: 'g', despachos: 7, teto: 11 })
    rmSync(d, { recursive: true, force: true })
  })

  test('T2/CA5: teto declarado na política corta o teto só com delegationId; sem a chave fica o de hoje', () => {
    const custo = ({ delegacao, politica } = {}) => {
      const root = mkdtempSync(join(tmpdir(), 'rthk-bg-politica-'))
      made.push(root)
      const dir = join(root, '.rethinking')
      mkdirSync(join(dir, 'plan'), { recursive: true })
      writeFileSync(join(dir, 'plan', 'spec-202612170900.md'), SPEC)
      writeFileSync(join(dir, 'mission.json'), JSON.stringify({ goal: 'g', ...(delegacao ? { delegationId: delegacao } : {}) }))
      if (politica) {
        mkdirSync(join(root, '.claude'), { recursive: true })
        writeFileSync(join(root, '.claude', 'rthk.json'), JSON.stringify(politica))
      }
      const r = spawnSync(process.execPath, [SCRIPT, '--custo', dir], { encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      return JSON.parse(readFileSync(join(dir, 'budget.json'), 'utf8')).teto
    }

    const teto = 15 // SPEC: 2 tarefas, risco baixo
    assert.equal(custo({ delegacao: 'd1', politica: { budget: { dispatchesPerDelegation: 5 } } }), 5)
    assert.equal(custo({ delegacao: 'd1' }), teto)
    // Um teto declarado maior que o calculado não afrouxa.
    assert.equal(custo({ delegacao: 'd1', politica: { budget: { dispatchesPerDelegation: 20 } } }), teto)
    assert.equal(custo({ politica: { budget: { dispatchesPerDelegation: 5 } } }), teto)
  })
})

describe('--custo quando não dá para gravar o teto', () => {
  test('imprime a linha, avisa e falha', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-ro-'))
    mkdirSync(join(d, 'plan'))
    mkdirSync(join(d, 'budget.json')) // um diretório no lugar do arquivo faz a escrita falhar
    writeFileSync(join(d, 'mission.json'), JSON.stringify({ goal: 'g' }))
    writeFileSync(join(d, 'plan', 'spec-202612281500.md'), '## Tarefas\n- [ ] 1. a\n')
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./checklist.mjs', import.meta.url)), '--custo', d], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.match(r.stdout, /Despachos previstos/)
    assert.match(r.stderr, /teto NÃO salvo/)
    rmSync(d, { recursive: true, force: true })
  })
})

// O fluxo da skill `run`: architect, developer+tester vermelho+developer por tarefa, tester, reviewer e portões.
describe('teto contra o fluxo descrito na skill', () => {
  const spec = (n) => ({ tasks: Array.from({ length: n }, (_, i) => ({ id: String(i + 1) })) })
  test('cabe o fluxo completo e as duas voltas de correção, em qualquer risco', () => {
    for (const [risco, gates] of [['baixo', 0], ['medio', 1], ['alto', 2], ['critico', 2]])
      for (let n = 1; n <= 8; n++) {
        const flow = 1 + 3 * n + 1 + 1 + gates
        const c = estimateCost(spec(n), { risco })
        assert.equal(c.total, flow, `previsto ${n}/${risco}`)
        assert.equal(c.teto, flow + 2 * (3 + gates), `teto ${n}/${risco}`)
      }
  })
  test('docs não tem fase vermelha', () => {
    assert.equal(estimateCost(spec(2), { tipo: 'docs', risco: 'baixo' }).total, 1 + 2 + 1 + 1)
  })
})

const PROVA_SPEC = `# Spec: x

- Status: confirmada pelo usuário

## Critérios de aceitação
- CA1 (C1): devolve 42, conferido por \`node --test a.test.mjs\`

## Provas
- CA1 [unidade]: \`node --test a.test.mjs\`

## Testes planejados (fase vermelha)
- T1 (CA1): a.test.mjs, verifica 42

## Tarefas
- [ ] 1. passo — arquivos: a — entrega: a.mjs exporta f
`

describe('prova da entrega presa ao projeto', () => {
  test('T4/CA8: com projeto, CA não provado reprova missao-valida e o atestado recusa', () => {
    const { dir } = projectTmp()
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    currentMission(dir, m)
    writeFileSync(join(dir, 'plan', 'spec-202612170900.md'), PROVA_SPEC)
    writeFileSync(join(dir, 'plan', 'review-202612170900.md'), review('PASS', ['| CA1 | sim | a.test.mjs:3 |']))

    const r = run(dir, { evidence: false })
    assert.deepEqual(r.items.find((i) => i.id === 'spec-ligacoes').problems, [])
    const problemas = r.items.find((i) => i.id === 'missao-valida').problems
    assert.ok(problemas.includes('CA1: sem evidência'), 'CA sem evidência reprova missao-valida')
    const a = attest(dir)
    assert.equal(a.ok, false)
    assert.match(a.reason, /missao-valida/)
  })

  test('T4/CA8: com projeto e evidência ok no snapshot atual, missao-valida passa e o atestado é aceito', () => {
    const { root, dir } = projectTmp()
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    currentMission(dir, m)
    writeFileSync(join(dir, 'plan', 'spec-202612170900.md'), PROVA_SPEC)
    writeFileSync(join(dir, 'plan', 'review-202612170900.md'), review('PASS', ['| CA1 | sim | a.test.mjs:3 |']))

    const reg = spawnSync(process.execPath, [PROOF, 'registrar'], {
      cwd: root,
      input: JSON.stringify({ kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' }),
      encoding: 'utf8',
    })
    assert.equal(reg.status, 0, reg.stderr)

    const r = run(dir, { evidence: false })
    assert.deepEqual(r.items.find((i) => i.id === 'missao-valida').problems, [])

    const a = attest(dir)
    assert.equal(a.ok, true, a.reason)
  })

  test('T4/CA8: projeto sem missions/current.json não passa sem prova', () => {
    const { dir } = projectTmp()
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    writeFileSync(join(dir, 'plan', 'spec-202612170900.md'), PROVA_SPEC)
    writeFileSync(join(dir, 'plan', 'review-202612170900.md'), review('PASS', ['| CA1 | sim | a.test.mjs:3 |']))
    assert.ok(existsSync(join(dir, 'projects', 'current.json')))
    assert.ok(!existsSync(join(dir, 'missions', 'current.json')))

    const r = run(dir, { evidence: false })
    assert.ok(r.items.find((i) => i.id === 'missao-valida').problems.length > 0, 'sem missions/current.json, CA sem prova reprova')
    const a = attest(dir)
    assert.equal(a.ok, false)
  })

  test('T4/CA24: com projeto, CA sem linha em ## Provas reprova spec-ligacoes', () => {
    const { dir } = projectTmp()
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    currentMission(dir, m)
    const specFile = join(dir, 'plan', 'spec-202612170900.md')
    writeFileSync(specFile, SPEC)
    assert.ok(run(dir).items.find((i) => i.id === 'spec-ligacoes').problems.length > 0, 'spec sem ## Provas reprova')
    writeFileSync(specFile, SPEC.replace('## Testes planejados', '## Provas\n- CA1 [unidade]: `node --test a.test.mjs`\n\n## Testes planejados'))
    assert.ok(run(dir).items.find((i) => i.id === 'spec-ligacoes').problems.length > 0, 'CA sem linha em ## Provas reprova')
  })

  test('T5/CA9: sem projeto, done sem ## Provas e sem evidência continua aceito', () => {
    const d = tmp()
    writeFileSync(join(d, 'plan', 'spec-202612170900.md'), SPEC)
    writeFileSync(join(d, 'plan', 'review-202612170900.md'), review('PASS', ['| CA1 | sim | a:1 |', '| CA2 | sim | `cmd` |', '| CA3 | sim | b:2 |']))
    writeFileSync(join(d, 'mission.json'), JSON.stringify(mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })))
    const r = run(d)
    assert.equal(r.ok, true)
    assert.equal(r.nota, 100)
    assert.deepEqual(r.items.find((i) => i.id === 'spec-ligacoes').problems, [])
    assert.deepEqual(r.items.find((i) => i.id === 'missao-valida').problems, [])
  })

  test('T4: missão B sem spec nova não reprova por CA depois que A fecha; spec editada volta a cobrar', () => {
    const semProvas = `# Spec: x

- Status: confirmada pelo usuário

## Critérios de aceitação
- CA1 (C1): faz a coisa

## Testes planejados (fase vermelha)
- T1 (CA1): a.test.mjs, verifica a coisa

## Tarefas
- [ ] 1. passo — arquivos: a — entrega: a.mjs exporta f
`
    const { root, dir } = projectTmp()
    const specFile = join(dir, 'plan', 'spec-202612170900.md')
    // A só marca a spec como fechada com tudo provado (dispensa não conta), então ela precisa declarar a prova.
    const comProvas = `${semProvas}\n## Provas\n- CA1 [unidade]: \`node --test a.test.mjs\`\n`
    writeFileSync(specFile, comProvas)
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    currentMission(dir, m, '20261217090000')
    const proof = (args, payload) =>
      spawnSync(process.execPath, [PROOF, ...args], { cwd: root, input: JSON.stringify(payload), encoding: 'utf8' })
    const registrou = proof(['registrar'], { kind: 'command', command: 'node --test a.test.mjs', ok: true, origin: 'lead' })
    assert.equal(registrou.status, 0, registrou.stdout + registrou.stderr)
    const fechou = proof(['conferir'], m)
    assert.equal(fechou.status, 0, fechou.stdout + fechou.stderr)

    currentMission(dir, m, '20261218090000')
    const b = run(dir, { evidence: false })
    assert.deepEqual(b.items.find((i) => i.id === 'spec-ligacoes').problems, [])
    assert.deepEqual(b.items.find((i) => i.id === 'missao-valida').problems, [])

    writeFileSync(specFile, semProvas.replace('faz a coisa', 'faz outra coisa'))
    const editada = run(dir, { evidence: false })
    assert.ok(editada.items.find((i) => i.id === 'missao-valida').problems.some((p) => p.startsWith('CA1')))
    assert.ok(editada.items.find((i) => i.id === 'spec-ligacoes').problems.includes('CA1 sem linha em ## Provas'))
  })

  test('T4: sem A ter fechado, missão B continua cobrada pela spec herdada', () => {
    const semProvas = `# Spec: x

- Status: confirmada pelo usuário

## Critérios de aceitação
- CA1 (C1): faz a coisa

## Testes planejados (fase vermelha)
- T1 (CA1): a.test.mjs, verifica a coisa

## Tarefas
- [ ] 1. passo — arquivos: a — entrega: a.mjs exporta f
`
    const { dir } = projectTmp()
    writeFileSync(join(dir, 'plan', 'spec-202612170900.md'), semProvas)
    const m = mission({ status: 'done', result: 'ok', requests: [{ pedido: 'p', onde: 'a:1' }] })
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    currentMission(dir, m, '20261217090000')
    currentMission(dir, m, '20261218090000')

    const b = run(dir, { evidence: false })
    assert.ok(b.items.find((i) => i.id === 'missao-valida').problems.some((p) => p.startsWith('CA1')))
    assert.ok(b.items.find((i) => i.id === 'spec-ligacoes').problems.includes('CA1 sem linha em ## Provas'))
  })
})
