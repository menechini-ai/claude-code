import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }
const MISSION = '.rethinking/mission.json'

type On = Parameters<Parameters<typeof test>[1]>[1]
type Dollar = Parameters<Parameters<typeof test>[1]>[0]
type RunResult = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }
type Run = { argv: string[]; init?: { cwd?: string; stdin?: string } }

const missionOf = (goal: string) => JSON.stringify({ goal, status: 'running', tasks: [{ id: '1', title: 'Passo um', state: 'running' }], approvals: [] })

const dados = (over: Record<string, unknown> = {}) => ({
  schema: 1,
  lidoEm: new Date(NOW).toISOString(),
  missaoId: '20261003180000',
  goal: 'Missão atual',
  avisos: [],
  saude: { nivel: 'verde', motivos: [] },
  projetos: {
    id: 'projeto-1',
    nome: 'Projeto de teste',
    provados: 1,
    total: 2,
    objetivos: [{ id: 'o1', texto: 'Objetivo de teste', estado: 'done', total: 1 }],
    riscos: [],
  },
  agentes: {
    owner: 'lead',
    objetivo: 'Missão atual',
    historico: [{ id: 'h1', agente: 'developer', status: 'done', ms: 1200, tarefa: 'Ajustar login', bloqueios: [] }],
  },
  missoes: {
    lista: [{ id: '20261003180000', goal: 'Missão atual', state: 'running' }],
    status: 'running',
    ondas: [[{ id: '1', title: 'Tarefa de teste', state: 'running', agent: 'developer' }]],
    ciclo: [],
    criterios: [{ id: 'CA1', texto: 'Critério de teste', estado: 'provado' }],
  },
  execucao: { branch: 'main', worktrees: [], pico: 1, ms: 5000, tokens: {} },
  governanca: { pendentes: [], aprovacoes: [], decisoes: [], achados: [], violacoes: [] },
  entrega: { evidencias: [], artefatos: [], relatorios: [], commits: [], naoVerificado: [] },
  ...over,
})

const okResult = (value: unknown = dados()): RunResult => ({
  exitCode: 0,
  stdout: JSON.stringify(value),
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

const flush = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve()
}

const world = (
  on: On,
  files: Record<string, string>,
  opts: {
    result?: () => RunResult | Promise<RunResult>
    onRun?: () => void
    agents?: unknown[]
  } = {},
) => {
  const disk = new Map(Object.entries(files))
  const runs: Run[] = []
  const key = (path: string) => {
    const at = path.indexOf('.rethinking/')
    return at === -1 ? path : path.slice(at)
  }
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: opts.agents ?? [] }) as never)
  on('session.root', () => ({ value: '/proj' }) as never)
  on('fs.read', ((_$: unknown, e: { path: string }) => ({ value: disk.get(key(e.path)) ?? '' })) as never)
  on('fs.write', ((_$: unknown, e: { path: string; text: string }) => {
    disk.set(key(e.path), e.text)
    return { value: undefined }
  }) as never)
  on('fs.list', ((_$: unknown, e: { path: string }) => {
    const dir = `${key(e.path)}/`
    return {
      value: [...disk.keys()]
        .filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/'))
        .map(k => ({ name: k.slice(dir.length), kind: 'file' })),
    }
  }) as never)
  on('process.run', (async (_$: unknown, e: { argv: readonly string[]; init?: { cwd?: string; stdin?: string } }) => {
    runs.push({ argv: [...e.argv], ...(e.init ? { init: e.init } : {}) })
    opts.onRun?.()
    return { value: opts.result ? await opts.result() : okResult() }
  }) as never)
  return { disk, runs }
}

const open = async ($: Dollar, surface: 'terminal' | 'desktop' = 'terminal') => {
  const ui = await $.ui.mount({
    plugin: 'rthk',
    surface,
    component: 'Pane',
    requestId: 'rethinking',
    props: PROPS,
    viewport: { columns: 72, rows: 60 },
  } as never)
  const drawn = async () => JSON.stringify(await ui.drawn())
  return { ui, drawn }
}

