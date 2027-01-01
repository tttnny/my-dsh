### Authoring or modifying a skill

**You own the skill's voice.**

1. Author the skill directly in a DSH skill folder (`.dsh/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` for project scope, `$DSH_HOME/skills/<name>/SKILL.md` for user scope) following the Agent Skills format at agentskills.io. Frontmatter needs `name` in kebab-case matching the directory name and a non-empty `description` of at most 500 characters naming triggers. Add `disable-model-invocation: true` for manual `/name`-only skills.
2. Validate the skill: frontmatter has `name` and `description`, referenced files exist, cross-skill links resolve.
3. Test cases if structural. Skip if subjective.
4. Read `opening-a-pr.md` beside this file and run its **Opening a PR** steps.

When in doubt, delete. Keep only prose that changes a decision. Tell it to do the thing and skip the reason. Explain only when the rule is confusing without one. Match tone to scope. Point at structural sources (types, READMEs, config) per the `<skill-root>/principle-encode-lessons-in-structure/SKILL.md` skill. Delegate to other skills by absolute path (`<skill-root>/<name>/SKILL.md` or relative path for local skills) and instruct the reader to read and follow it, never via the `skill` tool for `disable-model-invocation` skills. Don't restate. A workflow you keep hitting but isn't captured → propose a new skill.

**Reply:** summary of the skill, key design decisions, validation notes.
