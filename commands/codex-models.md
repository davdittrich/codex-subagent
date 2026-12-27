---
description: List the OpenAI Codex model ids that codex_run accepts
allowed-tools: mcp__plugin_codex-subagent_codex-subagent__codex_run
---

Call `codex_run` with `prompt: "list models"`, `model: "__list_models__"` and
`cwd` set to the project root.
The call returns a `model_not_found` error. Print only the ids after
"Live models:" in its message.
Say that these ids and the tiers `luna`, `terra`, `sol` and `astra` are valid
for `model`.
If the error is `auth_required` or `codex_missing`, print its message and its hint.
