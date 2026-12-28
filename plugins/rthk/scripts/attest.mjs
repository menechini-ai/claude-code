#!/usr/bin/env node
// Atesta a entrega: amarra snapshot do diff, revisão, verificações e checklist
// num registro em `.rethinking/attest.jsonl`. O checklist reprova `done` cujo
// estado atual não bata com o último atestado.
// Uso: node attest.mjs [pasta=.rethinking] [--json]
// Saída 0 se atestou, 1 se recusou, 2 se o uso estiver errado.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { run } from './checklist.mjs'
import { rethinkingDir } from './root.mjs'
import {
  appendAttestation,
  digestItems,
  digestVerifications,
  isProjectMissionDir,
  latestAttestation,
  latestReview,
  sha256Text,
  snapshot,
} from './evidence.mjs'

/** Cria o atestado se a missão fechou, a revisão deu PASS e o checklist (sem atestado) passou. */
export function attest(dir, { now = new Date().toISOString() } = {}) {
  const fail = (reason) => ({ ok: false, reason })
  if (!isProjectMissionDir(dir)) return fail('não é uma pasta .rethinking na raiz de um projeto Git')
  let mission
  try {
    mission = JSON.parse(readFileSync(join(dir, 'mission.json'), 'utf8'))
  } catch (e) {
    return fail(`mission.json ilegível: ${e.message}`)
  }
  if (mission?.status !== 'done') return fail(`a missão precisa estar done para atestar (status atual: ${mission?.status ?? 'ausente'})`)
  const core = run(dir, { evidence: false })
  if (!core.ok) {
    const ids = core.items.filter((i) => i.problems?.length).map((i) => i.id)
    return fail(`checklist ainda reprova: ${ids.join(', ') || 'itens sem material'}`)
  }
  const review = latestReview(dir)
  if (!review) return fail('sem revisão em plan/review-<carimbo-da-spec>.md')
  const verdict = /^- Veredito:\s*(\S+)/m.exec(review.text)?.[1] ?? ''
  if (verdict !== 'PASS') return fail(`a revisão não tem veredito PASS (veio ${verdict || 'ausente'})`)
  const snap = snapshot(dir)
  if (!snap) return fail('não consegui tirar o snapshot do diff (git falhou)')
  const reviewSha = sha256Text(review.text)
  const previous = latestAttestation(dir)
  if (previous && previous.reviewSha === reviewSha && previous.snapshot !== snap.tree) {
    return fail('o diff mudou desde o último atestado e a revisão é a mesma: rode o reviewer de novo antes de atestar')
  }
  const entry = {
    at: now,
    tipo: 'entrega',
    snapshot: snap.tree,
    head: snap.head,
    branch: snap.branch,
    review: review.name,
    reviewSha,
    veredito: 'PASS',
    verificacoes: digestVerifications(mission.verificacoes),
    checklist: digestItems(core.items),
    nota: core.nota,
  }
  appendAttestation(dir, entry)
  const full = run(dir)
  if (!full.ok) return { ok: true, ...entry, warning: 'atestado gravado, mas o checklist completo ainda reprova' }
  return { ok: true, ...entry, checklistOk: full.ok }
}

function main(argv) {
  const json = argv.includes('--json')
  const args = argv.filter((a) => a !== '--json')
  if (args.some((a) => a.startsWith('-')) || args.length > 1) {
    process.stderr.write('uso: node attest.mjs [pasta=.rethinking] [--json]\n')
    return 2
  }
  const r = attest(args[0] ?? rethinkingDir())
  if (json) process.stdout.write(`${JSON.stringify(r, null, 2)}\n`)
  else if (r.ok) process.stdout.write(`Atestado: diff ${r.snapshot.slice(0, 12)} · revisão ${r.review} · checklist ${r.nota}/100\n`)
  else process.stderr.write(`atestado recusado: ${r.reason}\n`)
  return r.ok ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
