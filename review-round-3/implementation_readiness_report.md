# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`757-1327`, Detailed Implementation Plan and Review disposition)

**Stage:** 9, Implementation Readiness Test, round 3. Standard: `implementation-readiness-standard.md`.

**Severity counts:** 0 Blocker, 13 Major, 15 Nit (28 findings after deduplication).

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-implementation-readiness` | completed |
| `egm-codebase-details` | completed |
| `egm-style` | completed |

## Verified as accurate (no finding)

Both technical reviewers checked these claims against the real files and found them correct:

* Every line citation in change-table rows 1-19 and in the "Already present (keep)" paragraph matches `src/routing.ts`, `src/acp.ts`, `src/server.ts` and `package.json:13`.
* The test table gives a disposition to every agy test in `$HOME/Gemini/agy-subagent/tests/*.test.ts`. Every named agy test exists.
* The fake inventory is complete. agy `tests/fake-acp.mjs` has 759 lines, and every marker and env switch appears under Keep, Change or Drop.
* `package-lock.json` names `codex-subagent` 0.1.0. `.gitignore` has 4 lines. agy `SKILL.md` has 33 lines.
* The fixture citations hold: `setup.ndjson:2,4`, `q3-stale-model:7,9`, `q13-no-login:4`, `q13-bogus-api-key:13,14`, `q8-load-after-kill:5-13`, `q4-luna-readonly:7,9,11`, `q6-workspace-edit:38,89`.
* `task-REDACTED` occurs in 11 fixture files. The 78-occurrence count was not confirmed.
* The `concepts_brief.md:273-328` citations in the appendix match.

## Prioritized Findings (Blockers -> Major -> Nits)

No Blockers.

### M1. The fake's failed tool call carries no name, but real Codex tool calls do - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 1026-1028, 1058-1060, 1114, 1139`
* **Discrepancy Description**: The plan says a failed Codex tool call is "a `tool_call` with `kind` `execute` and no `name`". It cites `q6-workspace-edit.ndjson:38`, but line 38 is only the `tool_call_update`. The matching `tool_call` at line 37 has `"name":"exec_command"` and `"kind":"read"` (the synthesizer confirmed this). Every recorded Codex `tool_call` carries a name (`q6-workspace-edit.ndjson:42,82`, `q9-cancel.ndjson:32`). `toolFailure` (`src/routing.ts:362-365`) and the name tracking (`src/acp.ts:411-412`) label a real failure `exec_command`. The planned tests would assert `{tool: "execute", ...}`, which production never returns.
* **Rationale & Recommendation**: Make the fake send `name: "exec_command"` with `kind: "execute"`. The expected value becomes `[{tool: "exec_command", error: "failed with exit code 1", count: n}]`. Cite line 37 together with line 38.

### M2. The file table leaves four root review reports with no disposition, and the lint gate scans them - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 921-922, 933-953, 1225-1226`
* **Discrepancy Description**: The repository root holds `comprehension_report.md`, `critic_report.md`, `intermediate_zoom_out_report.md` and `zoom_out_report.md`. The table disposes only `design_draft.md`. "Stage every path that the table keeps or creates" leaves the four files untracked but present. `rumdl check .` excludes only `review-round-*/` and `review-context/`, so the Phase 3 gate lints them and can fail on files the plan never mentions. The plan also gives no `.rumdl.toml` exclude syntax, and agy's `.rumdl.toml` has no exclude section to copy. The appendix's claim of a "full file table" (M-4) does not hold.
* **Rationale & Recommendation**: Give each file a row (delete, or move to a `review-round-3/` folder and exclude it). Show the exact `.rumdl.toml` lines.

### M3. The "auth_required retires the child" test cannot see a new pid - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 1173-1174` (row 13 test)
* **Discrepancy Description**: The test says "the next call reports a new child pid". The pid appears only in the fake's success echo (agy `fake-acp.mjs:717,744`). `FAKE_ACP_NO_LOGIN=1` is set in the server env for the whole client (agy `e2e.test.ts:15-25`), so every `session/new` fails and no call echoes a pid. Error results carry no pid (`src/routing.ts:66-77`).
* **Rationale & Recommendation**: Name an observable signal. Either two `spawn` events in `LOG_FILE` (`src/acp.ts:655`), or two `initialize` lines in `FAKE_ACP_METHOD_LOG`.

