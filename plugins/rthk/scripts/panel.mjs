#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { validApprovals } from './approval.mjs'
import { parseSpec } from './checklist.mjs'
import { parseProofs, proofRows } from './proof.mjs'
import { loadProject } from './project.mjs'
import { load } from './report.mjs'
import { rethinkingDir } from './root.mjs'

const lerJson = (file, avisos, { opcional = false } = {}) => {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT' && opcional) return null
    avisos.push(`${file}: ${err.message}`)
    return null
  }
  try {
    return JSON.parse(text)
  } catch (err) {
    avisos.push(`${file}: ${err.message}`)
    return null
  }
}

const lerJsonl = (file, avisos) => {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') avisos.push(`${file}: ${err.message}`)
    return []
  }
  const out = []
  for (const [i, linha] of text.split('\n').entries()) {
    if (!linha.trim()) continue
    try {
      const valor = JSON.parse(linha)
      if (valor && typeof valor === 'object') out.push(valor)
    } catch {
      avisos.push(`${file}: linha ${i + 1} ilegível`)
    }
  }
  return out
}

const MISSAO = /^\d{14}$/

const ehObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor)

const listaDeObjetos = (valor, origem, campo, avisos) => {
  if (!Array.isArray(valor)) return []
  const validos = valor.filter(ehObjeto)
  if (validos.length !== valor.length) {
    avisos.push(`${origem}: ${campo} tem itens que não são objetos e foram ignorados`)
  }
  return validos
}

