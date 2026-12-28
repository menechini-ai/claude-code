#!/usr/bin/env node
// PreToolUse (Bash): aplica o gitflow. Código de saída 2 bloqueia o comando e
// devolve o motivo (stderr) ao modelo. Qualquer outro erro interno sai com 1,
// que não bloqueia: o comando segue e o aviso fica visível.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const PROTECTED = ['main', 'develop']

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish'])
const GIT_OPTS_WITH_ARG = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'])
const PUSH_OPTS_WITH_ARG = new Set(['--repo', '-o', '--push-option', '--receive-pack', '--exec'])
const SUDO_OPTS_WITH_ARG = new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-T', '-U', '--user', '--group', '--host', '--prompt', '--chdir', '--role', '--type', '--command', '--other-user'])
const DOAS_OPTS_WITH_ARG = new Set(['-u', '-C'])
const TIME_OPTS_WITH_ARG = new Set(['-f', '--format', '-o', '--output'])
const EXEC_OPTS_WITH_ARG = new Set(['-a'])
const NICE_OPTS_WITH_ARG = new Set(['-n', '--adjustment'])
const TIMEOUT_OPTS_WITH_ARG = new Set(['-k', '--kill-after', '-s', '--signal'])
const XARGS_OPTS_WITH_ARG = new Set(['-a', '--arg-file', '-d', '--delimiter', '-E', '--eof', '-I', '-L', '--max-lines', '-n', '--max-args', '-P', '--max-procs', '-s', '--max-chars', '-J', '--replace'])
const WATCH_OPTS_WITH_ARG = new Set(['-n', '--interval'])
const STDBUF_OPTS_WITH_ARG = new Set(['-i', '-o', '-e', '--input', '--output', '--error'])
const GH_OPTS_WITH_ARG = new Set(['-R', '--repo'])
const baseOf = (token) => token.replace(/\\/g, '/').split('/').pop()

const ANSI_SIMPLE = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' }

/** Decodifica uma escape de `$'...'` (ANSI-C) a partir do caractere depois da barra. */
function ansiEscape(text, i) {
  const c = text[i]
  if (c === undefined) return ['', i]
  if (c in ANSI_SIMPLE) return [ANSI_SIMPLE[c], i + 1]
  if (/[0-7]/.test(c)) {
    let j = i
    while (j < text.length && j < i + 3 && /[0-7]/.test(text[j])) j++
    return [String.fromCharCode(parseInt(text.slice(i, j), 8) & 0xff), j]
  }
  if (c === 'x') {
    let j = i + 1
    while (j < text.length && j < i + 3 && /[0-9a-fA-F]/.test(text[j])) j++
    return j > i + 1 ? [String.fromCharCode(parseInt(text.slice(i + 1, j), 16)), j] : ['x', i + 1]
  }
  if (c === 'u' || c === 'U') {
    const max = c === 'u' ? 4 : 8
    let j = i + 1
    while (j < text.length && j < i + 1 + max && /[0-9a-fA-F]/.test(text[j])) j++
    return j > i + 1 ? [String.fromCodePoint(parseInt(text.slice(i + 1, j), 16)), j] : [c, i + 1]
  }
  if (c === 'c' && i + 1 < text.length) return [String.fromCharCode(text.charCodeAt(i + 1) & 31), i + 2]
  return [c, i + 1]
}

function tokenize(command) {
  const segments = []
  let tokens = []
  let cur = ''
  let has = false
  let quote = null
  let ansi = false
  const pushTok = () => {
    if (has) tokens.push(cur)
    cur = ''
    has = false
  }
  const pushSeg = (op) => {
    pushTok()
    if (tokens.length) segments.push({ tokens, after: op })
    tokens = []
  }
  const continuation = (i) => command[i] === '\\' && (command[i + 1] === '\n' || (command[i + 1] === '\r' && command[i + 2] === '\n'))
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) {
        quote = null
        ansi = false
      } else if (continuation(i) && quote === '"') {
        if (command[i + 1] === '\r') i++
        i++
      } else if (c === '\\' && ansi) {
        const [decoded, next] = ansiEscape(command, i + 1)
        cur += decoded
        i = next - 1
      } else if (c === '\\' && quote === '"' && i + 1 < command.length) {
        cur += command[++i]
      } else cur += c
      continue
    }
    if (continuation(i)) {
      if (command[i + 1] === '\r') i++
      i++
      continue
    }
    if (c === '$' && (command[i + 1] === "'" || command[i + 1] === '"')) {
      quote = command[++i]
      ansi = quote === "'"
      has = true
    } else if (c === "'" || c === '"') {
      quote = c
      has = true
    } else if (c === '\\' && i + 1 < command.length) {
      cur += command[++i]
      has = true
    } else if (';\n|&()`'.includes(c)) {
      const op = (c === '|' || c === '&') && (command[i + 1] === c || (c === '|' && command[i + 1] === '&')) ? command.slice(i, i + 2) : c
      pushSeg(op)
      if (op.length === 2) i++
    } else if (/\s/.test(c)) {
      pushTok()
    } else {
      cur += c
      has = true
    }
  }
  pushSeg(null)
  return segments
}

