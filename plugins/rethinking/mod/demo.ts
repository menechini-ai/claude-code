/** Sample data so the pane can be checked without spending agents. Pure: no engine, no state. */

import type { Agent, Mission } from '../types'
import { blank } from './model'

export const demoData = (now: number): { agents: Agent[]; mission: Mission } => {
  const mk = (id: string, label: string, type: string, status: string, tools: number, ago: number, extra: Partial<Agent> = {}): Agent => ({
    ...blank(id, now - ago, { label, type, status, tools, outTokens: status === 'completed' ? 800 : 0, model: 'claude-sonnet-5-5' }),
    ...(status === 'completed' ? { endedAt: now - ago + 40000 } : { busy: true }),
    ...extra,
  })
  const agents: Agent[] = [
    mk('d1', 'Plano de divisão dos módulos', 'rethinking:rethinking-architect', 'completed', 9, 120000, { log: ['lendo model.ts', 'buscando "tree"', 'lendo register.tsx'], result: 'Plano: 3 passos.\n1. model.ts\n2. register.tsx\n3. testes' }),
    mk('d2', 'Implementar a tela de detalhes', 'rethinking:rethinking-developer', 'running', 14, 70000, { doing: 'editando register.tsx', files: ['hooks/register.tsx', 'hooks/model.ts'], log: ['lendo register.tsx', 'editando register.tsx'] }),
    mk('d3', 'Rodar os testes', 'rethinking:rethinking-tester', 'running', 3, 20000, { doing: 'rodando claude plugin test' }),
  ]
  const mission: Mission = {
    goal: 'Tela de detalhes por etapa',
    status: 'running',
    tasks: [
      { id: '1', title: 'Planejar', agent: 'architect', state: 'done' },
      { id: '2', title: 'Implementar', agent: 'developer', state: 'running' },
      { id: '3', title: 'Testar', agent: 'tester', depends: ['2'], state: 'pending' },
      { id: '4', title: 'Revisar', agent: 'reviewer', depends: ['2', '3'], state: 'pending' },
    ],
    approvals: [{ id: 'a1', action: 'Fazer push da branch', reason: 'publica código', impact: 'fica visível no GitHub', recommendation: 'aprovar depois do teste' }],
  }
  return { agents, mission }
}
