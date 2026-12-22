#!/usr/bin/env node
// Único caminho de merge automático do rthk: um PR seu, para `develop`, auditado e com o CI verde.
// O guarda de gitflow continua bloqueando o merge solto de PR no Bash; este script chama o gh por dentro.
// Uso: node merge-develop.mjs <numero-do-pr>   (roda na raiz do projeto)
// Saída (JSON em uma linha): { ok, pr, reason }. exit 0 sempre; exit 2 só em uso errado.
// Recusa, sem tentar o merge, quando qualquer condição falha:
//   - a base não é `develop` (main nunca: o merge de develop para main é sempre manual);
//   - o PR não está aberto, é rascunho, vem de fork ou o autor não é quem está logado no gh;
//   - não há veredito `PASS` em .rethinking/plan/pr-audit-<n>.json para o SHA atual da cabeça do PR;
//   - algum check do CI não passou (ou não há nenhum).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const BASE = 'develop'

/** Devolve o motivo da recusa, ou '' quando pode fazer o merge. Função pura: tudo vem por argumento. */
export function evaluate({ pr, me, checks, verdict }) {
  if (!pr || pr.state !== 'OPEN') return 'o PR não está aberto'
  if (pr.baseRefName !== BASE) return `a base é ${pr.baseRefName}, não ${BASE}: só develop é automático (main é sempre manual)`
  if (pr.isDraft) return 'o PR é rascunho'
  if (pr.isCrossRepository) return 'o PR vem de um fork: só PR de branch do próprio repositório'
  if (!me || pr.author?.login !== me) return `o autor do PR (${pr.author?.login ?? '?'}) não é quem está logado no gh (${me ?? '?'})`
  if (!verdict || verdict.verdict !== 'PASS') return 'sem veredito PASS do pr-audit para este PR'
  if (verdict.headSha !== pr.headRefOid) return 'o PR mudou depois da auditoria (SHA diferente): audite de novo'
  if (!Array.isArray(checks) || checks.length === 0) return 'o PR não tem checks de CI'
  const bad = checks.filter((c) => !['pass', 'skipping'].includes(c.bucket))
  if (bad.length) return `CI não está verde: ${bad.map((c) => `${c.name} (${c.bucket})`).join(', ')}`
  return ''
}

const run = (bin, args, cwd) => {
  try {
    return { out: execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), err: '' }
  } catch (e) {
    return { out: String(e.stdout ?? ''), err: String(e.stderr ?? e.message).trim().slice(0, 300), failed: true }
  }
}
const json = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function mergeDevelop(n, { root = process.cwd(), bin = 'gh' } = {}) {
  const fail = (reason) => ({ ok: false, pr: n, reason })
  const view = run(bin, ['pr', 'view', n, '--json', 'number,state,isDraft,baseRefName,headRefOid,author,isCrossRepository'], root)
  const pr = json(view.out)
  if (!pr) return fail(`não consegui ler o PR: ${view.err || 'saída ilegível'}`)
  const me = run(bin, ['api', 'user', '--jq', '.login'], root).out.trim()
  // `gh pr checks` sai com código != 0 quando há check falho ou pendente, mas ainda imprime o JSON.
  const checks = json(run(bin, ['pr', 'checks', n, '--json', 'name,bucket'], root).out)
  const file = join(root, '.rethinking', 'plan', `pr-audit-${n}.json`)
  const verdict = existsSync(file) ? json(readFileSync(file, 'utf8')) : null
  const reason = evaluate({ pr, me, checks, verdict })
  if (reason) return fail(reason)
  const merged = run(bin, ['pr', 'merge', n, '--merge'], root)
  return merged.failed ? fail(`o gh recusou o merge: ${merged.err}`) : { ok: true, pr: n, reason: '' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = process.argv[2]
  if (!/^\d+$/.test(n ?? '')) {
    process.stderr.write('uso: node merge-develop.mjs <numero-do-pr>\n')
    process.exitCode = 2
  } else process.stdout.write(`${JSON.stringify(mergeDevelop(n))}\n`)
}
