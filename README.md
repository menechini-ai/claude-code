# rethinking

Mission control for subagents and agent teams: who is running, what each is doing, who spawned whom, who is talking to whom, and how they overlap.

![rethinking](../screenshots/rethinking.png)

`/rethinking` opens a live pane. Run a mission with the `rethinking-run` skill: it keeps `.rethinking/mission.json` (goal, tasks, approvals) and the pane shows mission, progress, tasks and a highlighted DECISÃO NECESSÁRIA box only when a human decision is pending. The pane also has an orchestration tree (lead at the top, every subagent nested under whoever spawned it, with its type, model, current action and tool-call count), a timeline of how the agents overlap, arcs and a log for messages between agents, and an activity feed. A status line shows the live count while agents run, and a toast sums things up when the rethinking stands down.

## Install

In a Claude Code session (2.1.287 or later):

```
/plugin marketplace add <pasta-ou-repositorio>
/plugin install rethinking@<marketplace>
```

Or load this folder for one session: `claude --plugin-dir /home/access/Work/swarm-custom`

## What it reaches

| Mod | Network | Runs processes | Files | Calls a model | Sends data anywhere |
| --- | --- | --- | --- | --- | --- |
| rethinking | No | No | No | No | No |

It reads agent state through `$.agent.list` and the `agent.spawn`, `tool.call`, `session.send` and `session.receive` events. Run `claude plugin validate ./rethinking` to list every event it hooks and every call it makes. See the [repository README](../README.md#security) for the full security notes.

Part of [claude-code-mods](https://github.com/OneWave-AI/claude-code-mods) by [OneWave AI](https://www.onewave-ai.com). MIT licensed.
