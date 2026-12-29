import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { diff, handle, snapshot } from './sync.mjs'

import { lessonId, validateLesson } from './lessons.mjs'
const dirs = []
const project = (mission) => {
  const cwd = mkdtempSync(join(tmpdir(), 'rthk-sync-'))
  dirs.push(cwd)
  mkdirSync(join(cwd, '.rethinking'))
  if (mission) writeFileSync(join(cwd, '.rethinking', 'mission.json'), JSON.stringify(mission))
  return cwd
}
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const mission = (over = {}) => ({
  goal: 'g', status: 'running', phase: 'verde',
  tasks: [{ id: '1', title: 'a', agent: 'developer', state: 'running' }],
  ...over,
})
const ctx = (r) => r?.hookSpecificOutput?.additionalContext ?? ''
const agentDone = (cwd, type = 'rthk:developer') => handle({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: type }, cwd })
const wrote = (cwd) => handle({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: join(cwd, '.rethinking', 'mission.json') }, cwd })

describe('diff', () => {
  test('aponta tarefa, fase e status', () => {
    const a = snapshot(mission())
    const b = snapshot(mission({ phase: 'validacao', status: 'done', tasks: [{ id: '1', title: 'a', state: 'done' }] }))
    assert.deepEqual(diff(a, b), ['status running → done', 'fase verde → validacao', 'tarefa 1 running → done'])
  })
})

describe('SessionStart', () => {
  test('sem missão, lembra do enxame', () => assert.match(ctx(handle({ hook_event_name: 'SessionStart', cwd: project() })), /rthk:run/))
  test('com missão, resume e manda retomar', () => assert.match(ctx(handle({ hook_event_name: 'SessionStart', cwd: project(mission()) })), /missão em andamento.*fase verde/))
})

