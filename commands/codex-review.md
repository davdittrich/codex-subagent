---
description: Review of code, a diff, or a plan by an OpenAI Codex subagent
argument-hint: "[/skill ...] [--no-digest] [--model m] [--effort e] <files, diff, or plan to review>"
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Strip these tokens from the arguments first; the last of each kind wins:
`--digest` or `--no-digest`, `--model <value>`, `--effort <value>`.
Set `model` and `thought_level` to the `--model` and `--effort` values when
given, verbatim; otherwise omit them.
Then strip the `/name` and `/plugin:name` tokens at the start. The rest is the
review target.
The line `Skills typed for /codex-review:` that came with this message names
the skills for Codex. Without that line, they are the names you stripped. Add
the skills the user gives Codex in words. Set `skill` to all of them in that
order, separated by spaces; omit it if there are none. Leave these skills to
Codex: do not follow them yourself.
Call `codex_run` with `task_type: "review"` and `cwd` set to the project
root. The review
runs in workspace-write mode, so the reviewer can run tests.
Start `prompt` with "Do not create, edit or delete files."
With skills, follow it with "Review <the target>".
Without skills, follow it with "Critique <the target>; verified bugs and risks
with file:line".
Set `digest: true` unless `--no-digest` was given.
Return the findings unsoftened.
If the reply is SKILL_NOT_FOUND, say which skills Codex lacks and that Codex
reads skills from `~/.codex/skills`.
Arguments: $ARGUMENTS
