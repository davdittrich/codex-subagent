# Comprehension Report (Stage 6, round 2)

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (FeatureRange 1-659, DetailedRange 660-1024)

Reviewer: `egm-comprehension`, status: completed. It read the design document alone, with no context files and no standard. It checked no claim against the source, the fixtures or the agy repository. Line-number citations, fixture contents and the existence of referenced files are unverified.

## FeatureRange (lines 1-659)

**What this proposes**

A Claude Code plugin, `codex-subagent`, that exposes one MCP tool, `codex_run`, and four slash commands. Together they let Claude delegate multi-turn work to OpenAI Codex models. The plugin keeps the `agy_run` contract of the sibling `agy-subagent` plugin and adds a `read_only` boolean and an `auth_method` result field. It turns `deny_exec` into a no-op, rejects `thought_level: "ultra"` and drops the agy model aliases. Internally the server drives a single `codex-acp` child over ACP v1. It resolves the tiers `luna`/`terra`/`sol`/`astra` against the live model list that each session returns. It picks a sandbox mode from a precedence table, sets the mode on every turn and reads it back. It authenticates with an API key once per child, only at session setup. It maps failures to typed errors and redacts key values from text the server writes.

**How the existing system works, per this document**

`agy-subagent` already does this for Google Antigravity models. It has three modules: `server.ts` (the MCP adapter), `routing.ts` (pure rules) and `acp.ts` (`AcpRunner`, which owns the child). It supports warm sessions, crash recovery via `session/load`, cancel with a grace period and child retirement, timeouts that return partial output, and output contracts. A spike against `codex-acp` 2.2.2 showed several things. Codex exposes model, effort and mode as per-session config options. `session/load` replays history and resets the mode to `agent`. Codex sent no permission requests. A missing login gives `-32000`. Codex inherits `~/.codex` skills and `AGENTS.md`, which made turns cost a lot of tokens.

## DetailedRange (lines 660-1024)

**What this proposes**

Finish a repo that currently holds only the spike and lightly edited agy sources, in five gated phases:
1. Pure rule changes in `routing.ts`.
2. Port agy's scripted fake ACP server with Codex response shapes, make the runner changes in `acp.ts`, and fix the test script.
3. Update the MCP schema and texts, and add the plugin manifest, commands and SKILL.md.
4. Write the README, add CI with a grep gate and a secrets scan, commit the bundle, and clean up repository files.
5. Run a live smoke test, then stop.

A per-test table says which agy tests are ported, rewritten or deleted, and lists the new tests. A closing disposition maps each review action id to how it was handled.

**How the existing system works, per this document**

The repo has no commits and no test files or fake. `tsc` passes, but `npm test` fails because `package.json:13` lists five missing tests. A 16-row table lists where the current code still differs from the design: `read_only`, `thought_level` validation, the `sessionMode` signature, stored mode, initialize checks, mode read-back, `withAuth` placement, retiring the child on `auth_required`, `auth_method` mapping, `messageId` grouping, server texts, and the test list. A list of behaviours already matches the design and is kept.

## Findings

1. **Severity**: Major
   **Affected Scope**: Phase 1 (lines 710-716) and difference table row 4 (line 680).
   **Problem**: Row 4 changes `sessionMode`, and its call site `src/acp.ts:1128` must change with it. Phase 1 assigns rows 1-4 but lists only `src/routing.ts` and `tests/routing.test.ts` as files. Its gate `npx tsc --noEmit` checks the whole project, so changing the `sessionMode` signature (and possibly the `thought_level` type from row 2) breaks typecheck in `acp.ts`. That file is not edited until Phase 2. A reader cannot tell whether to touch `acp.ts` in Phase 1 or expect the gate to fail. That conflicts with "fix it inside the phase before the next one starts".

2. **Severity**: Major
   **Affected Scope**: New e2e test "authenticates before session/load when recovering on an API key" (line 938) vs Authentication rule 2 and crash recovery (lines 350-357, 382-384).
   **Problem**: The design is reactive. `session/load` is expected to fail with `-32000`, and only then does the server send `authenticate` and repeat the load. The test name says the server authenticates *before* `session/load`, which describes proactive authentication. A reader cannot tell which behaviour the test asserts.

