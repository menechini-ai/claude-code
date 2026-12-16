// Transforma a saída de `nb.py list` no texto curto do comando /ndbrain.
// Linhas de caderno: "  - Título (id)  [N notas mapeadas localmente]".

import type { Notebook, StatusRow } from '../types'

const ROW = /^\s*-\s+(.*?)\s+\(([0-9a-f-]{8,})\)(?:\s+\[(\d+) notas? mapeadas? localmente\])?\s*$/

export function parseNotebooks(stdout: string): Notebook[] {
  const rows: Notebook[] = []
  for (const line of stdout.split('\n')) {
    const m = ROW.exec(line)
    if (m) rows.push({ title: m[1] ?? '', id: m[2] ?? '', mapped: m[3] === undefined ? null : Number(m[3]) })
  }
  return rows
}

export function statusText(rows: Notebook[]): string {
  if (rows.length === 0) return 'Nenhum caderno na conta.'
  const lines = rows.map(r => `- ${r.title}  (${r.mapped === null ? 'sem mapeamento local' : `${r.mapped} notas mapeadas`})`)
  return [`Cadernos: ${rows.length}`, ...lines].join('\n')
}

// Falha vira uma linha só; o detalhe fica no script (`nb.py doctor`).
export function errorText(stderr: string, stdout: string): string {
  const first = (stderr || stdout).split('\n').find(l => l.trim()) ?? 'erro desconhecido'
  return `Não foi possível listar os cadernos: ${first.trim()}. Rode a skill /ndbrain:notebooklm para configurar o login.`
}

// Linhas de `nb.py status`:
//   "  - Título (id)  [novas: 1 | alteradas: 0 | removidas: 0 | rastreadas: 4 | no caderno: 5]"
//   "  + Study: X  [novo: 3 notas]"
const STATUS_ROW =
  /^\s*-\s+(.*?)\s+\(([^)\s]+)\)\s+\[novas: (\d+) \| alteradas: (\d+) \| removidas: (\d+) \| rastreadas: (\d+)(?: \| no caderno: (\d+|\?))?\]\s*$/
const STATUS_NEW = /^\s*\+\s+(.*?)\s+\[novo: (\d+) notas?\]\s*$/

export function parseStatus(stdout: string): StatusRow[] {
  const rows: StatusRow[] = []
  for (const line of stdout.split('\n')) {
    const m = STATUS_ROW.exec(line)
    if (m) {
      const remote = m[7]
      rows.push({
        title: m[1] ?? '',
        id: m[2] ?? null,
        novas: Number(m[3]),
        alteradas: Number(m[4]),
        removidas: Number(m[5]),
        tracked: Number(m[6]),
        remote: remote === undefined || remote === '?' ? null : Number(remote),
        isNew: false,
      })
      continue
    }
    const n = STATUS_NEW.exec(line)
    if (n) {
      rows.push({ title: n[1] ?? '', id: null, novas: Number(n[2]), alteradas: 0, removidas: 0, tracked: 0, remote: null, isNew: true })
    }
  }
  return rows
}

// Notas que um sync enviaria agora (novas + alteradas). Removidas não contam: só saem com --prune.
export function pendingCount(rows: StatusRow[]): number {
  return rows.reduce((sum, r) => sum + r.novas + r.alteradas, 0)
}

export function badge(r: StatusRow): string {
  if (r.isNew) return `caderno novo, ${r.novas} notas`
  const parts = [
    r.novas ? `${r.novas} novas` : '',
    r.alteradas ? `${r.alteradas} alteradas` : '',
    r.removidas ? `${r.removidas} fora do vault` : '',
  ].filter(Boolean)
  const external = r.remote !== null && r.remote > r.tracked ? `${r.remote - r.tracked} fontes externas` : ''
  const all = [...parts, external].filter(Boolean)
  return all.length ? all.join(', ') : 'em dia'
}

// Resume o `sync --por-assunto --dry-run`: soma novas e alteradas de todos os cadernos.
export function planText(stdout: string): string {
  let novas = 0
  let alteradas = 0
  let criados = 0
  for (const line of stdout.split('\n')) {
    const m = /novas: (\d+) \| alteradas: (\d+)/.exec(line)
    if (m) {
      novas += Number(m[1])
      alteradas += Number(m[2])
    }
    // Caderno novo: o dry-run não imprime "novas:"; a linha final traz o total de fontes.
    const c = /^dry-run: criaria o caderno .* com (\d+) fontes\.?$/.exec(line.trim())
    if (c) {
      criados += 1
      novas += Number(c[1])
    }
  }
  if (!novas && !alteradas && !criados) return 'Nada para enviar: vault e cadernos estão em dia.'
  const extra = criados ? `, ${criados} caderno(s) a criar` : ''
  return `O sync enviaria ${novas} nota(s) nova(s) e atualizaria ${alteradas}${extra}. Nada é apagado.`
}

export function syncError(stderr: string, stdout: string): string {
  const first = (stderr || stdout).split('\n').find(l => l.trim()) ?? 'erro desconhecido'
  return `Sync não concluído: ${first.trim()}`
}

export function syncDone(stdout: string): string {
  const lines = stdout.split('\n').filter(l => l.startsWith('Resumo:'))
  return lines.length ? lines.join('\n') : 'Sync concluído.'
}
