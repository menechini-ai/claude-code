export type Notebook = { title: string; id: string; mapped: number | null }

// Último resultado de `nb.py list`: os cadernos, ou o erro de uma linha.
export type Snapshot = { rows: Notebook[]; error: string | null; at: number }

declare module 'claude-code' {
  interface PluginState {
    ndbrain: { list: Shaped<Snapshot | null> }
  }
}
