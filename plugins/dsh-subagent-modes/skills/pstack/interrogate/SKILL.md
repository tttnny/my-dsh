---
name: interrogate
description: "Use for \"interrogate\", \"adversarial review\", \"multi-model review\", \"challenge this\", \"stress test this code\", \"find blind spots\", or \"tear this apart\". Adversaries try to break a change or design, and only findings proven by a run survive."
disable-model-invocation: true
---

# Interrogate

Adversaries try to break a change or a design. A finding survives only when a run proves it. Report the findings. Do not apply fixes.

`<skill-root>` is the bundled pstack skills directory named in the PStack section of the system prompt.

## Frame

The scope is what the user names. Otherwise it is the branch diff from its merge base with the base branch, through the working tree. State the intent by reading `<skill-root>/in-your-own-words/SKILL.md` and applying it from the user's message, the commits, and the PR description. Ask the user via `ask_user_question` when the intent is unclear.

## Fan out

Read `<skill-root>/arena/SKILL.md` and run its Phase A steps 3 and 4 and Phase B with these four changes:

1. Use the `interrogate-reviewers` role instead of `arena-runners`: spawn with `pstack_subagent` `role: "interrogate-reviewers"`, `type: "general-purpose"`, passing `seat` (1-based) from the system prompt `PStack roles and seats` table when that role has multiple seats. Models come from the PStack settings page role seats (default `inherit-parent`); never pass `provider` or `model`.
2. Create a separate local git worktree per adversary with `bash` (`git worktree add -b interrogate/<slug>/<n> <abs-path> <base>`) and copy or apply the scope's uncommitted changes (`git diff` patch applied with `git apply`) into each worktree so adversaries never write into each other's tree.
3. Omit `readonly` for adversaries — they must run tests and write throwaway repro scripts inside their own worktree (they still report only and never edit the user's working tree).
4. In place of the arena task and rationale, give each adversary (in a self-contained `prompt` with its absolute worktree path) the scope, the intent, and this brief:

> Break this change. Prove each finding with a run against the real code, such as a failing test, a repro script, or command output that shows the wrong behavior. For a design or plan, run a prototype or probe the current tree. Keep repros in your own worktree. Report each finding with a title, the exact command, the output it printed, and the output the intent requires. Leave out anything you did not run. That covers style, naming, structure, and risks that need a future change to matter. No findings is a valid result.

Adversaries run asynchronously and report on completion. Collect their reports with completion notifications and `wait_agent` when idle; if an adversary drops out, note it and continue.

## Verify

Verify each finding per arena Phase F by rerunning its command yourself via `bash`. Keep a finding when the output shows the failure and the failure breaks the intent. Drop the rest. Merge findings that share a root cause.

Skip arena Phases C, D, and E. Adversaries find different failures, so the verdict keeps every verified finding, not one adversary's list.

## Output

- **Intent**: the restatement.
- **Findings**: for each verified finding, the command, its output, how it breaks the intent, and the adversaries that found it. Say "no verified findings" when none survive.
- **Dropped**: for each adversary, the count of dropped findings and why.
