import { expect, test } from 'claude-code/testing'

import { errorText, parseNotebooks, statusText } from './format'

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
