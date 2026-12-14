#!/usr/bin/env node
// Falha se algum hook de bloqueio (gating) foi registrado sem `.catch`.
// Um hook que falha é ignorado; quem decide se a ação passa ou é recusada é o `.catch`.
import { spawnSync } from 'node:child_process'

const dir = process.argv[2]
if (!dir) {
  console.error('uso: check-gating-catch.mjs <pasta do plugin>')
  process.exit(2)
}

const r = spawnSync('claude', ['plugin', 'validate', dir, '--json'], { encoding: 'utf8' })
if (r.status !== 0) {
  console.error(`${dir}: claude plugin validate saiu com ${r.status}`)
  console.error(`${r.stderr}${r.stdout}`.trim())
  process.exit(1)
}

const report = JSON.parse(r.stdout)
const bad = (report.contents ?? [])
  .flatMap((c) => c.gatingHooks ?? [])
  .filter((h) => !h.hasCatch)
  .map((h) => `${h.module}: ${h.hook}`)

if (bad.length) {
  console.error(`${dir}: hooks de bloqueio sem .catch`)
  for (const b of bad) console.error(`  ${b}`)
  process.exit(1)
}
console.log(`${dir}: todos os hooks de bloqueio têm .catch`)