test('CA10: as teclas das seis visões mostram os títulos', async ($, on) => {
  world(on, { [MISSION]: missionOf('Missão atual') })
  const { ui, drawn } = await open($)
  const views = [
    ['view-projetos', 'PROJETOS'],
    ['view-agentes', 'AGENTES'],
    ['view-missoes', 'MISSÕES'],
    ['view-execucao', 'EXECUÇÃO'],
    ['view-governanca', 'GOVERNANÇA'],
    ['view-entrega', 'ENTREGA'],
  ] as const
  for (const [key, title] of views) {
    await ui.press({ key })
    await flush()
    expect(await drawn()).toContain(title)
    await ui.press({ key: 'back-live' })
    await flush()
  }
  await ui.unmount()
})

test('CA11: a tecla b volta ao painel ao vivo com o Lead', async ($, on) => {
  world(on, { [MISSION]: missionOf('Missão atual') })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  expect(await drawn()).toContain('PROJETOS')
  await ui.press({ key: 'back-live' })
  await flush()
  expect(await drawn()).toContain('Lead')
  await ui.unmount()
})

test('CA12: com a lista de agentes vazia, Agentes mostra o histórico do coletor', async ($, on) => {
  const data = dados({
    agentes: {
      owner: 'lead',
      objetivo: 'Missão atual',
      historico: [{ id: 'h1', agente: 'developer', status: 'done', ms: 1200, tarefa: 'Ajustar login', bloqueios: [] }],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data), agents: [] })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-agentes' })
  await flush()
  const text = await drawn()
  expect(text).toContain('AGENTES')
  expect(text).toContain('Ajustar login')
  await ui.unmount()
})

test('CA13: erro na leitura mostra o motivo e como tentar de novo', async ($, on) => {
  const failed: RunResult = { exitCode: 1, stdout: '', stderr: 'falha ao ler o estado', isStdoutTruncated: false, isStderrTruncated: false }
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => failed })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('não consegui ler o estado')
  expect(text).toContain('tecle r')
  await ui.unmount()
})

test('CA14: dois pedidos durante uma leitura em curso geram um só process.run', async ($, on) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => (release = resolve))
  let began = () => {}
  const started = new Promise<void>(resolve => (began = resolve))
  const w = world(
    on,
    { [MISSION]: missionOf('Missão atual') },
    {
      result: () => gate.then(() => okResult()),
      onRun: () => began(),
    },
  )
  const { ui } = await open($)
  const first = ui.press({ key: 'view-projetos' })
  const firstOutcome = first.then(
    () => 'ok' as const,
    (e: unknown) => e as Error,
  )
  const winner = await Promise.race([started.then(() => 'started' as const), firstOutcome])
  if (winner instanceof Error) throw winner
  if (winner === 'ok') await started
  const second = ui.press({ key: 'view-agentes' }).then(
    () => undefined,
    (e: unknown) => {
      throw e
    },
  )
  await flush()
  release()
  await firstOutcome
  await second
  await flush()
  expect(w.runs.length).toBe(1)
  await ui.unmount()
})

test('CA8: abrir Projetos e depois Agentes reusa a leitura e faz um único process.run', async ($, on) => {
  const w = world(on, { [MISSION]: missionOf('Missão atual') })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  expect(await drawn()).toContain('PROJETOS')
  expect(w.runs.length).toBe(1)
  await ui.press({ key: 'view-agentes' })
  await flush()
  expect(await drawn()).toContain('AGENTES')
  expect(w.runs.length).toBe(1)
  await ui.unmount()
})

test('CA15: com a missão diferente da lida, esconde os dados e pede r', async ($, on) => {
  const stale = dados({
    goal: 'Missão antiga',
    projetos: { id: 'p1', nome: 'Projeto obsoleto', provados: 0, total: 0, objetivos: [], riscos: [] },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(stale) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'refresh' })
  await flush()
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('a missão mudou: tecle r')
  expect(text).not.toContain('Projeto obsoleto')
  await ui.unmount()
})

