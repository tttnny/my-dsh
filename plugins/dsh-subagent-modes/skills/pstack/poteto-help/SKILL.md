---
name: poteto-help
description: Guides users through PStack setup in DeepSeek Harness, /poteto-mode, and picking the skill, playbook, or principle for a task. Type /poteto-help with a question.
disable-model-invocation: true
---

# Poteto help

Answer the user's question about pstack, hand them a prompt they can send, and link the file the answer came from. For a help question, don't start the work. The user asked how, and a pstack run spends real tokens, so let them send the prompt.

A message that asks for work, such as "use pstack to fix this bug", is not a help question. Read `<skill-root>/poteto-mode/SKILL.md` (or [`poteto-mode`](../poteto-mode/SKILL.md)), do the work under it, and mention once that PStack session mode keeps PStack active across turns.

`<skill-root>` is the bundled pstack skills directory named in the PStack section of the system prompt. Read the installed file before quoting it, and link to the local file path.

## Find out what they need

Infer the need from the message and the conversation. A named situation, such as "which skill reviews a PR?", goes straight to its section. If the need is still unclear, ask with `ask_user_question` and these options, then answer only the section they pick:

- Get set up
- Start a task with `/poteto-mode`
- Pick a skill for a situation
- Fix a run that went wrong
- Make pstack my own

Check the state that changes the answer and mention it only when it changes what you say:

- If PStack session mode is active, the system prompt already contains a `PStack mode is active for this session.` section with `pstack_subagent` and a `PStack roles and seats` table. If that section is absent, the user is not in a PStack session — say how to turn PStack mode on for the session (below).
- Role seats default to `inherit-parent`, so every role uses the parent model until the user configures seats on the PStack plugin settings page.

## Get set up

1. The pstack skills and `pstack_subagent` ship in this DSH plugin (`skills/pstack/`). Enable PStack session mode for the chat from the model menu's session toggle, or set the plugin's new-conversation default mode to PStack on the plugin settings page; a per-session choice overrides that default. The per-session choice must be made before the conversation starts. In a PStack session, the plugin registers `pstack_subagent` and `pstack_interrupt` (and disables native `subagent` tools), injects the role/seat table into the system prompt, and bundles the pstack skills.
2. Optionally open the PStack plugin settings page to assign provider, model, and reasoning effort to role seats (`feature-refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment-prose`, `arena-runners`, `arena-cross-judge-pool`, `swarm-workers`, `interrogate-reviewers`). Leave a seat on `inherit-parent` to use the chat's model; it is the default. Seat changes apply to new `pstack_subagent` spawns.
3. Start a real task with `/poteto-mode`, a goal, and a check that can pass or fail.

All bundled pstack skills have `disable-model-invocation: true`: users trigger them explicitly with `/name`, and workflows read `<skill-root>/<name>/SKILL.md` instead of calling the `skill` tool. Offer to word the first prompt per [`references/prompting.md`](references/prompting.md).

If cost is the worry, say where the tokens go and how to spend fewer. pstack spends extra tokens on subagents and review panels. On the PStack plugin settings page, give heavy roles cheaper models or leave more roles on `inherit-parent` so children run on the chat's model. Fewer configured seats in a multi-seat panel role such as `arena-runners` means fewer parallel runners. Save `/poteto-mode` for work that needs rigor.

## Start a task with `/poteto-mode`

`/poteto-mode` matches the task to a playbook, copies the playbook's steps into `todo_write`, and reads the other skills from `<skill-root>` as steps need them. A good prompt states the goal and how to tell it's done. It doesn't list skills, because a hand-written sequence tends to drop or reorder steps the playbook would keep. Read [`references/prompting.md`](references/prompting.md) before you help word one. See [sample prompts](references/recipes.md).

How `/poteto-mode` and PStack mode behave across turns in DSH:

- Typing `/poteto-mode` manually loads the skill instructions into that message's context. Say "new task" when the subject changes so the agent picks a fresh playbook.
- Enable this plugin's PStack session mode to keep PStack's system prompt, `pstack_subagent` tool, role table, and bundled skills available on every turn of the session. Run `/poteto-mode` per task when you want its workflow applied.
- Skipped in DeepSeek Harness: Cursor Custom Modes (Option+Enter / Use as Mode) are Cursor-specific. Use PStack session mode plus `/poteto-mode` above.

To give a subagent the same style, spawn `pstack_subagent` with `type: "poteto-agent"` (the plugin injects instructions to read `poteto-mode/SKILL.md` first) and include the absolute `poteto-mode` folder path in its `prompt` so it can read `worker.md`.

