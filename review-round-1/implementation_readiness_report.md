# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`Lines 471-653`, "## Detailed Implementation Plan" to end)

Stage 9, Implementation Readiness Test. One round, no resolution step. Verdict of both technical reviewers: NOT READY.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-implementation-readiness` | completed |
| `egm-codebase-details` | completed |
| `egm-style` | completed |

Severity counts after deduplication: 3 Blocker, 12 Major, 10 Nit. Where reviewers gave the same finding different severities, the higher one is kept.

## Prioritized Findings (Blockers -> Major -> Nits)

### B1. The plan has no phases or checkpoints - Severity: Blocker
* **Reviewer Lens:** `egm-implementation-readiness` (Blocker), `egm-codebase-details` (Major)
* **Affected Scope:** `Lines 471-623`
* **Discrepancy Description**: The standard requires incremental phases that each leave the tree buildable and testable. The plan is a flat file list with no order and no gate per step. The copy cannot pass `npm test` today: `package.json:13` lists `tests/sandbox-wrap.test.ts` and four other test files that do not exist, and `pretest` builds first.
* **Rationale & Recommendation**: Add ordered phases, each with its gate command. A workable order: (1) rework `routing.ts` and its unit tests; (2) write the fake and the e2e tests, then rework `acp.ts`; (3) update `server.ts`, the manifests and the commands; (4) write the README, CI and the dist bundle; (5) run the live smoke test. `concepts_brief.md:267-271` gives a starting build order.

### B2. The "three places" current-state claim is false - Severity: Blocker
* **Reviewer Lens:** `egm-codebase-details` (Blocker), `egm-implementation-readiness` (Major), `egm-style` (Major)
* **Affected Scope:** `Lines 473-478`, `482-523` (Rework notes at 492-500)
* **Discrepancy Description**: Line 477 says the copies differ from the design in three places, all named under `routing.ts`. Only two items carry a Rework mark (493, 498). The same intro says every other item is a file to create or rework, but items 5 and 9 are Keep. The copy diverges in at least these unmarked places:
  - `read_only` is missing from `ValidatedRequest` (`src/routing.ts:18-36`), `validateRequest` (`src/routing.ts:185-318`) and the zod schema (`src/server.ts:23-85`).
  - The tool and `deny_exec` descriptions describe the rejected deny_exec-to-mode mapping (`src/server.ts:21`, `59-64`), against design line 248.
  - No child retirement after `auth_required`; the catch path just returns (`src/acp.ts:1347-1379`), against design line 273 and plan line 518.
  - The `initialize` result is discarded (`src/acp.ts:208-217`), so `agentCapabilities` is not recorded, `loadSession` is not checked and the protocol version is not checked.
  - `readSetting` dropped agy's on/off mapping (`src/routing.ts:516-523` against agy `src/routing.ts:647-657`).
  - The execute tracking the deny_exec warning needs is gone from `ActiveTurnState` (`src/acp.ts:63-76` against agy `src/acp.ts:40-42`, `97-104`, `451-461`).

  In the other direction, most `acp.ts` bullets (511-521) are already in the copy: `withAuth` (`src/acp.ts:1008-1017`), `reject_once` (`438-451`), mode set on every turn (`719-726`), reapply after load (`1103-1105`), `model_usage` (`1212-1215`), `authKind` (`350-354`), the `CLAUDE_PLUGIN_` filter (`149-151`).
* **Rationale & Recommendation**: An implementer who trusts line 477 skips the unmarked gaps and redoes present work. Delete the count. Mark every bullet in items 1-3 as Keep (already present) or Rework (change needed), with function name and `file:line`.

### B3. "Port the agy test names one to one" cannot be done - Severity: Blocker
* **Reviewer Lens:** `egm-codebase-details` (Blocker), `egm-implementation-readiness` (Major), `egm-style` (Major)
* **Affected Scope:** `Lines 562-572`
* **Discrepancy Description**: Many agy tests assert behaviour the design removes or inverts, and some target functions no longer exist in the copy:
  - agy `tests/routing.test.ts:276-362`: `isGeminiModel`, the `^gemini-` allowlist, the orchestrator fallback, the 3-way task_type ladder. The copy has no `isGeminiModel`.
  - agy `tests/routing.test.ts:498-520`: `buildTurn1PromptAndMeta` with `_meta.antigravity` append; the copy has `buildTurn1Prompt` (`src/routing.ts:502`). Also "does not duplicate search_web hint".
  - agy `tests/routing.test.ts:44`: the on/off mapping the copy removed.
  - agy `tests/e2e.test.ts:548`: allow_once default, dual-knob deny_exec, cold-resume fail-closed. The design rejects every permission request.
  - agy `tests/e2e.test.ts:669`: "warns for each shape of unasked exec"; `48`/`60`: `gemini-4-hydrogen` defaults; malformed `AGY_SUBAGENT_ACP_CMD`.
  - agy `tests/tool-errors.test.ts:18`/`101`: sandbox known-cause warnings; `warningsFor` and `KNOWN_CAUSES` are gone, replaced by the `status: "failed"` / `exit_code` rule (`src/routing.ts:352-367`).

  Only `sandbox-wrap` is excluded (571), which also contradicts "one to one". The group 8 scope line says all tests cross the MCP stdio boundary, but `tests/routing.test.ts` tests the I/O-free `src/routing.ts` (design line 169).
* **Rationale & Recommendation**: Add a table with one row per agy `it(...)`: Port, Rewrite (with the new assertion and expected values) or Drop. Example expected values from the spike: luna = `gpt-6-luna`, terra = `gpt-6.1-terra`, sol = `gpt-6.1-sol`, astra = `model_not_found` (`concepts_brief.md:130-134`). Fix the group 8 scope line per file.

### M1. deny_exec warning: acp.ts work missing, detection rule undefined - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 497-500`, `507-523`, `568`
* **Discrepancy Description**: Restoring the warning needs `acp.ts` changes that item 2 does not list: `ActiveTurnState.denyExec`, `askedToolCallIds`, `ranUnaskedExec`, the `isExecLike` rule, detection in `handleSessionUpdate`, and passing it into `turnReport` (agy `src/acp.ts:41-42`, `95-104`, `449-462`, `1311-1312`; agy `src/routing.ts:477-493`). The copy's `turnReport` (`src/routing.ts:385-397`) has no `denyExec` input and no `warnings` field. Line 500 says "an execute tool call ran"; agy fires only for an unasked one, and the plan does not say which applies now that every request is rejected. Codex reports shell calls as `exec_command` with `kind:"execute"` (`q5-two-modes.ndjson:75`, `q6-workspace-net.ndjson:29`) but also with `kind:"read"` (`q6-workspace-edit.ndjson:37`), so agy's kind rule misses some. The agy warning text names agy settings (agy `src/routing.ts:471-472`); no Codex wording is given.
* **Rationale & Recommendation**: List the `acp.ts` fields and hooks to restore. Define the rule exactly, for example `kind === "execute" || name === "exec_command" || kind absent`. Give the full warning string. Add a test using the `q6-workspace-edit.ndjson:37` shape.