describe('SessionStart com projeto', () => {
  const SCRIPT = fileURLToPath(new URL('./project.mjs', import.meta.url))
  const projectCmd = (cwd, ...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  }
  const start = (cwd) => ctx(handle({ hook_event_name: 'SessionStart', cwd }))
  const SEM_PROJETO =
    'rthk: tarefa grande (mais de 2 arquivos, interface pública, dados ou CI) segue o fluxo do skill rthk:run, com os agentes rthk:architect, developer, tester, reviewer e security, sem esperar o usuário pedir. ' +
    'Tarefa pequena é feita direto. Com missão, mantenha .rethinking/mission.json (Write, arquivo inteiro) a cada fase, tarefa ou status que mudar.'

  for (const [caso, m, atual] of [['sem missão', undefined, /rthk:run/], ['com missão', mission(), /missão em andamento/]]) {
    test(`T10: ${caso}, o contexto traz objetivo, foco e decisão gravados por outros processos`, () => {
      const cwd = project(m)
      projectCmd(cwd, 'init', '--nome', 'x')
      projectCmd(cwd, 'objetivo', 'retomar o trabalho longo', '--pronto', 'contexto volta sozinho')
      projectCmd(cwd, 'foco', 'o1')
      projectCmd(cwd, 'decisao', 'log é a fonte', '--origem', 'design')

      const out = start(cwd)
      assert.match(out, atual)
      assert.match(out, /retomar o trabalho longo/)
      assert.match(out, /contexto volta sozinho/)
      assert.match(out, /log é a fonte/)
    })

    test(`T11: ${caso}, projeto ilegível mantém o texto atual e avisa`, () => {
      const cwd = project(m)
      const antes = start(cwd)
      mkdirSync(join(cwd, '.rethinking', 'projects'))
      writeFileSync(join(cwd, '.rethinking', 'projects', 'current.json'), '{')

      const out = start(cwd)
      assert.ok(out.startsWith(antes), out)
      assert.match(out.slice(antes.length), /projeto ilegível/)
    })
  }

  test('com projeto, a confirmação vale só para retomada e pedidos novos seguem normais', () => {
    const cwd = project()
    projectCmd(cwd, 'init', '--nome', 'x')
    const out = start(cwd)
    assert.match(out, /Antes de despachar agente para retomar trabalho do projeto, confirme com o usuário o que retomar; pedidos novos seguem normais\./)
    assert.doesNotMatch(out, /Não despache agente antes de o usuário decidir/)
  })

  test('T8: o resumo cita a delegação aberta, o estado e a missão importada', () => {
    const cwd = project()
    projectCmd(cwd, 'init', '--nome', 'x')
    projectCmd(cwd, 'objetivo', 'pedidos pela API', '--pronto', 'c')
    projectCmd(cwd, 'delegar', 'o1', '--owner', 'backend', '--resultado', 'rota de pedidos', '--criterio', 'lista', '--prova', 'node --test')
    const spec = join('.rethinking', 'plan', 'spec-202601010900.md')
    mkdirSync(join(cwd, '.rethinking', 'plan'))
    writeFileSync(join(cwd, spec), '- Status: confirmada\n- Delegação: d1\n\n## Tarefas\n- [ ] 1. Rota. — arquivos: src/api/a.js — depende de: nada — entrega: rota\n')
    const r = spawnSync(process.execPath, [SCRIPT, 'delegacao-missao', 'd1', '--spec', spec], { cwd, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const id = '20260103090000'
    mkdirSync(join(cwd, '.rethinking', 'missions', id), { recursive: true })
    for (const file of [['mission.json'], ['missions', id, 'mission.json']]) writeFileSync(join(cwd, '.rethinking', ...file), r.stdout)
    projectCmd(cwd, 'init', '--importar')

    const out = start(cwd)

    assert.match(out, /\bd1\b[^\n]*\bactive\b/)
    assert.ok(out.includes(id), out)
  })

  test('T11: sem projeto a saída não muda (guarda)', () => assert.equal(start(project()), SEM_PROJETO))
  test('com missão ativa e sem projeto o contexto não cita projeto', () => assert.doesNotMatch(start(project(mission())), /projeto/i))
})

describe('subagente terminou', () => {
  test('marca pendência e o Stop bloqueia', () => {
    const cwd = project(mission())
    assert.match(ctx(agentDone(cwd)), /rthk:developer terminou/)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }).decision, 'block')
    assert.equal(handle({ hook_event_name: 'Stop', cwd, stop_hook_active: true }), null)
  })
  test('agente de fora sem missão é ignorado', () => assert.equal(agentDone(project(), 'Explore'), null))
  test('agente rthk sem missão manda criar o arquivo', () => assert.match(ctx(agentDone(project())), /crie o arquivo/))
  test('Write do mission.json libera a pendência e relata mudanças', () => {
    const cwd = project(mission())
    wrote(cwd)
    agentDone(cwd)
    writeFileSync(join(cwd, '.rethinking', 'mission.json'), JSON.stringify(mission({ tasks: [{ id: '1', title: 'a', agent: 'developer', state: 'done' }] })))
    const out = ctx(wrote(cwd))
    assert.match(out, /tarefa 1 running → done/)
    assert.match(out, /Checklist: \d+\/100/)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }), null)
  })
  test('mission.json inválido pede regravar e mantém a pendência', () => {
    const cwd = project(mission())
    agentDone(cwd)
    writeFileSync(join(cwd, '.rethinking', 'mission.json'), '{')
    assert.match(ctx(wrote(cwd)), /inválido/)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }).decision, 'block')
  })
})

describe('UserPromptSubmit', () => {
  test('sem missão fica quieto', () => assert.equal(handle({ hook_event_name: 'UserPromptSubmit', cwd: project() }), null))
  test('missão ativa traz o resumo', () => assert.match(ctx(handle({ hook_event_name: 'UserPromptSubmit', cwd: project(mission()) })), /1 running/))
})

