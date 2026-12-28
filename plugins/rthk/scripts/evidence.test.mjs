import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { attest } from './attest.mjs'
import { run } from './checklist.mjs'
import { digestVerifications, isProjectMissionDir, readAttestations, snapshot } from './evidence.mjs'

const EXAMPLE = fileURLToPath(new URL('../examples/missao-boa', import.meta.url))
const ATTEST = fileURLToPath(new URL('./attest.mjs', import.meta.url))
const dirs = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const git = (root, ...args) => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

const project = () => {
  const root = mkdtempSync(join(tmpdir(), 'rthk-attest-'))
  dirs.push(root)
  mkdirSync(join(root, '.rethinking', 'plan'), { recursive: true })
  for (const f of ['mission.json', 'plan/ficha-202612170900.md', 'plan/spec-202612170900.md', 'plan/review-202612170900.md']) {
    copyFileSync(join(EXAMPLE, f), join(root, '.rethinking', f))
  }
  writeFileSync(join(root, '.gitignore'), '.rethinking/\n')
  writeFileSync(join(root, 'app.txt'), 'um\n')
  git(root, 'init', '-q', '-b', 'feature/x')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base')
  return { root, dir: join(root, '.rethinking') }
}

describe('snapshot do diff', () => {
  test('não mexe no índice real e não muda quando o mesmo conteúdo é commitado', () => {
    const { root, dir } = project()
    writeFileSync(join(root, 'novo.txt'), 'conteúdo\n')
    const before = snapshot(dir)
    assert.ok(before?.tree)
    assert.equal(git(root, 'diff', '--cached', '--name-only'), '', 'o índice real ficou intacto')
    assert.equal(git(root, 'status', '--porcelain'), '?? novo.txt')
    git(root, 'add', 'novo.txt')
    git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'novo')
    const after = snapshot(dir)
    assert.equal(after.tree, before.tree, 'commit do mesmo conteúdo mantém o snapshot')
    assert.notEqual(after.head, before.head)
  })
  test('mudar um arquivo rastreado muda o snapshot', () => {
    const { root, dir } = project()
    const a = snapshot(dir)
    writeFileSync(join(root, 'app.txt'), 'dois\n')
    const b = snapshot(dir)
    assert.notEqual(a.tree, b.tree)
  })
  test('só se aplica a .rethinking na raiz de um repositório Git', () => {
    const { root, dir } = project()
    assert.equal(isProjectMissionDir(dir), true)
    const solto = mkdtempSync(join(tmpdir(), 'rthk-solto-'))
    dirs.push(solto)
    mkdirSync(join(solto, '.rethinking'))
    assert.equal(isProjectMissionDir(join(solto, '.rethinking')), false)
    assert.equal(isProjectMissionDir(join(root, '.rethinking', 'plan')), false)
  })
})