### M4. The "reported model" test cannot tell where the model came from - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 1024-1025, 1156-1157, 1208`
* **Discrepancy Description**: The fake reports `model_usage[0].model` as the session's current model, which equals the resolved model. The test passes even if the code ignores `_meta.quota.model_usage` (`src/acp.ts:1212-1215,1240`). The coverage row "Reported model" is therefore not covered.
* **Rationale & Recommendation**: Add a switch such as `FAKE_ACP_MODEL_USAGE=<id>` that reports a different id. Assert that id with the switch on, and assert the set model with `FAKE_ACP_NO_MODEL_USAGE`.

### M5. The privacy check leaves its pattern, allow-list and command to the implementer - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 1235-1239`
* **Discrepancy Description**: "An email pattern" and "an allow-list of non-personal hits" are not defined. The `jq` expression that joins chunks is not given, though it becomes a CI step. Today the fixtures have 0 `/home/` and 0 email hits: email is already `EMAIL` (`setup.ndjson:4`, from `record.mjs:19`), and the only home path is split across chunks in `q6-readonly-forced.ndjson:48-50`. It is unclear whether the allow-list has any entries.
* **Rationale & Recommendation**: Give the exact regex, the allow-list (or "none"), and the exact shell or `jq` command.

### M6. `usage` "absent" conflicts with the required type, and the type and `makeError` edits are missing - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 790` (row 16), `1132`
* **Discrepancy Description**: Row 16 says `usage` is "else absent", and line 1132 says "the timeout result has no usage". `CodexRunSuccess.usage` and `CodexRunError.usage` are required `Record | null` (`src/routing.ts:61,71`), and `makeError` always sets `usage` (`src/acp.ts:614,625`). agy asserts `usage === null` on quota (agy `e2e.test.ts:775`) and the `usage_update` object on timeout (`494-498`). The reader cannot tell whether "absent" means `null` or an omitted key.
* **Rationale & Recommendation**: State `null` or omitted for success and for error results. List the type and `makeError` edits. Give the exact timeout assertion.

### M7. The `plugin.json` userConfig texts contradict `readSetting` - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 832-837`
* **Discrepancy Description**: `log_file` says "Empty: no log." and `review_skill` says "Empty: none.". `readSetting` falls back to `CODEX_SUBAGENT_<NAME>` when the plugin option is empty (`src/routing.ts:520-522`). The design's Settings section says the same (lines 522-525). agy's texts name the fallback ("Empty: use AGY_SUBAGENT_LOG_FILE").
* **Rationale & Recommendation**: Reword, for example "Empty: use CODEX_SUBAGENT_LOG_FILE, else no log.", and apply the same pattern to each option.

### M8. Row 6 relies on a failed-start retire path that does not retire under concurrency - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Line 780` (row 6), relying on Request flow step 3 (lines 215-218); row 13
* **Discrepancy Description**: At `src/acp.ts:971-975` the child is retired only `if (conn.activeCount <= 1)` (the synthesizer confirmed this). When two callers wait on one `readyPromise`, neither retires the child. `acquireChild` keeps returning it (`src/acp.ts:638-639`), and later calls reuse the rejected `readyPromise`. Row 13 ("retire on auth_required") cites only `src/acp.ts:1347-1379`. The init path at `970-988` also yields `auth_required` (`FAKE_ACP_INIT_AUTH_ERROR`).
* **Rationale & Recommendation**: Either retire unconditionally on an init failure, or correct the step 3 claim. Extend row 13 to cover `src/acp.ts:970-988`.

### M9. Row 10's "at most once per child" is ambiguous for overlapping calls - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Line 784` (row 10)
* **Discrepancy Description**: The rule "this child sent no `authenticate` before this call" does not say what happens when calls overlap. If call B starts before call A's `authenticate` goes out, B either awaits the shared in-flight `authPromise ??=` (`src/acp.ts:1013`) or sends a second request. The second reading breaks the owner's Q2 ("at most once per child", `concepts_brief.md:286-289`). The two readings give success or `auth_required` for parallel cold starts with an API key. No test covers this case.
* **Rationale & Recommendation**: State it exactly: reuse the in-flight or completed `authPromise`, and repeat only if this call has not already repeated. Add a test for parallel cold starts.

### M10. The fake's `authenticate` handler is not specified - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 1069-1081`
* **Discrepancy Description**: agy's fake handles only `initialize`, `session/*` and `cancel`. An unknown request gets no reply (agy `fake-acp.mjs:136-758`), so an `authenticate` call would hang. The spec gives no result and no follow-up notification. The recording shows `_auth/status_update` with `kind: "api_key"`, then `result: {}` (`q13-bogus-api-key.ndjson:3-5`). `FAKE_ACP_AUTH_KIND` defaults to `account`, says nothing about the change after `authenticate`, and no named test uses it.
* **Rationale & Recommendation**: Specify the handler from `q13-bogus-api-key.ndjson:3-5`. State what the fake does with `=always`. Name a test that uses `FAKE_ACP_AUTH_KIND`, or drop the switch.

