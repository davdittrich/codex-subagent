# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`660-1024`, "Detailed Implementation Plan" to end, including "Review disposition")

Stage 9, Implementation Readiness Test, round 2. One round, no resolution step.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-implementation-readiness` | completed |
| `egm-codebase-details` | completed |
| `egm-style` | completed |

Verdict of both technical reviewers: not ready. Both confirmed that every file:line in the difference table (rows 1-16) and the "Already present" list matches `src/*.ts`. They also confirmed that every agy test line number in the test plan matches `agy-subagent/tests/*.test.ts`. The remaining gaps are phase gates that cannot pass, fake switches that cannot drive the named tests, and missing procedures.

Severity breakdown: 1 Blocker, 16 Major, 13 Nit.

Notes on merging:

- Where reviewers gave different severities for one finding, the higher one is kept and the split is stated.
- The style reviewer had no Grep tool, and its finding 8 (agy terms left in `src/*.ts` fail the grep gate) was conditional. The codebase-details reviewer ran the grep gate on `src`, and it passes. That finding is dropped as refuted.

## Prioritized Findings (Blockers -> Major -> Nits)

### F1. `FAKE_ACP_STATE_FILE` has two incompatible jobs - Severity: Blocker

* **Reviewer Lens:** `egm-codebase-details` (Blocker), `egm-implementation-readiness` (Major)
* **Affected Scope:** `Lines 851, 874-876`
* **Discrepancy Description**: In agy's fake, `FAKE_ACP_STATE_FILE` is the session store that survives a child restart. The fake reads it with `JSON.parse` and rewrites it whole with `writeFileSync` (`agy-subagent/tests/fake-acp.mjs:4,16-32,183,262,285`). The plan also makes the fake append each received method name to that same file. The appended text breaks `loadPersistedSessions`, and each save erases the method log. The crash-recovery and load tests depend on the store (e2e 175, 220, 247, 296; `e2e.test.ts:179,225,253,320`). Some new tests need both the store and the log, for example "authenticates before session/load when recovering on an API key" and the mode-not-held test.
* **Rationale & Recommendation**: Put the method log in its own variable, for example `FAKE_ACP_METHOD_LOG`. Define its format as one method name per line, appended.

### F2. Phase 1 gate cannot pass with the Phase 1 file list - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 675-680, 710-716, 894`
* **Discrepancy Description**: Row 4 changes the `sessionMode` signature. Its only caller is `src/acp.ts:1128`, but Phase 1 lists only `src/routing.ts` and `tests/routing.test.ts`. `tsconfig.json:13` includes `src/**/*.ts` and `tests/**/*.ts`, so `npx tsc --noEmit` fails. The ported routing test "plugin.json version (25)" reads `../.claude-plugin/plugin.json` (`agy-subagent/tests/routing.test.ts:25-29`). Phase 3 creates that file, so the test fails at the Phase 1 gate and at the Phase 2 `npm test` gate (line 727).
* **Rationale & Recommendation**: Add the `acp.ts:1128` call-site edit to Phase 1. Either create `.claude-plugin/plugin.json` in Phase 1 or move test 25 to Phase 3.

### F3. `sessionMode` signature and the new pure functions are left to the implementer - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Line 680 (row 4), line 713`; rows 3 and 8
* **Discrepancy Description**: The mode table needs inputs that the current call does not pass: whether the call set `task_type` explicitly, the stored mode, and whether this is a new session or a cold load. If the implementer passes `effectiveTaskType` (computed at `acp.ts:1064,1078-1080`), the "stored mode" row breaks. For example, a session created with `read_only:true, task_type:"code"` stores `taskType` `code`, so a bare follow-up call picks `workspace-write`. The two new Phase 1 pure functions (auth mapping and last-message selection) also have no names or signatures.
* **Rationale & Recommendation**: Give the exact signature, for example `sessionMode({readOnly, taskTypeExplicit, storedMode, coldLoad}): SessionMode`. Give the argument values at each of the three `acp.ts` branches (lines 1028, 1061 and 1075). Name the two pure functions and give their signatures.

