---
description: Delegate a task to an OpenAI Codex subagent through codex_run
argument-hint: "[--digest] [--model m] [--effort e] <task for Codex>"
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Strip these tokens from the arguments first; the last of each kind wins:
`--digest` or `--no-digest`, `--model <value>`, `--effort <value>`. The rest
is the prompt.
Call `codex_run` with `prompt` set to the prompt and `cwd` set to the project root.
Set `model` and `thought_level` to the `--model` and `--effort` values when
given, verbatim; otherwise omit them.
Set `digest: true` only when `--digest` was given; otherwise omit `digest`.
Do not read files first. The subagent reads them itself.
Return its findings and keep every file:line reference.
Arguments: $ARGUMENTS
