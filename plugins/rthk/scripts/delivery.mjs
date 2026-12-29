import { join } from 'node:path'
import { atomicWrite } from './atomic.mjs'
import { collect } from './panel.mjs'

const umaLinha = (valor) => String(valor ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim()

const secao = (titulo, linhas) => [`## ${titulo}`, '', ...(linhas.length ? linhas : ['- nenhum']), '']

const cabecalho = (dados, linhas) => [
  `# Relatório de entrega${dados.missaoId ? ` — missão ${umaLinha(dados.missaoId)}` : ''}`,
  '',
  ...linhas,
  '',
]

function markdown(dados, linhasObjetivo) {
  const criterios = dados.missoes.criterios
  const criteriosLinhas = criterios.map((c) => `- ${umaLinha(c.id)} [${umaLinha(c.estado)}] ${umaLinha(c.texto)}`)
  const naoProvados = criterios
    .filter((c) => c.estado !== 'provado')
    .map((c) => `- ${umaLinha(c.id)}: ${umaLinha(c.estado)} — ${umaLinha(c.texto)}`)
  const arquivos = dados.entrega.artefatos.map((f) => `- ${umaLinha(f)}`)
  const commits = dados.entrega.commits.map((c) => `- ${umaLinha(c)}`)
  const decisoes = dados.governanca.decisoes.map(
    (d) => `- ${umaLinha(d.id)} ${umaLinha(d.text)} (origem: ${umaLinha(d.origem)})`,
  )
  const riscos = dados.governanca.achados.map((r) => `- ${umaLinha(r.id)} [${umaLinha(r.nivel)}] ${umaLinha(r.texto)}`)
  const naoVerificado = [...naoProvados, ...dados.entrega.naoVerificado.map((u) => `- ${umaLinha(u)}`)]
  return [
    ...cabecalho(dados, linhasObjetivo),
    ...secao('Objetivo', [
      ...(dados.goal ? [`- Objetivo: ${umaLinha(dados.goal)}`] : []),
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
  const dados = collect(dir, { missao })
  const caminhos = []
  if (dados.missaoId) {
    const caminho = join(dir, 'missions', dados.missaoId, 'relatorio.md')
    atomicWrite(caminho, markdown(dados, [`- Missão: ${umaLinha(dados.missaoId)}`]))
    caminhos.push(caminho)
  }
  if (dados.projetos) {
    const p = dados.projetos
    const caminho = join(dir, 'projects', p.id, 'relatorio.md')
    const objetivos = p.objetivos.map((o) => `- ${umaLinha(o.id)} [${umaLinha(o.estado)}] ${umaLinha(o.texto)}`)
    atomicWrite(
      caminho,
      markdown(dados, [
        `- Projeto: ${umaLinha(p.nome)} (${umaLinha(p.id)})`,
        `- Provados: ${p.provados} de ${p.total}`,
        ...objetivos,
      ]),
    )
    caminhos.push(caminho)
  }
  return caminhos
}