### M2. initialize checks have no defined behaviour - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 511-512` (design `443-445`)
* **Discrepancy Description**: The NFR requires `protocol_error` when `initialize` reports a protocol version other than 1; no plan item and no test covers it, and the copy ignores the result (`src/acp.ts:216`). `concepts_brief.md:107-108` says v1 and v2 differ in method names. "Check loadSession" has no outcome for `false` or absent (fixture shows `loadSession:true`, `q13-no-login.ndjson:2`).
* **Rationale & Recommendation**: Add both checks to item 2 with exact outcomes, for example: version other than 1 gives `protocol_error` "codex-acp reported ACP protocol version N; expected 1" and retires the child; `loadSession` false gives a named error on the crash-recovery path. Add a fake switch and a test for each.

### M3. acp.ts list contradicts the Request flow on permissions and model fallback - Severity: Major
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Line 519` (against design `206-207`, `213-214`); `522`
* **Discrepancy Description**: Line 206 answers `reject_once`, or `cancelled` when no reject option exists. Line 519 says every request gets `reject_once` and drops the fallback. The list also omits the `model` fallback to the value the last set call returned (213-214). "Unchanged from agy" (522) does not say which agy code it covers.
* **Rationale & Recommendation**: Align line 519 with line 206. Add the model fallback. Name the agy code ranges meant by "unchanged".

### M4. The fake ACP server is under-specified - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 551-560`
* **Discrepancy Description**: The plan says "Create" and that the fake "replays the shapes in `tests/fixtures/*.ndjson`", without saying whether it reads the NDJSON at runtime or is a hand-written port. The ported tests depend on agy's prompt markers (`[CRASH_NOW]`, `[SLOW:n]`, `[PARTIAL]`, `[HANG_CANCEL]`, `[OVERFLOW_LINE]`, `[OVERFLOW_REPLY]`, `[MALFORMED_JSON]`, `[QUOTA_ERROR]`, `[ENV_DUMP]`, `[JSON_OK]`/`[JSON_BAD]`, `[TOOL_FAIL:..]`, `[UNEXPECTED_REQ]`) and env switches (`FAKE_ACP_STATE_FILE`, `FAKE_ACP_INIT_AUTH_ERROR`, `FAKE_ACP_LOAD_CRASH`) in agy `tests/fake-acp.mjs:4-760`. The plan names only "hang, crash, ignored set", gives no trigger mechanism, and omits the state file. "Ignored set" contradicts the spike, where an unknown set fails with -32602 (`concepts_brief.md:126-129`). No fixture records the -32603 "failed to load workspace requirements" error; it exists only as prose (`concepts_brief.md:151-153`).
* **Rationale & Recommendation**: State "create by adapting `$HOME/Gemini/agy-subagent/tests/fake-acp.mjs`". List every marker and env switch to keep, rename or add (config ids `mode`/`model`/`reasoning_effort`, gpt-* ids, `authMethods`, `_auth/status_update`, `_meta.quota.model_usage`, `-32000` at session/new or prompt). Drop or justify "ignored set". Give the exact -32603 error object including `data.details`, and name the fixture line each shape copies.