describe('lições de missões anteriores', () => {
  test('missão fechada registra lições e o SessionStart injeta as recentes', () => {
    const cwd = project(mission({ phase: 'entrega', status: 'done', result: 'ok', rulings: ['Decisão X — motivo Y'], notas: [80, 100] }))
    mkdirSync(join(cwd, '.rethinking', 'plan'), { recursive: true })
    writeFileSync(
      join(cwd, '.rethinking', 'plan', 'review-202601010900.md'),
      '# Revisão\n\n- Veredito: PASS\n\n## Achados\n[IMPORTANTE|alta] a.mjs:1 — corrija. Correção: x\n',
    )
    writeFileSync(join(cwd, '.rethinking', 'plan', 'spec-202601010900.md'), '# Spec\n\n- Branch: feature/x\n')
    const out = ctx(wrote(cwd))
    assert.match(out, /Lições: 3 nova\(s\) em \.rethinking\/licoes\.jsonl/)
    const stored = readFileSync(join(cwd, '.rethinking', 'licoes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.deepEqual(stored.map((l) => l.tipo).sort(), ['achado', 'decisao', 'resultado'])
    assert.equal(stored[0].branch, 'feature/x')
    const before = ctx(handle({ hook_event_name: 'SessionStart', cwd }))
    assert.match(before, /3 lição\(ões\) candidata/)
    assert.doesNotMatch(before, /Decisão X/)
    const decision = stored.find((l) => l.tipo === 'decisao')
    assert.ok(validateLesson(join(cwd, '.rethinking'), lessonId(decision), 'a.mjs:1'))
    const start = ctx(handle({ hook_event_name: 'SessionStart', cwd }))
    assert.match(start, /Lições validadas de missões anteriores/)
    assert.match(start, /Decisão X — motivo Y/)
    assert.match(start, /--licoes/)
    // regravar o mission.json não duplica lições
    const again = ctx(wrote(cwd))
    assert.doesNotMatch(again, /Lições: \d+ nova/)
    assert.equal(readFileSync(join(cwd, '.rethinking', 'licoes.jsonl'), 'utf8').trim().split('\n').length, 3)
  })
  test('missão em andamento não grava lições', () => {
    const cwd = project(mission({ rulings: ['ainda não fechou'] }))
    const out = ctx(wrote(cwd))
    assert.doesNotMatch(out, /Lições:/)
    assert.equal(existsSync(join(cwd, '.rethinking', 'licoes.jsonl')), false)
  })
})

describe('opencode', () => {
  const bash = (cwd, stdout) => handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node "/x/scripts/opencode.mjs" .rethinking/plan/tarefa-1.md' }, tool_response: { stdout }, cwd })
  test('429 manda a tarefa ao developer e deixa pendência', () => {
    const cwd = project(mission())
    const out = ctx(bash(cwd, JSON.stringify({ ok: false, fallback: true, reason: '429/limite: x', text: '' })))
    assert.match(out, /falhou \(429\/limite: x\).*rthk:developer/)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }).decision, 'block')
  })
  test('sucesso pede conferir os arquivos e aplicar', () => assert.match(ctx(bash(project(mission()), JSON.stringify({ ok: true, fallback: false, id: '1', files: ['a.ts'] }))), /a\.ts.*--apply 1/))
  test('apply com falha manda ao developer', () => assert.match(ctx(handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node x/scripts/opencode.mjs --apply 1' }, tool_response: { stdout: JSON.stringify({ ok: false, reason: 'não aplica' }) }, cwd: project(mission()) })), /apply falhou.*rthk:developer/))
  test('queda sem Stop limpo é avisada na próxima sessão', () => {
    const cwd = project(mission())
    bash(cwd, '{}')
    handle({ hook_event_name: 'Stop', cwd })
    handle({ hook_event_name: 'Stop', cwd, stop_hook_active: true })
    wrote(cwd)
    assert.match(ctx(handle({ hook_event_name: 'SessionStart', cwd })), /queda/)
  })
  test('saída ilegível manda conferir o status antes de refazer', () => assert.match(ctx(bash(project(mission()), 'lixo')), /não é o JSON esperado.*--status 1/))
  test('outro Bash é ignorado', () => assert.equal(handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: project(mission()) }), null))
})

