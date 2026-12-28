import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'

import { recordLessons, validateLesson, lessonId, lessonsPath } from './lessons.mjs'
import { withLock } from './lock.mjs'

describe('withLock', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rthk-lock-'))
  after(() => rmSync(dir, { recursive: true, force: true }))

  test('devolve o resultado de fn e cria/remove o arquivo .lock', () => {
    const f = join(dir, 'a.txt')
    let existedDuringFn = false
    const result = withLock(f, () => {
      existedDuringFn = existsSync(`${f}.lock`)
      return 7
    })
    assert.equal(result, 7)
    assert.equal(existedDuringFn, true)
    assert.equal(existsSync(`${f}.lock`), false)
  })

  test('toma trava vencida com pid morto e remove o .lock', () => {
    const f = join(dir, 'b.txt')
    writeFileSync(`${f}.lock`, JSON.stringify({ pid: 999999999, until: Date.now() - 1000, token: 'antigo' }))
    let ran = false
    withLock(f, () => { ran = true })
    assert.equal(ran, true)
    assert.equal(existsSync(`${f}.lock`), false)
  })

  test('trava vencida com pid vivo estoura waitMs e lança trava ocupada sem rodar fn', () => {
    const f = join(dir, 'c.txt')
    writeFileSync(`${f}.lock`, JSON.stringify({ pid: process.pid, until: Date.now() - 1000, token: 'vivo' }))
    let ran = false
    assert.throws(() => withLock(f, () => { ran = true }, { waitMs: 100 }), /trava ocupada/)
    assert.equal(ran, false)
  })

  test('lições com trava de outro dono: recordLessons e validateLesson lançam sem gravar', () => {
    const d = mkdtempSync(join(dir, 'licoes-'))
    const file = lessonsPath(d)
    const licao = { tipo: 'decisao', texto: 'antiga' }
    const antes = `${JSON.stringify(licao)}\n`
    writeFileSync(file, antes)
    writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token: 'outro' }))
    assert.throws(() => recordLessons(d, { status: 'done', rulings: ['nova'] }), /trava ocupada/)
    assert.equal(readFileSync(file, 'utf8'), antes)
    assert.throws(() => validateLesson(d, lessonId(licao), 'conferido'), /trava ocupada/)
    assert.equal(readFileSync(file, 'utf8'), antes)
  })

  test('60 gravações concorrentes de 6 processos não perdem linhas no attest.jsonl', { timeout: 60000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rthk-attest-'))
    try {
      const url = new URL('./evidence.mjs', import.meta.url).href
      const processos = Array.from({ length: 6 }, (_, p) => {
        const codigo = `
          import { appendAttestation } from ${JSON.stringify(url)}
          for (let i = 0; i < 10; i++) {
            appendAttestation(${JSON.stringify(dir)}, { tipo: 'teste', p: ${p}, i, snapshot: 'teste-' + ${p} + '-' + i })
          }
        `
        return new Promise((resolve, reject) => {
          const child = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'ignore', 'pipe'] })
          let stderr = ''
          child.stderr.on('data', (chunk) => { stderr += chunk })
          child.on('error', reject)
          child.on('close', (code) => {
            if (code === 0) resolve()
            else reject(new Error(`processo ${p} saiu com código ${code}: ${stderr}`))
          })
        })
      })
      await Promise.all(processos)
      const linhas = readFileSync(join(dir, 'attest.jsonl'), 'utf8').split('\n').filter(Boolean)
      assert.equal(linhas.length, 60)
      for (const linha of linhas) assert.equal(typeof JSON.parse(linha), 'object')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
