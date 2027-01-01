---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
disable-model-invocation: true
---

# Arena

Create one `todo_write` entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

`<skill-root>` is the bundled pstack skills directory named in the PStack section of the system prompt. Read that system prompt's `PStack roles and seats` table to see each role's seat count and routes.

## Phase A: Frame

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Plan the runners from the `arena-runners` role seats in the system prompt role table. Models and provider routes are configured on the PStack plugin settings page (default seat `inherit-parent` runs on the parent model); never pass `provider` or `model` to `pstack_subagent`. Default to N runners equal to the configured seat count, at least 2 runners (if only one seat is configured, spawn at least 2 runners on it to get independent attempts, or keep one per configured seat when multiple seats exist). Pass `seat` (1-based) whenever the role has more than one seat, distributing across seats; omit `seat` for a single-seat role. Repeat a seat when work is generation-bound rather than judgment-sensitive. Pick `reasoning_effort` per runner only if you need a per-call effort override; otherwise omit it so seats use their configured effort.
4. Give each candidate its own output location: create a local git worktree per candidate with `bash` (`git worktree add -b arena/<slug>/<n> <abs-worktree-path> <base>`) whenever candidates write code, otherwise an isolated scratch directory `tmp/arena-<slug>/candidate-<n>/`. Give candidates disjoint paths per the separate-before-serializing-shared-state principle (read `<skill-root>/principle-separate-before-serializing-shared-state/SKILL.md`).

## Phase B: Fan out

Spawn all N subagents in one message with `pstack_subagent`: `role: "arena-runners"`, the assigned `seat` when multi-seat, `type: "general-purpose"`, `description`, and a self-contained `prompt`. Omit `readonly` so candidates can write their artifacts. Each `prompt` names the task, the absolute path to the shared grounding, the absolute worktree or output path, and instructs the candidate to write a short rationale to `<output-path>/RATIONALE.md` naming the alternatives it considered and rejected, and return its summary in its final message.

`pstack_subagent` starts children asynchronously and their completion notifications arrive with their results. When only waiting on candidates remains, call `wait_agent` with a bounded `timeout_ms`. If a candidate fails or produces no output, proceed with the remaining candidates and note the dropout.

## Phase C: Cross-judge

After all Phase B candidates complete, launch one cross-judge while you read in Phase D: `pstack_subagent` with `role: "arena-cross-judge-pool"`, `readonly: true`, `type: "general-purpose"`, `description`, and `prompt`. The judge scores each candidate by path label against every rubric criterion and recommends a base.

Choose its seat from the `arena-cross-judge-pool` seats in the system prompt role table: prefer an explicit `provider/model` seat whose provider (vendor) differs from your own parent model provider, passing `seat` (1-based) when multiple seats exist and omitting `seat` only for a single-seat role. An `inherit-parent` seat runs on the parent model — use it when no other-provider seat is configured and state plainly in the synthesis note that the cross-vendor judge check did not apply. Never pass `provider` or `model` yourself, and do not read model names from files. If a judge seat fails to start, skip the cross-judge and record that Phase C was skipped.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol.

## Phase E: Graft

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. Fold each graft in by hand, applying the redesign-from-first-principles principle (read `<skill-root>/principle-redesign-from-first-principles/SKILL.md`), so the result stays coherent under one mental model. Don't paste mechanically.

If the candidates converge on one shape, that is strong agreement. Note it and ship the consensus shape. No graft is needed. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, applying the prove-it-works principle (read `<skill-root>/principle-prove-it-works/SKILL.md`). If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict (and seat route) or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
