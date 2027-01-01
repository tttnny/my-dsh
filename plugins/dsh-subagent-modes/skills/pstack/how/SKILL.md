---
name: how
description: "Use for \"how does X work\", code walkthroughs before changing something, and placement / ownership / layering questions (\"where should this live\", \"which package owns this\", \"is this the right layer\"). Explains subsystem architecture, runtime flow, onboarding mental models. Use why for motivation."
disable-model-invocation: true
---

# How

Explore the codebase to answer "how does X work?" questions.

If the scope is ambiguous, state your interpretation and explore. The user can redirect.

## 1. Explain

Spawn one read-only subagent that explores and explains in one pass: call `pstack_subagent` with `role: "swarm-workers"` (model/seat from the PStack system-prompt role table; pass `seat` if that role has multiple seats), `type: "general-purpose"`, `readonly: true`, a short `description`, and a self-contained `prompt` containing the user's question, the relevant repo/subsystem paths, and this brief:

> You are writing an architectural explanation for a senior engineer. Explore the codebase with read-only tools (`read`, `grep`, `glob`, read-only `bash` inspection) and write an explanation that a senior engineer unfamiliar with this area could read and walk away with a solid mental model. They should understand the architecture well enough to start working in it confidently. You have read-only access to the codebase.

The child starts fresh and runs asynchronously; present its completion report when it arrives (call `wait_agent` with a bounded `timeout_ms` if nothing else remains). If subagent delegation is unavailable in a non-PStack context, do the exploring and writing yourself.

## 2. Present

Present the subagent's output. Light edits for clarity or context from the conversation are fine. Do not substantially rewrite it.