describe('opencode em segundo plano ou cortado', () => {
  const run = (cwd, command, extra = {}, stdout = '') => handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command, ...extra }, tool_response: { stdout }, cwd })
  const cmd = 'node "/x/scripts/opencode.mjs" .rethinking/plan/tarefa-7.md'
  test('segundo plano não vira falha nem deixa pendência', () => {
    const cwd = project(mission())
    assert.match(ctx(run(cwd, cmd, { run_in_background: true }, 'iniciado')), /segundo plano.*Não passe.*--status 7/)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }), null)
  })
  test('saída cortada manda conferir o status antes de refazer', () => assert.match(ctx(run(project(mission()), cmd, {}, '')), /rode .*--status 7.*só com "fallback: true"/))
  test('status running manda esperar', () => assert.match(ctx(run(project(mission()), 'node x/scripts/opencode.mjs --status 7', {}, JSON.stringify({ status: 'running', id: '7' }))), /ainda está rodando.*não passe/i))
  test('status perdido manda ao developer', () => assert.match(ctx(run(project(mission()), 'node x/scripts/opencode.mjs --status 7', {}, JSON.stringify({ status: 'perdido', fallback: true, reason: 'cortado' }))), /não entregou.*rthk:developer/))
})

describe('opencode: só o comando que roda o script conta', () => {
  const run = (cwd, command) => handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: 'x' }, cwd })
  test('comando que só cita o caminho é ignorado', () => {
    const cwd = project(mission())
    assert.equal(run(cwd, 'grep -n opencode plugins/rthk/scripts/opencode.mjs'), null)
    assert.equal(run(cwd, "python3 - <<'EOF'\np='scripts/opencode.mjs'\nEOF"), null)
  })
  test('node com caminho entre aspas ou depois de cd ainda conta', () => {
    const cwd = project(mission())
    assert.match(ctx(run(cwd, 'node "/x/scripts/opencode.mjs" .rethinking/plan/tarefa-1.md')), /opencode/)
    assert.match(ctx(run(cwd, 'cd /p && node /x/scripts/opencode.mjs .rethinking/plan/tarefa-2.md')), /opencode/)
  })
})

describe('agente em segundo plano', () => {
  test('o lançamento não diz que terminou; o SubagentStop marca a pendência', () => {
    const cwd = project(mission())
    const launched = handle({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'rthk:developer' }, tool_response: { status: 'async_launched' }, cwd })
    assert.equal(launched, null)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }), null)
    assert.equal(handle({ hook_event_name: 'SubagentStop', agent_type: 'rthk:developer', cwd }), null)
    assert.equal(handle({ hook_event_name: 'Stop', cwd }).decision, 'block')
  })
})

describe('trava do .sync.json', () => {
  test('T14: trava de processo vivo faz o hook lançar "trava ocupada"', () => {
    const cwd = project(mission())
    writeFileSync(join(cwd, '.rethinking', '.sync.json.lock'), JSON.stringify({ pid: process.pid, until: Date.now() + 60000, token: 'outro' }))
    assert.throws(() => agentDone(cwd), /trava ocupada/)
  })
  test('T15: keptPending mantém a pendência posterior ao início e descarta a anterior', async () => {
    const { keptPending } = await import('./sync.mjs')
    assert.deepEqual(keptPending({ at: 200 }, 100), { at: 200 })
    assert.equal(keptPending({ at: 50 }, 100), null)
  })
})

describe('opencode: --discard e vários comandos no mesmo Bash', () => {
  const run = (command, stdout) => ctx(handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout }, cwd: project(mission()) }))
  const discard = 'node x/scripts/opencode.mjs --discard 1'
  const discarded = JSON.stringify({ ok: true, id: '1' })
  test('T16a: --discard bem-sucedido é relatado como descartado', () => {
    const out = run(discard, discarded)
    assert.match(out, /descartad/)
    assert.doesNotMatch(out, /aplicado/)
  })
  test('T16b: linha extra depois do JSON do --discard não vira "apply falhou"', () => assert.doesNotMatch(run(discard, `${discarded}\nOn branch x`), /apply falhou/))
  test('T16c: --discard que falha é relatado com o motivo', () => assert.match(run(discard, JSON.stringify({ ok: false, id: '1', reason: 'sobrou branch' })), /--discard falhou \(sobrou branch\)/))
  test('T17: dois --apply geram um relato por id, cada um com o próprio resultado', () => {
    const out = run(
      'node x/scripts/opencode.mjs --apply 1; node x/scripts/opencode.mjs --apply 2',
      [{ ok: true, id: '1' }, { ok: false, id: '2', reason: 'não aplica' }].map((r) => JSON.stringify(r)).join('\n'),
    )
    assert.match(out, /tarefa 1\b(?:(?!tarefa \d).)*aplicado/)
    assert.match(out, /tarefa 2\b(?:(?!tarefa \d).)*não aplica/)
  })
})

