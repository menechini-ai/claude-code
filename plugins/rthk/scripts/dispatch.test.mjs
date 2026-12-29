import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { run as checklist } from './checklist.mjs'
import { handle } from './sync.mjs'
import { changes, gateProblems, globToRegex, loadRegistry, plan, PLUGIN_ROOT, run, specTasks } from './dispatch.mjs'
import { parseMd } from './opencode-agents.mjs'

const registry = loadRegistry('/nao-existe')
const of = (files, over = {}) => plan({ registry, tasks: [{ id: '1', files }], ...over })
const agents = (p) => p.selected.map((s) => s.agent)

describe('registro', () => {
  test('todo agente do plugin está no registro, e o inverso', () => {
    const files = readdirSync(join(PLUGIN_ROOT, 'agents')).map((f) => f.slice(0, -3)).sort()
    assert.deepEqual(Object.keys(registry.agents).sort(), files)
  })

  test('quem não escreve no registro não tem ferramenta de escrita', () => {
    for (const [name, a] of Object.entries(registry.agents)) {
      const tools = parseMd(readFileSync(join(PLUGIN_ROOT, 'agents', `${name}.md`), 'utf8')).meta.tools
      assert.equal(/\b(Edit|Write)\b/.test(tools), a.writes.length > 0, name)
    }
  })

  test('toda lente aponta para uma skill que existe', () => {
    for (const l of Object.values(registry.lenses)) assert.ok(existsSync(join(PLUGIN_ROOT, 'skills', l.skill, 'SKILL.md')), l.skill)
  })

  test('o registro do projeto acrescenta sinais e não remove', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rthk-reg-'))
    writeFileSync(join(dir, 'registry.local.json'), JSON.stringify({ signals: { auth: { paths: ['login/**'], requires: [] } } }))
    const merged = loadRegistry(dir).signals.auth
    assert.ok(merged.paths.includes('login/**'))
    assert.deepEqual(merged.requires, ['security'])
  })
})

describe('plano', () => {
  test('glob: ** atravessa pastas e * não', () => {
    assert.ok(globToRegex('**/auth/**').test('auth/a.ts'))
    assert.ok(globToRegex('**/*.sql').test('db/x/1.sql'))
    assert.ok(!globToRegex('src/*.ts').test('src/a/b.ts'))
  })

  test('bug simples: ninguém é despachado', () => {
    const p = of(['src/math.js'])
    assert.equal(p.size, 'direct')
    assert.deepEqual(agents(p), [])
  })

  test('bug simples em autenticação: segue direto, mas com security', () => {
    const p = of(['src/auth/login.js'])
    assert.equal(p.size, 'direct')
    assert.deepEqual(agents(p), ['security', 'qa'])
    assert.equal(p.risk, 'alto')
    assert.ok(p.gates.includes('security'))
  })

  test('API nova: architect, developer com lente, tester, reviewer', () => {
    const p = of(['src/api/users.js', 'src/api/users.test.js', 'src/db.js'])
    assert.deepEqual(agents(p), ['architect', 'developer', 'tester', 'reviewer'])
    assert.deepEqual(p.selected[1].lenses, ['backend'])
  })

  test('full-stack: um developer por tarefa, cada um com a sua lente', () => {
    const p = plan({ registry, tasks: [{ id: '1', files: ['server/a.js', 'server/b.js'] }, { id: '2', files: ['web/App.tsx'] }] })
    assert.deepEqual(p.selected.filter((s) => s.agent === 'developer').map((s) => s.lenses), [['backend'], ['frontend']])
    assert.deepEqual(p.overlaps, [])
  })

  test('CI é fluxo completo com security; comando no diff e risco alto também pedem security', () => {
    assert.ok(agents(of(['.github/workflows/ci.yml'])).includes('security'))
    assert.ok(agents(of(['a.js'], { added: "execFileSync('git')" })).includes('security'))
    assert.ok(agents(of(['a.js'], { perfil: { risco: 'alto' } })).includes('security'))
  })

  test('tarefas no mesmo arquivo são apontadas', () => {
    const p = plan({ registry, tasks: [{ id: '1', files: ['a.js', 'b.js'] }, { id: '2', files: ['b.js', 'c.js'] }] })
    assert.deepEqual(p.overlaps, [{ tasks: ['1', '2'], files: ['b.js'] }])
  })
})