const lerListaMissoes = (dir, idAtual, current, avisos) => {
  let nomes
  try {
    nomes = readdirSync(join(dir, 'missions'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^\d{14}$/.test(e.name))
      .map((e) => e.name)
      .sort()
  } catch (err) {
    if (err.code !== 'ENOENT') avisos.push(`${join(dir, 'missions')}: ${err.message}`)
    return []
  }
  return nomes.map((id) => {
    let m = null
    const file = join(dir, 'missions', id, 'mission.json')
    if (existsSync(file)) m = lerJson(file, avisos)
    if (!m && id === idAtual) m = current
    return {
      id,
      goal: typeof m?.goal === 'string' ? m.goal : '',
      state: typeof m?.status === 'string' ? m.status : 'desconhecido',
    }
  })
}

const ondasDe = (tarefas) => {
  const ids = new Set(tarefas.map((t) => t.id))
  const deps = new Map(tarefas.map((t) => [t.id, new Set(t.depends.filter((d) => ids.has(d)))]))
  const concluidas = new Set()
  const ondas = []
  for (;;) {
    const onda = tarefas.filter((t) => !concluidas.has(t.id) && [...deps.get(t.id)].every((d) => concluidas.has(d)))
    if (!onda.length) break
    for (const t of onda) concluidas.add(t.id)
    ondas.push(onda.map(({ id, title, state, agent }) => ({ id, title, state, agent })))
  }
  const ciclo = tarefas.filter((t) => !concluidas.has(t.id)).map((t) => t.id)
  return { ondas, ciclo }
}

const specAntiga = (dir, missaoId, evidencias, avisos) => {
  const plan = join(dir, 'plan')
  let nomes = []
  try {
    nomes = readdirSync(plan)
      .filter((n) => /^spec-\d{12,14}\.md$/.test(n))
      .sort()
  } catch (err) {
    if (err.code !== 'ENOENT') avisos.push(`${plan}: ${err.message}`)
  }
  const ler = (nome) => ({ nome, text: readFileSync(join(plan, nome), 'utf8') })
  const fechada = [...evidencias].reverse().find((e) => e.tipo === 'spec-fechada' && nomes.includes(e.nome))
  if (fechada) return ler(fechada.nome)
  const porId = [`spec-${missaoId}.md`, `spec-${missaoId.slice(0, 12)}.md`].find((n) => nomes.includes(n))
  if (porId) return ler(porId)
  const textos = nomes.map(ler)
  const proprios = textos.filter((s) => s.nome.slice(5, -3).padEnd(14, '0') <= missaoId)
  const candidatos = proprios.length ? proprios : textos
  const chaves = new Set(evidencias.map((e) => e.chave).filter((c) => typeof c === 'string'))
  const ids = new Set(evidencias.map((e) => e.criterio).filter((c) => typeof c === 'string'))
  let melhor = null
  let pontos = 0
  for (const spec of candidatos) {
    const total =
      parseProofs(spec.text).filter((p) => chaves.has(p.chave)).length * 100 +
      parseSpec(spec.text).cas.filter((ca) => ids.has(ca.id)).length
    if (total >= pontos && total > 0) {
      melhor = spec
      pontos = total
    }
  }
  return melhor ?? candidatos.at(-1) ?? null
}

const criteriosDaMissaoAntiga = (dir, missaoId, evidencias, avisos) => {
  const spec = specAntiga(dir, missaoId, evidencias, avisos)
  const ultimas = new Map()
  for (const e of evidencias) {
    if (typeof e.criterio === 'string') ultimas.set(e.criterio, e)
  }
  const estado = (e) => (e.resultado === 'ok' ? 'provado' : 'falhou')
  if (!spec) {
    return [...ultimas].map(([id, e]) => ({ id, texto: '', estado: estado(e) }))
  }
  return parseSpec(spec.text).cas.map((ca) => {
    const registro = ultimas.get(ca.id)
    return { id: ca.id, texto: ca.text.trim(), estado: registro ? estado(registro) : 'sem evidência' }
  })
}

/** Lê o estado gravado de `.rethinking/` sem alterar arquivo, devolvendo os dados das seis visões. */
export function collect(dir, { missao } = {}) {
  const avisos = []
  const currentFile = join(dir, 'missions', 'current.json')
  const current = lerJson(currentFile, avisos, { opcional: true })
  const idBruto = current?.id
  const idAtual = typeof idBruto === 'string' && MISSAO.test(idBruto) ? idBruto : null
  if (idBruto !== undefined && idAtual === null) avisos.push(`${currentFile}: id inválido`)
  let missaoValida
  if (missao !== undefined && missao !== null) {
    if (typeof missao === 'string' && MISSAO.test(missao)) missaoValida = missao
    else avisos.push(`missão inválida: ${JSON.stringify(missao)}`)
  }
  if (missaoValida) {
    let existe = false
    try {
      existe = statSync(join(dir, 'missions', missaoValida)).isDirectory()
    } catch {}
    if (!existe) {
      const err = new Error(`missão inexistente: ${missaoValida}`)
      err.code = 'ERR_PARSE_ARGS_MISSAO'
      err.exitCode = 2
      throw err
    }
  }
  const missaoId = missaoValida ?? idAtual
  const ehAntiga = Boolean(missaoValida) && missaoValida !== idAtual
  const eventos = missaoId ? lerJsonl(join(dir, 'missions', missaoId, 'events.jsonl'), avisos) : []
  const evidenciasLidas = missaoId ? lerJsonl(join(dir, 'missions', missaoId, 'evidence.jsonl'), avisos) : []

  const candidatos = []
  const arquivoMissaoDir = missaoId ? join(dir, 'missions', missaoId, 'mission.json') : null
  if (ehAntiga) {
    if (arquivoMissaoDir) candidatos.push(arquivoMissaoDir)
  } else {
    candidatos.push(join(dir, 'mission.json'))
    if (arquivoMissaoDir) candidatos.push(arquivoMissaoDir)
  }
  let mission = null
  let origemMissao = join(dir, 'mission.json')
  for (const file of candidatos) {
    if (!existsSync(file)) continue
    const lido = lerJson(file, avisos)
    if (lido) {
      mission = lido
      origemMissao = file
      break
    }
  }
  if (!mission && !ehAntiga && current && typeof current.goal === 'string') {
    mission = { goal: current.goal, status: current.status, tasks: [] }
    origemMissao = currentFile
  }
  if (!mission && ehAntiga) {
    const eventoMissao = eventos.find((e) => e.type === 'mission' && typeof e.goal === 'string')
    if (eventoMissao) {
      const statusEvento = eventos.findLast((e) => e.type === 'status' && typeof e.to === 'string')
      mission = {
        goal: eventoMissao.goal,
        status: typeof statusEvento?.to === 'string' ? statusEvento.to : eventoMissao.status,
        tasks: [],
      }
      origemMissao = join(dir, 'missions', missaoId, 'events.jsonl')
    }
  }
  if (ehObjeto(mission)) {
    mission = {
      ...mission,
      tasks: listaDeObjetos(mission.tasks, origemMissao, 'tasks', avisos),
      ...(mission.approvals !== undefined && {
        approvals: listaDeObjetos(mission.approvals, origemMissao, 'approvals', avisos),
      }),
    }
  }
  const goal =
    typeof mission?.goal === 'string'
      ? mission.goal
      : !ehAntiga && typeof current?.goal === 'string'
        ? current.goal
        : ''

  const estadosAtuais = current && idAtual === missaoId && ehObjeto(current.tasks) ? current.tasks : {}
  const tarefas = (Array.isArray(mission?.tasks) ? mission.tasks : []).map((t) => ({
    id: String(t.id),
    title: typeof t.title === 'string' ? t.title : '',
    agent: typeof t.agent === 'string' ? t.agent : '',
    state: typeof t.state === 'string' ? t.state : String(estadosAtuais[t.id] ?? 'desconhecido'),
    depends: Array.isArray(t.depends) ? t.depends.map(String) : [],
  }))
  const { ondas, ciclo } = ondasDe(tarefas)
  const lista = lerListaMissoes(dir, idAtual, current, avisos)

  let criterios = []
  if (ehAntiga) {
    criterios = criteriosDaMissaoAntiga(dir, missaoId, evidenciasLidas, avisos)
  } else {
    try {
      criterios = proofRows(dir, mission)
    } catch (err) {
      avisos.push(`critérios: ${err.message}`)
    }
  }

  let projetos = null
  let projeto = null
  let decisoes = []
  let riscosProjeto = []
  let delegacoesProjeto = []
  try {
    const p = loadProject(dir)
    if (p) {
      projeto = p
      const snapshotFile = join(dir, 'projects', p.id, 'project.json')
      if (existsSync(snapshotFile)) {
        try {
          JSON.parse(readFileSync(snapshotFile, 'utf8'))
        } catch (err) {
          avisos.push(`${snapshotFile}: ${err.message}`)
        }
      }
      const origemProjeto = join(dir, 'projects', p.id, 'events.jsonl')
      const contar = (o) => (Array.isArray(o.done_when) ? o.done_when.length : 0)
      const objetivosBrutos = listaDeObjetos(p.objectives, origemProjeto, 'objectives', avisos)
      riscosProjeto = listaDeObjetos(p.risks, origemProjeto, 'risks', avisos)
      delegacoesProjeto = listaDeObjetos(p.delegations, origemProjeto, 'delegations', avisos)
      const provados = objetivosBrutos.filter((o) => o.state === 'done').reduce((n, o) => n + contar(o), 0)
      const total = objetivosBrutos.filter((o) => o.state !== 'dropped').reduce((n, o) => n + contar(o), 0)
      const objetivos = objetivosBrutos.map((o) => ({
        id: o.id,
        texto: o.text,
        estado: o.state,
        total: contar(o),
      }))
      const riscos = riscosProjeto
        .filter((r) => r.state === 'open')
        .map((r) => ({ id: r.id, nivel: r.level, texto: r.text }))
      projetos = { id: p.id, nome: p.name, provados, total, objetivos, riscos }
      decisoes = lerJsonl(join(dir, 'projects', p.id, 'decisions.jsonl'), avisos)
    }
  } catch (err) {
    avisos.push(err.message)
  }

  const historico = []
  const porId = new Map()
  const violacoes = []
  const ativos = new Set()
  let pico = 0
  let seq = 0
  for (const e of eventos) {
    if (e.type === 'spawn') {
      const row = {
        id: String(e.id ?? `spawn-${++seq}`),
        agente: typeof e.agent === 'string' ? e.agent : '',
        status: 'running',
        ms: 0,
        tarefa: typeof e.task === 'string' ? e.task : '',
        bloqueios: [],
      }
      if (e.id !== undefined) porId.set(String(e.id), row)
      historico.push(row)
      ativos.add(row.id)
      if (ativos.size > pico) pico = ativos.size
    } else if (e.type === 'done') {
      const chave = e.id !== undefined ? String(e.id) : null
      let row = chave ? porId.get(chave) : null
      if (!row) {
        row = {
          id: chave ?? `done-${++seq}`,
          agente: typeof e.agent === 'string' ? e.agent : '',
          status: 'done',
          ms: 0,
          tarefa: '',
          bloqueios: [],
        }
        if (chave) porId.set(chave, row)
        historico.push(row)
      }
      if (typeof e.status === 'string') row.status = e.status
      if (Number.isFinite(e.ms)) row.ms = e.ms
      if (typeof e.agent === 'string' && e.agent) row.agente = e.agent
      if (chave) ativos.delete(chave)
    } else if (e.type === 'violation') {
      const motivo = typeof e.reason === 'string' ? e.reason : ''
      const agente = typeof e.agent === 'string' ? e.agent : ''
      const ferramenta = typeof e.tool === 'string' ? e.tool : ''
      violacoes.push({ agente, ferramenta, motivo })
      if (ferramenta === 'Agent') continue
      const chave = e.id !== undefined ? String(e.id) : null
      let row = chave ? porId.get(chave) : null
      if (!row && agente) {
        row =
          historico.findLast((h) => h.agente === agente && h.status === 'running') ??
          historico.findLast((h) => h.agente === agente) ??
          null
      }
      if (row) row.bloqueios.push(motivo)
    }
  }

  const tempos = eventos.map((e) => Date.parse(e.at)).filter(Number.isFinite)
  const inicioMs = tempos.length ? Math.min(...tempos) : null

  let nomesPlan = []
  try {
    nomesPlan = readdirSync(join(dir, 'plan'))
  } catch (err) {
    if (err.code !== 'ENOENT') avisos.push(`${join(dir, 'plan')}: ${err.message}`)
  }
  for (const nome of nomesPlan.filter((n) => /^tarefa-.+\.resultado\.json$/.test(n)).sort()) {
    const r = lerJson(join(dir, 'plan', nome), avisos)
    if (!r || typeof r !== 'object') continue
    if (inicioMs === null || !Number.isFinite(r.at) || r.at < inicioMs) continue
    const idResultado = r.id ?? /^tarefa-(.+?)\.resultado\.json$/.exec(nome)?.[1]
    const falhou = r.ok === false || r.fallback === true
    const tituloTarefa = tarefas.find((t) => t.id === String(idResultado))?.title
    historico.push({
      id: idResultado,
      agente: typeof r.agent === 'string' ? r.agent : '',
      status: falhou ? 'failed' : typeof r.status === 'string' ? r.status : 'desconhecido',
      ms: Number.isFinite(r.endedAt) && Number.isFinite(r.at) ? Math.max(0, r.endedAt - r.at) : 0,
      tarefa: tituloTarefa ?? `tarefa ${idResultado ?? ''}`.trim(),
      bloqueios: falhou ? [String(r.reason ?? 'falhou')] : [],
    })
  }

  const root = dirname(resolve(dir))
  const git = (args) => {
    try {
      return execFileSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      }).trim()
    } catch {
      return ''
    }
  }
  const branch = git(['branch', '--show-current'])

  const worktrees = []
  for (const nome of nomesPlan.filter((n) => /^tarefa-.+\.wt\.json$/.test(n)).sort()) {
    const rec = lerJson(join(dir, 'plan', nome), avisos)
    if (!rec || typeof rec !== 'object') continue
    if ((rec.goal ?? '') !== goal) continue
    const id = rec.id ?? /^tarefa-(.+?)\.wt\.json$/.exec(nome)?.[1]
    const patch = join(dir, 'plan', `tarefa-${id}.patch`)
    worktrees.push({
      id,
      branch: typeof rec.branch === 'string' ? rec.branch : '',
      base: typeof rec.base === 'string' ? rec.base : '',
      arquivos: Array.isArray(rec.files) ? rec.files : [],
      patch: existsSync(patch) ? patch : null,
    })
  }

  let resumo = null
  if (missaoId) {
    try {
      resumo = load(dir, missaoId)[0] ?? null
    } catch (err) {
      avisos.push(`histórico: ${err.message}`)
    }
  }
  const ms = resumo?.ms ?? (tempos.length ? Math.max(...tempos) - Math.min(...tempos) : 0)
  const tokens = resumo?.models ?? {}

  const validas = validApprovals(mission, Date.now())
  const pendentes = validas.filter((a) => !a.decision)
  const aprovacoes = validas.filter((a) => Boolean(a.decision))
  const achados = riscosProjeto
    .filter((r) => r.state === 'open')
    .map((r) => ({ id: r.id, nivel: r.level, texto: r.text }))
  const bloqueios = delegacoesProjeto.filter((d) => d.state === 'blocked').map((d) => ({
    id: d.id,
    estado: d.state,
    owner: d.owner,
  }))

  if (!missaoId && !projetos) {
    avisos.push('sem missão e sem projeto: nada a mostrar; rode /rthk:run ou /rthk:project')
  }

  const artefatos = []
  const naoVerificado = []
  const resultadosDir = missaoId ? join(dir, 'missions', missaoId, 'resultados') : null
  let nomesResultados = []
  if (resultadosDir) {
    try {
      nomesResultados = readdirSync(resultadosDir).filter((n) => n.endsWith('.json')).sort()
    } catch (err) {
      if (err.code !== 'ENOENT') avisos.push(`${resultadosDir}: ${err.message}`)
    }
  }
  for (const nome of nomesResultados) {
    const bruto = lerJson(join(resultadosDir, nome), avisos)
    if (!bruto || typeof bruto !== 'object') continue
    const r = bruto.result && typeof bruto.result === 'object' ? bruto.result : bruto
    for (const f of Array.isArray(r.files) ? r.files : []) {
      if (typeof f === 'string' && !artefatos.includes(f)) artefatos.push(f)
    }
    for (const u of Array.isArray(r.unverified) ? r.unverified : []) {
      if (typeof u === 'string' && !naoVerificado.includes(u)) naoVerificado.push(u)
    }
  }

  // Do mais antigo ao mais novo: o corte do CLI mantém o fim da lista. Arquivo ausente conta como antigo.
  const datas = new Map(artefatos.map((f) => {
    try {
      return [f, statSync(resolve(dirname(dir), f)).mtimeMs]
    } catch {
      return [f, 0]
    }
  }))
  artefatos.sort((a, b) => datas.get(a) - datas.get(b))

  const relatorios = []
  if (missaoId) {
    const caminho = join(dir, 'missions', missaoId, 'relatorio.md')
    if (existsSync(caminho)) relatorios.push(caminho)
  }
  if (projeto) {
    const caminho = join(dir, 'projects', projeto.id, 'relatorio.md')
    if (existsSync(caminho)) relatorios.push(caminho)
  }

  let commits = []
  if (tempos.length) {
    const saida = git([
      'log',
      `--since=${new Date(Math.min(...tempos)).toISOString()}`,
      `--until=${new Date(Math.max(...tempos)).toISOString()}`,
      '--format=%h %s',
    ])
    commits = saida ? saida.split('\n').filter(Boolean) : []
  }

  const delegacao = mission?.delegationId
    ? (delegacoesProjeto.find((d) => d.id === mission.delegationId) ?? null)
    : null

  const dados = {
    schema: 1,
    lidoEm: new Date().toISOString(),
    missaoId: missaoId ?? null,
    goal,
    avisos,
    saude: { nivel: 'verde', motivos: [] },
    projetos,
    agentes: { owner: delegacao?.owner ?? 'lead', objetivo: goal, historico },
    missoes: {
      lista,
      status:
        typeof mission?.status === 'string'
          ? mission.status
          : !ehAntiga && typeof current?.status === 'string'
            ? current.status
            : '',
      ondas,
      ciclo,
      criterios,
    },
    execucao: { branch, worktrees, pico, ms, tokens },
    governanca: { pendentes, aprovacoes, decisoes, achados, violacoes, bloqueios },
    entrega: {
      evidencias: evidenciasLidas.filter((e) => typeof e.criterio === 'string'),
      artefatos,
      relatorios,
      commits,
      naoVerificado,
    },
  }
  dados.saude = health(dados)
  return dados
}

