---
name: no-comments
description: "Spawn Comment Sicko, fix accepted findings, and offer encodings for claimed constraints."
disable-model-invocation: true
---

# No comments

Spawn Comment Sicko. Act on accepted findings.

Defer to Comment Sicko's fresh perspective.

`<skill-root>` is the bundled pstack skills directory named in the PStack section of the system prompt.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the base branch, default `main`, including the working tree.

## Steps

1. Spawn Comment Sicko with `pstack_subagent`: `type: "comment-sicko"` (the plugin injects Comment Sicko's persona and disables file-writing tools for it), `role: "judgment-prose"`, `readonly: true` (read-only sandbox as well), `description: "Comment Sicko review"`, and `prompt` giving the scope (absolute file paths or base ref and diff command) and nothing else — do not restate its rules. Pass `seat` (1-based) if the `judgment-prose` role has multiple seats in the system prompt role table. Omit `reasoning_effort` unless overriding for this call. Collect its report from the completion notification (use `wait_agent` if idle). If you are not in a PStack session where `type: "comment-sicko"` is registered, read [`references/comment-sicko.md`](references/comment-sicko.md) and run its review yourself in a fresh pass.
2. Review its report against the scope and code. Because Comment Sicko runs without file-writing tools here, it reports targets rather than editing files — you apply the accepted deletions yourself. Reject flags outside the scope, exception-protected deletions, misstated `MUST KILL` reasons, and flags that treat kept intentional code as guilty. Reshape flags on our-code surprises stay actionable. Do not restore or keep protected comments that should die. A keep survives only with proof it is about something we cannot change. Audit missed scoped lint and TypeScript suppressions. Correctness or safety suppressions stay actionable `MUST KILL`s. Accept comment deletions only with exact exceptions and scoped proof. Before accepting thin `IMPORTANT` or `do not remove` kills or keeps, trace their symbol or read `<skill-root>/why/SKILL.md` and apply it to check the rationale. If a kill is ambiguous, do not delete the comment on its word. If a keep is refuted or still ambiguous, delete it, except a `REVIEW` keep about an outside rule, which stays until someone checks that rule — report it open. Spawn one fresh `type: "comment-sicko"` child with the rejected flags and reasons named to review the scope again. If you reject its rerun flags too, drop only the rejected flags, report them open, and go on with the accepted ones.
3. Fix trivial accepted flags directly by deleting a dead path, dropping a parameter, or using the real API. If any fix needs a shape, read `<skill-root>/architect/SKILL.md` and apply it once to the accepted set and surrounding code. Stop at the sketch. Architect shapes. Step 4 implements.
4. Implement the smallest root-cause fix in scope. Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. Read `<skill-root>/principle-fix-root-causes/SKILL.md` and `<skill-root>/principle-redesign-from-first-principles/SKILL.md` for intent only. Neither authorizes widening the fence nor fixing instances outside it. Never bolt on symptom guards.
5. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. Offer the cheapest in-scope type, runtime, test, or CI lint via `ask_user_question` and wait for interactive approval. Unattended and eval runs require caller pre-approval. If approved, encode then delete. Otherwise delete, report the constraint open, and sketch out-of-scope work.
6. Report the deletion count, kept exception comments, `REVIEW` keeps, reruns, architect sketch, fixes, encoding offers, encodings, unenforced constraints, and other open work.
