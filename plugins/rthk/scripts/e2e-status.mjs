#!/usr/bin/env node
// Roda `/rthk:status` numa sessão real do Claude Code. Os evals não servem aqui: no sandbox deles todo comando
// `!` falha. Gasta o limite do plano (modelo haiku), então é só à mão.
// Uso: node plugins/rthk/scripts/e2e-status.mjs
// Saída 0 se os dois casos se comportam, 1 se não.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { PLUGIN_ROOT } from './dispatch.mjs'

/** A sessão termina com sucesso mesmo quando o comando falha: o que vale é o texto. */
export const commandFailed = (text) => /Shell command (failed|permission check failed)/.test(text)

function run(mission) {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-e2e-'))
  try {
    execFileSync('git', ['init', '-q', dir])
    mkdirSync(join(dir, '.rethinking'))
    writeFileSync(join(dir, '.rethinking', 'mission.json'), mission)
    const r = spawnSync('claude', ['-p', '/rthk:status', '--plugin-dir', PLUGIN_ROOT, '--model', 'haiku'], { cwd: dir, encoding: 'utf8', input: '', timeout: 180_000 })
    return `${r.stdout ?? ''}${r.stderr ?? ''}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const task = (id, state, depends) => ({ id, title: `t${id}`, agent: 'developer', state, depends })
  const ok = run(JSON.stringify({ goal: 'g', status: 'running', tasks: [task('1', 'done'), task('2', 'pending', ['1'])] }))
  const bad = run('{ "goal": ')
  const checks = [
    ['missão válida: o comando não falha', !commandFailed(ok)],
    ['missão válida: o usuário vê o próximo passo', /Próximo passo: despachar #2/.test(ok)],
    ['mission.json inválido: aparece como falha', commandFailed(bad)],
    ['mission.json inválido: o motivo é dito', /mission\.json inválido/.test(bad)],
    ['mission.json inválido: não inventa estado', !/Próximo passo/.test(bad)],
  ]
  for (const [name, pass] of checks) process.stdout.write(`${pass ? 'ok' : 'FALHOU'}: ${name}\n`)
  if (checks.some(([, pass]) => !pass)) {
    process.stdout.write(`--- válida ---\n${ok}\n--- inválida ---\n${bad}\n`)
    process.exitCode = 1
  }
}
