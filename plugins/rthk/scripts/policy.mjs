// Owners do `registry.json` e a política opcional de `.claude/rthk.json`. Só lê.
// Apertar o padrão é livre; afrouxar só vale com aprovação do mesmo valor.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const REGISTRY = new URL('../registry.json', import.meta.url)
const AUTONOMY = { padrao: 1, min: 0, max: 2 }
const DISPATCHES = { padrao: 12, min: 1, max: Number.MAX_SAFE_INTEGER }
// 2 tentativas é piso: o padrão já é o máximo.
const ATTEMPTS = { padrao: 2, min: 1, max: 2 }

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** O objeto em `value`; ausente vira vazio. Avisa o que não é objeto e as chaves fora de `chaves`. */
function secao(value, nome, chaves, avisos) {
  if (value === undefined) return {}
  if (!isObject(value)) {
    avisos.push(`${nome}: esperado um objeto`)
    return {}
  }
  for (const chave of Object.keys(value)) {
    if (!chaves.includes(chave)) avisos.push(`${nome}: chave não usada "${chave}"`)
  }
  return value
}

function lista(value, nome, avisos) {
  if (value === undefined) return []
  if (Array.isArray(value)) return value
  avisos.push(`${nome}: esperada uma lista`)
  return []
}

/** O conteúdo de `.claude/rthk.json`; sem arquivo ou ilegível, vazio. */
function ler(arquivo, avisos) {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') avisos.push(`${arquivo} ilegível: ${err.message}`)
    return undefined
  }
}

const globValido = (glob) => typeof glob === 'string' && glob !== '' && !glob.startsWith('/') && !glob.split('/').includes('..')

/** `dir` é a pasta `.rethinking`; a política fica ao lado dela, em `.claude/rthk.json`. */
export function loadPolicy(dir) {
  const registry = JSON.parse(readFileSync(REGISTRY, 'utf8'))
  const avisos = []
  const arquivo = join(dirname(dir), '.claude', 'rthk.json')
  const config = secao(ler(arquivo, avisos), 'rthk.json', ['autonomy', 'budget', 'retries', 'owners', 'approvals'], avisos)
  const budget = secao(config.budget, 'budget', ['dispatchesPerDelegation'], avisos)
  const locais = secao(config.owners, 'owners', Object.keys(registry.owners), avisos)
  const approvals = lista(config.approvals, 'approvals', avisos)

  // Vale a última decisão registrada para o mesmo id e valor.
  const aprovado = (id, value) =>
    approvals.findLast((a) => a?.id === id && isDeepStrictEqual(a.value, value))?.decision === 'approved'

  const limite = (id, value, { padrao, min, max }) => {
    if (value === undefined) return { valor: padrao, declarado: false }
    if (!Number.isInteger(value) || value < min || value > max) {
      avisos.push(`${id}: valor inválido ${JSON.stringify(value)}`)
      return { valor: padrao, declarado: false }
    }
    if (value <= padrao || aprovado(id, value)) return { valor: value, declarado: true }
    avisos.push(`${id}: ${value} afrouxa o padrão ${padrao} e está sem aprovação`)
    return { valor: padrao, declarado: false }
  }

  /** Os globs que `add` acrescenta ao escopo: só os válidos, e só com a lista aprovada. */
  const acrescimos = (id, add) => {
    if (add.length === 0) return []
    const validos = add.filter(globValido)
    if (validos.length < add.length) avisos.push(`${id}: glob de add precisa ser relativo e sem ".."`)
    if (validos.length === 0) return []
    if (aprovado(id, add)) return validos
    avisos.push(`${id}: add está sem aprovação`)
    return []
  }

  const owners = Object.fromEntries(
    Object.entries(registry.owners).map(([nome, owner]) => {
      const id = `owners.${nome}`
      const local = secao(locais[nome], id, ['add', 'remove'], avisos)
      const add = acrescimos(id, lista(local.add, `${id}.add`, avisos))
      const remove = lista(local.remove, `${id}.remove`, avisos)
      const base = owner.lenses.flatMap((lente) => registry.lenses[lente].paths)
      const amplo = [...new Set([...base, ...add])]
      for (const glob of remove) {
        if (!amplo.includes(glob)) avisos.push(`${id}.remove: ${JSON.stringify(glob)} não está no escopo`)
      }
      return [nome, { ...owner, scope: amplo.filter((glob) => !remove.includes(glob)) }]
    }),
  )

  const dispatches = limite('dispatchesPerDelegation', budget.dispatchesPerDelegation, DISPATCHES)
  return {
    autonomy: limite('autonomy', config.autonomy, AUTONOMY).valor,
    dispatches: dispatches.valor,
    dispatchesDeclarado: dispatches.declarado,
    attempts: limite('retries', config.retries, ATTEMPTS).valor,
    owners,
    avisos,
  }
}