/** Saúde calculada só dos dados coletados: vermelha, amarela ou verde, com os motivos. */
export function health(dados) {
  const vermelhos = []
  const amarelos = []
  const missoes = dados?.missoes ?? {}
  if (missoes.status === 'blocked') vermelhos.push('missão bloqueada')
  for (const t of (missoes.ondas ?? []).flat()) {
    if (t?.state === 'blocked') vermelhos.push(`tarefa ${t.id} bloqueada`)
  }
  const governanca = dados?.governanca ?? {}
  for (const b of governanca.bloqueios ?? []) {
    if (b?.estado === 'blocked') vermelhos.push(`delegação ${b.id} bloqueada`)
  }
  const violacoes = governanca.violacoes ?? []
  if (violacoes.length) vermelhos.push(`${violacoes.length} violação(ões)`)
  const achados = governanca.achados ?? []
  for (const a of achados) {
    if (a?.nivel === 'critico') vermelhos.push(`risco crítico: ${a.texto ?? a.id ?? ''}`.trim())
  }
  for (const p of governanca.pendentes ?? []) {
    if (!p?.decision) amarelos.push(`aprovação pendente: ${p?.id ?? p?.action ?? ''}`.trim())
  }
  for (const a of achados) {
    if (a?.nivel === 'alto') amarelos.push(`risco alto: ${a?.texto ?? a?.id ?? ''}`.trim())
  }
  for (const c of missoes.criterios ?? []) {
    if (c?.estado === 'vencida') amarelos.push(`critério vencido: ${c.id}`)
  }
  if (vermelhos.length) return { nivel: 'vermelha', motivos: vermelhos }
  if (amarelos.length) return { nivel: 'amarela', motivos: amarelos }
  return { nivel: 'verde', motivos: [] }
}

