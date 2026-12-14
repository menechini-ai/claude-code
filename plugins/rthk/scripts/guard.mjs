#!/usr/bin/env node
// PreToolUse (Bash): aplica o gitflow. Código de saída 2 bloqueia o comando e
// devolve o motivo (stderr) ao modelo. Qualquer outro erro interno sai com 1,
// que não bloqueia: o comando segue e o aviso fica visível.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const PROTECTED = ['main', 'develop']

const WRAPPERS = new Set(['sudo', 'command', 'env', 'time', 'exec', 'nohup', '{', '!'])
const SHELLS = new Set(['bash', 'sh', 'zsh'])
const GIT_OPTS_WITH_ARG = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'])
const PUSH_OPTS_WITH_ARG = new Set(['--repo', '-o', '--push-option', '--receive-pack', '--exec'])

/** Divide o comando em segmentos (separados por ; && || | & quebra de linha e subshell) de tokens sem aspas. */
export function parse(command) {
  const segments = []
  let tokens = []
  let cur = ''
  let has = false
  let quote = null
  const pushTok = () => {
    if (has) tokens.push(cur)
    cur = ''
    has = false
  }
  const pushSeg = () => {
    pushTok()
    if (tokens.length) segments.push(tokens)
    tokens = []
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < command.length) cur += command[++i]
      else cur += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      has = true
    } else if (c === '\\' && i + 1 < command.length) {
      cur += command[++i]
      has = true
    } else if (';\n|&()`'.includes(c)) {
      pushSeg()
      if ((c === '|' || c === '&') && command[i + 1] === c) i++
    } else if (/\s/.test(c)) {
      pushTok()
    } else {
      cur += c
      has = true
    }
  }
  pushSeg()
  return segments
}

function refTarget(ref, current) {
  const r = ref.replace(/^\+/, '')
  const dst = (r.includes(':') ? r.slice(r.lastIndexOf(':') + 1) : r).replace(/^refs\/heads\//, '')
  return dst === 'HEAD' ? current : dst
}

function checkPush(rest, current) {
  if (rest.includes('--all') || rest.includes('--mirror')) {
    return 'git push --all/--mirror pode enviar main ou develop'
  }
  const positionals = []
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]
    if (PUSH_OPTS_WITH_ARG.has(t)) i++
    else if (!t.startsWith('-')) positionals.push(t)
  }
  const refs = positionals.slice(1)
  if (refs.length === 0) {
    return PROTECTED.includes(current) ? `push da branch ${current} (estando nela)` : null
  }
  const hit = refs.map((r) => refTarget(r, current)).find((d) => PROTECTED.includes(d))
  return hit ? `push para ${hit}` : null
}

/**
 * Devolve o motivo do bloqueio ou null. `branchOf(dir)` devolve a branch atual
 * de uma pasta ('' se não for repositório ou estiver em HEAD solto).
 */
export function check(command, cwd, branchOf) {
  let dir = cwd
  for (const tokens of parse(command)) {
    let i = 0
    while (i < tokens.length && (WRAPPERS.has(tokens[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]))) i++
    const head = tokens[i]
    if (head === undefined) continue

    if (head === 'cd' && tokens[i + 1] && tokens[i + 1] !== '-') {
      dir = resolve(dir, tokens[i + 1])
      continue
    }
    if (SHELLS.has(head)) {
      const c = tokens.indexOf('-c', i)
      if (c !== -1 && tokens[c + 1]) {
        const inner = check(tokens[c + 1], dir, branchOf)
        if (inner) return inner
      }
      continue
    }
    if (head === 'gh' && tokens[i + 1] === 'pr' && tokens[i + 2] === 'merge') {
      return 'gh pr merge: quem aprova e faz o merge é o usuário'
    }
    if (head !== 'git') continue

    let gitDir = dir
    let j = i + 1
    while (j < tokens.length) {
      const t = tokens[j]
      if (t === '-C' && tokens[j + 1]) {
        gitDir = resolve(gitDir, tokens[j + 1])
        j += 2
      } else if (GIT_OPTS_WITH_ARG.has(t)) j += 2
      else if (t.startsWith('-')) j++
      else break
    }
    const sub = tokens[j]
    const rest = tokens.slice(j + 1)
    const current = branchOf(gitDir)
    const onProtected = PROTECTED.includes(current)

    if (sub === 'push') {
      const why = checkPush(rest, current)
      if (why) return `${why}. Envie uma feature/* e abra o PR.`
    } else if (['commit', 'merge', 'cherry-pick', 'revert', 'am'].includes(sub) && onProtected) {
      return `git ${sub} em ${current}. Trabalhe numa feature/* saída de develop.`
    } else if (sub === 'pull' && onProtected && !rest.includes('--ff-only')) {
      return `git pull em ${current} sem --ff-only pode criar commit de merge.`
    }
  }
  return null
}

export function branchOf(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'branch', '--show-current'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim()
  } catch {
    return ''
  }
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  let input
  try {
    input = JSON.parse(raw)
  } catch (e) {
    console.error(`gitflow: entrada inválida (${e.message}); comando não verificado`)
    process.exit(1)
  }
  const command = input?.tool_input?.command
  if (input?.tool_name !== 'Bash' || typeof command !== 'string') return
  const why = check(command, input.cwd ?? process.cwd(), branchOf)
  if (why) {
    console.error(`gitflow: bloqueado. ${why}`)
    process.exit(2)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`gitflow: erro interno (${e.message}); comando não verificado`)
    process.exit(1)
  })
}