/** Divide o comando em segmentos (separados por ; && || | & quebra de linha e subshell) de tokens sem aspas. */
export function parse(command) {
  return tokenize(command).map((s) => s.tokens)
}

function skipOptions(tokens, i, withArg) {
  while (i < tokens.length) {
    const t = tokens[i]
    if (t === '--') return i + 1
    if (!t.startsWith('-') || t === '-') break
    if (t.startsWith('--')) {
      i += !t.includes('=') && withArg.has(t) ? 2 : 1
      continue
    }
    let consumesNext = false
    for (let k = 1; k < t.length; k++) {
      const opt = `-${t[k]}`
      if (withArg.has(opt)) {
        if (k === t.length - 1) consumesNext = true
        break
      }
    }
    i += consumesNext ? 2 : 1
  }
  return i
}

/** Prefixo do `env`: assume atribuições e opções; devolve também o texto de `-S` se houver. */
function skipEnv(tokens, i) {
  while (i < tokens.length) {
    const t = tokens[i]
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      i++
      continue
    }
    if (t === '--') return { i: i + 1, split: null }
    if (!t.startsWith('-') || t === '-') break
    if (t.startsWith('--')) {
      if (t === '--split-string') return { i: i + 2, split: tokens[i + 1] ?? '' }
      if (t.startsWith('--split-string=')) return { i: i + 1, split: t.slice('--split-string='.length) }
      if (['--unset', '--chdir', '--argv0'].includes(t)) {
        i += 2
        continue
      }
      i++
      continue
    }
    let consumesNext = false
    let split = null
    let splitNext = false
    for (let k = 1; k < t.length; k++) {
      const ch = t[k]
      if (ch === 'S') {
        const rest = t.slice(k + 1)
        if (rest) split = rest
        else splitNext = true
        break
      }
      if ('uCa'.includes(ch)) {
        if (k === t.length - 1) consumesNext = true
        break
      }
    }
    if (splitNext) return { i: i + 2, split: tokens[i + 1] ?? '' }
    if (split !== null) return { i: i + 1, split }
    i += consumesNext ? 2 : 1
  }
  return { i, split: null }
}

function shellCommand(tokens, i) {
  for (let j = i + 1; j < tokens.length; j++) {
    const t = tokens[j]
    if (t === '--') return null
    if (t === '-o' || t === '+o') {
      j++
      continue
    }
    if (t.startsWith('-') && t !== '-') {
      if (t === '--command' || (!t.startsWith('--') && t.includes('c'))) return tokens[j + 1] ?? null
      continue
    }
    break
  }
  return null
}

/** Procura `-c`/`--command` em qualquer posição (o `su` aceita opções depois do usuário). */
function shellCommandLoose(tokens, i) {
  for (let j = i + 1; j < tokens.length; j++) {
    const t = tokens[j]
    if (t === '--command') return tokens[j + 1] ?? null
    if (t.startsWith('-') && !t.startsWith('--') && t.length > 1 && t.slice(1).includes('c')) return tokens[j + 1] ?? null
  }
  return null
}

