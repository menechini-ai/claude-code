import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot, StatusSnapshot, SyncState } from '../types'
import { badge, errorText, parseNotebooks, parseStatus, pendingCount, planText, statusText, syncDone, syncError } from './format'

const PANE = 'ndbrain'
const TITLE = 'NotebookLM'
// Mude a tag quando os campos do Snapshot mudarem: ela recusa o que uma versão
// anterior guardou.
const listAtom = atom({ plugin: 'ndbrain', key: 'list' } as const, null as Snapshot | null, { shape: 'list-1' })
const statusAtom = atom({ plugin: 'ndbrain', key: 'status' } as const, null as StatusSnapshot | null, { shape: 'status-1' })
const IDLE: SyncState = { phase: 'idle', text: '', at: 0 }
const syncAtom = atom({ plugin: 'ndbrain', key: 'sync' } as const, IDLE, { shape: 'sync-1' })

type Run = { exitCode: number; stdout: string; stderr: string }

// Roda `nb.py <args>` com o python3 do sistema. Sem a pasta do plugin, devolve erro em vez de rodar.
async function nb($: EngineInterface, args: string[], timeoutMs: number): Promise<Run> {
  const env = await $.process.hookEnv()
  const root = env.CLAUDE_PLUGIN_ROOT
  if (!root) return { exitCode: 1, stdout: '', stderr: 'não achei a pasta do plugin ndbrain (CLAUDE_PLUGIN_ROOT)' }
  const run = await $.process.run(['python3', `${root}/skills/notebooklm/scripts/nb.py`, ...args], {
    env: { ...env, PYTHONDONTWRITEBYTECODE: '1' },
    timeoutMs,
  })
  return { exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr }
}

// Só leitura: roda `nb.py list` e `nb.py status` e guarda os resultados. Não envia, cria nem apaga nada.
async function refresh($: EngineInterface): Promise<Snapshot> {
  const at = await $.clock.now()
  const [list, status] = await Promise.all([nb($, ['list'], 60_000), nb($, ['status'], 120_000)])
  const snap: Snapshot =
    list.exitCode === 0
      ? { rows: parseNotebooks(list.stdout), error: null, at }
      : { rows: [], error: errorText(list.stderr, list.stdout), at }
  const stat: StatusSnapshot =
    status.exitCode === 0
      ? { rows: parseStatus(status.stdout), error: null, at }
      : { rows: [], error: errorText(status.stderr, status.stdout), at }
  await update($, listAtom, () => snap)
  await update($, statusAtom, () => stat)
  return snap
}

// Passo 1 do sync: só o plano (--dry-run). Nada vai para a nuvem até o usuário confirmar.
async function planSync($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  await update($, syncAtom, () => ({ phase: 'planning', text: 'Montando o plano...', at }))
  const run = await nb($, ['sync', '--por-assunto', '--create', '--dry-run'], 180_000)
  const done = await $.clock.now()
  await update($, syncAtom, (): SyncState =>
    run.exitCode === 0
      ? { phase: 'planned', text: planText(run.stdout), at: done }
      : { phase: 'error', text: syncError(run.stderr, run.stdout), at: done },
  )
}

// Passo 2: aplica o que o plano mostrou. Nunca usa --prune: nada é removido do caderno.
async function applySync($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  await update($, syncAtom, () => ({ phase: 'running', text: 'Enviando notas para o NotebookLM...', at }))
  const run = await nb($, ['sync', '--por-assunto', '--create'], 600_000)
  const done = await $.clock.now()
  await update($, syncAtom, (): SyncState =>
    run.exitCode === 0
      ? { phase: 'done', text: syncDone(run.stdout), at: done }
      : { phase: 'error', text: syncError(run.stderr, run.stdout), at: done },
  )
  await refresh($).catch(() => undefined)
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
    const { Box, Text, Button } = $.ui.resolve(e)
    const snap = await read($, listAtom)
    const stat = await read($, statusAtom)
    const sync = await read($, syncAtom)
    const busy = sync.phase === 'planning' || sync.phase === 'running'
    const pending = stat ? pendingCount(stat.rows) : 0
    const controls = (
      <Box key="controls" gap={2} flexWrap="wrap">
        <Button key="refresh" label="refresh" hotkey="r" onPress={() => void refresh($).catch(() => undefined)} />
        {!busy && sync.phase !== 'planned' ? (
          <Button key="sync" label="sync" hotkey="s" onPress={() => void planSync($).catch(() => undefined)} />
        ) : null}
        {sync.phase === 'planned' ? (
          <Button key="confirm" label="confirmar envio" hotkey="y" onPress={() => void applySync($).catch(() => undefined)} />
        ) : null}
        {sync.phase === 'planned' ? (
          <Button key="cancel" label="cancelar" hotkey="c" onPress={() => void update($, syncAtom, () => IDLE)} />
        ) : null}
      </Box>
    )
    const alone = (node: JSX.Element) => (
      <Box flexDirection="column">
        {node}
        {controls}
      </Box>
    )
    if (!snap) return alone(<Text dimColor>Carregando cadernos... clique em refresh ou rode /ndbrain.</Text>)
    if (snap.error) return alone(<Text color="red">{snap.error}</Text>)
    if (snap.rows.length === 0) return alone(<Text dimColor>Nenhum caderno na conta.</Text>)
    return (
      <Box flexDirection="column">
        <Text bold>Cadernos: {snap.rows.length}</Text>
        {snap.rows.map(r => {
          const row = stat?.rows.find(s => s.id === r.id)
          return (
            <Box flexDirection="column">
              <Text>{r.title}</Text>
              <Text dimColor>
                {'  '}
                {r.mapped === null ? 'sem mapeamento local' : `${r.mapped} notas mapeadas`}
                {row ? ` | ${badge(row)}` : ''}
              </Text>
            </Box>
          )
        })}
        {stat?.rows.filter(s => s.isNew).map(s => (
          <Text dimColor>+ {s.title}: {badge(s)}</Text>
        ))}
        {stat?.error ? <Text color="red">{stat.error}</Text> : null}
        <Text bold>{pending ? `${pending} nota(s) para sincronizar` : 'Vault e cadernos em dia'}</Text>
        {sync.text ? <Text color={sync.phase === 'error' ? 'red' : undefined}>{sync.text}</Text> : null}
        {controls}
      </Box>
    )
  })
}