describe('atestado e checklist', () => {
  test('done sem atestado reprova; atestar libera e mantém a nota 100', () => {
    const { dir } = project()
    const sem = run(dir)
    assert.equal(sem.ok, false)
    assert.ok(sem.nota < 100, 'o gate sem atestado também derruba a nota')
    const item = sem.items.find((i) => i.id === 'missao-valida')
    assert.ok(item.problems.some((p) => p.includes('sem atestado')))
    assert.equal(run(dir, { evidence: false }).ok, true)

    const a = attest(dir, { now: '2026-01-01T00:00:00.000Z' })
    assert.equal(a.ok, true, a.reason)
    assert.equal(a.veredito, 'PASS')
    assert.equal(a.checklistOk, true)
    assert.equal(readAttestations(dir).length, 1)
    const com = run(dir)
    assert.equal(com.ok, true)
    assert.equal(com.nota, 100)
    assert.equal(com.aplicaveis, 6)
  })
  test('editar o diff depois invalida o atestado e exige revisão nova', () => {
    const { root, dir } = project()
    assert.equal(attest(dir).ok, true)
    writeFileSync(join(root, 'app.txt'), 'mudou depois\n')
    const drift = run(dir)
    assert.equal(drift.ok, false)
    const item = drift.items.find((i) => i.id === 'missao-valida')
    assert.ok(item.problems.some((p) => p.includes('diff mudou depois do último atestado')))
    const refused = attest(dir)
    assert.equal(refused.ok, false)
    assert.match(refused.reason, /revisão é a mesma/)
    assert.equal(readAttestations(dir).length, 1)
  })
  test('revisão nova permite novo atestado e volta a passar', () => {
    const { root, dir } = project()
    assert.equal(attest(dir).ok, true)
    writeFileSync(join(root, 'app.txt'), 'mudou\n')
    const review = join(dir, 'plan', 'review-202612170900.md')
    writeFileSync(review, `${readFileSync(review, 'utf8')}\n<!-- rodada 2 -->\n`)
    const a = attest(dir)
    assert.equal(a.ok, true, a.reason)
    assert.equal(readAttestations(dir).length, 2)
    assert.equal(run(dir).ok, true)
  })
  test('mexer na revisão ou nas verificações depois invalida o atestado', () => {
    const { dir } = project()
    assert.equal(attest(dir).ok, true)
    const review = join(dir, 'plan', 'review-202612170900.md')
    writeFileSync(review, `${readFileSync(review, 'utf8')}\n<!-- editada -->\n`)
    const r1 = run(dir)
    assert.ok(r1.items.find((i) => i.id === 'missao-valida').problems.some((p) => p.includes('revisão mudou')))
    assert.equal(attest(dir).ok, true, 'revisão nova pode ser atestada')
    const missionFile = join(dir, 'mission.json')
    const m = JSON.parse(readFileSync(missionFile, 'utf8'))
    m.verificacoes[0].comando = 'node --test --experimental-test-coverage'
    writeFileSync(missionFile, JSON.stringify(m, null, 2))
    const r2 = run(dir)
    assert.ok(r2.items.find((i) => i.id === 'missao-valida').problems.some((p) => p.includes('verificações mudaram')))
    assert.notEqual(digestVerifications(m.verificacoes), digestVerifications(JSON.parse(readFileSync(join(EXAMPLE, 'mission.json'), 'utf8')).verificacoes))
  })
  test('mexer no checklist (sem tocar no diff) também invalida', () => {
    const { dir } = project()
    assert.equal(attest(dir).ok, true)
    const missionFile = join(dir, 'mission.json')
    const m = JSON.parse(readFileSync(missionFile, 'utf8'))
    m.requests[0].onde = ''
    writeFileSync(missionFile, JSON.stringify(m, null, 2))
    const r = run(dir)
    const problems = r.items.find((i) => i.id === 'missao-valida').problems
    assert.ok(problems.some((p) => p.includes('checklist mudou depois do atestado')))
  })
  test('recusa atestar missão que ainda não está done ou com revisão FAIL', () => {
    const { root, dir } = project()
    const missionFile = join(dir, 'mission.json')
    const m = JSON.parse(readFileSync(missionFile, 'utf8'))
    writeFileSync(missionFile, JSON.stringify({ ...m, status: 'running' }))
    assert.match(attest(dir).reason, /precisa estar done/)
    writeFileSync(missionFile, JSON.stringify(m))
    const review = join(dir, 'plan', 'review-202612170900.md')
    writeFileSync(review, readFileSync(review, 'utf8').replace('- Veredito: PASS', '- Veredito: FAIL-IMPL'))
    assert.match(attest(dir).reason, /não tem veredito PASS/)
    writeFileSync(join(root, 'x'), '')
    assert.equal(attest(join(root, 'nao-existe')).ok, false)
  })
  test('CLI atesta e devolve 1 quando recusa', () => {
    const { root, dir } = project()
    const ok = spawnSync('node', [ATTEST, dir, '--json'], { encoding: 'utf8' })
    assert.equal(ok.status, 0, ok.stderr)
    assert.equal(JSON.parse(ok.stdout).ok, true)
    writeFileSync(join(root, 'app.txt'), 'depois\n')
    const bad = spawnSync('node', [ATTEST, dir], { encoding: 'utf8' })
    assert.equal(bad.status, 1)
    assert.match(bad.stderr, /revisão é a mesma/)
    const usage = spawnSync('node', [ATTEST, '--x'], { encoding: 'utf8' })
    assert.equal(usage.status, 2)
  })
})
