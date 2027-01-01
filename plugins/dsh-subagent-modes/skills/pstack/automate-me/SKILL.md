---
name: automate-me
description: "Use for \"automate me\", \"create/update/refresh my -mode skill\", \"turn/capture my preferences or working style into a skill\", or wanting agents to follow how the user works. Drafts or revises a personal -mode skill from transcript mining and the unslop pass, optionally pulling fresh evidence from recent DSH sessions."
disable-model-invocation: true
---

# Automate me

A guided flow for turning the user's working conventions into a skill agents will follow. The output is one `-mode` skill tailored to them (e.g. `jay-mode`, `priya-mode`).

This skill sequences three parts: an inline mining pass (step 1), local DSH skill authoring (steps 0 and 4), and the unslop pass (step 5, read `<skill-root>/unslop/SKILL.md` and apply it). `<skill-root>` is the bundled pstack skills directory named in the PStack section of the system prompt.

Skill authoring in DSH follows the Agent Skills format (agentskills.io): a directory `<skills-root>/<skill-name>/SKILL.md` where frontmatter `name` is kebab-case and matches the directory name, `description` is a non-empty single YAML scalar of at most 500 characters naming triggers, and `disable-model-invocation: true` keeps it explicit-only.

## Flow

### 0. Check for an existing skill

Look for `<skill-name>/SKILL.md` matching `<handle>-mode` in the DSH skill folders. Project folders: `.dsh/skills/` or `.agents/skills/`. User folders: `$DSH_HOME/skills` (`~/.dsh/skills`) or `$DSH_AGENTS_HOME/skills`. Use `glob` to check each candidate root rather than guessing one path. If one exists, confirm intent with `ask_user_question` (one question with two options: `Update the existing skill` and `Start fresh`, option descriptions explaining each) unless they already said "update my skill" or similar:

- Update the existing skill (default for repeat runs)
- Start fresh (rare, ask why before doing it)

Update mode changes the rest of the flow:
- Step 1 mines only history since the skill was last edited (`git log -1 --format=%cI <path>` or file mtime when untracked).
- Step 2 asks what's changed or missing, not what to capture from zero.
- Step 4 edits the existing file in place. Preserve sections the user hasn't contradicted. Revise ones with new evidence. Add new sections only for genuinely new rules.

### 1. Mine their history

Locate the active workspace's DSH session logs before fanning out. Use only this workspace's sessions. DSH stores sessions at `$DSH_HOME/sessions/<project-key>/<session-id>/session.v4.jsonl.zstd` (`$DSH_HOME` defaults to `~/.dsh`). `<project-key>` encodes the workspace path (slashes replaced with hyphens and wrapped in `--`, for example `/work/proj` → `--work-proj--`); confirm by checking the session log header for `cwd` matching the active workspace rather than guessing. Decompress logs with `zstd -dc <file>` in `bash` (pipe to `rg` or write reduced excerpts to a scratch file). When the `session_search` tool is available, use it too — it is scoped to the caller's workspace automatically. Never read another project's sessions.

Survey recent agent conversations within that scope for recurring patterns. Run parallel slice-mining subagents via `pstack_subagent` with `role: "swarm-workers"` (`type: "general-purpose"`, `description` per slice, self-contained `prompt` naming the exact session directories or file globs to inspect, the time slice such as the last 2-4 weeks split into 3 slices, and the output schema below; pass `seat` if `swarm-workers` has multiple seats in the system prompt role table). Split slices by explicit session-id lists or modification-time windows computed with `ls -t` / `stat`, since compressed `.zstd` files cannot be searched directly with `grep`. Each slice miner returns a short structured list of patterns with pointers to session IDs and timestamps. Default signals worth hunting:

- Response preferences (length, tone, format, "dumb it down" corrections)
- Delegation habits (`pstack_subagent` roles/seats, parallelism, specialized workflows)
- Verification posture (what "done" means, unit tests vs live repro, reviewers)
- Code and prose discipline (style, principles cited, lint/format tools)
- Process conventions (worktrees, commits, PRs, review/merge tooling)
- Meta preferences (fixing skills mid-task, proposing new ones)

Collect results via completion notifications and `wait_agent` when idle. Cross-check across slices before elevating a signal. Patterns seen in 2+ slices are high-confidence. Lone signals are weak and usually get dropped.