### M5. The test list does not cover every designed behaviour - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 565-571`, `646-647`
* **Discrepancy Description**: The plan requires a named test per behaviour, but these have none: model read-back from `_meta.quota.model_usage[0].model` (design 76-77); `auth_method` values `account` and `api_key` (`q11-search.ndjson:4`, `q13-bogus-api-key.ndjson:4`) and the no-email/plan case; effort -32602 mapping to `invalid_request`; protocol-version mismatch; `loadSession` absent; the key-order rule; `codex_missing`; the search hint text (`src/routing.ts:509-510`); mode set on every warm turn when `read_only` changes.
* **Rationale & Recommendation**: Add a named case for each.

### M6. The plugin manifest is under-specified - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 497-500`, `581-587`
* **Discrepancy Description**: Item 10 does not fix `version`, description, author, license, homepage/repository, keywords, the `skills` path, the `mcpServers` key `codex-subagent`, or any `marketplace.json` content. agy's test "keeps .claude-plugin/plugin.json in step with package.json" (agy `tests/routing.test.ts:25`) needs `0.1.0`. agy's userConfig text names agy and the grep gate does not scan `.claude-plugin/` (agy `.claude-plugin/plugin.json:37-69`). `deny_readonly_exec` needs `options: ["inherit","on","off"]` (agy `plugin.json:44-50`) and the on/off mapping to `1`/`0`; its description must change from "Holds only when agy asks" to the Codex meaning (warning only).
* **Rationale & Recommendation**: Give the full JSON for both files, or "copy agy `plugin.json`/`marketplace.json` and change exactly: ...".

### M7. Working files and unshipped references have no disposition - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 539-543`, `613-617` (against design `449`, `455`)
* **Discrepancy Description**: Line 616 says `concepts_brief.md` and `design_draft.md` are not shipped. The repo also holds untracked `comprehension_report.md`, `critic_report.md`, `intermediate_zoom_out_report.md`, `zoom_out_report.md` and `.serena/`, and item 5 keeps `.gitignore` unchanged (`.gitignore:1-4`). The shipped design cites the brief (449) and beads ticket `cdx-9qq.1` (455), which a reader cannot open. Item 14 says "Create" for `docs/designs/codex-subagent.md`, which already exists, and "this draft after review" is circular.
* **Rationale & Recommendation**: List each path as Delete, Ignore (with the `.gitignore` line) or Keep. Either ship the brief or drop the references and inline the spike results. Change item 14 to Modify, or "finalize from the reviewed draft".

