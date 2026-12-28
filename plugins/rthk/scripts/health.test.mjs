import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { checkHooks, checkMissionBranch, checkPlugin, checkWorktrees } from './health.mjs'

const dirs = []
const tmp = (prefix = 'rthk-health-') => {
  const d = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(d)
  return d
}
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('checkWorktrees', () => {
  const wt = (cwd, id) => {
    mkdirSync(join(cwd, '.rethinking', 'wt', id), { recursive: true })
    return join(cwd, '.rethinking', 'plan', `tarefa-${id}.resultado.json`)
  }
  const writeResult = (cwd, id, obj) => {
    mkdirSync(join(cwd, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(cwd, '.rethinking', 'plan', `tarefa-${id}.resultado.json`), JSON.stringify(obj))
  }
  test('sem pasta ou vazia, ok', () => {
    const cwd = tmp()
    assert.equal(checkWorktrees(cwd).ok, true)
    mkdirSync(join(cwd, '.rethinking', 'wt'), { recursive: true })
    assert.match(checkWorktrees(cwd).detail, /nenhuma worktree/)
  })
  test('worktree com tarefa viva passa; sem resultado ou terminada é órfã', () => {
    const cwd = tmp()
    wt(cwd, '1')
    writeResult(cwd, '1', { status: 'running', pid: process.pid })
    assert.equal(checkWorktrees(cwd).ok, true)
    assert.match(checkWorktrees(cwd).detail, /ativa.*1/)
    wt(cwd, '2')
    writeResult(cwd, '2', { status: 'done' })
    wt(cwd, '3')
    const r = checkWorktrees(cwd)
    assert.equal(r.ok, false)
    assert.match(r.detail, /órfã.*2, 3/)
    assert.match(r.detail, /--discard/)
  })
  test('processo morto vira órfã', () => {
    const cwd = tmp()
    wt(cwd, '9')
    writeResult(cwd, '9', { status: 'running', pid: 999999999 })
    assert.equal(checkWorktrees(cwd).ok, false)
  })
  test('T16: worktree com registro de integração pendente não é órfã', () => {
    const cwd = tmp()
    wt(cwd, '4')
    mkdirSync(join(cwd, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(cwd, '.rethinking', 'plan', 'tarefa-4.wt.json'), JSON.stringify({ id: '4', goal: 'g', files: ['a.js'], base: 'abc', branch: 'feature/x', at: 1 }))
    const so = checkWorktrees(cwd)
    assert.equal(so.ok, true, so.detail)
    assert.doesNotMatch(so.detail, /órfã/)

    wt(cwd, '5')
    const comOrfa = checkWorktrees(cwd)
    assert.equal(comOrfa.ok, false)
    assert.match(comOrfa.detail, /órfã\(s\): 5 /)
  })
})

describe('checkMissionBranch', () => {
  const withSpec = (body) => {
    const cwd = tmp()
    mkdirSync(join(cwd, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(cwd, '.rethinking', 'plan', 'spec-202601010900.md'), body)
    return cwd
  }
  test('sem spec ou sem Branch, ok', () => {
    assert.equal(checkMissionBranch(tmp(), 'feature/x').ok, true)
    assert.equal(checkMissionBranch(withSpec('# Spec\n'), 'feature/x').ok, true)
  })
  test('mesma branch passa; branch diferente avisa', () => {
    const cwd = withSpec('# Spec\n\n- Branch: feature/a\n')
    assert.equal(checkMissionBranch(cwd, 'feature/a').ok, true)
    const r = checkMissionBranch(cwd, 'feature/b')
    assert.equal(r.ok, false)
    assert.match(r.detail, /feature\/a.*feature\/b/)
  })
  test('branch atual indeterminada não reprova', () => {
    const cwd = withSpec('- Branch: feature/a\n')
    assert.equal(checkMissionBranch(cwd, '').ok, true)
  })
})

describe('checkHooks', () => {
  const plugin = ({ events = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'], script = true, mod = true, raw = null } = {}) => {
    const root = tmp('rthk-hooks-')
    mkdirSync(join(root, 'hooks'), { recursive: true })
    mkdirSync(join(root, 'scripts'), { recursive: true })
    mkdirSync(join(root, 'mod'), { recursive: true })
    if (script) writeFileSync(join(root, 'scripts', 'sync.mjs'), '')
    if (mod) writeFileSync(join(root, 'mod', 'register.tsx'), '')
    const hooks = {}
    for (const event of events) hooks[event] = [{ hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/scripts/sync.mjs"' }] }]
    const body = raw ?? JSON.stringify({ modules: ['../mod/register.tsx'], hooks })
    writeFileSync(join(root, 'hooks', 'hooks.json'), body)
    return root
  }
  test('fixture completa passa', () => {
    const r = checkHooks(plugin())
    assert.equal(r.ok, true, r.detail)
    assert.match(r.detail, /5 eventos/)
  })
  test('script ausente, módulo ausente, evento faltando e JSON inválido reprovam', () => {
    assert.match(checkHooks(plugin({ script: false })).detail, /script ausente/)
    assert.match(checkHooks(plugin({ mod: false })).detail, /módulo ausente/)
    assert.match(checkHooks(plugin({ events: ['SessionStart'] })).detail, /evento PreToolUse sem hook/)
    assert.match(checkHooks(plugin({ raw: '{' })).detail, /hooks\.json/)
    assert.equal(checkHooks(plugin()).ok, true)
  })
})

describe('checkPlugin', () => {
  const repo = ({ manifest = { name: 'rthk', version: '0.4.2' }, entry = { name: 'rthk', source: './plugins/rthk' }, market = true } = {}) => {
    const root = tmp('rthk-plugin-')
    const pluginRoot = join(root, 'plugins', 'rthk')
    mkdirSync(join(pluginRoot, '.claude-plugin'), { recursive: true })
    writeFileSync(join(pluginRoot, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest))
    if (market) {
      mkdirSync(join(root, '.claude-plugin'), { recursive: true })
      writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), JSON.stringify({ plugins: entry ? [entry] : [] }))
    }
    return pluginRoot
  }
  test('versão do plugin e entrada do marketplace conferem', () => {
    const r = checkPlugin(repo())
    assert.equal(r.ok, true, r.detail)
    assert.match(r.detail, /rthk v0\.4\.2/)
    assert.match(r.detail, /marketplace confere/)
  })
  test('versão divergente no marketplace, entrada ausente e source errado reprovam', () => {
    assert.match(checkPlugin(repo({ entry: { name: 'rthk', source: './plugins/rthk', version: '0.5.0' } })).detail, /plugin\.json v0\.4\.2, marketplace v0\.5\.0/)
    assert.match(checkPlugin(repo({ entry: null })).detail, /não tem entrada/)
    assert.match(checkPlugin(repo({ entry: { name: 'rthk', source: './plugins/outro' } })).detail, /aponta rthk para/)
  })
  test('plugin.json ausente ou sem versão reprova; sem marketplace ao lado não reprova', () => {
    const root = tmp()
    assert.match(checkPlugin(root).detail, /plugin\.json/)
    const p = repo({ manifest: { name: 'rthk' } })
    assert.match(checkPlugin(p).detail, /sem name ou version/)
    const only = repo({ market: false })
    assert.equal(checkPlugin(only).ok, true)
    assert.match(checkPlugin(only).detail, /não conferido/)
  })
})
