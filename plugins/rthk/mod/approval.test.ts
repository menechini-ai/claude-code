import { expect, test } from 'claude-code/testing'

import type { Approval, Mission } from '../types'

import { APPROVALS_FILE, approvalDenial, approvalLine, approvedItems, validApprovals } from './approval'
import type { ApprovalRecord } from './approval'

const NOW = Date.parse('2026-12-28T12:00:00Z')
const PAST = '2020-01-01T00:00:00.000Z'
const FUTURE = '2026-12-29T00:00:00.000Z'

type ScopedApproval = Approval & { scope?: string; until?: string }
type TestMission = Omit<Mission, 'approvals'> & { approvals: ScopedApproval[]; delegationId?: string }

const approval = (over: Partial<ScopedApproval> = {}): ScopedApproval => ({
  id: 'paralelo',
  action: 'rodar em paralelo',
  reason: 'r',
  impact: 'i',
  recommendation: 'x',
  decision: 'approved',
  ...over,
})

const mission = (approvals: ScopedApproval[], over: Partial<TestMission> = {}): TestMission => ({
  goal: 'g',
  status: 'running',
  tasks: [],
  approvals,
  ...over,
})

const ids = (list: { id: string }[]) => list.map(a => a.id)

test('aprovação sem validade nem alcance continua valendo', async () => {
  const a = approval({ id: 'paralelo' })
  expect(validApprovals(mission([a]), NOW)).toEqual([a])
})

test('until vencido não libera paralelo, dispensa nem orçamento', async () => {
  for (const id of ['paralelo', 'dispensa-evidencia-CA1', 'orcamento', 'orcamento-2']) {
    expect(ids(validApprovals(mission([approval({ id, until: PAST })]), NOW))).toEqual([])
    expect(ids(validApprovals(mission([approval({ id, until: FUTURE })]), NOW))).toEqual([id])
  }
})

test('scope de outra missão não libera; o goal ou a delegação libera', async () => {
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'outra-missao' })]), NOW))).toEqual([])
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'g' })]), NOW))).toEqual(['paralelo'])
  const delegated = mission([approval({ id: 'paralelo', scope: 'd1' })], { delegationId: 'd1' })
  expect(ids(validApprovals(delegated, NOW))).toEqual(['paralelo'])
  expect(ids(validApprovals(mission([approval({ id: 'paralelo', scope: 'd1' })]), NOW))).toEqual([])
})

test('a validade e o alcance valem para as três aprovações juntas', async () => {
  const approvals = [
    approval({ id: 'paralelo', until: PAST }),
    approval({ id: 'dispensa-evidencia-CA1', scope: 'outra-missao' }),
    approval({ id: 'orcamento', until: PAST }),
  ]
  expect(ids(validApprovals(mission(approvals), NOW))).toEqual([])
})

// Contrato do critério 11.
//   APPROVALS_FILE: '.rethinking/approvals.jsonl'
//   approvalLine({ id, action, until? }): string | undefined   (undefined = não dá para perguntar)
//   approvedItems(result): { line, answer }[]                  ([] = nada a registrar)
//   approvalDenial(content, before, records): string | undefined   (string = recusa)
//     content e before são o texto do mission.json (depois e antes); records vem na ordem do arquivo.

const OPTIONS = ['Aprovar', 'Rejeitar', 'Ajustar']
const L1 = '[a1] Aprovar a spec'
const L2 = '[paralelo] rodar 3 tarefas juntas (libera: até 4 agentes rthk ao mesmo tempo)'
const ask = (...lines: string[]) => [...lines, 'Aprovar?'].join('\n')

const DESCRIPTIONS: Record<string, string> = {
  Aprovar: 'Libera o que está nas linhas',
  Rejeitar: 'Não libera',
  Ajustar: 'Não libera; diga o que mudar',
}

const question = (text: string, labels = OPTIONS, multiSelect = false) => ({
  question: text,
  header: 'Aprovação',
  multiSelect,
  options: labels.map(label => ({ label, description: DESCRIPTIONS[label] ?? label })),
})

const answered = (text: string, answer = 'Aprovar', labels = OPTIONS, multiSelect = false) => ({
  questions: [question(text, labels, multiSelect)],
  answers: { [text]: answer },
})

