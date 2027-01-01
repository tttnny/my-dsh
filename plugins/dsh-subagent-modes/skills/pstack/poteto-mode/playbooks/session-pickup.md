### Session pickup

**You own the resume point. Read the prior trail, don't redo it.**

1. Locate the prior trail. A DSH session log at `$DSH_HOME/sessions/<project-key>/<session-id>/session.v4.jsonl.zstd` in the active workspace's session directory (decompress with `zstd -dc` via `bash`, or use `session_search` / `session_event_search` tools when available — see **Harness** in `../SKILL.md`. Do not read other projects' session directories), a PR URL, or a pushed branch. Read the metadata overview and last messages first, then scan back for the decision points. Parse a long decompressed log in a `pstack_subagent` child (`role: "swarm-workers"`, `type: "general-purpose"`, `readonly: true` if it only pipes `zstd -dc` output) and keep the reduced timeline in the main thread (read `<skill-root>/principle-guard-the-context-window/SKILL.md`). Set `role` and `seat` (when multi-seat) and omit `reasoning_effort` for seat defaults, or pass `reasoning_effort` for an explicit effort override, per the Subagents section of `<skill-root>/poteto-mode/SKILL.md`.
2. Reconstruct operational state. The branch and worktree, what already landed (`git log`, `git diff` against the base), the open todos, the decisions made. The prior trail is authoritative input. Resist the bias to re-derive it.
3. Diff done vs pending. Compare what shipped against what was planned, name the resume point, do not re-run the prior repro or redo completed work. A "let me verify from scratch" pass means you're treating the trail as untrustworthy when it's authoritative.
4. Route the remaining work to the matching playbook and pick the verdict: continue the execution, ship a finished recommendation, ratify or override a prior conclusion, or postmortem a failed run. The pickup playbook ends here. The routed playbook owns the rest.
5. Verify the inherited claims against the original goal on the real artifact (the **principle-prove-it-works** skill). A passing prior self-report is not the proof.

**Reply:** where the prior agent stopped, what you inherited vs redid (ideally nothing redone), the resume point, and the outcome.