### 2. Ask the user directly

Mining misses intent that hasn't come up yet. Use `ask_user_question` rather than asking the user to type from scratch.

Shape: one or two questions in the `questions` array, each with 4-6 `options` objects (`label` and short `description`) and `multi_select: true` for category questions. Start broad ("Which areas matter most?"), then follow up on selected areas with specific options. After the structured rounds, one free-form chat question catches anything the options missed.

Don't dump 20 questions.

### 3. Cluster findings

Group the combined signals into sections. Common ones (use only what applies):

- **Response style**: length, tone, format.
- **Autonomy**: how much to do without asking, MCP tool use.
- **Understand first**: which skills to read when scoping or investigating a change.
- **Subagents**: defaults, parallelism, `pstack_subagent` role choices, specialized workflows.
- **Prose / code discipline**: principles, lint tools, style guides.
- **Review and verify**: repro posture, verification skills, live-testing tools.
- **Process**: git worktrees, commits, PRs, review/merge tooling.
- **Skills**: skill-authoring habits, fix-the-skill-first, proposing new skills.

Read `<skill-root>/poteto-mode/SKILL.md` for granularity. Don't copy its content. The user's rules are not the same as poteto-mode's.

### 4. Draft the skill

Write the skill directly to disk. Placement:

- Path: `<skills-root>/<handle>-mode/SKILL.md` directly under one of the DSH skill roots from step 0 — `.dsh/skills/<handle>-mode/SKILL.md` or `.agents/skills/<handle>-mode/SKILL.md` in the project (default `.dsh/skills/`), or `$DSH_HOME/skills/<handle>-mode/SKILL.md` at user scope if the user prefers a personal skill. Keep the existing path in update mode. Keeping `<handle>-mode` top-level under a skills root guarantees DSH discovers it.
- Handle: the user's first name or chosen identifier. Directory name must be kebab-case.
- Frontmatter `description`: trigger on their name + `/<handle>-mode` + "work in their style", not on generic keywords like "write code" or "review PR". Keep it a non-empty scalar of at most 500 characters.
- Frontmatter `disable-model-invocation: true` by default so the user triggers it with `/<handle>-mode`. Omit it only if the user explicitly wants the model to load the mode on its own.

### 5. Iterate on prose

Read `<skill-root>/unslop/SKILL.md` and apply its rules to every line of the draft.

Show the draft to the user and take feedback. Expect multiple iterations. Cut ruthlessly. A mode skill is not a manual.

### 6. Land it

Work in a worktree off main. Commit and open a PR with `gh pr create` (ready, not draft; read `<skill-root>/poteto-mode/playbooks/opening-a-pr.md` for the body format). Don't push to main directly.

## Guardrails

- **Don't overfit to one conversation.** A preference stated once and contradicted another time is noise. Require multiple instances before codifying it.
- **Don't be clever.** Restating other skills' contents, inventing metaphors, or writing "poetic" prose for an agent reader is cost without benefit. Keep it operational.
- **Reference, don't inline.** Other skills the user relies on should appear as path references (`<skill-root>/...` for bundled pstack skills, local paths for personal skills), not pasted excerpts. Same for any principle docs they maintain elsewhere.
- **Keep sections minimal.** Only add a section if the user has a specific, non-default rule there. "Communicate clearly" is not a section. "Short paragraphs. Tables when comparing options. Bullets only when items are genuinely parallel." is.
- **Name conventions generic.** Use "the user" or "the human" in imperatives, not the author's first name.
- **Don't force symmetry.** If a user has no process rules worth writing down, skip the Process section entirely.

## Evaluation

A `-mode` skill is subjective output. A formal benchmark loop isn't useful here. Vibe-check with the user: does it read like them? Did it miss anything? Then ship.

Run a description-tuning pass only if trigger accuracy turns out to be a problem in practice (and the user opted out of `disable-model-invocation: true`).

## When not to use

- User wants a task-specific skill (not working conventions): write that single skill in `.dsh/skills/<name>/SKILL.md` directly, no mining required.
- User wants to capture one narrow workflow (e.g. "how I write commit messages"). That's a regular skill, not a mode skill.