describe('opencode: comando em várias linhas e heredoc', () => {
  const run = (command) => handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: JSON.stringify({ ok: true, id: '1' }) }, cwd: project(mission()) })
  const call = 'node x/scripts/opencode.mjs --apply 1'
  const heredoc = `cat > notas.md <<'EOF'\n${call}\nEOF`
  const aplicado = /tarefa 1: O patch foi aplicado/
  test('chamada na segunda linha é reconhecida', () => assert.match(ctx(run(`cd x\n${call}`)), aplicado))
  test('chamada citada no corpo de heredoc é ignorada', () => assert.equal(run(heredoc), null))
  test('chamada real depois do heredoc é reconhecida', () => assert.match(ctx(run(`${heredoc}\n${call}`)), aplicado))
  test('continuação com barra invertida é reconhecida', () => {
    assert.match(ctx(run('node \\\n  x/scripts/opencode.mjs --apply 1')), aplicado)
    assert.match(ctx(run('node x/scripts/opencode.mjs \\\n  --apply 1')), aplicado)
  })
})

describe('SessionStart após queda', () => {
  test('T6: com clean: false e tarefa running, cita o id, "pending" e "worktree"', () => {
    const cwd = project(mission({ tasks: [{ id: '7', title: 'a', agent: 'developer', state: 'running' }] }))
    writeFileSync(join(cwd, '.rethinking', '.sync.json'), JSON.stringify({ pending: null, last: null, clean: false }))
    const out = ctx(handle({ hook_event_name: 'SessionStart', cwd }))
    assert.match(out, /\b7\b/)
    assert.match(out, /(?<!\d )pending/)
    assert.match(out, /worktree/i)
  })
})