## Pick a skill

The default answer is `/poteto-mode`, which reads the other skills when its steps need them. Name a skill directly when the user wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do any non-trivial task with rigor | [`/poteto-mode`](../poteto-mode/SKILL.md) |
| Check that the agent understood their goal and the problem before it starts | [`/in-your-own-words`](../in-your-own-words/SKILL.md) |
| Get a prompt rewritten deeper, not bigger, before sending it: what a top professional would add, their raw material and methods, and an outside check. It returns the prompt and doesn't do the task | [`/sharpen`](../sharpen/SKILL.md) |
| Learn the expert words for what they're building, including words borrowed from neighboring fields, with every cited source checked, and get their description rewritten with them | [`/reframe`](../reframe/SKILL.md) |
| Know how code works now, or where new code should live | [`/how`](../how/SKILL.md) |
| Know why code is shaped this way, or where a number came from | [`/why`](../why/SKILL.md) |
| Understand a change or subsystem, explained plainly | [`/teach`](../teach/SKILL.md) |
| Catch up on their own recent work on a topic | [`/recall`](../recall/SKILL.md) |
| Catch up on what changed in this chat since their last message, in plain words and small visuals, with every item waiting on them listed and decidable from the reply alone | [`/ketchup`](../ketchup/SKILL.md) |
| Catch up like `/ketchup`, in a short subtitled video of slides, with the waiting calls as text under it | [`/ketchup-video`](../ketchup-video/SKILL.md) |
| Know what a small diff could break outside itself | [`/blast-radius`](../blast-radius/SKILL.md) |
| Settle types and module shape before code that crosses a function boundary | [`/architect`](../architect/SKILL.md) |
| Get several attempts at one brief, merged into the best one | [`/arena`](../arena/SKILL.md) |
| Run parallel checks over slices or race local workers, returning one report | [`/swarm`](../swarm/SKILL.md) |
| Have reviewers from role seats review a diff and try to break it | [`/interrogate`](../interrogate/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [`/tdd`](../tdd/SKILL.md) |
| Apply TypeScript rules to `.ts` or `.tsx` work | [`/typescript-best-practices`](../typescript-best-practices/SKILL.md) |
| Strip comments before review, using a reviewer that didn't write them | [`/no-comments`](../no-comments/SKILL.md) |
| Clean AI tells out of prose | [`/unslop`](../unslop/SKILL.md) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | [`/technical-writing`](../technical-writing/SKILL.md) |
| Hear the last reply again in plain words | [`/bro`](../bro/SKILL.md) |
| Give agents a scripted way to drive the app and prove behavior | [`/create-verification-skill`](../create-verification-skill/SKILL.md) |
| Bring a verification skill and its feature map back in line with the app | [`/maintain-verification-skill`](../maintain-verification-skill/SKILL.md) |
| Formally verify a race, invariant, or other property that tests rarely reach | [`/create-formal-verification-skill`](../create-formal-verification-skill/SKILL.md) |
| Bring a formal verification back in line after the code it covers changed, and learn whether a failure is drift or a bug | [`/maintain-formal-verification-skill`](../maintain-formal-verification-skill/SKILL.md) |
| Show a TLA+ model or a Lean 4 proof as Mermaid charts, with the shortest path to each rule break or unproven gap | [`/statechart`](../statechart/SKILL.md) |
| Vet a performance number before reporting or acting on it | [`/benchmark-checklist`](../benchmark-checklist/SKILL.md) |
| Run a large or cross-cutting change, or one to review after stepping away | [`/figure-it-out`](../figure-it-out/SKILL.md) |
| Keep a decision log during a run, and review it afterward | [`/show-me-your-work`](../show-me-your-work/SKILL.md) |
| Choose models or providers for delegation roles and their seats | Open the PStack plugin settings page (role seats; `inherit-parent` by default) |
| Turn their own working habits into a personal mode skill | [`/automate-me`](../automate-me/SKILL.md) |
| Turn what a finished task taught into skill edits | [`/reflect`](../reflect/SKILL.md) |
| Stop agents from repeating the same mistakes in this repo | [`/correct`](../correct/SKILL.md) |
| Audit agent-facing prose, replace enforceable rules with code and checks, and prune the rest by blinded ablation | [`/no-prose`](../no-prose/SKILL.md) |
| Build a page whose buttons send a webhook to wake a bot or run a local handler | [`/make-bot-ui`](../make-bot-ui/SKILL.md) |
| Find their way around pstack | `/poteto-help` |

If a skill directory next to this one is missing from the table, read its frontmatter and route by its description. The `principle-*` directories are covered under principles below.

Close calls:

- `/how` explains what the code does. `/why` explains the reasons. `/teach` runs one or both and explains the result plainly.
- `/arena` gives every runner the same brief and merges the best parts. `/swarm` splits work into slices or a race and returns one report.
- `/interrogate` reviews the diff. `/blast-radius` looks for breakage outside the diff and proves the one fact that makes the change safe.
- `/recall` rebuilds context across recent chats. `/ketchup` covers only this chat since the user's last message. Resuming one specific chat or branch is the Session pickup playbook.
- `/figure-it-out` designs one rigorous run. The Autonomous run playbook drives one task to a finish condition.
- `/correct` starts from recurring agent mistakes and encodes fixes. `/no-prose` audits existing docs and agent instruction files top-down and deletes prose that fails blinded ablation.

Not in pstack (and not required in DSH):

- `deslop`, `control-cli`, and `control-ui` from the Cursor `cursor-team-kit` plugin are not bundled here. Use a local diff slop pass and a project `verify-*` skill (or Playwright/CDP, tmux/PTY drivers).
- Cursor's built-in loop command and built-in skill-authoring command are not pstack skills; use local watchers/timed checks and direct Agent Skills files in `.dsh/skills/` or `.agents/skills/`.
- pstack has no `/orchestrate` skill. If the slash menu shows `/orchestrate`, another plugin provides it.

## Playbooks and principles

Playbooks are step lists inside `poteto-mode/playbooks/`, not skills, so they have no slash command. Inside `/poteto-mode`, describing the task picks one, and these phrases name one directly:

- "babysit this pr" or "check on pr 123" runs Babysit. It drives the PR to merge-ready and stops there. It doesn't merge unless the user asks to merge, land, or ship.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "autopilot, don't merge" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

The Playbooks section of [`poteto-mode`](../poteto-mode/SKILL.md) lists every playbook. See [opening](../poteto-mode/playbooks/opening-a-pr.md), [babysitting](../poteto-mode/playbooks/babysit.md) and [shipping](../poteto-mode/playbooks/shipping.md).

pstack has no separate planning skill. For work that spans phases or stacked PRs, asking `/poteto-mode` for a plan runs the [Multi-phase plan playbook](../poteto-mode/playbooks/multi-phase-plan.md), which writes the plan and doesn't implement it. For a design question, the Prototype playbook or `/architect` settles it in code first.

Principles are one-rule skills that `/poteto-mode` reads from `<skill-root>/principle-<title>/SKILL.md` and cites in its replies. The user rarely invokes one. They steer with the names instead, as in "apply prove it works. show me the real output." Typing `/principle-<name>` still loads one manually.

## Fix a run that went wrong

| Symptom | Fix |
|---|---|
| PStack tools or role table are missing | Enable PStack session mode for the session via the plugin's session toggle, then start the task again. |
| `/poteto-mode` drifted after a long chat | Say "new task" and `/poteto-mode` with the current goal, or enable PStack session mode so PStack rules stay in the system prompt every turn. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A model seat change had no effect | Seats apply to new `pstack_subagent` spawns; children already running keep their route. Spawn a fresh child. |
| Runs cost more than expected | See the cost paragraph under Get set up (use `inherit-parent` and fewer panel seats). |
| A skill didn't load on its own | Expected: every bundled pstack skill sets `disable-model-invocation: true`. Invoke it explicitly with `/name`; workflows read `<skill-root>/<name>/SKILL.md` directly. |
| Parallel workers overwrote each other | Give each local `pstack_subagent` writer its own git worktree created with `git worktree add`. |
| A subagent call failed on seat count | Multi-seat roles require `seat` (1-based). Read `PStack roles and seats` in the system prompt and pass `seat`. |
| An unattended run moved but finished nothing | Give the loop a check that can pass or fail and use a local watcher or bounded timed checks. See [Autonomous run](../poteto-mode/playbooks/autonomous-run.md). |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle. |

For a run that drifts, [`references/prompting.md`](references/prompting.md) has one-line steers. See also [recipes](references/recipes.md).

## Make pstack my own

- [`/automate-me`](../automate-me/SKILL.md) drafts a personal mode skill from the user's own history, to use alongside `/poteto-mode`.
- [`/reflect`](../reflect/SKILL.md) after a session turns its lessons into skill edits the user approves.
- `/poteto-mode write a skill for <workflow>` runs the authoring playbook. The eval playbook tests a skill change blind.
- Fix a misbehaving skill in its own PR, not inside the feature work where it went wrong.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md) when one fits, then the link to that file. Keep it short unless the user asked for the whole map.
