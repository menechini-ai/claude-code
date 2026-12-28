import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { changes, globToRegex, loadRegistry, plan, PLUGIN_ROOT, run, specTasks } from './dispatch.mjs'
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
    assert.deepEqual(agents(p), ['security'])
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

  test('--diff acrescenta o que mudou e lê o texto novo, sem contar markdown e teste', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-diff-'))
    const g = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    g('init', '-q')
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
