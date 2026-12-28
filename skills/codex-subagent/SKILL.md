---
name: codex-subagent
description: Route independent OpenAI Codex code reviews, web-grounded lookups, or coding tasks to codex_run.
---

# codex-subagent Routing

Use `codex_run` for OpenAI Codex subagents through `codex-acp`. Each task type
uses tier `luna` and a default `thought_level`:

- `task_type: "review"`: second-opinion code reviews (`high`).
- `task_type: "code"`: implementation or large-context edits (`medium`).
- `task_type: "search"`: web-grounded lookups (`medium`).

Prefer native `Read`, `Grep`, or `WebSearch` for small local lookups.

## Modes and sessions

- `read_only: true` selects the read-only sandbox: writes fail, commands run.
  `read_only: false` selects workspace-write.
- Without `read_only`, search uses read-only. Review and code use
  workspace-write. A follow-up keeps its session's mode.
- An unknown `session_id` runs read-only. A call that sets `task_type`
  overrides the stored mode.
- `deny_exec` has no effect on Codex. Use `read_only`.
- Omit `session_id` for an independent task. Pass it to continue the same
  task: history carries over and grows every turn.

## Options

- Pass `cwd` with the absolute project root on a new session.
- Pass `digest: true` for findings with `file:line` and no file echoes.
- Pass `skill` with one or more of Codex's own skills, separated by spaces, for
  example `skill: "kaizen good-code"`. Codex follows them in that order. Pass
  every skill that the user names for Codex, and leave those skills to Codex. Codex
  reads them from `~/.codex/skills`.
- Pass `json_schema` to get a validated `structured_output`; a mismatch returns
  `schema_mismatch` and keeps the session.
- A wrong `model` id returns `model_not_found` with the live ids.
- `thought_level: "ultra"` is rejected.
- On `auth_required`: run `codex login`, or set CODEX_API_KEY. OPENAI_API_KEY
  alone is not used.
