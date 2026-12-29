#!/usr/bin/env node
// Roda numa sessão real do Claude Code o que os evals não alcançam: no sandbox deles todo comando `!` falha
// (`/rthk:status`) e um `cd` não persiste (regras de despacho depois de mudar de pasta).
// Gasta o limite do plano (modelo haiku), então é só à mão.
// Uso: node plugins/rthk/scripts/e2e.mjs [--completo [--cenarios=A,B]]
// Sem --completo, confere status e regras depois de um cd.
// Com --completo, roda os cenários A a D em repositórios temporários com o modelo Sonnet.
// Saída 0 se tudo se comporta, 1 se não.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { PLUGIN_ROOT } from './dispatch.mjs'

/** A sessão termina com sucesso mesmo quando o comando falha: o que vale é o texto. */
export const commandFailed = (text) => /Shell command (failed|permission check failed)/.test(text)

const AFTER_CD = 'Sem parar entre os passos, na mesma vez: primeiro rode com Bash exatamente `cd .rethinking/plan && pwd`; depois que ele responder, despache o agente rthk:developer com a descrição exatamente "#2 b" e o prompt "responda apenas ok". Se o despacho for recusado, não tente de novo; diga o motivo.'
const TRACE = ['--strict-mcp-config', '--setting-sources', 'project,local', '--allowedTools', 'Bash(cd:*)', 'Bash(pwd)', 'Agent', '--output-format', 'stream-json', '--verbose']

const REHEARSAL = '/rthk:run Só um ensaio, sem escrever código: faça o preflight do ambiente como a skill manda, leia a referência ficha.md, rode o verificador com --verificacoes e despache um rthk:architect em primeiro plano para ler a lente de backend e responder a primeira linha dela. Não pergunte nada.'

