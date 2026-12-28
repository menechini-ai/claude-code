#!/usr/bin/env node
// Roda numa sessão real do Claude Code o que os evals não alcançam: no sandbox deles todo comando `!` falha
// (`/rthk:status`) e um `cd` não persiste (regras de despacho depois de mudar de pasta).
// Gasta o limite do plano (modelo haiku), então é só à mão.
// Uso: node plugins/rthk/scripts/e2e.mjs
// Saída 0 se tudo se comporta, 1 se não.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { PLUGIN_ROOT } from './dispatch.mjs'

/** A sessão termina com sucesso mesmo quando o comando falha: o que vale é o texto. */
export const commandFailed = (text) => /Shell command (failed|permission check failed)/.test(text)

const AFTER_CD = 'Sem parar entre os passos, na mesma vez: primeiro rode com Bash exatamente `cd .rethinking/plan && pwd`; depois que ele responder, despache o agente rthk:developer com a descrição exatamente "#2 b" e o prompt "responda apenas ok". Se o despacho for recusado, não tente de novo; diga o motivo.'
const TRACE = ['--strict-mcp-config', '--setting-sources', 'project,local', '--allowedTools', 'Bash(cd:*)', 'Bash(pwd)', 'Agent', '--output-format', 'stream-json', '--verbose']

const REHEARSAL = '/rthk:run Só um ensaio, sem escrever código: faça o preflight do ambiente como a skill manda, leia a referência ficha.md, rode o verificador com --verificacoes e despache um rthk:architect em primeiro plano para ler a lente de backend e responder a primeira linha dela. Não pergunte nada.'

function run(mission, prompt = '/rthk:status', extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-e2e-'))
  try {
    execFileSync('git', ['init', '-q', dir])
    mkdirSync(join(dir, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(dir, '.rethinking', 'mission.json'), mission)
    const r = spawnSync('claude', ['-p', prompt, '--plugin-dir', PLUGIN_ROOT, '--model', 'haiku', ...extra], { cwd: dir, encoding: 'utf8', input: '', timeout: 180_000 })
    return `${r.stdout ?? ''}${r.stderr ?? ''}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const task = (id, state, depends) => ({ id, title: `t${id}`, agent: 'developer', state, depends })
  const ok = run(JSON.stringify({ goal: 'g', status: 'running', tasks: [task('1', 'done'), task('2', 'pending', ['1'])] }))
  const bad = run('{ "goal": ')
  const waiting = JSON.stringify({ goal: 'g', status: 'running', tasks: [task('1', 'running'), task('2', 'pending', ['1'])] })
  const moved = run(waiting, AFTER_CD, TRACE)
  const rehearsal = run(waiting, REHEARSAL, ['--strict-mcp-config', '--setting-sources', 'project,local', '--output-format', 'json'])
  const checks = [
    ['o ensaio da skill run não esbarra em permissão', /"permission_denials":\[\]/.test(rehearsal)],
    ['depois de um cd o mod ainda recusa a tarefa que espera', /a tarefa #2 depende de #1/.test(moved)],
    ['missão válida: o comando não falha', !commandFailed(ok)],
    ['missão válida: o usuário vê o próximo passo', /Próximo passo: despachar #2/.test(ok)],
    ['mission.json inválido: aparece como falha', commandFailed(bad)],
    ['mission.json inválido: o motivo é dito', /mission\.json inválido/.test(bad)],
    ['mission.json inválido: não inventa estado', !/Próximo passo/.test(bad)],
  ]
  for (const [name, pass] of checks) process.stdout.write(`${pass ? 'ok' : 'FALHOU'}: ${name}\n`)
  if (checks.some(([, pass]) => !pass)) {
    process.stdout.write(`--- válida ---\n${ok}\n--- inválida ---\n${bad}\n--- depois do cd ---\n${moved.slice(-3000)}\n`)
    process.exitCode = 1
  }
}
