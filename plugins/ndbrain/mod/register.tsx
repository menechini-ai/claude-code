import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot } from '../types'
import { errorText, parseNotebooks, statusText } from './format'

const PANE = 'ndbrain'
const TITLE = 'NotebookLM'
// Mude a tag quando os campos do Snapshot mudarem: ela recusa o que uma versão
// anterior guardou.
const listAtom = atom({ plugin: 'ndbrain', key: 'list' } as const, null as Snapshot | null, { shape: 'list-1' })

// Só leitura: roda `nb.py list` e guarda o resultado. Não envia, cria nem apaga nada.
async function refresh($: EngineInterface): Promise<Snapshot> {
  const env = await $.process.hookEnv()
  const root = env.CLAUDE_PLUGIN_ROOT
  const at = await $.clock.now()
  let snap: Snapshot
  if (!root) {
    snap = { rows: [], error: 'não achei a pasta do plugin ndbrain (CLAUDE_PLUGIN_ROOT)', at }
  } else {
    const run = await $.process.run(['python3', `${root}/skills/notebooklm/scripts/nb.py`, 'list'], {
      env: { ...env, PYTHONDONTWRITEBYTECODE: '1' },
      timeoutMs: 60_000,
    })
    snap =
      run.exitCode === 0
        ? { rows: parseNotebooks(run.stdout), error: null, at }
        : { rows: [], error: errorText(run.stderr, run.stdout), at }
  }
  await update($, listAtom, () => snap)
  return snap
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ndbrain',
      description: 'Painel com os cadernos do NotebookLM e quantas notas do vault estão mapeadas em cada um',
    })
    return next(e)
  })

  on('command.run', { command: 'ndbrain' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    const snap = await refresh($).catch(err => ({
      rows: [],
      error: errorText(String(err), ''),
      at: 0,
    }))
    return { text: snap.error ? snap.error : statusText(snap.rows) }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const snap = await read($, listAtom)
    if (!snap) return <Text dimColor>Carregando cadernos... rode /ndbrain para atualizar.</Text>
    if (snap.error) return <Text color="red">{snap.error}</Text>
    if (snap.rows.length === 0) return <Text dimColor>Nenhum caderno na conta.</Text>
    return (
      <Box flexDirection="column">
        <Text bold>Cadernos: {snap.rows.length}</Text>
        {snap.rows.map(r => (
          <Box flexDirection="column">
            <Text>{r.title}</Text>
            <Text dimColor>  {r.mapped === null ? 'sem mapeamento local' : `${r.mapped} notas mapeadas`}</Text>
          </Box>
        ))}
        <Text dimColor>/ndbrain atualiza a lista.</Text>
      </Box>
    )
  })
}
