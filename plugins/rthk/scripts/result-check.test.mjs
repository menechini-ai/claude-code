import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'

import { checkResult, run } from './result-check.mjs'

const base = { agent: 'rthk:developer', changed: ['a.js'], commands: [{ command: 'cd x && node --test', ok: true }] }
const result = { status: 'done', files: ['a.js'], tests: [{ command: 'node --test', result: 'ok' }], unverified: [] }
const check = (over = {}, extra = {}) => checkResult({ ...base, ...extra, result: { ...result, ...over } })

describe('resultado declarado', () => {
  test('o que bate não tem problema', () => assert.deepEqual(check(), []))

  test('sem bloco, arquivo fora do diff ou fora do permitido reprova', () => {
    assert.match(checkResult({ ...base, result: null })[0], /bloco JSON/)
    assert.match(check({ files: ['b.js'] }).join(), /não está no diff/)
    assert.match(check({}, { allowed: ['c.js'] }).join(), /fora dos arquivos permitidos/)
  })

  test('comando que não rodou ou que falhou reprova', () => {
    assert.match(check({ tests: [{ command: 'npm test', result: 'ok' }] }).join(), /não foi visto/)
    assert.match(check({}, { commands: [{ command: 'node --test', ok: false }] }).join(), /última execução falhou/)
  })

  test('quem não escreve não pode declarar arquivo', () => {
    assert.match(check({}, { agent: 'rthk:reviewer' }).join(), /não escreve/)
  })

  test('lê o histórico da missão atual no disco', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-res-'))
    execFileSync('git', ['-C', root, 'init', '-qb', 'main'])
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base'])
    const dir = join(root, '.rethinking')
    const folder = join(dir, 'missions', '20260101000000')
    mkdirSync(join(folder, 'resultados'), { recursive: true })
    writeFileSync(join(root, 'a.js'), 'export {}\n')
    writeFileSync(join(dir, 'missions', 'current.json'), JSON.stringify({ id: '20260101000000' }))
    writeFileSync(join(folder, 'events.jsonl'), `${JSON.stringify({ type: 'command', id: 'x1', command: 'node --test', ok: true })}\nquebrada\n`)
    writeFileSync(join(folder, 'resultados', 'x1.json'), JSON.stringify({ id: 'x1', agent: 'rthk:developer', result: { ...result, files: [join(root, 'a.js')] } }))
    assert.deepEqual(run(dir).agents[0].problems, [])
    assert.match(run(dir, { agent: 'zz' }).error, /sem resultado/)
  })

  test('sem branch base, devolve o motivo no erro', () => {
    const root = mkdtempSync(join(tmpdir(), 'rthk-res-sem-base-'))
    const git = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    git('init', '-qb', 'trunk')
    git('commit', '-qm', 'base', '--allow-empty')
    git('switch', '-c', 'feature/x')
    mkdirSync(join(root, 'src', 'auth'), { recursive: true })
    writeFileSync(join(root, 'src', 'auth', 'login.js'), 'export const a = 1\n')
    git('add', '.')
    git('commit', '-qm', 'auth')
    const dir = join(root, '.rethinking')
    const folder = join(dir, 'missions', '20260101000000')
    mkdirSync(join(folder, 'resultados'), { recursive: true })
    writeFileSync(join(dir, 'missions', 'current.json'), JSON.stringify({ id: '20260101000000' }))
    writeFileSync(join(folder, 'resultados', 'x1.json'), JSON.stringify({ id: 'x1', agent: 'rthk:developer', result: { ...result, files: [join(root, 'src/auth/login.js')] } }))
    assert.match(run(dir).error ?? '', /sem branch base/)
  })
})
