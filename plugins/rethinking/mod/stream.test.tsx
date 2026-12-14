import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-10-03T18:00:00Z')
const RUN = { command: 'rethinking', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }
const PROPS = { title: 'Rethinking', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }

const baseline = (on: (name: string, handler: unknown) => void) => {
  on('clock.every', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
}

// Guard: a failure in the panel's own bookkeeping after the tool ran must not run the tool again.
test('a panel failure after a tool call does not run the tool twice', async ($, on) => {
  let ran = 0
  let broken = false
  baseline(on as never)
  on('clock.now', (() => {
    if (broken) throw new Error('clock failed')
    return { value: NOW }
  }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'a1' }) as never)
  on('tool.call', () => {
    ran++
    broken = true
    return { result: 'ok', text: 'done' }
  })

  await $.agent.spawn({ prompt: 'go', description: 'Work', subagentType: 'Explore', tool_use_id: 'tu1' } as never)
  await $.tool.call({ tool: 'Agent', tool_use_id: 'tu1', agentId: undefined } as never)
  expect(ran).toBe(1)
})

// Guard: a poll overlapping a tool call must keep that call's count.
test('a poll keeps a tool call recorded while it was running', async ($, on) => {
  baseline(on as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [{ id: 'a1', description: 'Work', type: 'Explore', status: 'running', name: 'worker' }] }) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok' }) as never)

  await $.command.run(RUN as never)
  await Promise.all([$.command.run(RUN as never), $.tool.call({ tool: 'Read', agentId: 'a1', file_path: '/x' } as never)])
  const ui = await $.ui.mount({ plugin: 'rethinking', surface: 'terminal', component: 'Pane', requestId: 'rethinking', props: PROPS, viewport: { columns: 72, rows: 60 } } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('1 chamadas')
  await ui.unmount()
})