test('CA16: no desktop a visão aparece em texto e b devolve o cartão SVG', async ($, on) => {
  world(on, { [MISSION]: missionOf('Missão atual') })
  const { ui, drawn } = await open($, 'desktop')
  await ui.press({ key: 'view-projetos' })
  await flush()
  const viewText = await drawn()
  expect(viewText).toContain('PROJETOS')
  expect(viewText).not.toContain('<svg')
  await ui.press({ key: 'back-live' })
  await flush()
  expect(await drawn()).toContain('<svg')
  await ui.unmount()
})

test('CA17: textos removem controles C1 e marcas bidi', async ($, on) => {
  const data = dados({
    projetos: {
      id: 'p1',
      nome: 'Projeto\u0085teste\u202Efim',
      provados: 0,
      total: 0,
      objetivos: [],
      riscos: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('Projeto teste fim')
  expect(text).not.toMatch(/\\u(0085|202e)/i)
  await ui.unmount()
})

test('achado 1: Entrega e Execução formatam listas de string e tokens por modelo', async ($, on) => {
  const data = dados({
    execucao: {
      branch: 'main',
      worktrees: [],
      pico: 1,
      ms: 5000,
      tokens: { 'claude-opus-4': { input: 12000, output: 3000, cacheRead: 800, cacheWrite: 100 } },
    },
    entrega: {
      evidencias: [{ criterio: 'CA1', comando: 'node --test a.test.mjs', resultado: 'ok' }],
      artefatos: ['src/login.ts', 'src/perfil.ts'],
      relatorios: ['.rethinking/missions/x/relatorio.md'],
      commits: ['abc123 ajusta login'],
      naoVerificado: ['visual nao conferido'],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-entrega' })
  await flush()
  const entrega = await drawn()
  expect(entrega).toContain('CA1')
  expect(entrega).toContain('abc123 ajusta login')
  expect(entrega).toContain('src/login.ts')
  expect(entrega).toContain('visual nao conferido')
  expect(entrega).not.toContain('0: a')
  expect(entrega).not.toContain('0: s')
  await ui.press({ key: 'view-execucao' })
  await flush()
  const execucao = await drawn()
  expect(execucao).toContain('claude-opus-4')
  expect(execucao).toContain('saída 3k')
  expect(execucao).not.toContain('{\\"input\\"')
  await ui.unmount()
})

test('achado 4: goal com espaços, quebra de linha e corte longo não é dado como mudado', async ($, on) => {
  const raw = `Objetivo   com\nquebras e ${'x'.repeat(230)}`
  world(on, { [MISSION]: missionOf(raw) }, { result: () => okResult(dados({ goal: raw })) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'refresh' })
  await flush()
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('Projeto de teste')
  expect(text).not.toContain('a missão mudou')
  await ui.unmount()
})

test('achado 5: listas cortadas em 12 mostram os itens mais novos', async ($, on) => {
  const n = (prefix: string, i: number) => `${prefix}-${String(i).padStart(2, '0')}`
  const data = dados({
    missoes: {
      lista: Array.from({ length: 13 }, (_, i) => ({
        id: n('id', i + 1),
        goal: n('MISS', i + 1),
        state: 'done',
      })),
      status: 'done',
      ondas: [],
      ciclo: [],
      criterios: [],
    },
    agentes: {
      owner: 'lead',
      objetivo: 'Missão atual',
      historico: Array.from({ length: 13 }, (_, i) => ({
        id: n('h', i + 1),
        agente: 'developer',
        status: 'done',
        ms: 1000,
        tarefa: n('HIST', i + 1),
        bloqueios: [],
      })),
    },
    governanca: {
      pendentes: Array.from({ length: 13 }, (_, i) => ({
        id: n('p', i + 1),
        action: n('PEND', i + 1),
        reason: '',
        impact: '',
        recommendation: '',
      })),
      aprovacoes: Array.from({ length: 13 }, (_, i) => ({
        id: n('a', i + 1),
        action: n('APR', i + 1),
        reason: '',
        impact: '',
        recommendation: '',
        decision: 'approved',
      })),
      decisoes: Array.from({ length: 13 }, (_, i) => ({ id: n('d', i + 1), texto: n('DEC', i + 1) })),
      achados: [],
      violacoes: Array.from({ length: 13 }, (_, i) => ({ agente: 'developer', motivo: n('VIO', i + 1) })),
      bloqueios: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)

  await ui.press({ key: 'view-missoes' })
  await flush()
  const missoes = await drawn()
  expect(missoes).toContain('MISS-13')
  expect(missoes).not.toContain('MISS-01')

  await ui.press({ key: 'view-agentes' })
  await flush()
  const agentes = await drawn()
  expect(agentes).toContain('HIST-13')
  expect(agentes).not.toContain('HIST-01')

  await ui.press({ key: 'view-governanca' })
  await flush()
  const governanca = await drawn()
  for (const [novo, velho] of [
    ['PEND-13', 'PEND-01'],
    ['APR-13', 'APR-01'],
    ['DEC-13', 'DEC-01'],
    ['VIO-13', 'VIO-01'],
  ]) {
    expect(governanca).toContain(novo!)
    expect(governanca).not.toContain(velho!)
  }
  await ui.unmount()
})

test('achado 6: Governança desenha os bloqueios (delegações)', async ($, on) => {
  const data = dados({
    governanca: {
      pendentes: [],
      aprovacoes: [],
      decisoes: [],
      achados: [],
      violacoes: [],
      bloqueios: [{ id: 'd7', estado: 'blocked', owner: 'backend' }],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-governanca' })
  await flush()
  const text = await drawn()
  expect(text).toContain('BLOQUEIOS')
  expect(text).toContain('d7')
  expect(text).toContain('backend')
  expect(text).toContain('blocked')
  await ui.unmount()
})

test('achado 1: projeto sem missão continua na visão Projetos', async ($, on) => {
  const data = dados({ missaoId: null, goal: '' })
  world(on, {}, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('Projeto de teste')
  expect(text).not.toContain('sem dados: sem projeto')
  await ui.unmount()
})

test('achado 4: evidências mostram as mais novas, uma linha por evidência', async ($, on) => {
  const n = (prefix: string, i: number) => `${prefix}${String(i).padStart(2, '0')}`
  const data = dados({
    entrega: {
      evidencias: Array.from({ length: 13 }, (_, i) => ({
        criterio: n('CA', i + 1),
        resultado: 'ok',
        comando: n('cmd', i + 1),
        quando: `2026-10-03T18:00:${String(i + 1).padStart(2, '0')}.000Z`,
      })),
      artefatos: [],
      relatorios: [],
      commits: [],
      naoVerificado: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-entrega' })
  await flush()
  const text = await drawn()
  expect(text).toContain('CA13 · ok · cmd13 · 2026-10-03T18:00:13.000Z')
  expect(text).toContain('CA02')
  expect(text).not.toContain('CA01')
  await ui.unmount()
})

test('achado 8: sem missão, as visões mostram o texto EMPTY com o que fazer', async ($, on) => {
  const data = dados({ missaoId: null, goal: '', projetos: null })
  world(on, {}, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  for (const key of ['view-agentes', 'view-missoes', 'view-execucao', 'view-governanca', 'view-entrega']) {
    await ui.press({ key })
    await flush()
    const text = await drawn()
    expect(text).toContain('sem dados')
    expect(text).toContain('rode /rthk:run')
    await ui.press({ key: 'back-live' })
    await flush()
  }
  await ui.unmount()
})

const buttonHotkeys = (node: unknown, out: Record<string, string> = {}): Record<string, string> => {
  if (Array.isArray(node)) {
    for (const item of node) buttonHotkeys(item, out)
    return out
  }
  if (!node || typeof node !== 'object') return out
  const el = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown }
  if (el.type === 'Button' && el.props) {
    const key = el.props.key
    const hotkey = el.props.hotkey
    if (typeof key === 'string' && typeof hotkey === 'string') out[key] = hotkey
  }
  if (el.children !== undefined) buttonHotkeys(el.children, out)
  return out
}

test('PR 6: as teclas das visões são p, a, m, e, g, t e a de voltar ao vivo é b', async ($, on) => {
  world(on, { [MISSION]: missionOf('Missão atual') })
  const { ui, drawn } = await open($)
  const live = buttonHotkeys(await ui.drawn())
  expect(live['view-projetos']).toBe('p')
  expect(live['view-agentes']).toBe('a')
  expect(live['view-missoes']).toBe('m')
  expect(live['view-execucao']).toBe('e')
  expect(live['view-governanca']).toBe('g')
  expect(live['view-entrega']).toBe('t')
  expect(live['refresh']).toBe('r')
  await ui.press({ key: 'view-projetos' })
  await flush()
  const inside = buttonHotkeys(await ui.drawn())
  expect(inside['back-live']).toBe('b')
  expect(inside['refresh']).toBe('r')
  expect(await drawn()).toContain('PROJETOS')
  await ui.unmount()
})

test('PR 6: refresh na visão relê o estado e mostra os dados na segunda leitura', async ($, on) => {
  let calls = 0
  const falha: RunResult = {
    exitCode: 1,
    stdout: '',
    stderr: 'falha ao ler o estado',
    isStdoutTruncated: false,
    isStderrTruncated: false,
  }
  const w = world(on, { [MISSION]: missionOf('Missão atual') }, {
    result: () => {
      calls++
      return calls === 1 ? falha : okResult(dados())
    },
  })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const first = await drawn()
  expect(first).toContain('não consegui ler o estado')
  expect(w.runs.length).toBe(1)
  await ui.press({ key: 'refresh' })
  await flush()
  const second = await drawn()
  expect(second).toContain('Projeto de teste')
  expect(second).not.toContain('não consegui ler o estado')
  expect(w.runs.length).toBe(2)
  await ui.unmount()
})

test('PR 6: saúde vermelha com motivo mostra "saúde vermelha" e o motivo', async ($, on) => {
  const data = dados({ saude: { nivel: 'vermelha', motivos: ['missão bloqueada'] } })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('saúde vermelha')
  expect(text).toContain('missão bloqueada')
  await ui.unmount()
})

test('PR 6: Projetos mostra objetivos provados 1 de 2 como 1/2', async ($, on) => {
  const data = dados({
    projetos: {
      id: 'projeto-1',
      nome: 'Projeto de teste',
      provados: 1,
      total: 2,
      objetivos: [{ id: 'o1', texto: 'Objetivo de teste', estado: 'done', total: 1 }],
      riscos: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-projetos' })
  await flush()
  const text = await drawn()
  expect(text).toContain('1/2')
  await ui.unmount()
})

test('PR 6: Execução, Projetos e Agentes desenham itens no formato real do coletor', async ($, on) => {
  const data = dados({
    projetos: {
      id: 'projeto-1',
      nome: 'Projeto de teste',
      provados: 1,
      total: 2,
      objetivos: [{ id: 'o1', texto: 'Entregar login', estado: 'done', total: 1 }],
      riscos: [{ id: 'r1', nivel: 'alto', texto: 'Risco de sessão' }],
    },
    agentes: {
      owner: 'backend',
      objetivo: 'Missão atual',
      historico: [
        { id: 'a1', agente: 'developer', status: 'running', ms: 0, tarefa: 'Ajustar login', bloqueios: [] },
      ],
    },
    execucao: {
      branch: 'feature/login',
      worktrees: [
        {
          id: '1',
          branch: 'rthk/tarefa-1',
          base: 'main',
          arquivos: ['src/login.ts'],
          patch: '.rethinking/plan/tarefa-1.patch',
        },
      ],
      pico: 1,
      ms: 5000,
      tokens: {},
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)

  await ui.press({ key: 'view-execucao' })
  await flush()
  const execucao = await drawn()
  expect(execucao).toContain('rthk/tarefa-1')
  expect(execucao).toContain('src/login.ts')
  expect(execucao).toContain('na fila')
  expect(execucao).toContain('1 rthk/tarefa-1 1 arquivo(s)')

  await ui.press({ key: 'view-projetos' })
  await flush()
  const projetos = await drawn()
  expect(projetos).toContain('alto')
  expect(projetos).toContain('r1')
  expect(projetos).toContain('Risco de sessão')

  await ui.press({ key: 'view-agentes' })
  await flush()
  const agentes = await drawn()
  expect(agentes).toContain('backend')
  expect(agentes).toContain('Ajustar login')
  expect(agentes).toContain('developer')
  expect(agentes).toContain('running')
  await ui.unmount()
})

test('PR 6: EVIDÊNCIAS só desenha itens com criterio e a linha spec-fechada não ocupa vaga', async ($, on) => {
  const n = (prefix: string, i: number) => `${prefix}${String(i).padStart(2, '0')}`
  const data = dados({
    entrega: {
      evidencias: [
        ...Array.from({ length: 12 }, (_, i) => ({
          criterio: n('CA', i + 1),
          resultado: 'ok',
          comando: n('cmd', i + 1),
          quando: `2026-10-03T18:00:${String(i + 1).padStart(2, '0')}.000Z`,
        })),
        { tipo: 'spec-fechada', nome: 'spec-202612282200.md', hash: 'abc', quando: '2026-10-03T18:00:13.000Z' },
      ],
      artefatos: [],
      relatorios: [],
      commits: [],
      naoVerificado: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-entrega' })
  await flush()
  const text = await drawn()
  expect(text).toContain('CA01')
  expect(text).toContain('CA12')
  expect(text).not.toContain('— · —')
  expect(text).not.toContain('spec-202612282200.md')
  await ui.unmount()
})

test('PR 6: ATIVOS mostra agente running da lista e esconde completed', async ($, on) => {
  const data = dados({
    agentes: {
      owner: 'lead',
      objetivo: 'Missão atual',
      historico: [],
    },
  })
  world(
    on,
    { [MISSION]: missionOf('Missão atual') },
    {
      result: () => okResult(data),
      agents: [
        { id: 'v1', description: 'Trabalho vivo', type: 'Explore', status: 'running', name: 'worker-vivo' },
        { id: 'f1', description: 'Trabalho fim', type: 'Explore', status: 'completed', name: 'worker-fim' },
      ],
    },
  )
  const { ui, drawn } = await open($)
  await ui.press({ key: 'refresh' })
  await flush()
  await ui.press({ key: 'view-agentes' })
  await flush()
  const text = await drawn()
  expect(text).toContain('worker-vivo')
  expect(text).not.toContain('worker-fim')
  expect(text).not.toContain('nenhum agente ativo agora')
  await ui.unmount()
})

test('PR 6: EVIDÊNCIAS com só a linha spec-fechada ficam vazias com a mensagem', async ($, on) => {
  const data = dados({
    entrega: {
      evidencias: [{ tipo: 'spec-fechada', nome: 'spec-202612282200.md', hash: 'abc', quando: '2026-10-03T18:00:13.000Z' }],
      artefatos: [],
      relatorios: [],
      commits: [],
      naoVerificado: [],
    },
  })
  world(on, { [MISSION]: missionOf('Missão atual') }, { result: () => okResult(data) })
  const { ui, drawn } = await open($)
  await ui.press({ key: 'view-entrega' })
  await flush()
  const text = await drawn()
  expect(text).toContain('sem dados: sem evidências registradas')
  expect(text).not.toContain('— · —')
  await ui.unmount()
})