describe('aviso de spec ou design mudado', () => {
  const SPEC = 'spec-202601010000.md'
  const writeText = (cwd) => ctx(wrote(cwd))
  const preparar = (cwd) => {
    const m = mission({ status: 'running', approvals: [{ id: 'a1', action: 'Aprovar a spec', decision: 'approved' }] })
    const dir = join(cwd, '.rethinking')
    mkdirSync(join(dir, 'plan'), { recursive: true })
    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n')
    writeFileSync(join(dir, 'mission.json'), JSON.stringify(m))
    writeText(cwd)
    return { dir, m }
  }

  test('T7: nova aprovação "Aprovar a spec" faz o aviso sumir no Write seguinte', () => {
    const cwd = project()
    const { dir, m } = preparar(cwd)
    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd), /mudou depois da aprovação/)
    writeFileSync(
      join(dir, 'mission.json'),
      JSON.stringify({ ...m, approvals: [...m.approvals, { id: 'a2', action: 'Aprovar a spec', decision: 'approved' }] }),
    )
    assert.doesNotMatch(writeText(cwd), /mudou depois da aprovação/)
  })

  test('T7: sem nova aprovação, ou só com aprovação paralelo, o aviso continua', () => {
    const cwd = project()
    const { dir, m } = preparar(cwd)
    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd), /mudou depois da aprovação/)
    assert.match(writeText(cwd), /mudou depois da aprovação/)
    writeFileSync(
      join(dir, 'mission.json'),
      JSON.stringify({ ...m, approvals: [...m.approvals, { id: 'paralelo', action: 'rodar em paralelo', decision: 'approved' }] }),
    )
    assert.match(writeText(cwd), /mudou depois da aprovação/)
  })

  test('T7/CA20/CA21: .sync.json antigo sem approvals avisa com a spec editada e o aviso some após nova aprovação', () => {
    const cwd = project()
    const { dir, m } = preparar(cwd)
    const stateFile = join(dir, '.sync.json')
    const state = JSON.parse(readFileSync(stateFile, 'utf8'))
    writeFileSync(stateFile, JSON.stringify({ ...state, spec: { name: state.spec.name, sha: state.spec.sha } }))

    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd), /mudou depois da aprovação/)

    writeFileSync(
      join(dir, 'mission.json'),
      JSON.stringify({ ...m, approvals: [...m.approvals, { id: 'a2', action: 'Aprovar a spec', decision: 'approved' }] }),
    )
    assert.doesNotMatch(writeText(cwd), /mudou depois da aprovação/)
  })

  test('T7: aprovação que só contém "spec" dentro de outra palavra não limpa o aviso', () => {
    const cwd = project()
    const { dir, m } = preparar(cwd)
    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd), /mudou depois da aprovação/)
    for (const [id, action] of [['a2', 'Ajuste específico'], ['a3', 'Revisar o especial'], ['a4', 'inspecionar']]) {
      writeFileSync(
        join(dir, 'mission.json'),
        JSON.stringify({ ...m, approvals: [...m.approvals, { id, action, decision: 'approved' }] }),
      )
      assert.match(writeText(cwd), /mudou depois da aprovação/, action)
    }
  })

  test('T7: aprovação de spec/design como palavra inteira ou id começando por spec limpa o aviso', () => {
    const cwd = project()
    const { dir, m } = preparar(cwd)
    writeFileSync(join(dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd), /mudou depois da aprovação/)
    writeFileSync(
      join(dir, 'mission.json'),
      JSON.stringify({ ...m, approvals: [...m.approvals, { id: 'a2', action: 'Aprovar o design', decision: 'approved' }] }),
    )
    assert.doesNotMatch(writeText(cwd), /mudou depois da aprovação/)

    const cwd2 = project()
    const outro = preparar(cwd2)
    writeFileSync(join(outro.dir, 'plan', SPEC), '- Status: confirmada pelo usuário\n- R2: novo\n')
    assert.match(writeText(cwd2), /mudou depois da aprovação/)
    writeFileSync(
      join(outro.dir, 'mission.json'),
      JSON.stringify({ ...outro.m, approvals: [...outro.m.approvals, { id: 'spec-2', action: 'ok', decision: 'approved' }] }),
    )
    assert.doesNotMatch(writeText(cwd2), /mudou depois da aprovação/)
  })
})

describe('opencode: --discard antes do fallback ao developer', () => {
  const run = (command, stdout) => ctx(handle({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout }, cwd: project(mission()) }))
  const antesDoDeveloper = (out) => {
    assert.match(out, /--discard 1/)
    assert.match(out, /plan\/arquivo/)
    assert.match(out, /rthk:developer/)
    assert.ok(out.indexOf('--discard 1') < out.indexOf('rthk:developer'), out)
  }
  test('apply com ok:false manda rodar --discard antes do developer', () => {
    antesDoDeveloper(run('node x/scripts/opencode.mjs --apply 1', JSON.stringify({ ok: false, id: '1', reason: 'não aplica' })))
  })
  test('status perdido ou ilegível manda rodar --discard antes do developer', () => {
    for (const st of ['perdido', 'ilegivel']) {
      antesDoDeveloper(run('node x/scripts/opencode.mjs --status 1', JSON.stringify({ status: st, id: '1', fallback: true, reason: 'x' })))
    }
  })
  test('fallback com "já existe" manda rodar --discard antes do developer', () => {
    antesDoDeveloper(run('node x/scripts/opencode.mjs .rethinking/plan/tarefa-1.md', JSON.stringify({ ok: false, fallback: true, id: '1', reason: 'worktree da tarefa 1 já existe' })))
  })
})
