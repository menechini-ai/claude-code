// Transforma a saída de `nb.py list` no texto curto do comando /ndbrain.
// Linhas de caderno: "  - Título (id)  [N notas mapeadas localmente]".

import type { Notebook } from '../types'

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