### F4. Phase 2 e2e tests cannot send `read_only` until Phase 3 - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 677, 686-692, 718-735` (rows 14-15)
* **Discrepancy Description**: agy e2e tests call the built `dist/server.cjs` through an MCP client (`agy-subagent/tests/e2e.test.ts:11-33`). The zod `inputSchema` in `src/server.ts:23-85` has no `read_only`, and zod strips unknown keys by default. Row 15 adds the field only in Phase 3. Every Phase 2 test that sends `read_only` therefore loses it before `validateRequest`. This covers the mode-keeping test, the mode table and the CUJ 3 path. Row 15 also does not say that `server.ts` maps `read_only` to `readOnly`. Both reviewers inferred the zod behaviour from the library and did not run it.
* **Rationale & Recommendation**: Move row 15 (the schema field and the mapping) into Phase 2. Leave only the description texts (row 14) in Phase 3.

### F5. `withAuth` repeats on every `-32000`, and the table has no row for it - Severity: Major

* **Reviewer Lens:** `egm-codebase-details` (Major), `egm-implementation-readiness` (Nit)
* **Affected Scope:** `Lines 675-692`; B-2 at line 978
* **Discrepancy Description**: `src/acp.ts:1008-1017` uses `authPromise ??=` and then repeats the call on every `-32000`, even when this child has already sent `authenticate`. It fires on any `-32000` message, not only on "Authentication required". Design rules 2-3 (lines 350-361) allow one authenticate and one repeat, and only if this child has not yet authenticated. Every other `-32000` must return `auth_required`. This gap also weakens the B-2 claim that the table came from reading `src/` in full.
* **Rationale & Recommendation**: Add a difference-table row for the guard. Add a test where a second `-32000` on a child that has already authenticated returns `auth_required` with no repeat.

### F6. The `-32000` to `auth_required` rule, the fake error texts and the e2e 729 rewrite are undefined - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 694-703, 846-852, 900, 909`
* **Discrepancy Description**: `classifyError` decides by message text (`/\bAuthentication required\b/i`, `src/routing.ts:166,586-590`), but design rule 3 says "every other -32000" returns `auth_required`. The kept fake markers still send agy texts:
  * `FAKE_ACP_INIT_AUTH_ERROR` sends "UNAUTHENTICATED: login required" (`fake-acp.mjs:141`).
  * `[AUTH_STDERR_ERROR]` writes "UNAUTHENTICATED please login" to stderr and returns `-32000` "Command failed" (`fake-acp.mjs:323,327`).
  * `[SLOW_FAIL]` returns `-32000` "Command failed" (`fake-acp.mjs:338`).

  If these texts stay, the auth cases become `protocol_error`, but e2e 729 expects the auth code (`e2e.test.ts:764,817`). Row 11 (retire the child on `auth_required`) adds a second break. The next call in 729 on the same session (`[QUOTA_ERROR]`, line 768) goes to a new child with no state file. That child answers `-32002`, which becomes `invalid_request`, and the session is dropped. Test rows 543 and 729 say only "Rewrite: Codex codes".
* **Rationale & Recommendation**: State the rule as error code plus message. Give each kept marker's new error text and its expected `error_code`. Rewrite 729 for the retire, and say whether it sets the state file or starts a new session after the auth case.

### F7. Row 6 has no mechanism to produce the protocol-version message - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Line 682` (row 6)
* **Discrepancy Description**: If `initialize` reports the wrong protocol version, `readyPromise` rejects. That path calls `classifyError(null, ...)` for any error that is not an `RpcError` (`src/acp.ts:976-980`). The message then becomes "ACP error during initialize." (`src/routing.ts:609`), not "codex-acp reported ACP protocol version N; expected 1". The code kills the child only if `activeCount <= 1` (`acp.ts:973`), but the design says the server always kills it.
* **Rationale & Recommendation**: Specify the mechanism, for example a typed error that is checked before `classifyError`. Say where `loadSession` is stored, for example a `ChildConn` field.

### F8. The tool-errors dispositions conflict with Codex `toolFailure` - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 841-842, 846, 890-892, 912`
* **Discrepancy Description**: `src/routing.ts:354-367` reports a failure only when `status === "failed"`. agy's `[TOOL_FAIL:sandbox|mount|exit|echo|hook]` sends `status: "completed"` (`fake-acp.mjs:617`), so none of those kinds produce `tool_errors`. Only `other` does, and it reports `"failed"`, not `"boom"`. The "tool-errors one tool name (123): Port" test calls `toolFailure` with no `status` (`tool-errors.test.ts:125-131`). It gets `null`, and `summarizeToolErrors([null…])` throws. The "e2e 943 Rewrite: no warnings assertion" test still expects `tool_errors.length === 1` from `[TOOL_FAIL:sandbox:1]` (`e2e.test.ts:950,955`), which fails with the Codex `toolFailure`.
* **Rationale & Recommendation**: Redefine `[TOOL_FAIL:...]` in the fake to Codex shapes (`status: "failed"`, `rawOutput.exit_code`). Mark 123 and 943 as Rewrite, and give the expected `tool_errors` values, for example `{tool:"run_command", error:"failed with exit code 1", count:N}`.

