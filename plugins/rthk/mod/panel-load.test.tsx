import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }
const MISSION = '.rethinking/mission.json'
const RUN = { command: 'rthk', args: 'demo', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }

type On = Parameters<Parameters<typeof test>[1]>[1]
type RunResult = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }

const missionOf = (goal: string) => JSON.stringify({ goal, status: 'running', tasks: [{ id: '1', title: 'Passo um', state: 'running' }], approvals: [] })

const dados = () => ({
  schema: 1,
  lidoEm: new Date(NOW).toISOString(),
  missaoId: '20261003180000',
  goal: 'Missão atual',
  avisos: [],
  saude: { nivel: 'verde', motivos: [] },
  projetos: { id: 'projeto-1', nome: 'Projeto de teste', provados: 1, total: 2, objetivos: [], riscos: [] },
  agentes: { owner: 'lead', objetivo: 'Missão atual', historico: [] },
  missoes: { lista: [], status: 'running', ondas: [], ciclo: [], criterios: [] },
  execucao: { branch: 'main', worktrees: [], pico: 1, ms: 5000, tokens: {} },
  governanca: { pendentes: [], aprovacoes: [], decisoes: [], achados: [], violacoes: [] },
  entrega: { evidencias: [], artefatos: [], relatorios: [], commits: [], naoVerificado: [] },
})

const okResult = (): RunResult => ({
  exitCode: 0,
  stdout: JSON.stringify(dados()),
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

const flush = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve()
}

const world = (on: On, files: Record<string, string>, result: () => RunResult) => {
  const disk = new Map(Object.entries(files))
  const key = (path: string) => {
    const at = path.indexOf('.rethinking/')
    return at === -1 ? path : path.slice(at)
  }
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('session.root', () => ({ value: '/proj' }) as never)
  on('fs.read', ((_$: unknown, e: { path: string }) => ({ value: disk.get(key(e.path)) ?? '' })) as never)
  on('process.run', (async () => ({ value: result() })) as never)
}

const open = ($: Parameters<Parameters<typeof test>[1]>[0]) =>
  $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)

test('achado 10: /rthk demo volta o painel de uma visão para live', async ($, on) => {
  world(on, { [MISSION]: missionOf('Missão atual') }, okResult)
  const ui = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  expect(JSON.stringify(await ui.drawn())).toContain('PROJETOS')
  await $.command.run({ ...RUN } as never)
  await flush()
  const text = JSON.stringify(await ui.drawn())
  expect(text).toContain('Tela de detalhes por etapa')
  expect(text).not.toContain('PROJETOS')
  await ui.unmount()
})

test('achado 14: stdout truncado no loadPanel mostra erro claro', async ($, on) => {
  const truncated: RunResult = {
    exitCode: 0,
    stdout: '{"schema":1,"missaoId":"20261003180000"',
    stderr: '',
    isStdoutTruncated: true,
    isStderrTruncated: false,
  }
  world(on, { [MISSION]: missionOf('Missão atual') }, () => truncated)
  const ui = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = JSON.stringify(await ui.drawn())
  expect(text).toContain('não consegui ler o estado')
  expect(text).toContain('truncad')
  expect(text).toContain('tecle r')
  await ui.unmount()
})