function printfText(parts) {
  if (!parts.length) return null
  const fmt = parts[0]
  const args = parts.slice(1)
  if (!fmt.includes('%')) return fmt
  let out = ''
  let ai = 0
  for (let pass = 0; pass < 8; pass++) {
    const before = ai
    let i = 0
    while (i < fmt.length) {
      const c = fmt[i]
      if (c === '%' && i + 1 < fmt.length) {
        if (fmt[i + 1] === '%') {
          out += '%'
          i += 2
          continue
        }
        let j = i + 1
        while (j < fmt.length && /[-+ #0-9.]/.test(fmt[j])) j++
        if (j < fmt.length && /[sdqbciouxXeEfFgGaA]/.test(fmt[j])) {
          out += ai < args.length ? args[ai++] : ''
          i = j + 1
          continue
        }
      }
      out += c
      i++
    }
    if (ai >= args.length || ai === before) break
  }
  return out
}

function printedText(tokens) {
  const head = baseOf(tokens[0] ?? '')
  if (head !== 'echo' && head !== 'printf') return null
  let i = 1
  if (head === 'echo') {
    while (/^-[neE]+$/.test(tokens[i] ?? '')) i++
    const parts = tokens.slice(i)
    return parts.length ? parts.join(' ') : null
  }
  if (tokens[i] === '--') i++
  return printfText(tokens.slice(i))
}

const joinTokens = (tokens) => tokens.map((tok) => (/[\s;&|'"()<>]/.test(tok) ? JSON.stringify(tok) : tok)).join(' ')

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

function checkGit(sub, rest, current) {
  const onProtected = PROTECTED.includes(current)
  if (sub === 'push') {
    const why = checkPush(rest, current)
    if (why) return `${why}. Envie uma feature/* e abra o PR.`
  } else if (['commit', 'merge', 'cherry-pick', 'revert', 'am'].includes(sub) && onProtected) {
    return `git ${sub} em ${current}. Trabalhe numa feature/* saída de develop.`
  } else if (sub === 'pull' && onProtected && !rest.includes('--ff-only')) {
    return `git pull em ${current} sem --ff-only pode criar commit de merge.`
  }
  return null
}

const SWITCH_NAMED = new Set(['-b', '-B', '-c', '-C', '--orphan', '--create', '--force-create'])
const SWITCH_OTHER_ARG = new Set(['--conflict', '--pathspec-from-file', '-U', '--unified'])

/** Branch para onde `git switch/checkout` leva no mesmo comando ('' quando não dá para saber). */
function switchTarget(sub, rest) {
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]
    if (t === '--') return ''
    if ((sub === 'switch' && (t === '-d' || t === '--detach')) || (sub === 'checkout' && t === '--detach')) return ''
    for (const opt of ['-b', '-B', '-c', '-C']) {
      if (t.startsWith(opt) && t.length > 2) return t.slice(2)
    }
    for (const opt of ['--orphan=', '--create=', '--force-create=']) {
      if (t.startsWith(opt)) return t.slice(opt.length)
    }
    if (SWITCH_NAMED.has(t)) {
      const name = rest[i + 1]
      return name && name !== '-' ? name : ''
    }
    if (SWITCH_OTHER_ARG.has(t)) {
      i++
      continue
    }
    if (t.startsWith('-')) continue
    if (sub === 'checkout' && rest.slice(i + 1).includes('--')) return ''
    return t
  }
  return ''
}

function applyGit(sub, rest, gitDir, branchAt, overrides) {
  if (sub === 'switch' || sub === 'checkout') {
    const target = switchTarget(sub, rest)
    if (PROTECTED.includes(target)) overrides.set(gitDir, target)
    return null
  }
  return checkGit(sub, rest, branchAt(gitDir))
}

/**
 * Devolve o motivo do bloqueio ou null. `branchOf(dir)` devolve a branch atual
 * de uma pasta ('' se não for repositório ou estiver em HEAD solto).
 */
export function check(command, cwd, branchOf) {
  const segments = tokenize(command)
  let dir = cwd
  const overrides = new Map()
  const branchAt = (d) => (overrides.has(d) ? overrides.get(d) : branchOf(d))
  for (let si = 0; si < segments.length; si++) {
    const { tokens } = segments[si]
    let i = 0
    while (i < tokens.length) {
      const t = tokens[i]
      const base = baseOf(t)
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
        i++
      } else if (base === 'env') {
        const env = skipEnv(tokens, i + 1)
        if (env.split !== null) {
          const why = check([env.split, ...tokens.slice(env.i)].join(' '), dir, branchAt)
          if (why) return why
          i = tokens.length
        } else i = env.i
      } else if (base === 'sudo') {
        i = skipOptions(tokens, i + 1, SUDO_OPTS_WITH_ARG)
      } else if (base === 'doas') {
        i = skipOptions(tokens, i + 1, DOAS_OPTS_WITH_ARG)
      } else if (base === 'time') {
        i = skipOptions(tokens, i + 1, TIME_OPTS_WITH_ARG)
      } else if (base === 'command' || base === 'builtin') {
        i = skipOptions(tokens, i + 1, new Set())
      } else if (base === 'exec') {
        i = skipOptions(tokens, i + 1, EXEC_OPTS_WITH_ARG)
      } else if (base === 'nice') {
        i = skipOptions(tokens, i + 1, NICE_OPTS_WITH_ARG)
      } else if (base === 'nohup' || base === '{' || base === '!' || base === 'setsid') {
        i++
      } else if (base === 'stdbuf') {
        i = skipOptions(tokens, i + 1, STDBUF_OPTS_WITH_ARG)
      } else if (base === 'timeout') {
        i = skipOptions(tokens, i + 1, TIMEOUT_OPTS_WITH_ARG) + 1
      } else if (base === 'xargs') {
        const j = skipOptions(tokens, i + 1, XARGS_OPTS_WITH_ARG)
        const rest = tokens.slice(j)
        if (rest.length) {
          const why = check(joinTokens(rest), dir, branchAt)
          if (why) return why
        }
        i = tokens.length
      } else break
    }
    const head = tokens[i]
    if (head === undefined) continue
    const base = baseOf(head)

    if (base === 'cd') {
      const target = tokens[i + 1] === '--' ? tokens[i + 2] : tokens[i + 1]
      if (target && target !== '-') dir = resolve(dir, target)
      continue
    }
    if (base === 'find') {
      for (let k = i + 1; k < tokens.length; k++) {
        if (!['-exec', '-execdir', '-ok', '-okdir'].includes(tokens[k])) continue
        let end = k + 1
        while (end < tokens.length && tokens[end] !== ';' && tokens[end] !== '+') end++
        const subTokens = tokens.slice(k + 1, end)
        if (subTokens.length) {
          const why = check(joinTokens(subTokens), dir, branchAt)
          if (why) return why
        }
        k = end
      }
      continue
    }
    if (base === 'watch') {
      const j = skipOptions(tokens, i + 1, WATCH_OPTS_WITH_ARG)
      const rest = tokens.slice(j)
      if (rest.length) {
        const why = check(rest.length === 1 ? rest[0] : joinTokens(rest), dir, branchAt)
        if (why) return why
      }
      continue
    }
    if (base === 'su') {
      const inner = shellCommandLoose(tokens, i)
      if (inner) {
        const why = check(inner, dir, branchAt)
        if (why) return why
      }
      continue
    }
    if (SHELLS.has(base)) {
      const inner = shellCommand(tokens, i)
      if (inner) {
        const why = check(inner, dir, branchAt)
        if (why) return why
        continue
      }
      for (let k = i + 1; k < tokens.length; k++) {
        const tk = tokens[k]
        if (tk === '<<<') {
          if (tokens[k + 1]) {
            const why = check(tokens[k + 1], dir, branchAt)
            if (why) return why
          }
          break
        }
        if (tk.startsWith('<<<')) {
          const why = check(tk.slice(3), dir, branchAt)
          if (why) return why
          break
        }
      }
      const prev = segments[si - 1]
      if (prev && (prev.after === '|' || prev.after === '|&')) {
        const text = printedText(prev.tokens)
        if (text) {
          const why = check(text, dir, branchAt)
          if (why) return why
        }
      }
      continue
    }
    if (base === 'eval') {
      if (i + 1 < tokens.length) {
        const why = check(tokens.slice(i + 1).join(' '), dir, branchAt)
        if (why) return why
      }
      continue
    }
    if (base === 'gh') {
      let j = i + 1
      while (j < tokens.length && tokens[j].startsWith('-')) j += GH_OPTS_WITH_ARG.has(tokens[j]) ? 2 : 1
      if (tokens[j] === 'pr' && tokens[j + 1] === 'merge') return 'gh pr merge: quem aprova e faz o merge é o usuário'
      continue
    }
    if (base !== 'git') continue

    let gitDir = dir
    let j = i + 1
    const aliases = new Map()
    const addAlias = (spec) => {
      const alias = /^alias\.([^=]+)=(.*)$/s.exec(spec)
      if (alias) aliases.set(alias[1], alias[2])
    }
    while (j < tokens.length) {
      const t = tokens[j]
      if (t === '-C' && tokens[j + 1]) {
        gitDir = resolve(gitDir, tokens[j + 1])
        j += 2
      } else if (t.startsWith('-C') && t.length > 2) {
        gitDir = resolve(gitDir, t.slice(2))
        j++
      } else if (t === '-c' && tokens[j + 1]) {
        addAlias(tokens[j + 1])
        j += 2
      } else if (t.startsWith('-c') && t.length > 2) {
        addAlias(t.slice(2))
        j++
      } else if (GIT_OPTS_WITH_ARG.has(t)) j += 2
      else if (t.startsWith('-')) j++
      else break
    }
    let sub = tokens[j]
    let rest = tokens.slice(j + 1)
    if (sub && aliases.has(sub)) {
      const value = aliases.get(sub)
      if (value.startsWith('!')) {
        const why = check(`${value.slice(1)} ${rest.join(' ')}`, gitDir, branchAt)
        if (why) return why
        continue
      }
      const expanded = parse(value)[0] ?? []
      sub = expanded[0]
      rest = [...expanded.slice(1), ...rest]
      if (sub) {
        const why = applyGit(sub, rest, gitDir, branchAt, overrides)
        if (why) return why
      }
      continue
    }
    if (sub) {
      const why = applyGit(sub, rest, gitDir, branchAt, overrides)
      if (why) return why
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
