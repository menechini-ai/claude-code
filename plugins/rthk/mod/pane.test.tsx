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
  on('fs.read', () => ({ value: file }) as never)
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
