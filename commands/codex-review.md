---
description: Review of code, a diff, or a plan by an OpenAI Codex subagent
argument-hint: "[/skill] [--no-digest] [--model m] [--effort e] <files, diff, or plan to review>"
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Strip these tokens from the arguments first; the last of each kind wins:
`--digest` or `--no-digest`, `--model <value>`, `--effort <value>`.
Set `model` and `thought_level` to the `--model` and `--effort` values when
given, verbatim; otherwise omit them.
Next, find the review skill. If the arguments now start with `/name` or
`/plugin:name`, strip that token: it names the skill. Otherwise Claude Code may
have taken the token and loaded that skill itself: then the first
`<command-name>` after this command's own, in this user message, names the
skill. One before this command's own does not. With neither, there is no skill.
The rest of the arguments is the review target.
Do not load or follow a review skill yourself. Codex reads its own copy.
Call `codex_run` with `task_type: "review"`, `cwd` set to the project root, and
`skill` set to the skill name without the slash, if there is one. The review
runs in workspace-write mode, so the reviewer can run tests.
Start `prompt` with "Do not create, edit or delete files."
With a skill, follow it with "Review <the target>".
Without a skill, follow it with "Critique <the target>; verified bugs and risks
with file:line".
Set `digest: true` unless `--no-digest` was given.
Return the findings unsoftened.
If the reply is SKILL_NOT_FOUND, say Codex lacks that skill and that Codex
reads skills from `~/.codex/skills`.
Arguments: $ARGUMENTS
