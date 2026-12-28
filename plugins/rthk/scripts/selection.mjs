#!/usr/bin/env node
// Mede a escolha do dispatch contra casos com o conjunto de agentes esperado (`selection-cases.json`):
// quantos dos necessários foram chamados e quantos sobraram. Sem modelo.
// Uso: node selection.mjs [casos.json] [--json]
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { loadRegistry, plan, PLUGIN_ROOT } from './dispatch.mjs'

export function score(cases, registry = loadRegistry(join(PLUGIN_ROOT, 'sem-projeto'))) {
  const rows = cases.map((c) => {
    const p = plan({ registry, tasks: [{ id: '1', files: c.files }], added: c.added ?? '', perfil: c.risco ? { risco: c.risco } : null })
    const got = [...new Set(p.selected.map((s) => s.agent))]
    return { name: c.name, missing: c.expected.filter((a) => !got.includes(a)), extra: got.filter((a) => !c.expected.includes(a)) }
  })
  const needed = cases.reduce((n, c) => n + c.expected.length, 0)
  const missing = rows.reduce((n, r) => n + r.missing.length, 0)
  return { rows, needed, called: needed - missing, accuracy: needed ? (needed - missing) / needed : 1, extra: rows.reduce((n, r) => n + r.extra.length, 0) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('-')) ?? join(PLUGIN_ROOT, 'selection-cases.json')
  const r = score(JSON.parse(readFileSync(file, 'utf8')))
  if (args.includes('--json')) process.stdout.write(`${JSON.stringify(r, null, 2)}\n`)
  else {
    for (const row of r.rows.filter((x) => x.missing.length || x.extra.length)) process.stdout.write(`${row.name}: faltou [${row.missing.join(', ')}] sobrou [${row.extra.join(', ')}]\n`)
    process.stdout.write(`Acerto: ${r.called}/${r.needed} (${Math.round(r.accuracy * 100)}%) · agentes desnecessários: ${r.extra}\n`)
  }
}
