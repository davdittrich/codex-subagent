---
description: Review of code, a diff, or a plan by an OpenAI Codex subagent
argument-hint: "[--no-digest] [--model m] [--effort e] [/skill] <files, diff, or plan to review>"
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Strip these tokens from the arguments first; the last of each kind wins:
`--digest` or `--no-digest`, `--model <value>`, `--effort <value>`.
Set `model` and `thought_level` to the `--model` and `--effort` values when
given, verbatim; otherwise omit them.
Next, strip a skill token if present: `/name` or `/plugin:name`, without the
slash. The rest is the review target.
Call `codex_run` with `task_type: "review"`, `cwd` set to the project root, and
`skill` set to the skill name when a token was given. The review runs in
workspace-write mode, so the reviewer can run tests.
Start `prompt` with "Do not create, edit or delete files."
With a skill, follow it with "Review <the target>".
Without a skill, follow it with "Critique <the target>; verified bugs and risks
with file:line".
Do not load the skill yourself. Codex reads it.
Set `digest: true` unless `--no-digest` was given.
Return the findings unsoftened.
If the reply is SKILL_NOT_FOUND, say Codex lacks that skill and that Codex
reads skills from `~/.codex/skills`.
Arguments: $ARGUMENTS