describe('entradas', () => {
  const spec = '## Tarefas\n- [ ] 1. criar — arquivos: `src/api/a.js`, src/b.js — entrega: x\n- [ ] 2. usar — arquivos: src/c.js — depende de: 1\n'

  test('arquivos saem das tarefas da spec', () => {
    assert.deepEqual(specTasks(spec).map((t) => t.files), [['src/api/a.js', 'src/b.js'], ['src/c.js']])
  })

  test('sem arquivos não há plano', () => {
    assert.equal(run(mkdtempSync(join(tmpdir(), 'rthk-vazio-'))), null)
  })

  test('CLI sem spec e sem --arquivos falha com "nada para analisar"', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rthk-cli-vazio-'))
    const r = spawnSync(process.execPath, [join(import.meta.dirname, 'dispatch.mjs'), dir], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /nada para analisar/)
    rmSync(dir, { recursive: true, force: true })
  })

  test('--diff acrescenta o que mudou e lê o texto novo, sem contar markdown e teste', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-diff-'))
    const g = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    g('init', '-qb', 'main')
    g('commit', '-q', '--allow-empty', '-m', 'base')
    writeFileSync(join(root, 'run.js'), "import { execFileSync } from 'node:child_process'\n")
    writeFileSync(join(root, 'notas.md'), 'password\n')
    mkdirSync(join(root, '.rethinking'))
    const c = changes(root)
    assert.deepEqual(c.files.sort(), ['notas.md', 'run.js'])
    assert.ok(!c.added.includes('password'))
    assert.ok(run(join(root, '.rethinking'), { diff: true }).selected.some((s) => s.agent === 'security'))
  })
})

describe('portões exigidos pelos sinais', () => {
  const project = (mission) => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-gate-'))
    const g = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    g('init', '-qb', 'main')
    writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
    g('add', '-A')
    g('commit', '-q', '-m', 'base')
    mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(root, 'login.js'), "const password = input\n")
    writeFileSync(join(root, '.rethinking', 'mission.json'), JSON.stringify(mission))
    return { root, dir: join(root, '.rethinking') }
  }
  const mission = (over = {}) => ({ goal: 'g', status: 'done', result: 'ok', tasks: [{ id: '1', title: 't', agent: 'developer', state: 'done' }], approvals: [], requests: [{ pedido: 'p', onde: 'a:1' }], ...over })
  const problems = ({ dir }) => checklist(dir).items.find((i) => i.id === 'missao-valida').problems.filter((p) => p.startsWith('portão'))

  test('senha no diff sem security reprova o done, mesmo sem ficha', () => {
    assert.match(problems(project(mission()))[0], /portão security exigido/)
  })

  test('com a tarefa do security, ou a dispensa aprovada, passa', () => {
    assert.deepEqual(problems(project(mission({ tasks: [{ id: '1', title: 't', agent: 'security', state: 'done' }, { id: '2', title: 't', agent: 'qa', state: 'done' }] }))), [])
    const waived = mission({ approvals: ['security', 'qa'].map((g) => ({ id: `dispensa-${g}`, action: 'a', decision: 'approved' })) })
    assert.deepEqual(problems(project(waived)), [])
    assert.equal(gateProblems(project(mission({ approvals: [{ id: 'dispensa-security', action: 'a' }] })).dir, mission()).length, 2)
  })

  test('o hook avisa durante a missão e quando a spec aprovada muda', () => {
    const p = project(mission({ status: 'running' }))
    const spec = join(p.dir, 'plan', 'spec-202601010000.md')
    writeFileSync(spec, '- Status: confirmada pelo usuário\n')
    const write = () => handle({ hook_event_name: 'PostToolUse', tool_name: 'Write', cwd: p.root, tool_input: { file_path: join(p.dir, 'mission.json') } }).hookSpecificOutput.additionalContext
    assert.match(write(), /portão security exigido/)
    writeFileSync(spec, '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(write(), /mudou depois da aprovação/)
    assert.match(write(), /mudou depois da aprovação/)
  })
})

describe('validade das dispensas nos portões', () => {
  const project = (approvals) => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-dispensa-'))
    const g = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    g('init', '-qb', 'main')
    writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
    g('add', '-A')
    g('commit', '-q', '-m', 'base')
    mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(root, 'login.js'), 'const password = input\n')
    const mission = {
      goal: 'g',
      status: 'done',
      result: 'ok',
      tasks: [{ id: '1', title: 't', agent: 'developer', state: 'done' }],
      approvals,
      requests: [{ pedido: 'p', onde: 'a:1' }],
    }
    return { dir: join(root, '.rethinking'), mission }
  }
  const waived = (over = {}) => [
    { id: 'dispensa-qa', action: 'a', decision: 'approved' },
    { id: 'dispensa-security', action: 'a', decision: 'approved', ...over },
  ]

  test('T1: dispensa com until vencido não libera o portão', () => {
    const { dir, mission } = project(waived({ until: '2020-01-01T00:00:00.000Z' }))
    assert.match(gateProblems(dir, mission).join('\n'), /portão security exigido/)
  })

  test('T1: dispensa com scope de outra missão não libera o portão', () => {
    const { dir, mission } = project(waived({ scope: 'outra-missao' }))
    assert.match(gateProblems(dir, mission).join('\n'), /portão security exigido/)
  })

  test('T1/CA14: dispensa com until futuro e scope igual ao goal ou delegationId libera o portão', () => {
    const until = '2999-01-01T00:00:00.000Z'
    const porGoal = project(waived({ until, scope: 'g' }))
    assert.deepEqual(gateProblems(porGoal.dir, porGoal.mission), [])

    const porDelegacao = project(waived({ until, scope: 'd1' }))
    assert.deepEqual(gateProblems(porDelegacao.dir, { ...porDelegacao.mission, delegationId: 'd1' }), [])
  })
})