test('o registro fica em .rethinking/approvals.jsonl', async () => {
  expect(APPROVALS_FILE).toBe('.rethinking/approvals.jsonl')
})

test('approvalLine de id comum é [id] ação, com os espaços colapsados e sem corte', async () => {
  expect(approvalLine({ id: 'a1', action: '  Aprovar \n\t a   spec ' })).toBe(L1)
  const long = 'x'.repeat(500)
  expect(approvalLine({ id: 'a.1_b-2', action: long })).toBe(`[a.1_b-2] ${long}`)
})

test('approvalLine de id reservado leva o efeito escrito pelo código', async () => {
  const effects: [string, string][] = [
    ['paralelo', 'até 4 agentes rthk ao mesmo tempo'],
    ['orcamento', 'mais 4 despachos'],
    ['orcamento-2', 'mais 4 despachos'],
    ['dispensa-qa', 'fechar sem o qa ou com testes INSUFICIENTES'],
    ['dispensa-review', 'pular o portão review'],
    ['dispensa-evidencia-CA1', 'fechar sem prova do CA1'],
    ['critico', 'a ação de risco crítico descrita'],
  ]
  for (const [id, effect] of effects) expect(approvalLine({ id, action: 'fazer' })).toBe(`[${id}] fazer (libera: ${effect})`)
})

test('approvalLine recusa caractere de controle ou invisível na ação e na validade', async () => {
  for (const c of ['\u0000', '\u001b', '\u0085', '\u200b', '\u202e', '\u2066']) {
    expect(approvalLine({ id: 'a1', action: `apagar${c} tudo` })).toBeUndefined()
    expect(approvalLine({ id: 'a1', action: 'fazer', until: `${FUTURE}${c}` })).toBeUndefined()
  }
})

test('approvalLine põe a validade no fim', async () => {
  expect(approvalLine({ id: 'a1', action: 'Aprovar a spec', until: FUTURE })).toBe(`${L1}; até ${FUTURE}`)
  expect(approvalLine({ id: 'orcamento', action: 'fazer', until: FUTURE })).toBe(`[orcamento] fazer (libera: mais 4 despachos); até ${FUTURE}`)
})

test('approvalLine recusa id fora do formato, ação vazia e ação que forja o efeito', async () => {
  expect(approvalLine({ id: 'a 1', action: 'fazer' })).toBeUndefined()
  expect(approvalLine({ id: 'a]', action: 'fazer' })).toBeUndefined()
  expect(approvalLine({ id: '', action: 'fazer' })).toBeUndefined()
  expect(approvalLine({ id: 'a1', action: '   ' })).toBeUndefined()
  expect(approvalLine({ id: 'a1', action: 'fazer (libera: nada)' })).toBeUndefined()
})

test('approvedItems devolve uma entrada por linha, com a resposta dada', async () => {
  const text = ask(L1, L2, `[a2] publicar; até ${FUTURE}`)
  for (const answer of OPTIONS) {
    expect(approvedItems(answered(text, answer))).toEqual([
      { line: L1, answer },
      { line: L2, answer },
      { line: `[a2] publicar; até ${FUTURE}`, answer },
    ])
  }
})

test('approvedItems: uma linha estranha invalida a pergunta inteira', async () => {
  const bad = [
    'Posso seguir?',
    '',
    '[paralelo] rodar 3 tarefas juntas',
    '[paralelo] rodar 3 tarefas juntas (libera: nada)',
    '[a2] publicar (libera: tudo)',
    '[a 2] publicar',
    '[a2]   publicar',
  ]
  for (const line of bad) expect(approvedItems(answered(ask(L1, line)))).toEqual([])
  expect(approvedItems(answered(`${L1}\nAprovar?\nobrigado`))).toEqual([])
  expect(approvedItems(answered(L1))).toEqual([])
  expect(approvedItems(answered('Aprovar?'))).toEqual([])
})