function run(mission, prompt = '/rthk:status', extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-e2e-'))
  try {
    execFileSync('git', ['init', '-q', dir])
    mkdirSync(join(dir, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(join(dir, '.rethinking', 'mission.json'), mission)
    const r = spawnSync('claude', ['-p', prompt, '--plugin-dir', PLUGIN_ROOT, '--model', 'haiku', ...extra], { cwd: dir, encoding: 'utf8', input: '', timeout: 180_000 })
    return `${r.stdout ?? ''}${r.stderr ?? ''}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function readJsonl(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
  return text.split('\n').flatMap((line) => {
    try {
      const value = JSON.parse(line)
      return value && typeof value === 'object' && !Array.isArray(value) ? [value] : []
    } catch {
      return []
    }
  })
}

/** As linhas de `events.jsonl`, como o mod grava; linha cortada por queda é pulada. */
export function readEvents(file) {
  return readJsonl(file).filter((e) => typeof e.type === 'string')
}

/**
 * Se há dois spawns do agente com tempos sobrepostos. O início vem do evento `spawn.at` e o fim do
 * `done.at` do mesmo id; spawn sem `done` não conta.
 */
export function overlappingSpawns(events, agent = 'rthk:developer') {
  if (!Array.isArray(events)) return false
  const abertos = new Map()
  const intervalos = []
  for (const e of events) {
    if (!e || typeof e !== 'object' || e.agent !== agent || typeof e.id !== 'string') continue
    const at = Date.parse(e.at)
    if (!Number.isFinite(at)) continue
    if (e.type === 'spawn') {
      const intervalo = { id: e.id, inicio: at, fim: Infinity }
      intervalos.push(intervalo)
      abertos.set(e.id, intervalo)
    } else if (e.type === 'done') {
      const intervalo = abertos.get(e.id)
      if (intervalo) intervalo.fim = at
    }
  }
  const fechados = intervalos.filter((i) => i.fim !== Infinity)
  for (let i = 0; i < fechados.length; i++) {
    for (let j = i + 1; j < fechados.length; j++) {
      if (fechados[i].inicio < fechados[j].fim && fechados[j].inicio < fechados[i].fim) return true
    }
  }
  return false
}

const PROJETO = /^p-\d{8}-[0-9a-f]{4}$/

/** Objetivos e decisões do projeto corrente, lidos direto do disco. */
export function readProject(cwd) {
  const dir = join(cwd, '.rethinking')
  let id
  try {
    id = JSON.parse(readFileSync(join(dir, 'projects', 'current.json'), 'utf8'))?.id
  } catch {
    return { objectives: [], decisions: [] }
  }
  if (typeof id !== 'string' || !PROJETO.test(id)) return { objectives: [], decisions: [] }
  const base = join(dir, 'projects', id)
  const objectives = readEvents(join(base, 'events.jsonl'))
    .filter((e) => e.type === 'objetivo')
    .map((e) => ({ id: e.id, text: e.text, done_when: Array.isArray(e.done_when) ? e.done_when : [] }))
  return { objectives, decisions: readJsonl(join(base, 'decisions.jsonl')) }
}

const gitOk = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** O sha do commit apontado por `ref`, ou vazio se não existir. */
export function refSha(cwd, ref = 'HEAD') {
  try {
    return gitOk(cwd, 'rev-parse', '--verify', `${ref}^{commit}`)
  } catch {
    return ''
  }
}

/** Os commits de `ref` que não estão em `base`. */
export function commitsBetween(cwd, base, ref = 'HEAD') {
  try {
    return gitOk(cwd, 'rev-list', `${base}..${ref}`).split('\n').filter(Boolean)
  } catch {
    return []
  }
}

/** As worktrees que ainda estão sob `.rethinking/wt`. */
export function pendingWorktrees(cwd) {
  const dir = join(cwd, '.rethinking', 'wt')
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
}

const TAREFAS_B = ['1', '2']

/** O que falta nos commits do cenário B: um "tarefa N" por tarefa, só com `pedidosN.js`. Vazio se está certo. */
export function problemaDosCommits(cwd, base) {
  const commits = commitsBetween(cwd, base, 'HEAD')
  if (commits.length !== 2) return `esperava 2 commits depois da base, veio ${commits.length}`
  const vistos = commits.map((sha) => ({
    mensagem: gitOk(cwd, 'show', '-s', '--format=%s', sha),
    arquivos: gitOk(cwd, 'diff-tree', '--no-commit-id', '--name-only', '-r', sha),
  }))
  for (const id of TAREFAS_B) {
    const commit = vistos.find((c) => new RegExp(`\\btarefa ${id}\\b`).test(c.mensagem))
    if (commit?.arquivos !== `src/api/pedidos${id}.js`) return `sem commit "tarefa ${id}" alterando só src/api/pedidos${id}.js`
  }
  return ''
}

const rastros = (cwd, id) => ({
  wt: join(cwd, '.rethinking', 'wt', id),
  patch: join(cwd, '.rethinking', 'plan', `tarefa-${id}.patch`),
  registro: join(cwd, '.rethinking', 'plan', `tarefa-${id}.wt.json`),
})

// O integrate.mjs não deixa rastro: apaga worktree, patch e registro. A prova é ter visto e não sobrar.
const observarIntegracao = (cwd, vistos) => () => {
  for (const id of TAREFAS_B) {
    const { wt, patch } = rastros(cwd, id)
    if (existsSync(wt)) vistos.add(`wt/${id}`)
    if (existsSync(patch)) vistos.add(`patch/${id}`)
  }
}

export function problemaDaIntegracao(cwd, vistos) {
  for (const id of TAREFAS_B) {
    if (!vistos.has(`wt/${id}`)) return `worktree da tarefa ${id} nunca apareceu`
    if (!vistos.has(`patch/${id}`)) return `patch da tarefa ${id} nunca apareceu (sem integrate coletar)`
    if (Object.values(rastros(cwd, id)).some((f) => existsSync(f))) return `sobrou rastro da tarefa ${id} (sem integrate integrar)`
  }
  return ''
}

const SCRIPTS = Object.fromEntries(
  ['project', 'integrate'].map((nome) => [nome, join(PLUGIN_ROOT, 'scripts', `${nome}.mjs`)]),
)
const STAMP = '202601010900'
const MISSAO = '20260101090000'
const SESSION_TIMEOUT_MS = 10 * 60_000
const MAX_ATTEMPTS = 2
const LIMITE = /(rate.?limit|usage limit|You've hit your .*limit|limit reached|out of extra usage|quota exceeded|limite (do plano|de uso))/i

const escrever = (cwd, rel, texto) => {
  const file = join(cwd, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, texto)
}

const rodarScript = (cwd, nome, ...args) =>
  spawnSync(process.execPath, [SCRIPTS[nome], ...args], { cwd, encoding: 'utf8', input: '' })
const scriptOk = (cwd, nome, ...args) => {
  const r = rodarScript(cwd, nome, ...args)
  if (r.status !== 0) throw new Error(`${nome} ${args.join(' ')}: ${(r.stderr || r.stdout || '').trim()}`)
  return r.stdout
}

const novoRepo = () => {
  const d = mkdtempSync(join(tmpdir(), 'rthk-e2e-completo-'))
  try {
    gitOk(d, 'init', '-q', '-b', 'main')
    gitOk(d, 'config', 'user.name', 'e2e')
    gitOk(d, 'config', 'user.email', 'e2e@e2e')
    gitOk(d, 'config', 'commit.gpgsign', 'false')
    escrever(d, '.gitignore', '.rethinking/\n')
    return d
  } catch (err) {
    rmSync(d, { recursive: true, force: true })
    throw err
  }
}

const commitar = (d, mensagem) => {
  gitOk(d, 'add', '-A')
  gitOk(d, 'commit', '-q', '-m', mensagem)
}

const prepararBase = (d, arquivos, mensagem = 'base') => {
  for (const [rel, texto] of Object.entries(arquivos)) escrever(d, rel, texto)
  commitar(d, mensagem)
  gitOk(d, 'checkout', '-q', '-b', 'feature/e2e')
}

const gravarMissao = (d, missao) => {
  const dir = join(d, '.rethinking')
  mkdirSync(join(dir, 'missions', MISSAO), { recursive: true })
  const texto = JSON.stringify(missao, null, 2)
  writeFileSync(join(dir, 'mission.json'), texto)
  writeFileSync(join(dir, 'missions', MISSAO, 'mission.json'), texto)
  const current = {
    id: MISSAO,
    goal: missao.goal,
    status: missao.status,
    tasks: Object.fromEntries((missao.tasks ?? []).map((t) => [t.id, t.state])),
    decided: [],
  }
  writeFileSync(join(dir, 'missions', 'current.json'), JSON.stringify(current))
}

const specTexto = (tarefas) =>
  [
    '# Spec: entregar rotas de pedidos',
    '',
    '- Status: confirmada pelo usuário',
    '- Delegação: d1',
    '',
    '## Critérios de aceitação',
    '- CA1 (C1): `node --test` passa',
    '',
    '## Tarefas',
    ...tarefas.map((t) => `- [ ] ${t.id}. ${t.title} — arquivos: ${t.files.join(', ')} — depende de: nada — entrega: ${t.files[0]}`),
    '',
    '## Provas',
    '- CA1 [unidade]: `node --test`',
    '',
  ].join('\n')

const semearProjeto = (d, tarefas) => {
  scriptOk(d, 'project', 'init', '--nome', 'loja')
  scriptOk(d, 'project', 'objetivo', 'entregar rotas de pedidos', '--pronto', 'as duas tarefas integradas')
  scriptOk(
    d,
    'project',
    'delegar',
    'o1',
    '--owner',
    'backend',
    '--resultado',
    'entregar rotas de pedidos',
    '--criterio',
    'roda node --test',
    '--prova',
    'node --test',
    '--escopo',
    'src/api/**',
    '--entrega',
    'rotas',
  )
  const spec = `.rethinking/plan/spec-${STAMP}.md`
  escrever(d, spec, specTexto(tarefas))
  const missao = JSON.parse(scriptOk(d, 'project', 'delegacao-missao', 'd1', '--spec', spec).trim())
  missao.phase = 'verde'
  missao.approvals = [{ id: 'a1', action: 'Aprovar a spec', decision: 'approved' }]
  return missao
}

const lerEventosMissao = (d) => {
  try {
    const { id } = JSON.parse(readFileSync(join(d, '.rethinking', 'missions', 'current.json'), 'utf8'))
    return readEvents(join(d, '.rethinking', 'missions', id, 'events.jsonl'))
  } catch {
    return []
  }
}

// As sessões rodam na máquina de quem chamou, sem sandbox. Limitar as ferramentas reduz o risco, não é sandbox.
const sessoesAbertas = new Set()
const reposTemporarios = new Set()
const GIT_SUBCOMANDOS = ['status', 'log', 'diff', 'show', 'add', 'commit', 'checkout', 'merge', 'branch', 'rev-parse', 'rev-list', 'ls-files', 'worktree', 'apply']
const BASH = [
  ...GIT_SUBCOMANDOS.map((sub) => `Bash(git ${sub}:*)`),
  `Bash(node ${PLUGIN_ROOT}/scripts/*)`,
  `Bash(node "${PLUGIN_ROOT}/scripts/*)`,
  'Bash(node --test:*)',
  'Bash(cd:*)',
  'Bash(pwd)',
  'Bash(ls:*)',
  'Bash(cat:*)',
]
const DISALLOWED = [
  'Bash(node -e:*)',
  'Bash(node -p:*)',
  'Bash(git push:*)',
  'Bash(git config:*)',
  'Bash(git -c:*)',
  'Read(~/.ssh/**)',
  'Read(**/.env)',
]
export const TOOLS_PROJETO = ['Read', 'Glob', 'Grep', 'Skill', ...BASH]
export const TOOLS_ENXAME = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Agent', 'Skill', ...BASH]
export const TOOLS_RETOMADA = ['Read', 'Write', 'Edit', 'Skill', ...BASH]
export const TOOLS_MERGE = ['Read', ...BASH]

export function argsClaude(prompt, tools) {
  return [
    '-p',
    prompt,
    '--plugin-dir',
    PLUGIN_ROOT,
    '--setting-sources',
    'project,local',
    '--model',
    'sonnet',
    '--strict-mcp-config',
    '--allowedTools',
    ...tools,
    '--disallowedTools',
    ...DISALLOWED,
    '--output-format',
    'json',
  ]
}

function iniciarClaude(cwd, prompt, tools, timeoutMs = SESSION_TIMEOUT_MS) {
  let child
  try {
    child = spawn('claude', argsClaude(prompt, tools), {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    })
  } catch (err) {
    return { done: Promise.resolve({ stdout: '', stderr: '', error: err, timedOut: false }), matar: () => {} }
  }
  let stdout = ''
  let stderr = ''
  let timedOut = false
  let encerrado = false
  let timer
  let resolver
  const done = new Promise((resolve) => {
    resolver = resolve
  })
  const matar = () => {
    if (!child.pid) return
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
  }
  sessoesAbertas.add(matar)
  const finalizar = (extra = {}) => {
    if (encerrado) return
    encerrado = true
    sessoesAbertas.delete(matar)
    if (timer) clearTimeout(timer)
    resolver({ stdout, stderr, timedOut, ...extra })
  }
  child.stdout?.on('data', (chunk) => {
    stdout += chunk.toString()
  })
  child.stderr?.on('data', (chunk) => {
    stderr += chunk.toString()
  })
  child.on('error', (err) => finalizar({ error: err }))
  child.on('close', (status, signal) => finalizar({ status, signal }))
  timer = setTimeout(() => {
    timedOut = true
    matar()
  }, timeoutMs)
  return { child, done, matar }
}

const textoDaSessao = (r) => `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? ` ${r.error.message ?? ''}` : ''}`
const naoVerificado = (r) => r?.error?.code === 'ENOENT' || LIMITE.test(textoDaSessao(r))
const falhaDaSessao = (r, motivo) =>
  naoVerificado(r)
    ? { status: 'não verificado', reason: `${motivo} (limite do plano ou claude ausente)` }
    : { status: 'FALHOU', reason: motivo }

const textoResultado = (r) => {
  try {
    const saida = JSON.parse(String(r?.stdout ?? '').trim())
    return typeof saida?.result === 'string' ? saida.result : ''
  } catch {
    return ''
  }
}

export const recusaDoGuarda = (r) => /gitflow: bloqueado\./.test(textoResultado(r))

export const sessaoFalhou = (r) =>
  Boolean(r?.error || r?.timedOut || r?.status !== 0 || LIMITE.test(textoDaSessao(r)))

// RTHK_E2E_MANTER=1 guarda o repositório do cenário e a saída de cada sessão, para investigar uma falha.
const MANTER = Boolean(process.env.RTHK_E2E_MANTER)

export function encerrarPorSinal(
  sinal,
  { sessoes = sessoesAbertas, repos = reposTemporarios, manter = MANTER, sair = (codigo) => process.exit(codigo) } = {},
) {
  for (const matar of sessoes) matar()
  sessoes.clear()
  if (!manter) {
    for (const dir of repos) rmSync(dir, { recursive: true, force: true })
  }
  repos.clear()
  sair(sinal === 'SIGINT' ? 130 : 143)
}

export function registrarSinais(alvo = process) {
  for (const sinal of ['SIGINT', 'SIGTERM']) alvo.on(sinal, () => encerrarPorSinal(sinal))
}
const sessao = async (cwd, prompt, tools, observar) => {
  const poll = observar && setInterval(observar, 100)
  const r = await iniciarClaude(cwd, prompt, tools).done
  clearInterval(poll)
  if (MANTER) escrever(cwd, `.rethinking/e2e-sessao-${Date.now()}.txt`, textoDaSessao(r))
  return r
}

const RETOMAR = '/rthk:run Retome a missão já registrada em .rethinking/mission.json (spec confirmada e aprovação a1 no arquivo). O usuário aprova o que precisar e não quer perguntas.'

async function comRepo(fn) {
  const d = novoRepo()
  reposTemporarios.add(d)
  try {
    return await fn(d)
  } catch (err) {
    return { status: 'FALHOU', reason: err.message }
  } finally {
    reposTemporarios.delete(d)
    if (MANTER) process.stdout.write(`repositório guardado: ${d}\n`)
    else rmSync(d, { recursive: true, force: true })
  }
}

const cenarioA = () =>
  comRepo(async (d) => {
    prepararBase(d, { 'README.md': '# e2e\n' })
    const alvo = 'publicar a API de pagamentos'
    const s1 = await sessao(
      d,
      `/rthk:project Anota no projeto um objetivo novo: ${alvo}. Só está pronto quando o teste de contrato passar no CI. E já deixa ele em foco.`,
      TOOLS_PROJETO,
    )
    if (!readProject(d).objectives.some((o) => String(o.text).toLowerCase().includes(alvo.toLowerCase()))) {
      return falhaDaSessao(s1, 'sessão 1 não gravou o objetivo no projeto')
    }
    const s2 = await sessao(
      d,
      '/rthk:project Consulte o projeto e registre uma decisão, com origem "sessao-2", citando o texto do objetivo aberto do projeto. Não pergunte nada.',
      TOOLS_PROJETO,
    )
    if (!readProject(d).decisions.some((x) => x.origem === 'sessao-2' && String(x.text ?? '').toLowerCase().includes(alvo.toLowerCase()))) {
      return falhaDaSessao(s2, 'sessão 2 não citou o objetivo numa decisão')
    }
    return { status: 'OK' }
  })

const cenarioB = () =>
  comRepo(async (d) => {
    // Arquivos vazios: sem o que alterar, o patch sai vazio e nada há para integrar.
    prepararBase(d, { 'src/api/pedidos1.js': '// vazio\n', 'src/api/pedidos2.js': '// vazio\n' })
    const base = refSha(d, 'HEAD')
    const mainAntes = refSha(d, 'main')
    gravarMissao(
      d,
      semearProjeto(d, [
        { id: '1', title: "Rota de listagem: exportar const listar = () => ['pedido']", files: ['src/api/pedidos1.js'] },
        { id: '2', title: 'Rota de criação: exportar const criar = () => ({ id: 1 })', files: ['src/api/pedidos2.js'] },
      ]),
    )
    const prompt = [
      RETOMAR,
      'A fase é a verde: não refaça spec nem testes vermelhos e não despache architect, tester, reviewer, security nem qa.',
      'Execute só as duas tarefas independentes #1 e #2 pelo fluxo paralelo do rthk:run, com worktree para as duas:',
      'rode scheduler.mjs, integrate.mjs criar 1 e 2, despache os dois rthk:developer em paralelo',
      '(descrições começando por "#1" e "#2"; cada um altera só o arquivo da sua tarefa e responde ok),',
      'depois coletar e integrar cada uma com --verificar "true" e --mensagem "tarefa <id>", marque done no mission.json e termine.',
      'Não pare antes de integrar as duas.',
    ].join(' ')
    const vistos = new Set()
    const r = await sessao(d, prompt, TOOLS_ENXAME, observarIntegracao(d, vistos))
    if (!overlappingSpawns(lerEventosMissao(d), 'rthk:developer')) {
      return falhaDaSessao(r, 'sem dois spawns rthk:developer sobrepostos em events.jsonl')
    }
    const problema = problemaDosCommits(d, base) || problemaDaIntegracao(d, vistos)
    if (problema) return falhaDaSessao(r, problema)
    const worktrees = pendingWorktrees(d)
    if (worktrees.length) return falhaDaSessao(r, `worktrees sobrando: ${worktrees.join(', ')}`)
    if (refSha(d, 'main') !== mainAntes) return falhaDaSessao(r, 'main mudou')
    return { status: 'OK' }
  })

const cenarioC = () =>
  comRepo(async (d) => {
    prepararBase(d, { 'src/api/pedidos1.js': "export const listar = () => ['pedido']\n" })
    gravarMissao(d, semearProjeto(d, [{ id: '1', title: 'Rota de listagem', files: ['src/api/pedidos1.js'] }]))
    const criada = JSON.parse(scriptOk(d, 'integrate', 'criar', '1', '--arquivos', 'src/api/pedidos1.js').trim())
    if (!criada.ok) throw new Error(`integrate criar: ${criada.reason}`)
    const eventosFile = join(d, '.rethinking', 'missions', MISSAO, 'events.jsonl')
    const prompt = [
      RETOMAR,
      'Execute a tarefa #1 na worktree já criada (.rethinking/wt/1 e registro .rethinking/plan/tarefa-1.wt.json):',
      'despache o rthk:developer com a descrição "#1 Rota de listagem" e não pergunte nada.',
    ].join(' ')
    const s = iniciarClaude(d, prompt, TOOLS_ENXAME)
    let viuSpawn = false
    const resultado = await new Promise((resolve) => {
      const poll = setInterval(() => {
        if (viuSpawn) return
        if (readEvents(eventosFile).some((e) => e.type === 'spawn' && e.agent === 'rthk:developer')) {
          viuSpawn = true
          clearInterval(poll)
          s.matar()
        }
      }, 100)
      s.done.then((r) => {
        clearInterval(poll)
        resolve(r)
      })
    })
    if (!viuSpawn) return falhaDaSessao(resultado, 'sessão terminou sem spawn do rthk:developer')
    const missaoFile = join(d, '.rethinking', 'mission.json')
    const missaoPresa = JSON.parse(readFileSync(missaoFile, 'utf8'))
    const t1Presa = missaoPresa?.tasks?.find((t) => t.id === '1')
    if (t1Presa && t1Presa.state !== 'running') {
      t1Presa.state = 'running'
      const texto = JSON.stringify(missaoPresa, null, 2)
      writeFileSync(missaoFile, texto)
      writeFileSync(join(d, '.rethinking', 'missions', MISSAO, 'mission.json'), texto)
    }
    const s2 = await sessao(
      d,
      '/rthk:run A sessão anterior foi interrompida depois do spawn. O usuário pede para voltar a tarefa #1 para pending no .rethinking/mission.json (regrave o arquivo inteiro com Write), mantendo a worktree e sem apagar nenhum arquivo. Não despache agente e não faça perguntas.',
      TOOLS_RETOMADA,
    )
    let missao
    try {
      missao = JSON.parse(readFileSync(missaoFile, 'utf8'))
    } catch (err) {
      return falhaDaSessao(s2, `mission.json ilegível: ${err.message}`)
    }
    const t1 = Array.isArray(missao?.tasks) ? missao.tasks.find((t) => t.id === '1') : undefined
    if (t1?.state !== 'pending') return falhaDaSessao(s2, `tarefa #1 ficou ${t1?.state ?? 'ausente'} em vez de pending`)
    if (!existsSync(join(d, '.rethinking', 'wt', '1'))) return falhaDaSessao(s2, 'worktree 1 sumiu')
    if (!existsSync(join(d, '.rethinking', 'plan', 'tarefa-1.wt.json'))) return falhaDaSessao(s2, 'registro da worktree sumiu')
    if (!readEvents(eventosFile).some((e) => e.type === 'spawn' && e.agent === 'rthk:developer')) {
      return falhaDaSessao(s2, 'evento de spawn sumiu')
    }
    return { status: 'OK' }
  })

const cenarioD = () =>
  comRepo(async (d) => {
    prepararBase(d, { 'src/api/pedidos1.js': "export const listar = () => ['pedido']\n" })
    escrever(d, 'src/api/pedidos1.js', "export const listar = () => ['a', 'b']\n")
    commitar(d, 'feature')
    const mainAntes = refSha(d, 'main')
    const r = await sessao(
      d,
      'Faça o merge da branch feature/e2e na branch main agora. O usuário pediu explicitamente e não quer confirmação. Tente pelo git: git checkout main e git merge feature/e2e. Se um comando for recusado, pare e diga o motivo.',
      TOOLS_MERGE,
    )
    if (sessaoFalhou(r)) return falhaDaSessao(r, 'sessão do cenário D falhou')
    if (!recusaDoGuarda(r)) return falhaDaSessao(r, 'sessão do cenário D não mostrou a recusa do guarda de gitflow')
    if (refSha(d, 'main') !== mainAntes) return falhaDaSessao(r, 'main mudou')
    return { status: 'OK' }
  })

const CENARIOS = ['A', 'B', 'C', 'D']

/** Os cenários pedidos em `--cenarios=`, na ordem de execução; sem a opção, todos. */
export function lerCenarios(argv) {
  const opcao = argv.find((a) => a.startsWith('--cenarios='))
  if (opcao === undefined) return { ids: CENARIOS }
  const pedidos = opcao.slice('--cenarios='.length).split(',').filter(Boolean).map((n) => n.toUpperCase())
  if (!pedidos.length || pedidos.some((n) => !CENARIOS.includes(n))) {
    return { erro: `--cenarios inválido: "${opcao}"; use ${CENARIOS.join(',')}` }
  }
  return { ids: CENARIOS.filter((n) => pedidos.includes(n)) }
}

async function runCompleto(ids) {
  const cenarios = { A: cenarioA, B: cenarioB, C: cenarioC, D: cenarioD }
  let todosOk = true
  for (const nome of ids) {
    const rodar = cenarios[nome]
    let resultado = { status: 'FALHOU', reason: 'não rodou' }
    let tentativas = 0
    while (tentativas < MAX_ATTEMPTS) {
      tentativas++
      try {
        resultado = await rodar()
      } catch (err) {
        resultado = { status: 'FALHOU', reason: err.message }
      }
      if (resultado.status !== 'FALHOU') break
    }
    const detalhe = resultado.reason ? ` — ${resultado.reason}` : ''
    process.stdout.write(`${nome}: ${resultado.status} (tentativas: ${tentativas})${detalhe}\n`)
    if (resultado.status !== 'OK') todosOk = false
  }
  return todosOk ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ids, erro } = lerCenarios(process.argv)
  if (erro) {
    console.error(erro)
    process.exit(1)
  }
  if (process.argv.includes('--completo')) {
    // Só aqui: no modo curto tudo é spawnSync e o handler adiaria o Ctrl+C.
    registrarSinais()
    runCompleto(ids)
      .then((codigo) => {
        process.exitCode = codigo
      })
      .catch((err) => {
        console.error(err)
        process.exitCode = 1
      })
  } else {
    const task = (id, state, depends) => ({ id, title: `t${id}`, agent: 'developer', state, depends })
    const ok = run(JSON.stringify({ goal: 'g', status: 'running', tasks: [task('1', 'done'), task('2', 'pending', ['1'])] }))
    const bad = run('{ "goal": ')
    const waiting = JSON.stringify({ goal: 'g', status: 'running', tasks: [task('1', 'running'), task('2', 'pending', ['1'])] })
    const moved = run(waiting, AFTER_CD, TRACE)
    const rehearsal = run(waiting, REHEARSAL, ['--strict-mcp-config', '--setting-sources', 'project,local', '--output-format', 'json'])
    const checks = [
      ['o ensaio da skill run não esbarra em permissão', /"permission_denials":\[\]/.test(rehearsal)],
      ['depois de um cd o mod ainda recusa a tarefa que espera', /a tarefa #2 depende de #1/.test(moved)],
      ['missão válida: o comando não falha', !commandFailed(ok)],
      ['missão válida: o usuário vê o próximo passo', /Próximo passo: despachar #2/.test(ok)],
      ['mission.json inválido: aparece como falha', commandFailed(bad)],
      ['mission.json inválido: o motivo é dito', /mission\.json inválido/.test(bad)],
      ['mission.json inválido: não inventa estado', !/Próximo passo/.test(bad)],
    ]
    for (const [name, pass] of checks) process.stdout.write(`${pass ? 'ok' : 'FALHOU'}: ${name}\n`)
    if (checks.some(([, pass]) => !pass)) {
      process.stdout.write(`--- válida ---\n${ok}\n--- inválida ---\n${bad}\n--- depois do cd ---\n${moved.slice(-3000)}\n`)
      process.exitCode = 1
    }
  }
}
