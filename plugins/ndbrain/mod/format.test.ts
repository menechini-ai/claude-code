import { expect, test } from 'claude-code/testing'

import { badge, errorText, parseNotebooks, parseStatus, pendingCount, planText, statusText, syncDone } from './format'

const OUT = `2 caderno(s) na conta:
  - Study: Zero Trust (7ac859ec-06bd-45b7-8d75-d9c376810087)
  - SecondBrain (1e66a2f6-87c4-4b2f-8d70-239e33829e8c)  [3 notas mapeadas localmente]
`

test('lê título, id e notas mapeadas de cada caderno', async () => {
  expect(parseNotebooks(OUT)).toEqual([
    { title: 'Study: Zero Trust', id: '7ac859ec-06bd-45b7-8d75-d9c376810087', mapped: null },
    { title: 'SecondBrain', id: '1e66a2f6-87c4-4b2f-8d70-239e33829e8c', mapped: 3 },
  ])
})

test('o texto final lista cada caderno em uma linha', async () => {
  expect(statusText(parseNotebooks(OUT))).toBe(
    'Cadernos: 2\n- Study: Zero Trust  (sem mapeamento local)\n- SecondBrain  (3 notas mapeadas)',
  )
})

test('conta sem cadernos', async () => {
  expect(statusText(parseNotebooks('Nenhum caderno na conta. Crie o primeiro com:\n'))).toBe('Nenhum caderno na conta.')
})

test('erro vira uma linha com a dica de login', async () => {
  expect(errorText('Login ausente, expirado ou inválido.\nDetalhe: {', '')).toContain('Login ausente')
})

const STATUS = `2 caderno(s) mapeado(s):
  - Study: Cilium (7ac859ec-06bd-45b7-8d75-d9c376810087)  [novas: 1 | alteradas: 2 | removidas: 0 | rastreadas: 4 | no caderno: 6]
  - SecondBrain (1e66a2f6-87c4-4b2f-8d70-239e33829e8c)  [novas: 0 | alteradas: 0 | removidas: 0 | rastreadas: 3 | no caderno: ?]
  + Study: Zero Trust  [novo: 5 notas]
`

test('lê o status de cada caderno e os assuntos sem caderno', async () => {
  const rows = parseStatus(STATUS)
  expect(rows).toHaveLength(3)
  expect(rows[0]).toMatchObject({ title: 'Study: Cilium', novas: 1, alteradas: 2, tracked: 4, remote: 6, isNew: false })
  expect(rows[1]).toMatchObject({ remote: null })
  expect(rows[2]).toMatchObject({ title: 'Study: Zero Trust', id: null, novas: 5, isNew: true })
})

test('conta o que o próximo sync enviaria', async () => {
  expect(pendingCount(parseStatus(STATUS))).toBe(8)
})

test('o selo diz o que mudou ou que está em dia', async () => {
  const rows = parseStatus(STATUS)
  expect(badge(rows[0]!)).toBe('1 novas, 2 alteradas, 2 fontes externas')
  expect(badge(rows[1]!)).toBe('em dia')
  expect(badge(rows[2]!)).toBe('caderno novo, 5 notas')
})

test('o plano soma novas e alteradas de todos os cadernos', async () => {
  const out = `== Study: A ==\nNotas elegíveis: 3 | iguais: 1 | novas: 1 | alteradas: 1\n== Study: B ==\nNotas elegíveis: 2 | iguais: 0 | novas: 2 | alteradas: 0\n`
  expect(planText(out)).toBe('O sync enviaria 3 nota(s) nova(s) e atualizaria 1. Nada é apagado.')
  expect(planText('Notas elegíveis: 1 | iguais: 1 | novas: 0 | alteradas: 0')).toContain('em dia')
})

test('o fim do sync mostra só as linhas de resumo', async () => {
  expect(syncDone('  ok  a.md\nResumo: enviadas 1 | iguais 0 | removidas 0 | falhas 0\n')).toBe(
    'Resumo: enviadas 1 | iguais 0 | removidas 0 | falhas 0',
  )
})

test('o plano conta as notas dos cadernos novos uma vez só', async () => {
  const out = `== Study: Spire ==\n[dry-run] criaria o caderno 'Study: Spire'\n  + study/spire/a.md\n  + study/spire/b.md\ndry-run: criaria o caderno 'Study: Spire' com 2 fontes.\n`
  expect(planText(out)).toBe('O sync enviaria 2 nota(s) nova(s) e atualizaria 0, 1 caderno(s) a criar. Nada é apagado.')
})
