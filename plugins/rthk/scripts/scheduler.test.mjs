import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { schedule } from './scheduler.mjs'

const tarefa = (id, files = [`src/${id}.js`], depends = []) => ({ id, depends, files })
const agendar = (tasks, { states = {}, records = [], max = 10 } = {}) => schedule({ tasks, states, records, max })
const motivo = (r, id) => r.waiting.find((w) => w.id === id)?.reason ?? ''

describe('schedule', () => {
  test('T1: tarefa que depende de outra pendente espera por dependência; done libera e sai da lista', () => {
    const tasks = [tarefa('1'), tarefa('2', ['src/2.js'], ['1'])]

    const antes = agendar(tasks)
    assert.deepEqual(antes.ready, ['1'])
    assert.match(motivo(antes, '2'), /depend/i)

    const depois = agendar(tasks, { states: { 1: 'done' } })
    assert.deepEqual(depois.ready, ['2'])
    assert.deepEqual(depois.waiting, [])
  })

  test('T1: arquivo em comum com worktree pendente faz esperar', () => {
    const r = agendar([tarefa('2', ['src/a.js']), tarefa('3', ['src/b.js'])], { records: [{ id: '1', files: ['src/a.js'] }] })

    assert.deepEqual(r.ready, ['3'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
  })

  test('T1: acima de max espera sem vaga', () => {
    const r = agendar([tarefa('1'), tarefa('2')], { max: 1 })

    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /sem vaga/i)
  })

  test('T1: tarefa sem arquivos não fica pronta', () => {
    const r = agendar([tarefa('1', [])])

    assert.deepEqual(r.ready, [])
    assert.match(motivo(r, '1'), /sem arquivos/i)
  })

  test('T2: entre duas prontas com o mesmo arquivo, só uma sai', () => {
    const r = agendar([tarefa('1', ['src/a.js']), tarefa('2', ['src/a.js'])])

    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
  })

  test('T2: sai primeiro a de maior cadeia de dependentes; empate pelo menor id', () => {
    const tasks = [
      tarefa('10'),
      tarefa('2'),
      tarefa('3'),
      tarefa('4', ['src/4.js'], ['3']),
      tarefa('5', ['src/5.js'], ['4']),
    ]

    assert.deepEqual(agendar(tasks).ready, ['3', '2', '10'])
  })
})

describe('schedule: normalização de caminhos', () => {
  test('trata ./, // e \\ como o mesmo arquivo na interseção e no registro', () => {
    const r = agendar([tarefa('1', ['./src/a.js']), tarefa('2', ['src//a.js']), tarefa('3', ['src\\a.js'])])
    assert.deepEqual(r.ready, ['1'])
    assert.match(motivo(r, '2'), /arquivo.*comum/i)
    assert.match(motivo(r, '3'), /arquivo.*comum/i)

    const comRegistro = agendar([tarefa('1', ['./src/a.js'])], { records: [{ id: '9', files: ['src/a.js'] }] })
    assert.deepEqual(comRegistro.ready, [])
    assert.match(motivo(comRegistro, '1'), /arquivo.*comum/i)
  })
})
