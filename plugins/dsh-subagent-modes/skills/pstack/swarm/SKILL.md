---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

## Start

Create `todo_write` entries for the phases before launching anything:

1. Frame
2. Fan out
3. Aggregate
4. Report

`swarm` runs natively in DeepSeek Harness. `<skill-root>` is the bundled pstack skills path from the PStack system-prompt section.

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Worker model selection is delegated to the `swarm-workers` role: models and providers come from the `PStack roles and seats` table in the system prompt (configured on the PStack plugin settings page, default `inherit-parent` = parent model). Never pass `provider` or `model`. Pass `seat` (1-based) when the role has more than one seat and distribute workers across seats, or omit `seat` for a single-seat role. Omit `reasoning_effort` to keep the seat's configured effort, or pass it for an explicit per-call effort override. For a model race, declare each arm's seat from the role table up front (a race needs distinct seats configured in the table; if only an `inherit-parent` seat exists, say the race runs all arms on the inherited parent model).
4. Give each worker its own writable output when it writes. For parallel code edits or worktree-scoped verification, create one git worktree per worker with `bash` (`git worktree add`) and put its absolute path in the brief. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Spawn all N workers together in one message with `pstack_subagent`: `role: "swarm-workers"`, assigned `seat` for multi-seat roles, `type: "general-purpose"`, a short `description`, and a standalone `prompt`. Omit `readonly` for workers that build, run measurements, or write files; pass `readonly: true` only for pure read-only audit slices that never write files.

Skipped in DeepSeek Harness: Cursor cloud agents and their per-worker cloud VMs are unavailable. Workers run locally on this machine via `pstack_subagent`; give each writing worker its own local git worktree or disjoint output directory. When a worker must start from a non-default pushed branch, fetch and check out that branch in its own worktree before or at spawn (`git fetch origin <branch>` then `git worktree add <abs-path> <branch>`) and tell the worker its absolute working directory in `prompt`.

Every `prompt` stands alone because each child starts fresh with no inherited context. Include the goal, absolute worktree/output paths, scope, exact slice or race arm, how to verify, and what to report, and require the worker to write a compact result file at `<output-path>/result.md` (when it has a writable output dir) in addition to its final message. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

Collect results from completion notifications; when only waiting on workers remains, call `wait_agent` with a bounded `timeout_ms`. Use `list_agents` to check stragglers. If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the workers' reports and verify the evidence they cite. Drop a result that does not record the SHAs and method its brief names, and spawn a fresh worker once for that slice. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front: first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