### F9. The fake has no switches for several new tests - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 819-876, 914-946`
* **Discrepancy Description**: The following tests have no switch or marker that can trigger them:
  * "Reports the model from model_usage, else from the last model set": no switch omits `_meta.quota.model_usage`, and the plan does not say which model id the fake reports.
  * The `usage` fallback to the last `usage_update` (design line 245): no switch.
  * "model -32602 to model_not_found": `resolveModel` rejects unknown ids before any set (`src/routing.ts:441-443`). The fake cannot reject a listed model, so this path is unreachable. `q3-stale-model.ndjson:7` shows the shape to copy.
  * "never writes a planted key into an error, the log or the stderr tail": no marker writes `$CODEX_API_KEY` or an `sk-` token to stderr or into an error message. The plan also does not say which assertion checks each of the three outputs.
  * The mode value that was set cannot be observed, because agy's reply echo has no `mode=` (`fake-acp.mjs:744`).
  * `reasoning_effort` lists (lines 827-835) are given for only two of the seven model ids. `setup.ndjson:5` shows low..ultra for the others.
* **Rationale & Recommendation**: Add each switch or marker to the Add list, for example `FAKE_ACP_REJECT_MODEL=<id>` and a planted-key marker. Add a mode echo and the per-model lists. Otherwise drop those tests and state that those branches are untested.

### F10. `[WORKSPACE_REQ]` cannot work as a prompt marker - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`
* **Affected Scope:** `Lines 865-867`; test at line 937
* **Discrepancy Description**: The fake reads markers from the `session/prompt` text (`fake-acp.mjs:287`). `session/new` runs before any prompt, so it never sees the marker.
* **Rationale & Recommendation**: Make it an environment switch, for example `FAKE_ACP_WORKSPACE_REQ=1`, or name the phase in which it fires.

### F11. The no-credentials tests are not isolated from the developer's environment - Severity: Major

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 931-937, 952`; Phase 5 "empty `CODEX_HOME`"
* **Discrepancy Description**: agy's `withMcpClient` copies all of `process.env` into the server (`e2e.test.ts:20-23`), and `hasApiKey()` reads `CODEX_API_KEY` and `OPENAI_API_KEY` (`src/routing.ts:536-539`). On a machine with a key exported, "returns auth_required with no login and no key" authenticates and passes the setup step instead of failing as the test expects.
* **Rationale & Recommendation**: Require the test helper to delete both variables unless a test sets them. The Phase 5 empty-`CODEX_HOME` step also needs both variables unset.

### F12. The repository file disposition table is incomplete and has wrong paths - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 646-649, 712, 720-722, 731-734, 778-803`
* **Discrepancy Description**:
  * `review-round-1/` (7 files, including `design-before-round-1.md`) and `review-context/` (2 files) have no disposition.
  * `consolidated_review_report.md` is listed as Keep with no path. It exists only in `review-round-1/`, and line 648 places it there.
  * `implementation_readiness_report.md` is listed for deletion at the root, where it did not exist when the plan was written.
  * Created files have no Create row: `tests/*.test.ts`, `.claude-plugin/*`, `commands/*`, `skills/...`, `README.md`, `.github/workflows/ci.yml`, `.rumdl.toml` and `dist/server.cjs`. They appear only in prose.
  * `.serena/` appears both as its own Ignore row and in the `.gitignore` row.
  * The plan does not say whether the `.gitignore` list replaces the current four lines or adds to them.
  * The Phase 5 smoke-results file has no row.
* **Rationale & Recommendation**: List every path from `git status` and every new file with its full path and an explicit disposition. Drop the duplicate `.serena/` row. State that the `.gitignore` list is additions. Add the smoke-results path.

