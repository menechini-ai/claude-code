import { join } from 'node:path'
import { atomicWrite } from './atomic.mjs'
import { collect } from './panel.mjs'

const umaLinha = (valor) => String(valor ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim()

const texto = (valor) =>
  umaLinha(valor)
    .replace(/</g, '&lt;')
    .replace(/[!\[\]]/g, (c) => `\\${c}`)

const ID_MISSAO = /^\d{14}$/
const validaMissao = (id) => {
  if (!ID_MISSAO.test(String(id))) throw new Error(`missão inválida: ${umaLinha(id)}`)
}

const secao = (titulo, linhas) => [`## ${titulo}`, '', ...(linhas.length ? linhas : ['- nenhum']), '']

const cabecalho = (dados, linhas) => [
  `# Relatório de entrega${dados.missaoId ? ` — missão ${umaLinha(dados.missaoId)}` : ''}`,
  '',
  ...linhas,
  '',
]

function markdown(dados, linhasObjetivo) {
  const criterios = dados.missoes.criterios
  const evidencias = dados.entrega.evidencias
  const criteriosLinhas = criterios.flatMap((c) => [
    `- ${umaLinha(c.id)} [${umaLinha(c.estado)}] ${texto(c.texto)}`,
    ...evidencias
      .filter((e) => e.criterio === c.id)
      .flatMap((e) => [
        `  - Comando: ${texto(e.comando)}`,
        `  - Data: ${texto(e.quando)}`,
        `  - Resultado: ${texto(e.resultado)}`,
      ]),
  ])
  const naoProvados = criterios
    .filter((c) => c.estado !== 'provado')
    .map((c) => `- ${umaLinha(c.id)}: ${umaLinha(c.estado)} — ${texto(c.texto)}`)
  const arquivos = dados.entrega.artefatos.map((f) => `- ${texto(f)}`)
  const commits = dados.entrega.commits.map((c) => `- ${texto(c)}`)
  const decisoes = dados.governanca.decisoes.map(
    (d) => `- ${umaLinha(d.id)} ${texto(d.text)} (origem: ${texto(d.origem)})`,
  )
  const riscos = dados.governanca.achados.map((r) => `- ${umaLinha(r.id)} [${umaLinha(r.nivel)}] ${texto(r.texto)}`)
  const naoVerificado = [...naoProvados, ...dados.entrega.naoVerificado.map((u) => `- ${texto(u)}`)]
  return [
    ...cabecalho(dados, linhasObjetivo),
    ...secao('Objetivo', [
      ...(dados.goal ? [`- Objetivo: ${texto(dados.goal)}`] : []),
      ...(dados.missoes.status ? [`- Estado: ${umaLinha(dados.missoes.status)}`] : []),
    ]),
    ...secao('Critérios e evidências', criteriosLinhas),
    ...secao('Arquivos e commits', [...arquivos, ...commits]),
    ...secao('Decisões', decisoes),
    ...secao('Riscos', riscos),
    ...secao('Não verificado', naoVerificado),
  ].join('\n')
}

/** Gera os relatórios em Markdown da missão e, se houver, do projeto, devolvendo os caminhos gravados. */
export function relatorios(dir, { missao } = {}) {
  if (missao != null) validaMissao(missao)
  const dados = collect(dir, { missao })
  if (missao == null) {
    const idInvalido = dados.avisos.find((a) => String(a).endsWith(': id inválido'))
    if (idInvalido) throw new Error(`missão inválida: ${umaLinha(idInvalido)}`)
  }
  if (dados.missaoId) validaMissao(dados.missaoId)
  const caminhos = []
  if (dados.missaoId) {
    const caminho = join(dir, 'missions', dados.missaoId, 'relatorio.md')
    atomicWrite(caminho, markdown(dados, [`- Missão: ${umaLinha(dados.missaoId)}`]))
    caminhos.push(caminho)
  }
  if (dados.projetos) {
    const p = dados.projetos
    const caminho = join(dir, 'projects', p.id, 'relatorio.md')
    const objetivos = p.objetivos.map((o) => `- ${umaLinha(o.id)} [${umaLinha(o.estado)}] ${texto(o.texto)}`)
    atomicWrite(
      caminho,
      markdown(dados, [
        `- Projeto: ${texto(p.nome)} (${umaLinha(p.id)})`,
        `- Provados: ${p.provados} de ${p.total}`,
        ...objetivos,
      ]),
    )
    caminhos.push(caminho)
  }
  return caminhos
}