### M8. Exact text is left to the implementer - Severity: Major
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 525-530`, `589-611`
* **Discrepancy Description**: `server.ts` "descriptions rewritten for Codex" gives no text, and the current text (`src/server.ts:19-22`, `59-64`) is wrong under this design. `codex-models` (594) gives no probe model string or prompt (`prompt` must be non-empty, `src/routing.ts:193`) and no output for `auth_required` or `codex_missing`; agy-models uses Bash `agy models` (agy `commands/agy-models.md:3-6`), so "same flags as agy" does not apply. The probe's turn-1 `session/new` creates a Codex session on disk before `resolveModel` fails (`src/acp.ts:1033-1053`). The agy-review SKILL_NOT_FOUND hint `agy plugin import claude` (agy `commands/agy-review.md:20-21`) has no Codex replacement. SKILL.md and README have no section outline.
* **Rationale & Recommendation**: Give full text or a line-level diff against the agy files for each. Give the exact probe value (for example `model: "__list__"`) and note the session side effect.

### M9. /codex-review safety posture is undecided - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 592-595`
* **Discrepancy Description**: agy-review relies on `deny_exec: true` (agy `commands/agy-review.md:13`). In this design `review` runs in `workspace-write` and `deny_exec` only warns, so `/codex-review` can edit files and run commands. The plan neither states this nor decides whether to pass `read_only`.
* **Rationale & Recommendation**: Decide whether `/codex-review` sets `read_only: true` and state the resulting mode.

### M10. read_only semantics on follow-ups and cold loads are undecided - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 492-496`, `513-515`
* **Discrepancy Description**: Open: whether `read_only` is per call or sticky; which mode a follow-up that omits it gets; which mode a cold uncached `session/load` with null `effectiveTaskType` gets (`src/acp.ts:1078-1080`). The proposed `sessionMode(taskType, readOnly)` has no null case, while today `sessionMode` returns read-only for null (`src/routing.ts:533`). The call site `src/acp.ts:1128` must change and the plan does not say so.
* **Rationale & Recommendation**: Give the full truth table including null task type and omitted `read_only`. State that `src/acp.ts:1128` passes `req.readOnly`.

### M11. Crash recovery under API-key auth bypasses withAuth - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 516-518`
* **Discrepancy Description**: `withAuth` wraps only `session/new` and `session/prompt` (`src/acp.ts:1034`, `1180`). After a crash the new child goes straight to `session/load` (`src/acp.ts:1088`) without `authenticate`. For a key-only user that likely returns -32000, mapped to `auth_required`, breaking CUJ 2 on the API-key path. No-login `session/new` returns -32000 (`q13-no-login.ndjson:4`); load-without-auth was never recorded, so this is inferred, not observed.
* **Rationale & Recommendation**: Wrap `session/load` (and `set_config_option` if it can be first on a new child), or declare API-key recovery out of scope. Add a test.

### M12. Nothing enforces the auth order CODEX_API_KEY then OPENAI_API_KEY - Severity: Major
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 516-518` (design `264-266`)
* **Discrepancy Description**: `authenticate` is sent as `{methodId:"api-key"}` with no key (`src/acp.ts:1013`; `tests/record.mjs:108`). The plan does not say how the server makes codex-acp prefer `CODEX_API_KEY` (params or child env). No fixture shows which variable codex-acp reads.
* **Rationale & Recommendation**: State the mechanism. If codex-acp decides, record that and soften the design claim. Add a test with both variables set.

### N1. The CI workflow is under-specified - Severity: Nit
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 619-623`, `633-635`
* **Discrepancy Description**: "Node 20 and later" does not say matrix or single version, nor cite `engines`. agy CI also runs `rvben/rumdl` with `.rumdl.toml` and guards `claude plugin validate` behind a CLI check (agy `.github/workflows/ci.yml:20-29`); the plan keeps neither explicitly and requires `--strict` without saying how CI gets the CLI. The grep gate omits `.claude-plugin/`, `commands/` and `skills/`, its positive control has no mechanism, `hydrogen|neon|carbon` have no gloss, and case-insensitive `agy` matches words such as "pedagogy".
* **Rationale & Recommendation**: Give the YAML verbatim or "copy agy `ci.yml` and change X". Widen the gate's paths, gloss the terms and anchor with `\bagy\b`.