### F13. No commit step, so the `dist` drift check passes on any content - Severity: Major

* **Reviewer Lens:** `egm-style`, `egm-codebase-details`
* **Affected Scope:** `Lines 667, 791, 800, 805-806, 950-951`
* **Discrepancy Description**: The repository has no commits, and `dist/` is untracked. `git diff --exit-code dist/server.cjs` passes for an untracked file whatever its content. Line 791 says "commit the bundle", and line 800 says "before the first commit", but no phase says when to commit or what to stage. The mutation checks (lines 950-957) say "then restore" but have no restore mechanism without a commit, and no phase gate runs them.
* **Rationale & Recommendation**: Add explicit `git add` and commit steps to a named phase, and run the drift check after them. Name the phase that runs the mutation checks, and give the restore command, for example `git checkout -- <file>` after the first commit.

### F14. CI runs a markdown lint that no phase gate runs - Severity: Major

* **Reviewer Lens:** `egm-codebase-details` (Major), `egm-implementation-readiness` (Nit)
* **Affected Scope:** `Lines 787-790, 805`
* **Discrepancy Description**: The copied `ci.yml` runs `rvben/rumdl` on `.` (`agy-subagent/.github/workflows/ci.yml:20-22`). agy's `.rumdl.toml` relaxes MD013 only for code blocks. The Phase 4 gate does not run rumdl. CI would lint `concepts_brief.md`, this design and any kept review files, and kept documents have lines over 80 characters (for example target lines 724 and 960).
* **Rationale & Recommendation**: Add a local rumdl run to the Phase 4 gate, or exclude paths in `.rumdl.toml`. Consider adding `.rumdl_cache/` to `.gitignore`.

### F15. Phase 5 live smoke has no procedure, pass criteria or record location - Severity: Major

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 808-817`
* **Discrepancy Description**: The plan does not name the harness: MCP calls from Claude Code, a script, or `tests/record.mjs`. It does not say how to kill the child, or how to run the MCP server with an empty `CODEX_HOME`. No item has an expected result, for example the timeout value, the stale id or `astra`. The gate "each item's result is recorded" names no file and cannot fail. `astra` depends on the account: `q13-bogus-api-key.ndjson:7` lists `gpt-6-astra`, while `setup.ndjson:5` does not. Design lines 158-159 and 261 say astra was not live, which is true only for the login fixture.
* **Rationale & Recommendation**: Name the harness or a new script and its path. Give one command or call per item, with its expected result and a pass/fail rule for `astra`. Name the file that records the results.

### F16. The coverage claim has no mapping behind it - Severity: Major

* **Reviewer Lens:** `egm-style`, `egm-codebase-details`
* **Affected Scope:** `Lines 914, 968-969`
* **Discrepancy Description**: Line 968 says each Goal, CUJ and Live smoke item maps to a named test or smoke step, but the document gives no mapping. Items with no named test or step:
  * The `codex`, `codex-search` and `codex-review` commands (Goal 2).
  * The `/codex-models` parsing of "Live models:".
  * The `__list_models__` e2e case (CUJ 5). This case also contradicts line 914's claim that every designed behaviour without a table row has a new test.
  * CUJ 3 (`read_only: true` turns writes into failures). Only the routing unit test of the mode table covers it.
* **Rationale & Recommendation**: Add a Goal/CUJ-to-test table, or narrow the claim to what exists.

### F17. The fixture privacy scrub has no gate - Severity: Major

* **Reviewer Lens:** `egm-style` (Major), `egm-implementation-readiness` (Nit), `egm-codebase-details` (Nit)
* **Affected Scope:** `Lines 800, 963-966`
* **Discrepancy Description**: Line 800 requires replacing `<PLAN LABEL>`, `<PLAN>` and the home paths "that escaped redaction", but it gives no search command and no locations. The only split-path candidate found is `q6-readonly-forced.ndjson:49`. The secrets scan looks only for `sk-` and `Bearer` tokens, so nothing checks for the email, `/home/`, `<PLAN>` or `<PLAN>` after the edit. `tests/record.mjs:14-20` does not redact `label` or `plan`, so a re-recording brings the values back.
* **Rationale & Recommendation**: Add a check such as `grep -R -n -E '/home/|<PLAN>|@' tests/fixtures`, with a positive control and an allow-list. Give the exact strings and lines to replace and the replacement value, for example `"label":"PLAN"`. Add `label` and `plan` to `redact` in `record.mjs`, or note the gap. State that each edit stays within one line, so the fixture `file:line` citations stay valid.

### F18. The CI copy and the plan's gate commands disagree - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 776, 787-790, 958-967`
* **Discrepancy Description**: The copied CI step runs `claude plugin validate .` without `--strict` (`agy-subagent/.github/workflows/ci.yml:26`), but the Phase 3 gate and Verification use `--strict`. The grep gate exits 1 when it finds nothing, so a CI step must negate it.
* **Rationale & Recommendation**: Pick one validate form. Write the CI step as `! grep …`.