const LIMITE_CLI = {
  historico: 100,
  evidencias: 100,
  missoes: 30,
  decisoes: 100,
  violacoes: 100,
  commits: 100,
  artefatos: 100,
}

const limitarLista = (lista, limite, nome, avisos, manterInicio = false) => {
  if (!Array.isArray(lista) || lista.length <= limite) return lista
  const omitidos = lista.length - limite
  avisos.push(`${nome}: ${omitidos} itens antigos omitidos (mostrando os ${limite} mais novos)`)
  return manterInicio ? lista.slice(0, limite) : lista.slice(-limite)
}

const limitarSaida = (dados) => {
  const avisos = [...dados.avisos]
  return {
    ...dados,
    avisos,
    agentes: {
      ...dados.agentes,
      historico: limitarLista(dados.agentes?.historico, LIMITE_CLI.historico, 'histórico', avisos),
    },
    missoes: {
      ...dados.missoes,
      lista: limitarLista(dados.missoes?.lista, LIMITE_CLI.missoes, 'missões', avisos),
    },
    governanca: {
      ...dados.governanca,
      decisoes: limitarLista(dados.governanca?.decisoes, LIMITE_CLI.decisoes, 'decisões', avisos),
      violacoes: limitarLista(dados.governanca?.violacoes, LIMITE_CLI.violacoes, 'violações', avisos),
    },
    entrega: {
      ...dados.entrega,
      evidencias: limitarLista(dados.entrega?.evidencias, LIMITE_CLI.evidencias, 'evidências', avisos),
      artefatos: limitarLista(dados.entrega?.artefatos, LIMITE_CLI.artefatos, 'artefatos', avisos),
      commits: limitarLista(dados.entrega?.commits, LIMITE_CLI.commits, 'commits', avisos, true),
    },
  }
}

const USO = 'uso: node panel.mjs [--missao <id>]\n'

const main = (argv) => {
  let missao
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--missao') {
      const valor = argv[i + 1]
      if (!valor || !MISSAO.test(valor)) {
        process.stderr.write(USO)
        return 2
      }
      missao = valor
      i++
    }
  }
  try {
    const dados = limitarSaida(collect(rethinkingDir(), { missao }))
    process.stdout.write(`${JSON.stringify(dados, null, 2)}\n`)
    return 0
  } catch (err) {
    process.stderr.write(`rthk: ${err.message}\n`)
    return err.exitCode ?? 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