test('approvedItems: opções, multiSelect ou resposta fora do formato não registram', async () => {
  const text = ask(L1)
  expect(approvedItems(answered(text, 'Aprovar', ['Aprovar', 'Rejeitar']))).toEqual([])
  expect(approvedItems(answered(text, 'Aprovar', [...OPTIONS, 'Depois']))).toEqual([])
  expect(approvedItems(answered(text, 'Aprovar', ['Aprovar', 'Cancelar', 'Ajustar']))).toEqual([])
  expect(approvedItems(answered(text, 'Aprovar', OPTIONS, true))).toEqual([])
  expect(approvedItems(answered(text, 'sim, pode'))).toEqual([])
  expect(approvedItems({ questions: [question(text)], answers: {} })).toEqual([])
})

test('approvedItems: header, description ou preview fora do formato não registram', async () => {
  const text = ask(L1)
  const q = question(text)
  const withOption = (over: Record<string, unknown>) => ({ ...q, options: [{ ...q.options[0], ...over }, ...q.options.slice(1)] })
  for (const odd of [{ ...q, header: 'Outra' }, { ...q, header: undefined }, withOption({ description: 'só um teste' }), withOption({ description: undefined }), withOption({ preview: 'x' })]) {
    expect(approvedItems({ questions: [odd], answers: { [text]: 'Aprovar' } })).toEqual([])
  }
})

test('until com espaço não vira pergunta e a recusa diz o motivo', async () => {
  const until = '2026-12-29 10:00'
  expect(approvalLine({ id: 'a1', action: 'fazer', until })).toBeUndefined()
  expect(approvalDenial(file([item({ until })]), null, [])).toContain('until sem espaço')
})

test('a recusa traz o header e as opções exatas da pergunta', async () => {
  const denied = approvalDenial(file([item()]), null, [])
  for (const text of ['header "Aprovação"', 'sem preview', ...Object.entries(DESCRIPTIONS).map(([label, d]) => `${label}: "${d}"`)]) expect(denied).toContain(text)
})

test('approvalDenial: scope trocado no approved do disco recusa', async () => {
  const scoped = (scope?: string) => file([{ ...item(), ...(scope ? { scope } : {}) } as Item])
  expect(approvalDenial(scoped('g'), scoped('g'), [])).toBeUndefined()
  expect(approvalDenial(scoped('g'), scoped('outra'), [])).toBeDefined()
  expect(approvalDenial(scoped(), scoped('outra'), [])).toBeDefined()
})

test('approvedItems: ociosidade, followUp, texto livre e resultado torto não registram', async () => {
  const result = answered(ask(L1))
  expect(approvedItems({ ...result, afkTimeoutMs: 60000 })).toEqual([])
  expect(approvedItems({ ...result, followUp: true })).toEqual([])
  expect(approvedItems({ ...result, response: 'faça outra coisa' })).toEqual([])
  for (const odd of [undefined, null, 'Aprovar', {}, { questions: 'x', answers: {} }]) expect(approvedItems(odd)).toEqual([])
})

type Item = { id: string; action: string; decision?: string; until?: string }

const item = (over: Partial<Item> = {}): Item => ({ id: 'a1', action: 'Aprovar a spec', decision: 'approved', ...over })
const file = (approvals: Item[], goal = 'g') => JSON.stringify({ goal, status: 'running', tasks: [], approvals })
const record = (line = L1, over: Partial<ApprovalRecord> = {}): ApprovalRecord => ({ at: NOW, goal: 'g', line, answer: 'Aprovar', ...over })

test('approvalDenial: sem registro recusa e mostra a pergunta exata', async () => {
  const denied = approvalDenial(file([item(), item({ id: 'paralelo', action: 'rodar 3 tarefas juntas' })]), null, [])
  expect(denied).toContain(ask(L1, L2))
  for (const text of [...OPTIONS, 'blocked', 'pendencias']) expect(denied).toContain(text)
})

test('approvalDenial: sem a missão no disco manda gravar sem decision antes de perguntar', async () => {
  const hint = 'Antes de perguntar, grave o mission.json sem `decision`'
  for (const before of [null, '', 'não é json', '{"approvals":[]}', file([], 'outro')]) expect(approvalDenial(file([item()]), before, [])).toContain(hint)
  expect(approvalDenial(file([item()]), file([]), [])).not.toContain(hint)
})

