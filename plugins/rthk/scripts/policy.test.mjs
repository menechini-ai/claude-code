import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { loadPolicy } from './policy.mjs'

const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

/** Devolve a pasta `.rethinking` de um projeto temporário; `config` vira `.claude/rthk.json` (texto vai cru). */
const projeto = (config) => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-policy-'))
  dirs.push(d)
  mkdirSync(join(d, '.rethinking'))
  if (config !== undefined) {
    mkdirSync(join(d, '.claude'))
    writeFileSync(join(d, '.claude', 'rthk.json'), typeof config === 'string' ? config : JSON.stringify(config))
  }
  return join(d, '.rethinking')
}

const politica = async (config) => loadPolicy(projeto(config))

const registry = JSON.parse(readFileSync(new URL('../registry.json', import.meta.url), 'utf8'))
const escopo = (...lentes) => [...new Set(lentes.flatMap((l) => registry.lenses[l].paths))].sort()
const sorted = (lista) => [...lista].sort()

const construtor = (...lenses) => ({
  agents: ['architect', 'developer'],
  lenses,
  skills: [],
  writes: true,
  verification: ['test', 'review'],
})

const OWNERS = {
  backend: construtor('backend', 'data'),
  frontend: construtor('frontend', 'ux'),
  quality: {
    agents: ['tester', 'qa', 'reviewer'],
    lenses: [],
    skills: ['verification-planning'],
    writes: false,
    verification: ['test', 'review'],
  },
  security: { agents: ['security'], lenses: [], skills: ['security-review'], writes: false, verification: ['review'] },
  research: { agents: ['search'], lenses: ['product'], skills: [], writes: false, verification: ['review'] },
  infrastructure: construtor('infra', 'sre', 'cloud'),
}

describe('T1: owners (CA1, CA2)', () => {
  test('os seis owners trazem o contrato da tabela do design', async () => {
    const { owners } = await politica()

    assert.deepEqual(sorted(Object.keys(owners)), sorted(Object.keys(OWNERS)))
    for (const [nome, esperado] of Object.entries(OWNERS)) {
      const { scope, ...contrato } = owners[nome]
      assert.deepEqual(contrato, esperado, nome)
      assert.deepEqual(sorted(scope), escopo(...esperado.lenses), `escopo de ${nome}`)
    }
  })

  test('nenhum agente de owner tem a ferramenta Agent', () => {
    const agentes = Object.values(registry.owners ?? {}).flatMap((o) => o.agents)
    assert.ok(agentes.length > 0, 'registry.json sem owners')

    for (const nome of new Set(agentes)) {
      const texto = readFileSync(new URL(`../agents/${nome}.md`, import.meta.url), 'utf8')
      const tools = texto.match(/^---\n[\s\S]*?^tools:(.*)$/m)
      assert.ok(tools, `${nome} sem tools no frontmatter`)
      assert.ok(!tools[1].split(',').map((t) => t.trim()).includes('Agent'), `${nome} tem Agent`)
    }
  })
})

const PADRAO = { autonomy: 1, dispatches: 12, attempts: 2 }
const limites = ({ autonomy, dispatches, attempts }) => ({ autonomy, dispatches, attempts })
const aprovado = (id, value, decision = 'approved') => ({ id, value, decision, at: '2026-12-28' })

