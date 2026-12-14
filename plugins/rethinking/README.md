# rethinking

Mission control for subagents and agent teams: who is running, what each is doing, who spawned whom, who is talking to whom, and how they overlap.

`/rethinking` opens a live pane. Run a mission with the `rethinking-run` skill: it keeps `.rethinking/mission.json` (goal, tasks, approvals) and the pane shows mission, progress, tasks and a highlighted DECISÃO NECESSÁRIA box only when a human decision is pending. The pane also has an orchestration tree (lead at the top, every subagent nested under whoever spawned it, with its type, model, current action and tool-call count), a timeline of how the agents overlap, arcs and a log for messages between agents, and an activity feed. A status line shows the live count while agents run, and a toast sums things up when the rethinking stands down.

## Agents

| Agent | Model | Tools | Role |
| --- | --- | --- | --- |
| `rethinking-architect` | Sonnet | read-only | Splits the task into steps and writes the TDD spec for each code step |
| `rethinking-researcher` | Haiku | read-only | Gathers missing context |
| `rethinking-developer` | Sonnet | read and write | Only agent that writes code: tests first, then the implementation |
| `rethinking-tester` | Haiku | read and run | Runs tests and reports exact failures; never fixes |
| `rethinking-reviewer` | Sonnet | read-only | Reviews the diff |
| `rethinking-security` | Sonnet | read and run checks | Runs lint and security checks (OWASP, CWE); never changes code |

## Mission flow (`rethinking-run`)

1. **Plan**: the architect splits the task and, for each code step, specifies the tests to write first and the failure expected today.
2. **TDD red**: the developer writes only those tests; the tester confirms they fail for the expected reason. A test that already passes, or fails on a syntax error, goes back to the developer. Steps with nothing testable (docs, config) are exempt, with the reason recorded.
3. **Delegate**: the developer implements until the tests pass, without changing the agreed tests. At most 2 subagents run at once.
4. **Validate (green)**: tester, reviewer and, when relevant, security. Reviewer and security report findings as `[SEVERITY|confidence] file:line` (`CRITICO`, `IMPORTANTE`, `INFO`; confidence `alta`, `media`, `baixa`) and write `não verificado: X` for anything they could not check. Only confirmed serious findings go back to the developer; the rest are listed as pending.
5. **Fix**: up to 2 rounds back to the developer, then it becomes a human decision.
6. **Check the diff and deliver** in the final format (status, result, validation, changes, pending).

Actions are classified as AUTO (done without asking), APPROVAL (the pane shows DECISÃO NECESSÁRIA and waits) or BLOCKED (never done: secrets, deletions). Merge is always done by a human.

## Plan limit awareness

The plugin reads the plan's rate-limit windows (5 hours and 7 days) on every measurement. The pane header shows them (`LIMITE DO PLANO  5h 42% · 7d 10%`), and the model gets one automatic notice when a window crosses 90%, 95% (5 hours) or 95% (7 days), and when it is exhausted. Each band is announced once per block and re-arms when the window resets or after `/clear` and `/resume`. Below the exhausted band, a window on pace to reset before it runs out gets no notice, since any notice makes the model cut scope. The notices never mention extra usage. The rules live in `mod/limits.ts`.

## Gitflow guard

The plugin also ships a `PreToolUse` hook on Bash (`scripts/guard.mjs`) that blocks, with exit code 2, what the project gitflow forbids: `git commit`, `merge`, `cherry-pick`, `revert` and `am` on `main` or `develop`; `git push` to those branches (`origin main`, `HEAD:main`, `--delete main`, `--all`, `--mirror`); `git pull` on them without `--ff-only`; and `gh pr merge` on any branch, since a person does the merge. It understands `git -C <dir>`, `cd <dir> && git ...`, global options, `sudo`, `bash -c` and subshells.

Limits: it compares the command text, so a command hidden behind a variable, a script or an alias is not seen. An internal error exits with code 1, which does not block, so a bug in the guard never freezes git. It does not validate branch names.

## Install

In a Claude Code session (2.1.287 or later):

```
/plugin marketplace add menechini-ai/claude-code
/plugin install rethinking@menechini-ai
```

Or load this folder for one session: `claude --plugin-dir ./plugins/rethinking`

## Tests

```bash
claude plugin test plugins/rethinking
node --test 'plugins/rethinking/scripts/*.test.mjs'
```

## What it reaches

| Mod | Network | Runs processes | Files | Calls a model | Sends data anywhere |
| --- | --- | --- | --- | --- | --- |
| rethinking | No | No | No | No | No |

It reads agent state through `$.agent.list` and the `agent.spawn`, `tool.call`, `session.send` and `session.receive` events. Run `claude plugin validate .` to list every event it hooks and every call it makes.

Repositório: [menechini-ai/claude-code](https://github.com/menechini-ai/claude-code). Licença MIT.