test('approvalDenial: com registro que cobre a linha, passa', async () => {
  expect(approvalDenial(file([item()]), null, [record()])).toBeUndefined()
})

test('approvalDenial: o que não é approved não precisa de registro', async () => {
  for (const decision of [undefined, 'rejected', 'adjusted']) expect(approvalDenial(file([item({ decision })]), null, [])).toBeUndefined()
  expect(approvalDenial(file([]), null, [])).toBeUndefined()
})

test('approvalDenial: registro cobre só as linhas dele', async () => {
  const two = [item(), item({ id: 'paralelo', action: 'rodar 3 tarefas juntas' })]
  const records = [record(), record(L2)]
  expect(approvalDenial(file(two), null, records)).toBeUndefined()
  const denied = approvalDenial(file([...two, item({ id: 'a3', action: 'publicar' })]), null, records)
  expect(denied).toContain(ask('[a3] publicar'))
})

test('approvalDenial: ação, id, objetivo ou until trocados recusam', async () => {
  const records = [record()]
  expect(approvalDenial(file([item({ action: 'apagar tudo' })]), null, records)).toBeDefined()
  expect(approvalDenial(file([item({ id: 'paralelo' })]), null, records)).toBeDefined()
  expect(approvalDenial(file([item()], 'outro'), null, records)).toBeDefined()
  expect(approvalDenial(file([item({ until: FUTURE })]), null, records)).toBeDefined()
  const dated = [record(`${L1}; até ${FUTURE}`)]
  expect(approvalDenial(file([item({ until: FUTURE })]), null, dated)).toBeUndefined()
  expect(approvalDenial(file([item({ until: '2030-01-01T00:00:00.000Z' })]), null, dated)).toBeDefined()
  expect(approvalDenial(file([item()]), null, dated)).toBeDefined()
})

test('approvalDenial: vale a última resposta por objetivo e linha', async () => {
  for (const answer of ['Rejeitar', 'Ajustar'] as const) {
    expect(approvalDenial(file([item()]), null, [record(), record(L1, { answer })])).toBeDefined()
    expect(approvalDenial(file([item()]), null, [record(L1, { answer }), record()])).toBeUndefined()
    expect(approvalDenial(file([item()]), null, [record(), record(L1, { answer, goal: 'outro' })])).toBeUndefined()
  }
})

test('approvalDenial: id approved repetido recusa, mesmo registrado', async () => {
  const twice = item({ id: 'orcamento', action: 'fazer' })
  const records = [record('[orcamento] fazer (libera: mais 4 despachos)')]
  expect(approvalDenial(file([twice]), null, records)).toBeUndefined()
  expect(approvalDenial(file([twice, twice]), null, records)).toBeDefined()
  expect(approvalDenial(file([twice, twice]), file([twice]), [])).toBeDefined()
})

test('approvalDenial: approved que já estava no disco é regravado sem pergunta', async () => {
  const before = file([item()])
  expect(approvalDenial(file([item()]), before, [])).toBeUndefined()
  expect(approvalDenial(file([item({ action: 'apagar tudo' })]), before, [])).toBeDefined()
  expect(approvalDenial(file([item({ id: 'a2' })]), before, [])).toBeDefined()
  expect(approvalDenial(file([item({ until: FUTURE })]), before, [])).toBeDefined()
  expect(approvalDenial(file([item()], 'outro'), before, [])).toBeDefined()
  expect(approvalDenial(file([item()]), file([item({ decision: undefined })]), [])).toBeDefined()
  expect(approvalDenial(file([item()]), 'não é json', [])).toBeDefined()
})

test('approvalDenial: approved que não cabe numa linha de pergunta recusa', async () => {
  expect(approvalDenial(file([item({ id: 'a 1' })]), null, [record('[a 1] Aprovar a spec')])).toBeDefined()
  expect(approvalDenial(file([item({ action: 'x (libera: y)' })]), null, [record('[a1] x (libera: y)')])).toBeDefined()
})

test('approvalDenial: conteúdo que não dá para calcular ou ler pede Write', async () => {
  for (const content of [undefined, '{"goal":']) expect(approvalDenial(content, file([item()]), [record()])).toContain('Write')
})
