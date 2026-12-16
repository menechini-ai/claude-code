export type Notebook = { title: string; id: string; mapped: number | null }

// Último resultado de `nb.py list`: os cadernos, ou o erro de uma linha.
export type Snapshot = { rows: Notebook[]; error: string | null; at: number }

// Um caderno no `nb.py status`: o que o próximo sync enviaria. `isNew` marca assunto sem caderno ainda.
export type StatusRow = {
  title: string
  id: string | null
  novas: number
  alteradas: number
  removidas: number
  tracked: number
  remote: number | null
  isNew: boolean
}

// Último resultado de `nb.py status`.
export type StatusSnapshot = { rows: StatusRow[]; error: string | null; at: number }

// Passo do botão de sync: idle -> planning -> planned (espera o "sim") -> running -> done | error.
export type SyncState = {
  phase: 'idle' | 'planning' | 'planned' | 'running' | 'done' | 'error'
  text: string
  at: number
}

declare module 'claude-code' {
  interface PluginState {
    ndbrain: {
      list: Shaped<Snapshot | null>
      status: Shaped<StatusSnapshot | null>
      sync: Shaped<SyncState>
    }
  }
}