describe('níveis de risco', () => {
  test('médio chama o qa; crítico pede aprovação e não tem dispensa', () => {
    assert.deepEqual(agents(of(['a.js'], { perfil: { risco: 'medio' } })), ['qa'])
    const p = of(['db.js'], { added: 'ALTER TABLE users DROP COLUMN name' })
    assert.equal(p.risk, 'critico')
    assert.ok(p.gates.includes('approval'))
    assert.deepEqual(agents(p), ['security', 'qa'])
    assert.equal(of(['a.js']).risk, 'baixo')
  })
})

describe('base da comparação', () => {
  test('sem develop, o que foi commitado na branch ainda conta', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-base-'))
    const git = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    git('init', '-qb', 'main')
    git('commit', '-qm', 'i', '--allow-empty')
    git('checkout', '-qb', 'feature/x')
    mkdirSync(join(d, 'src', 'auth'), { recursive: true })
    writeFileSync(join(d, 'src', 'auth', 'login.js'), 'export const a = 1\n')
    git('add', '.')
    git('commit', '-qm', 'auth')
    assert.deepEqual(changes(d).files, ['src/auth/login.js'])
    assert.ok(gateProblems(join(d, '.rethinking'), { tasks: [] }).some((p) => p.includes('portão security')))
    rmSync(d, { recursive: true, force: true })
  })

  test('sem branch base conhecida, changes, portões e CLI falham com o motivo', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-sem-base-'))
    const git = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    git('init', '-qb', 'trunk')
    git('commit', '-qm', 'base', '--allow-empty')
    git('switch', '-c', 'feature/x')
    mkdirSync(join(d, 'src', 'auth'), { recursive: true })
    writeFileSync(join(d, 'src', 'auth', 'login.js'), 'export const a = 1\n')
    git('add', '.')
    git('commit', '-qm', 'auth')
    assert.match(changes(d).error ?? '', /sem branch base/)
    assert.ok(gateProblems(join(d, '.rethinking'), { tasks: [], approvals: [] }).some((p) => p.includes('sem branch base')))
    const r = spawnSync(process.execPath, [join(import.meta.dirname, 'dispatch.mjs'), join(d, '.rethinking'), '--diff'], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    rmSync(d, { recursive: true, force: true })
  })

  test('só com origin/HEAD apontando para outro nome, compara com ele', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-origin-head-'))
    const git = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    git('init', '-qb', 'feature/x')
    git('commit', '-qm', 'base', '--allow-empty')
    git('update-ref', 'refs/remotes/origin/trunk', 'HEAD')
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk')
    writeFileSync(join(d, 'novo.js'), 'export const a = 1\n')
    git('add', '.')
    git('commit', '-qm', 'novo')
    const c = changes(d)
    assert.equal(c.error, undefined)
    assert.deepEqual(c.files, ['novo.js'])
    rmSync(d, { recursive: true, force: true })
  })

  test('com um único commit e sem branch base, changes avisa', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-um-commit-'))
    const git = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    git('init', '-qb', 'trunk')
    git('commit', '-qm', 'unico', '--allow-empty')
    assert.match(changes(d).error ?? '', /sem branch base/)
    rmSync(d, { recursive: true, force: true })
  })
})

describe('veredito do qa', () => {
  test('INSUFICIENTE segura o done até nova rodada ou dispensa', () => {
    const d = mkdtempSync(join(tmpdir(), 'rthk-qa-'))
    const dir = join(d, '.rethinking')
    mkdirSync(join(dir, 'missions', '1'), { recursive: true })
    writeFileSync(join(dir, 'missions', 'current.json'), JSON.stringify({ id: '1' }))
    const qa = (verdict) => writeFileSync(join(dir, 'missions', '1', 'qa.json'), JSON.stringify({ goal: 'g', verdict }))
    qa('INSUFICIENTE')
    assert.match(gateProblems(dir, { goal: 'g' })[0], /INSUFICIENTES/)
    assert.deepEqual(gateProblems(dir, { goal: 'g', approvals: [{ id: 'dispensa-qa', decision: 'approved' }] }), [])
    assert.deepEqual(gateProblems(dir, { goal: 'outra' }), [])
    qa('SUFICIENTE')
    assert.deepEqual(gateProblems(dir, { goal: 'g' }), [])
    rmSync(d, { recursive: true, force: true })
  })
})