### F19. Copy-and-replace of `plugin.json`, marketplace, commands and skill leaves gaps - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 735-770`
* **Discrepancy Description**:
  * A mechanical replace in `acp_cmd` produces a wrong example from `["agy","acp","--sandbox"]` (`agy-subagent/.claude-plugin/plugin.json:66`). `review_skill` keeps its "plugin:skill … built-in critique" wording.
  * The marketplace's top-level `description` (`agy-subagent/.claude-plugin/marketplace.json:3`) and the commands' `description` and `argument-hint` lines (`agy-subagent/commands/agy*.md:2-3`) say "Gemini". The plan gives no replacement text, and "the description above" (line 765) is ambiguous.
  * `agy-models.md` runs `Bash(agy models:*)`, so `codex-models.md` is a full rewrite, not a copy.
  * For `codex-review`, the order of "Do not create, edit or delete files." against "Review <target>" is not given. The plan does not say whether the `warnings` relay line (`agy-review.md:19`) is dropped.
  * The `SKILL.md` frontmatter text is not given.
  * The `env` keys `_REVIEW_SKILL`, `_CANCEL_GRACE_MS` and `_LOG_FILE` appear as suffixes only.
  * The `thought_level` example "low, medium, high, xhigh, max" (line 747) is not supported by the evidence at design lines 299-301, which show only `low`..`ultra` and `low`..`max`.
* **Rationale & Recommendation**: Give the final strings, the full `codex-models.md` text and full env key names, for example `CODEX_SUBAGENT_CFG_REVIEW_SKILL`. Confirm `xhigh` in the fixtures or drop the example list.

### F20. Some Port test rows need changed assertions - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`, `egm-style`
* **Affected Scope:** `Lines 880-912, 894`
* **Discrepancy Description**: Routing test 241 is marked Port but asserts `["agy","acp","--sandbox"]` (`agy-subagent/tests/routing.test.ts:242-249`). It needs `["codex-acp"]`, so it is a Rewrite. Port rows such as `resolveThoughtLevel (407, 443)` and the `validateRequest` rows cover code that rows 1-3 change. Their agy assertions may assume the fixed `low`..`ultra` list. The agy test directory path is not given.
* **Rationale & Recommendation**: Mark 241 as Rewrite. Confirm that no Port row asserts `ultra` or the fixed list. Give the agy test path once.

### F21. Rows 3 and 8 give no exact message text - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 679, 684, 898`
* **Discrepancy Description**: Row 3 must "name the live values", but there are none when `supportedThoughtLevels` is null (`src/routing.ts:460`; agy test 419 case r1). Row 8 gives no text for the mode-mismatch `protocol_error`.
* **Rationale & Recommendation**: Give both message texts, including the null case.

### F22. `auth_method` type and scope are unclear - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Line 688` (row 12)
* **Discrepancy Description**: "Always set" `auth_method` conflicts with the optional `auth_method?` type (`src/routing.ts:54`). `CodexRunError` has no `auth_method`. Design line 73 ("Success and error results … plus auth_method") can be read as covering errors, but row 12 covers success only.
* **Rationale & Recommendation**: Add the type change, and decide whether errors carry `auth_method`.

### F23. Code texts differ from the design without a table row - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 675-692`
* **Discrepancy Description**: The `ERROR_HINTS` for `codex_missing` (`src/routing.ts:81`, "Install codex-acp…") and `protocol_error` (`src/routing.ts:88`) differ from the design's Errors table. Row 7 omits "forget the session" (design line 214).
* **Rationale & Recommendation**: List these differences as rows, or accept the code text in the design.

### F24. `FAKE_ACP_BAD_KEY` semantics and a test title contradict the rules - Severity: Nit