### M11. Smoke item 13 does not say how `claude -p` loads the plugin - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 989-990`
* **Discrepancy Description**: The harness runs `/codex`, `/codex-search` and `/codex-review` through `claude -p`. Nothing says how the uninstalled plugin is loaded (a plugin-dir flag, a marketplace add, or an install). The gate needs a "documented shape".
* **Rationale & Recommendation**: Give the exact command.

### M12. The `tool-errors` e2e rewrite leaves most agy cases undecided - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 1114, 1117`
* **Discrepancy Description**: The agy test also runs `[TOOL_FAIL:mount|other|hook|exit|echo:*]`, `[NAMED_FAIL_PASTCAP]` (`tool-errors.test.ts:71-72`) and a clean loop over `exit:1`, `echo:1`, `[TOOL_CALL]` and `go` (`:52-80`). The plan drops the old marker form (line 1058). Under Codex, exit code 1 is a failure (`src/routing.ts:358-361`), which reverses agy's "exit is no failure" case. The plan does not say which cases stay.
* **Rationale & Recommendation**: List the cases to keep (for example `[NAMED_FAIL_PASTCAP]`, clean `[TOOL_CALL]`, `go`) and the cases to drop.

### M13. The Review disposition appendix cannot be read or checked without the excluded review reports - Severity: Major

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 1252-1327`
* **Discrepancy Description**: The Round 1 paragraph is a run of codes with 2-5 word glosses ("M-C inferred mappings labelled", "N-A factual slips", "N-F plan details"). A reader cannot tell what changed or where. "All applied unless noted" cannot be checked. Round 2 M-4 lists nine items with no location. N-3 points at "the listed wording fixes", a list that is not in the document. "Declined, per the scope filter" (line 1310) uses a term the document never defines.
* **Rationale & Recommendation**: For each item, name the section or row it changed, or cut the appendix to the owner decisions and the declined items. Define or drop "scope filter". Replace "the listed wording fixes" with the fixes, or drop the entry.

### N1. Row 15 omits the chunk capture site, the chunk type and the module of the new functions - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 788-789, 1143-1146`
* **Discrepancy Description**: Rows 14 and 15 do not say which module holds `authMethod` and `finalMessageText`. The new routing tests need both exported from `src/routing.ts`. Row 15 names no chunk type (for example `{messageId?: string; text: string}[]`). It omits the handler that must record `messageId` (`src/acp.ts:370-389`, which pushes bare strings) and the `partial_response` join (`src/acp.ts:1340`).
* **Rationale & Recommendation**: Name the module, the input type and both edit sites.

### N2. Row 7 omits two edit sites - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Line 781`
* **Discrepancy Description**: `parseConfigInfo` does not read the `mode` option today (`src/acp.ts:529-567`). The error union of `applySessionConfig` is `"invalid_request" | "model_not_found"` (`src/acp.ts:708-712`), with no `protocol_error`.
* **Rationale & Recommendation**: Add both sites to row 7.

### N3. The exact edits for the split home path are not given - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 925-927`
* **Discrepancy Description**: The path is split into `" /"`, `"home"` and `"/dd"` (`q6-readonly-forced.ndjson:48-50`). The plan does not say which line gets `$HOME` and which become empty. An empty chunk is dropped by `src/acp.ts:373`, which matters if a test replays this fixture.
* **Rationale & Recommendation**: Give the new text of each of the three lines.

### N4. The fake spec leaves agy-only parts unaddressed - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 1004-1030`
* **Discrepancy Description**: The echo's `sys=` field and `_meta.antigravity` handling remain (agy `fake-acp.mjs:178-179,744`), though `_meta` append is dropped. The `models` field remains (`70-75`). The config id `thought_level` (`62, 248`) becomes `reasoning_effort` only by implication. The `mode` option's value list is not given. The `usage_update` shape still uses agy's token counts (`699-701`), not Codex `used`/`size`.
* **Rationale & Recommendation**: State Keep, Change or Drop for each part.

### N5. The fixture effort lists are cited loosely - Severity: Nit