### N2. The mutation check names no test - Severity: Nit
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 630-632`
* **Discrepancy Description**: Each mutation lacks the test that must fail.
* **Rationale & Recommendation**: Name the test per mutation.

### N3. "Generic code ranges stay identical to agy" has no step - Severity: Nit
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Line 523` (design `328`)
* **Discrepancy Description**: The design promises a `diff` against agy shows pending ports; no step defines or checks the ranges.
* **Rationale & Recommendation**: Name the ranges, or drop the promise.

### N4. package.json test list implicit; lockfile needs no change - Severity: Nit
* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 532-537`
* **Discrepancy Description**: "Update the `test` file list" gives no string. `package-lock.json:2-9` already has name `codex-subagent` and version `0.1.0`, so "Modify" is a no-op.
* **Rationale & Recommendation**: Give the script: `tsx --test tests/routing.test.ts tests/e2e.test.ts tests/child-env.test.ts tests/tool-errors.test.ts`. Mark the lockfile Keep.

### N5. The record.mjs note is misleading - Severity: Nit
* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 577-579`, `636-637`
* **Discrepancy Description**: The regex is already `\bsk-[A-Za-z0-9_-]{8,}` (`tests/record.mjs:17`), so the fix is in, but the note does not say so. Every `sk-REDACTED` hit in the fixtures is a `task-REDACTED` artefact from the old regex (for example `q11-search.ndjson:13`), which the secrets gate accepts. The plan label `"label":"<PLAN LABEL>"` remains on line 4 of each fixture.
* **Rationale & Recommendation**: Say the fix is done. Re-record the fixtures or make the gate accept `task-REDACTED` explicitly. Decide whether the plan label may stay.

### N6. .gitignore contents misstated and item 5 wording self-contradictory - Severity: Nit
* **Reviewer Lens:** `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 539-543`
* **Discrepancy Description**: The file also has `.beads.gate.lock` (`.gitignore:3`). "None, except `LICENSE` keeps the owner's name" describes no change.
* **Rationale & Recommendation**: Write "No changes." and list all four `.gitignore` entries.

### N7. Default efforts and thought levels not stated - Severity: Nit
* **Reviewer Lens:** `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 486-488`
* **Discrepancy Description**: The copy keeps search=medium, review=high, code=medium (`src/routing.ts:160-164`); the plan does not say whether these stay. "Thought levels up to `ultra`" is vague; design line 186 lists the set.
* **Rationale & Recommendation**: State the defaults. Write "thought levels `low` to `ultra`".

### N8. Model -32602 mapping described in the wrong place - Severity: Nit
* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 501-503`
* **Discrepancy Description**: The model case is handled in `applySessionConfig` (`src/acp.ts:739-745`); `classifyError` maps every setup-phase -32602 to `invalid_request` (`src/routing.ts:597-599`).
* **Rationale & Recommendation**: Reference `applySessionConfig` for the model case.

### N9. Unverifiable and subjective acceptance claims - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 599`, `611`, `646-647`
* **Discrepancy Description**: "One screen" has no measure. "Every claim matches the source or a fixture" has no check. "Each listed behaviour has a named test" does not say which list.
* **Rationale & Recommendation**: Use "at most N lines", state a concrete check, and name the list (for example the Goals and Live smoke bullets).

### N10. The document narrates itself as "the design" - Severity: Nit
* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 494-495`
* **Discrepancy Description**: "The design says" is meta-narration inside the design.
* **Rationale & Recommendation**: State the rule directly: `deny_exec` never selects a mode, `review` uses `workspace-write`, and only `search` and `read_only: true` use `read-only`.

## Reviewer Limits

* `egm-implementation-readiness` and `egm-codebase-details` read agy test names and `fake-acp.mjs`, not every agy test body, and did not read agy README, CLAUDE.md or SKILL.md in depth. Neither ran the build or tests.
* `egm-style` did not read the source files.
* M11 rests on an unrecorded load-without-auth behaviour; treat it as inferred.
