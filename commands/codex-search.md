---
description: Web-grounded lookup through an OpenAI Codex subagent
argument-hint: "[/skill ...] [--digest] [--model m] [--effort e] <question to research>"
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Strip these tokens from the arguments first; the last of each kind wins:
`--digest` or `--no-digest`, `--model <value>`, `--effort <value>`. Then strip
the `/name` and `/plugin:name` tokens at the start. The rest is the prompt.
The line `Skills typed for /codex-search:` that came with this message names
the skills for Codex. Without that line, they are the names you stripped. Add
the skills the user gives Codex in words. Set `skill` to all of them in that
order, separated by spaces; omit it if there are none. Leave these skills to
Codex: do not follow them yourself.
Call `codex_run` with `prompt` set to the question, `task_type: "search"` and
`cwd` set to the project root.
Set `model` and `thought_level` to the `--model` and `--effort` values when
given, verbatim; otherwise omit them.
Set `digest: true` only when `--digest` was given; otherwise omit `digest`.
Return the reply with every source URL verbatim.
Do not add sources the reply does not name.
Arguments: $ARGUMENTS