3. **Severity**: Major
   **Affected Scope**: `REVIEW_SKILL` (lines 434-435, 473), with the `skill` cost note (lines 432-433, 618-621).
   **Problem**: The default value of `REVIEW_SKILL` is never stated. Review turns that pass no `skill` use it. The document says Codex cannot see Claude Code plugin skills and that a search for a missing skill is costly (192,941 tokens in the spike). So the reader cannot tell whether every default `review` turn and every `/codex-review` triggers a skill lookup that probably fails, or none does. The same gap applies to `LOG_FILE` (default unstated), a lesser issue.

4. **Severity**: Major
   **Affected Scope**: Review disposition (lines 973-1024) and Alternative F (line 566).
   **Problem**: "Owner decision Q1".."Q8" and "owner decision of 2026-12-04 that makes `deny_exec` a no-op" are cited with no location. Elsewhere, owner decisions cite `concepts_brief.md` line ranges. The header says the owner makes every decision the document records, yet a reader cannot find where Q1-Q8 are recorded. The B-/M-/N- action ids also make sense only with `consolidated_review_report.md` open; the disposition entries are not self-describing ("M-J: applied", "M-L: applied", "M-B ... Reading taken").

5. **Severity**: Nit
   **Affected Scope**: `thought_level` section (line 286) vs Slash commands (line 459) and disposition N-F (lines 1023-1024).
   **Problem**: "No other name is used" conflicts with the `--effort` flag. Only the last line of the disposition explains that "the one-name rule" applies to prose only. That rule is never named in the body. State the exception at line 286.

6. **Severity**: Nit
   **Affected Scope**: Difference table rows 9-10 (lines 685-686).
   **Problem**: `withAuth` appears only here. The feature section describes the behaviour (Authentication rule 2) but never names the wrapper, so the reader has to infer that `withAuth` implements rule 2.

7. **Severity**: Nit
   **Affected Scope**: Test plan, classifyError rewrite (line 900).
   **Problem**: JSON-RPC `-32002` appears nowhere else. What it means and which code it maps to are undefined.

8. **Severity**: Nit
   **Affected Scope**: Test plan rows (lines 890-895) and fake markers (lines 846-852).
   **Problem**: Several agy-only terms are used without definition: "known-cause warning", "3-way ladder", "no evict on stderr not-found", and the meaning of the kept markers (`[SLOW_FAIL:..]`, `[NAMED_FAIL_PASTCAP]`, `[OVERFLOW_*]`, `FAKE_ACP_LOAD_CRASH`). For ported items this is tolerable, because the agy source is referenced. For "Rewrite" rows, the reader must know the original assertion to know what changes.

9. **Severity**: Nit
   **Affected Scope**: Phase 3 and Phase 4 gates (lines 776, 787-790, 805).
   **Problem**: Several CI terms are assumed and undefined: what the `npm run ci` script runs, the "`dist` drift check", what `rvben/rumdl` is, and what the "guarded" `claude plugin validate` is guarded by.

10. **Severity**: Nit
    **Affected Scope**: Model and tier resolution (lines 264-268).
    **Problem**: The tie-break is undefined when two matching ids have the same version. An example is the hypothetical `gpt-6.1-sol` and `gpt-6.1-sol-mini`, which the document itself raises.

11. **Severity**: Nit
    **Affected Scope**: Result model field (lines 243-245).
    **Problem**: "the `model` value that the last `model` set returned" is vague. The set returns the full `configOptions`, so it presumably means `configOptions[id=model].currentValue`. That should be said, as it is for the mode read-back on line 224.

12. **Severity**: Nit
    **Affected Scope**: Goals and Overview (lines 19-20, 77-78).
    **Problem**: The commands "behave like their agy counterparts", but `/codex` and `/codex-search` are never described, and flags other than `--effort` are not listed. The reader depends on agy's command files, which the References point to only as a directory.

13. **Severity**: Nit
    **Affected Scope**: Phase 5 (lines 808-817).
    **Problem**: "Then stop" does not say what happens next: whether results go to the owner, or where "each item's result is recorded".

Severity counts: 0 Blocker, 4 Major, 9 Nit.
