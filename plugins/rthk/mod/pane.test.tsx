import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }
const RUN = { command: 'rthk', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }

for (const surface of ['terminal', 'desktop'] as const) {
  test(`rethinking shows the tree, status and comms on ${surface}`, async ($, on) => {
    let n = 0
    on('clock.now', () => ({ value: NOW + n++ * 1000 }) as never)
    on('clock.every', () => ({ value: undefined }) as never)
    on('ui.open', () => ({ value: { isPlaced: true } }) as never)
    on('ui.status', () => ({ value: undefined }) as never)
    on('ui.toast', () => ({ value: undefined }) as never)
    on('agent.list', () => ({
      value: [
        { id: 'a1', description: 'Research competitors', type: 'Explore', status: 'running', name: 'researcher' },
        { id: 'a2', description: 'Write the report', type: 'general-purpose', status: 'completed', name: 'writer' },
        { id: 'a3', description: 'Check sources', type: 'Explore', status: 'running', parentId: 'a1' },
      ],
    }) as never)
    on('agent.spawn', () => ({ model: 'claude-haiku-4-5', agentId: 'a1' }) as never)
    on('session.send', () => ({ isDelivered: true }) as never)
    on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)

    await $.agent.spawn({ prompt: 'go', description: 'Research competitors', subagentType: 'Explore', name: 'researcher' } as never)
    await $.command.run(RUN as never)
    await $.session.send({ to: 'researcher', text: 'focus on pricing pages' } as never)
    const ui = await $.ui.mount({ plugin: 'rthk', surface, component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
    const drawn = JSON.stringify(await ui.drawn())
    if (surface === 'desktop') expect(drawn).toContain('<svg')
    expect(drawn).toContain('researcher')
    expect(drawn).toContain('writer')
    expect(drawn).toContain('Check sources')
    if (surface === 'desktop') expect(drawn).toContain('pricing')
    if (surface === 'terminal') {
      const m = { goal: 'Corrigir login', status: 'running', tasks: [{ id: '1', title: 'Achar o bug', state: 'done' }, { id: '2', title: 'Testar', state: 'running' }], approvals: [{ id: 'a1', action: 'Fazer push', reason: 'publica codigo', impact: 'visivel a todos', recommendation: 'aprovar' }] }
      await $.tool.call({ tool: 'Write', file_path: '/p/.rethinking/mission.json', content: JSON.stringify(m) } as never)
      await ui.unmount()
      const again = await $.ui.mount({ plugin: 'rthk', surface, component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
      const text = JSON.stringify(await again.drawn())
      expect(text).toContain('Corrigir login')
      expect(text).toContain('1/2 tarefas')
      expect(text).toContain('DECISÃO NECESSÁRIA')
      await again.press({ key: 'open-a1' })
      expect(JSON.stringify(await again.drawn())).toContain('O QUE FEZ')
      await again.press({ key: 'back' })
      await again.unmount()
    }
    const last = surface === 'terminal' ? await $.ui.mount({ plugin: 'rthk', surface, component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never) : ui
    await last.press({ key: 'refresh' })
    await last.press({ key: 'clear' })
    await last.unmount()
  })
}

test('rethinking demo fills the pane with sample data', async ($, on) => {
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  await $.command.run({ ...RUN, args: 'demo' } as never)
  const ui = await $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Tela de detalhes por etapa')
  expect(drawn).toContain('DECISÃO NECESSÁRIA')
  await ui.unmount()
})

test('rethinking warns the model once per band and shows the plan limit in the pane', async ($, on) => {
  const sent: string[] = []
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('session.measure', () => ({ changed: ['rateLimits'] }) as never)
  on('session.append', (($: unknown, e: { message: { content: { text: string }[] } }, next: (e: unknown) => unknown) => {
    sent.push(e.message.content[0]!.text)
    return next(e)
  }) as never)

  const resetsAt = new Date(NOW + 4 * 3_600_000).toISOString()
  const measure = (percentUsed: number) =>
    $.session.measure({ context: {}, rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt }], changed: ['rateLimits'] } as never)

  await measure(50)
  expect(sent.length).toBe(0)
  await measure(92)
  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('Aviso automático do plugin rthk')
  await measure(93)
  expect(sent.length).toBe(1)
  await measure(96)
  expect(sent.length).toBe(2)

  const ui = await $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('LIMITE DO PLANO')
  expect(drawn).toContain('5h 96%')
  await ui.unmount()
})

test('rethinking refresh reads mission.json from disk, keeps the last good one when it is malformed', async ($, on) => {
  let file = JSON.stringify({ goal: 'Primeira missão', status: 'running', tasks: [{ id: '1', title: 'Passo um', state: 'running' }], approvals: [] })
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('fs.read', () => ({ value: file }) as never)
  const mount = () => $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const ui = await mount()
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).toContain('Primeira missão')
  file = JSON.stringify({ goal: 'Primeira missão', status: 'running', tasks: [{ id: '1', title: 'Passo um', state: 'done' }, { id: '2', title: 'Passo dois', state: 'running' }], approvals: [] })
  await ui.press({ key: 'refresh' })
  const after = JSON.stringify(await ui.drawn())
  expect(after).toContain('Passo dois')
  expect(after).toContain('1/2 tarefas')
  file = '{'
  await ui.press({ key: 'refresh' })
  expect(JSON.stringify(await ui.drawn())).toContain('Passo dois')
  await ui.unmount()
})

test('rethinking draws an opencode task as an agent row', async ($, on) => {
  const file = JSON.stringify({ id: '7', agent: 'developer', tools: 27, at: NOW - 4000, endedAt: NOW, status: 'done', ok: true, fallback: false, files: ['src/a.ts'], text: 'feito' })
  on('clock.now', () => ({ value: NOW }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  const current = JSON.stringify({ id: stampOf(NOW - 10_000), goal: 'Pesquisa', status: 'running', tasks: {}, decided: [] })
  on('fs.read', ((_$: unknown, e: { path: string }) => ({ value: e.path.endsWith('missions/current.json') ? current : e.path.endsWith('.resultado.json') ? file : '' })) as never)
  on('fs.write', (() => ({ value: undefined })) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)
  on('fs.list', () => ({ value: [{ name: 'tarefa-7.resultado.json' }, { name: 'tarefa-7.md' }] }) as never)
  const ui = await $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const mission = { goal: 'Pesquisa', status: 'running', tasks: [{ id: '7', title: 'Spec pesquisa web', state: 'running' }], approvals: [] }
  await $.tool.call({ tool: 'Write', file_path: '/p/.rethinking/mission.json', content: JSON.stringify(mission) } as never)
  await ui.press({ key: 'refresh' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Spec pesquisa web')
  expect(drawn).toContain('[opencode]')
  expect(drawn).toContain('rthk:developer')
  expect(drawn).toContain('27×')
  await ui.unmount()
})

/** Mission id as `history.ts` writes it: `AAAAMMDDHHmmss` in UTC. */
const stampOf = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14)

const missionOf = (goal: string) => JSON.stringify({ goal, status: 'running', tasks: [{ id: '1', title: 'Passo um', state: 'running' }], approvals: [] })
const currentOf = (goal: string, startMs: number) => JSON.stringify({ id: stampOf(startMs), goal, status: 'running', tasks: { '1': 'running' }, decided: [] })
const opencodeRun = (id: string, at: number, status: 'running' | 'done', tools: number) =>
  JSON.stringify({ id, agent: 'developer', tools, at, status, ...(status === 'done' ? { endedAt: at + 1000, ok: true, fallback: false, files: [`src/${id}-${tools}.ts`], text: 'feito' } : {}) })

/** A project on a fake disk, with a clock the test moves. The pane lists and reads it like the real one. */
const project = (on: Parameters<Parameters<typeof test>[1]>[1], files: Record<string, string>, listed: unknown[] = []) => {
  const disk = new Map(Object.entries(files))
  const writes: string[] = []
  const clock = { now: NOW }
  const key = (path: string) => path.slice(path.indexOf('.rethinking/'))
  on('clock.now', () => ({ value: clock.now }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: listed }) as never)
  on('fs.read', ((_$: unknown, e: { path: string }) => ({ value: disk.get(key(e.path)) ?? '' })) as never)
  on('fs.write', ((_$: unknown, e: { path: string; text: string }) => {
    writes.push(key(e.path))
    disk.set(key(e.path), e.text)
    return { value: undefined }
  }) as never)
  on('fs.list', () => ({ value: [...disk.keys()].filter(k => k.startsWith('.rethinking/plan/')).map(k => ({ name: k.slice('.rethinking/plan/'.length) })) }) as never)
  return { disk, writes, clock }
}

const openPane = async ($: Parameters<Parameters<typeof test>[1]>[0]) => {
  const ui = await $.ui.mount({ plugin: 'rthk', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const refresh = async () => {
    await ui.press({ key: 'refresh' })
    return JSON.stringify(await ui.drawn())
  }
  return { ui, refresh }
}

const PLAN = '.rethinking/plan'

test('rethinking ignores opencode results that started before the current mission', async ($, on) => {
  const w = project(on, {
    '.rethinking/mission.json': missionOf('Missão atual'),
    '.rethinking/missions/current.json': currentOf('Missão atual', NOW - 10_000),
    [`${PLAN}/tarefa-8.resultado.json`]: opencodeRun('8', NOW - 20_000, 'running', 31),
    [`${PLAN}/tarefa-9.resultado.json`]: opencodeRun('9', NOW - 20_000, 'done', 47),
  })
  const { ui, refresh } = await openPane($)
  const drawn = await refresh()
  expect(drawn).toContain('Missão atual')
  expect(drawn).not.toContain('[opencode]')
  expect(drawn).not.toContain('31×')
  expect(drawn).not.toContain('47×')
  expect(w.writes.filter(p => p.startsWith(PLAN))).toEqual([])
  await ui.unmount()
})

for (const [label, current] of [['missing', undefined], ['unreadable', '{']] as const) {
  test(`rethinking shows no opencode result when current.json is ${label}`, async ($, on) => {
    const w = project(on, {
      ...(current === undefined ? {} : { '.rethinking/missions/current.json': current }),
      [`${PLAN}/tarefa-8.resultado.json`]: opencodeRun('8', NOW - 5000, 'running', 31),
      [`${PLAN}/tarefa-9.resultado.json`]: opencodeRun('9', NOW - 5000, 'done', 47),
    })
    const { ui, refresh } = await openPane($)
    const drawn = await refresh()
    expect(drawn).not.toContain('[opencode]')
    expect(w.writes.filter(p => p.startsWith(PLAN))).toEqual([])
    await ui.unmount()
  })
}

test('rethinking shows the running and done opencode results of the current mission', async ($, on) => {
  project(on, {
    '.rethinking/mission.json': missionOf('Missão atual'),
    '.rethinking/missions/current.json': currentOf('Missão atual', NOW - 10_000),
    [`${PLAN}/tarefa-8.resultado.json`]: opencodeRun('8', NOW - 5000, 'running', 31),
    [`${PLAN}/tarefa-9.resultado.json`]: opencodeRun('9', NOW - 5000, 'done', 47),
  })
  const { ui, refresh } = await openPane($)
  const drawn = await refresh()
  expect(drawn).toContain('31×')
  expect(drawn).toContain('47×')
  expect(drawn).toContain('[opencode]')
  await ui.unmount()
})

test('rethinking drops the previous mission opencode rows when another mission starts, keeping engine agents', async ($, on) => {
  const w = project(
    on,
    {
      '.rethinking/mission.json': missionOf('Primeira missão'),
      [`${PLAN}/tarefa-1.resultado.json`]: opencodeRun('1', NOW + 1000, 'done', 47),
    },
    [{ id: 'a1', description: 'Revisar contrato', type: 'Explore', status: 'running', name: 'revisor' }],
  )
  const { ui, refresh } = await openPane($)
  await refresh()
  w.clock.now = NOW + 5000
  const first = await refresh()
  expect(first).toContain('[opencode]')
  expect(first).toContain('47×')
  expect(first).toContain('revisor')

  w.clock.now = NOW + 60_000
  w.disk.set('.rethinking/mission.json', missionOf('Segunda missão'))
  await refresh()
  const second = await refresh()
  expect(second).toContain('Segunda missão')
  expect(second).toContain('revisor')
  expect(second).not.toContain('[opencode]')
  expect(second).not.toContain('47×')

  w.clock.now = NOW + 70_000
  w.disk.set(`${PLAN}/tarefa-1.resultado.json`, opencodeRun('1', NOW + 65_000, 'running', 31))
  const third = await refresh()
  expect(third).toContain('[opencode]')
  expect(third).toContain('31×')
  expect(third).not.toContain('47×')
  await ui.unmount()
})
