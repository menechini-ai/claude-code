import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'ndbrain',
  component: 'Pane',
  requestId: 'ndbrain',
  props: { title: 'NotebookLM', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('o mod registra o comando /ndbrain ao iniciar a sessão', async ($, on) => {
  const registered: string[] = []
  on('command.register', (_, e) => {
    registered.push((e as { name: string }).name)
    return { value: { command: (e as { name: string }).name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(registered).toEqual(['ndbrain'])
})

test('o painel sem dados pede para rodar /ndbrain', async ($, on) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /refresh/ })).toBeTruthy()
  await ui.unmount()
})

test('o painel sem dados mostra o botão refresh', async ($, on) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', label: 'refresh' })).toBeTruthy()
  await ui.unmount()
})