* **Reviewer Lens:** `egm-implementation-readiness`, `egm-codebase-details`
* **Affected Scope:** `Lines 859-864, 933-938`
* **Discrepancy Description**: `FAKE_ACP_BAD_KEY` says "authenticate succeeds, then the prompt returns -32000". With the default logged-in fake, `session/new` succeeds without `authenticate`, so the switch sends `authenticate` only when combined with `FAKE_ACP_NO_LOGIN`. The plan does not say this. The bogus-key fixture authenticated before `session/new` (`q13-bogus-api-key.ndjson:3-6`), so it does not show the sequence after `-32000`. The test title "authenticates before session/load" contradicts rule 2, where the load fails first, then authenticate runs, then the load repeats.
* **Rationale & Recommendation**: State how the two switches combine. Rename the test to match rule 2.

### F25. The permission handler loses its tests - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 855, 906`
* **Discrepancy Description**: The plan drops the permission-handler tests and the `[PERM_*]` markers. The handler at `src/acp.ts:437-451` stays live, and step 8 describes its `reject_once` preference.
* **Rationale & Recommendation**: Add one small test, or state that the handler is untested.

### F26. Bare line ranges do not name a file - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 694-703`
* **Discrepancy Description**: Ranges such as `(437-451)`, `719-726` and `1103-1105` imply `src/acp.ts` without saying so.
* **Rationale & Recommendation**: Prefix each range with its file.

### F27. The README citation check has no owner - Severity: Nit

* **Reviewer Lens:** `egm-style`
* **Affected Scope:** `Lines 785-786`
* **Discrepancy Description**: "Check: each factual line cites a source line or a fixture line in a review pass" does not say who reviews, or whether the README carries the citations.
* **Rationale & Recommendation**: Name the reviewer and say where the citations live.

### F28. The `task-REDACTED` note has no action and an unconfirmed count - Severity: Nit

* **Reviewer Lens:** `egm-style`, `egm-codebase-details`
* **Affected Scope:** `Lines 963-966`
* **Discrepancy Description**: The note gives the origin of the 78 `task-REDACTED` strings but no action. One reviewer found 18 lines across 11 fixtures and could not confirm the occurrence count.
* **Rationale & Recommendation**: State that the strings stay, or drop the unverified origin and count.

### F29. Review disposition entries lack definitions and locations - Severity: Nit

* **Reviewer Lens:** `egm-style`, `egm-implementation-readiness`
* **Affected Scope:** `Lines 671-673, 973-1024`
* **Discrepancy Description**: `Q1`-`Q8` are never defined in this document. Most entries ("M-J: applied.", "M-L: applied.", "M-O: applied per Q5 and Q6") name no location. Line 671-673 and B-2 claim the table came from reading the sources in full, which is a process claim without evidence, and F5 and F23 list gaps it missed. Reviewers did not check the entries against `review-round-1/consolidated_review_report.md`, as instructed.
* **Rationale & Recommendation**: Add a section pointer or short description to each entry. Define the Q-ids or cite `concepts_brief.md` lines. Calibrate or drop the "read in full" sentence.

### F30. The N-B disposition omits an advertised capability - Severity: Nit

* **Reviewer Lens:** `egm-codebase-details`
* **Affected Scope:** `Lines 1012-1014`
* **Discrepancy Description**: N-B says "no recorded close call", which is true. However, `setup.ndjson:2` advertises `sessionCapabilities.close`.
* **Rationale & Recommendation**: Note `session/close` as an open option.

## Checks that passed

* Every file:line in the difference table and "Already present" list matches `src/*.ts` (`egm-implementation-readiness`, `egm-codebase-details`).
* The test plan covers every agy test (42 routing, 25 e2e, 6 tool-errors, 3 sandbox-wrap, 1 child-env), and every cited agy line number is correct (`egm-codebase-details`).
* Every fake marker the plan keeps, drops or renames exists in `agy-subagent/tests/fake-acp.mjs` (`egm-codebase-details`).
* The grep gate currently passes on `src` (`egm-codebase-details`).
* The Phase 2 `test` script (lines 723-724) matches the four-file plan, "five test files" matches `package.json:13`, and `ci` is `typecheck && test`, so the Phase 3 gate `npm run ci` matches it (`egm-style`).

No reviewer ran `tsc`, `npm test` or `claude plugin validate`.