describe('T2: política (CA3, CA4)', () => {
  test('sem arquivo valem os padrões, sem avisos', async () => {
    const p = await politica()

    assert.deepEqual(limites(p), PADRAO)
    assert.deepEqual(p.avisos, [])
  })

  const apertos = [
    ['autonomy 0', { autonomy: 0 }, { autonomy: 0 }],
    ['teto 5', { budget: { dispatchesPerDelegation: 5 } }, { dispatches: 5 }],
    ['retries 1', { retries: 1 }, { attempts: 1 }],
  ]
  for (const [nome, config, muda] of apertos) {
    test(`${nome} vale sem aprovação`, async () => {
      const p = await politica(config)

      assert.deepEqual(limites(p), { ...PADRAO, ...muda })
      assert.deepEqual(p.avisos, [])
    })
  }

  test('remove de owner vale sem aprovação', async () => {
    const p = await politica({ owners: { backend: { remove: ['**/services/**'] } } })

    assert.deepEqual(sorted(p.owners.backend.scope), escopo('backend', 'data').filter((g) => g !== '**/services/**'))
    assert.deepEqual(p.avisos, [])
  })

  test('dispatchesDeclarado é true só quando o teto declarado vale', async () => {
    assert.equal((await politica()).dispatchesDeclarado, false)
    assert.equal((await politica({ budget: { dispatchesPerDelegation: 5 } })).dispatchesDeclarado, true)
    assert.equal((await politica({ budget: { dispatchesPerDelegation: '5' } })).dispatchesDeclarado, false)
    assert.equal((await politica({ budget: { dispatchesPerDelegation: 20 } })).dispatchesDeclarado, false)
    const aprovado20 = await politica({ budget: { dispatchesPerDelegation: 20 }, approvals: [aprovado('dispatchesPerDelegation', 20)] })
    assert.equal(aprovado20.dispatchesDeclarado, true)
  })

  const afrouxamentos = [
    {
      nome: 'autonomy 2',
      config: { autonomy: 2 },
      id: 'autonomy',
      value: 2,
      outro: 1,
      ler: (p) => p.autonomy,
      padrao: 1,
      liberado: 2,
    },
    {
      nome: 'teto 20',
      config: { budget: { dispatchesPerDelegation: 20 } },
      id: 'dispatchesPerDelegation',
      value: 20,
      outro: 15,
      ler: (p) => p.dispatches,
      padrao: 12,
      liberado: 20,
    },
    {
      nome: 'add de owner',
      config: { owners: { backend: { add: ['src/**'] } } },
      id: 'owners.backend',
      value: ['src/**'],
      outro: ['lib/**'],
      ler: (p) => sorted(p.owners.backend.scope),
      padrao: escopo('backend', 'data'),
      liberado: sorted([...escopo('backend', 'data'), 'src/**']),
    },
  ]
  for (const { nome, config, id, value, outro, ler, padrao, liberado } of afrouxamentos) {
    test(`${nome} vale com aprovação do mesmo valor`, async () => {
      const p = await politica({ ...config, approvals: [aprovado(id, value)] })

      assert.deepEqual(ler(p), liberado)
      assert.deepEqual(p.avisos, [])
    })

    const recusas = [
      ['sem aprovação', []],
      ['com aprovação de outro valor', [aprovado(id, outro)]],
      ['com decisão que não é approved', [aprovado(id, value, 'rejected')]],
    ]
    for (const [caso, approvals] of recusas) {
      test(`${nome} ${caso} fica no padrão e avisa`, async () => {
        const p = await politica({ ...config, approvals })

        assert.deepEqual(ler(p), padrao)
        assert.ok(p.avisos.length > 0)
      })
    }
  }

  const invalidos = [
    ['JSON quebrado', '{'],
    ['autonomy 7', { autonomy: 7 }],
    ['autonomy 7 mesmo aprovado', { autonomy: 7, approvals: [aprovado('autonomy', 7)] }],
    ['retries 9', { retries: 9 }],
    ['chave desconhecida', { maxConcurrent: 4 }],
  ]
  for (const [nome, config] of invalidos) {
    test(`${nome} resulta nos padrões, com aviso`, async () => {
      const p = await politica(config)

      assert.deepEqual(limites(p), PADRAO)
      assert.ok(p.avisos.length > 0)
    })
  }

  for (const glob of ['../fora/**', '/etc/**']) {
    test(`add com glob ${glob} é ignorado mesmo aprovado, com aviso`, async () => {
      const p = await politica({
        owners: { backend: { add: [glob] } },
        approvals: [aprovado('owners.backend', [glob])],
      })

      assert.deepEqual(sorted(p.owners.backend.scope), escopo('backend', 'data'))
      assert.ok(p.avisos.length > 0)
    })
  }
})

describe('T2: avisos e tipos errados', () => {
  test('remove fora do escopo avisa cada item e não muda o escopo', async () => {
    const p = await politica({ owners: { backend: { remove: ['**/nada/**', 'outro/**', '**/services/**'] } } })

    assert.deepEqual(sorted(p.owners.backend.scope), escopo('backend', 'data').filter((g) => g !== '**/services/**'))
    assert.equal(p.avisos.length, 2)
    assert.match(p.avisos.join('\n'), /owners\.backend\.remove: "\*\*\/nada\/\*\*"[\s\S]*"outro\/\*\*"/)
  })

  test('approved seguido de rejected volta autonomy 2 para 1, com aviso', async () => {
    const p = await politica({ autonomy: 2, approvals: [aprovado('autonomy', 2), aprovado('autonomy', 2, 'rejected')] })

    assert.equal(p.autonomy, 1)
    assert.ok(p.avisos.length > 0)
  })

  const errados = [
    ['raiz lista', []],
    ['raiz null', 'null'],
    ['autonomy texto', { autonomy: '0' }],
    ['budget lista', { budget: [5] }],
    ['teto texto', { budget: { dispatchesPerDelegation: '5' } }],
    ['retries texto', { retries: '1' }],
    ['owners texto', { owners: 'backend' }],
    ['owner lista', { owners: { backend: [] } }],
    ['remove texto', { owners: { backend: { remove: '**/services/**' } } }],
    ['add texto', { owners: { backend: { add: 'src/**' } } }],
    ['approvals objeto', { approvals: {} }],
  ]
  for (const [nome, config] of errados) {
    test(`${nome} usa o padrão, com aviso`, async () => {
      const p = await politica(config)

      assert.deepEqual(limites(p), PADRAO)
      assert.deepEqual(sorted(p.owners.backend.scope), escopo('backend', 'data'))
      assert.ok(p.avisos.length > 0)
    })
  }
})