* **Reviewer Lens:** `egm-style`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 859-861, 1014-1015`
* **Discrepancy Description**: Line 861 says "`setup.ndjson:5` lists all five", but that line lists six values for `reasoning_effort`, including `ultra`. Lines 1014-1015 stop the fake at `max` only for `gpt-6-luna`, but `gpt-5.6-luna` also stops at `max` in `setup.ndjson:5`.
* **Rationale & Recommendation**: Say "`setup.ndjson:5` lists `low` to `ultra`; the server rejects `ultra`". Make the fake match the recorded list for each model.

### N6. Some error message texts are not stated - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 775-776`
* **Discrepancy Description**: No text is given for the error on a non-boolean `read_only`, or on an empty or non-string `thought_level`.
* **Rationale & Recommendation**: Give each message text.

### N7. One new test does not name the fake switch it needs - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 1154-1155`
* **Discrepancy Description**: The "reasoning_effort -32602" half can be reached only through `FAKE_ACP_REJECT_THOUGHT_FOR_LUNA`, because `thought_level` is checked against the live list first. The test names only `FAKE_ACP_REJECT_MODEL`.
* **Rationale & Recommendation**: Name both switches.

### N8. The method log is shared across children - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 1177-1180`
* **Discrepancy Description**: `FAKE_ACP_METHOD_LOG` is one file for all children, so "method log on the new child" needs a rule to split it (for example, the lines after the crash).
* **Rationale & Recommendation**: State the split rule.

### N9. The design doc quotes the strings that the scrub removes - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 923-924`
* **Discrepancy Description**: The doc quotes "<PLAN LABEL>" and "<PLAN>" verbatim. The doc is committed, while the privacy check removes the same strings from fixtures.
* **Rationale & Recommendation**: Describe the strings without quoting them, or accept and state the exception.

### N10. The `dist/server.cjs` row names the wrong phase - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Line 948`
* **Discrepancy Description**: The row says "Create in Phase 3", but `pretest` builds it from Phase 1 on (`package.json:12`). The row means "first committed in Phase 3".
* **Rationale & Recommendation**: Say "first committed in Phase 3".

### N11. The tool description omits the cold-load row of the mode table - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 847-856`
* **Discrepancy Description**: A cold load runs `read-only` (design line 343). The tool description does not say so.
* **Rationale & Recommendation**: Add the cold-load case.

### N12. Tooling and Phase 4 steps are missing - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 951, 1225`
* **Discrepancy Description**: `rumdl` is not a devDependency, and the plan gives no local install step for the Phase 3 gate. There is no commit step for `tests/smoke.mjs` and `docs/live-smoke.md`.
* **Rationale & Recommendation**: Add the install step and the commit step.

### N13. Review history sits in the plan body - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 770-771, 936, 1260, 1297, 1308`
* **Discrepancy Description**: Lines 770-771 describe the round-2 check, and rows added after it have no stated basis for their line numbers. Line 936 ("moved there on 2026-12-04") and "now" at lines 1297 and 1308 read as a change log. M-1 (line 1260) says "Phases 1 and 2 merged", but the body has four phases with a different split, which a fresh reader sees as a contradiction.
* **Rationale & Recommendation**: Replace lines 770-771 with one dated statement that covers all rows. Keep the history phrasing in the appendix, in present-state wording ("Phases 1 and 2 of the earlier draft became the current Phase 1").

### N14. Some phrasing is informal or cannot be measured - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 952-953, 1233-1234, 1284`
* **Discrepancy Description**: "The drift check means something only after this commit" is informal. "They hold no secret" (line 1234) is asserted, not shown. No reviewer could confirm the count of 78 `task-REDACTED` strings (11 files and 18 lines were confirmed). M-7 "the runner's test status is stated" (line 1284) names no location.
* **Rationale & Recommendation**: Say that the drift check compares the bundle with `HEAD`. Say "the scan does not match them". Check the count of 78 or drop it. Name the location for M-7.

### N15. Two table cells are too large to check - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 1119, 1127`
* **Discrepancy Description**: A "Port" cell lists about 20 clauses, and a "Rewrite" cell lists about 6. The line 1119 cell puts dozens of tests under one disposition. That makes it hard to check one disposition per agy test (Q7).
* **Rationale & Recommendation**: Split each cell into a bulleted sub-list, or use one row per agy test group.

## Not checked

* No reviewer ran `tsc`, `npm test`, `rumdl` or `claude plugin validate --strict`, or confirmed that the `--strict` flag exists.
* No reviewer could run git, so the agy baseline commit `504ae4b` was not verified.
* The `review-context` line citations outside the audit range were not checked.
* rumdl's default MD013 table rules were not checked.
