import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const espera = new Int32Array(new SharedArrayBuffer(4))

function lerTrava(lock) {
  try {
    const data = JSON.parse(readFileSync(lock, 'utf8'))
    if (typeof data.pid !== 'number' || typeof data.until !== 'number') return null
    return data
  } catch {
    return null
  }
}

function pidVivo(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

/** Só libera a trava se o prazo venceu e o dono morreu, ou se está ilegível e velha. */
function abandonada(lock, data, ttlMs) {
  if (data) return data.until <= Date.now() && !pidVivo(data.pid)
  try {
    return Date.now() - statSync(lock).mtimeMs > ttlMs
  } catch {
    return false
  }
}

function tentarTomar(lock, token, ttlMs) {
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, until: Date.now() + ttlMs, token }), { flag: 'wx' })
    return true
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
    return false
  }
}

/** Arquivo de arbitragem para duas tarefas não tomarem a mesma trava abandonada. */
function criarSteal(steal, ttlMs) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      writeFileSync(steal, '', { flag: 'wx' })
      return true
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      try {
        if (Date.now() - statSync(steal).mtimeMs <= ttlMs) return false
        unlinkSync(steal)
      } catch {
        return false
      }
    }
  }
  return false
}

function tomarAbandonada(lock, token, ttlMs) {
  const steal = `${lock}.steal`
  if (!criarSteal(steal, ttlMs)) return false
  try {
    const data = lerTrava(lock)
    if (!abandonada(lock, data, ttlMs)) return false
    unlinkSync(lock)
    process.stderr.write('rthk: trava abandonada tomada\n')
    return tentarTomar(lock, token, ttlMs)
  } catch {
    return false
  } finally {
    try {
      unlinkSync(steal)
    } catch {}
  }
}

export function withLock(file, fn, { ttlMs = 10000, waitMs = 3000 } = {}) {
  const lock = `${file}.lock`
  mkdirSync(dirname(lock), { recursive: true })
  const token = randomUUID()
  const inicio = Date.now()
  let pid = '?'

  while (!tentarTomar(lock, token, ttlMs)) {
    const data = lerTrava(lock)
    if (data) pid = data.pid
    if (abandonada(lock, data, ttlMs) && tomarAbandonada(lock, token, ttlMs)) break
    if (Date.now() - inicio >= waitMs) {
      throw new Error(`trava ocupada: ${lock} (pid ${pid})`)
    }
    Atomics.wait(espera, 0, 0, 20)
  }

  try {
    return fn()
  } finally {
    try {
      if (lerTrava(lock)?.token === token) unlinkSync(lock)
    } catch {}
  }
}
