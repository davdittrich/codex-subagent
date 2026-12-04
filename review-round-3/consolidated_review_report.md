# Consolidated Review Report (round 3)

**Target:** `docs/designs/codex-subagent.md` (1,327 lines). **Mode:** Consolidated report, all rubrics, no resolution step. **Date:** 2026-12-04. Earlier rounds: `review-round-1/`, `review-round-2/`.

The document was not edited during this round. All five stages saw the same text. Every reviewer had the lean-ctx tools this round.

## Verdict

No Blocker. The scope is right (Stage 8 found no scope problem) and the design holds together (Stage 6 could paraphrase every section). The remaining work is precision: facts to correct, tests that cannot see what they claim to test, and plan steps that leave a choice to the implementer. One fix pass closes it. A fourth full review round is not worth its cost: check the fixes with a targeted read of the changed rows.

Raw findings: 74 (0 Blocker, 26 Major, 48 Nit). After merging: 0 Blocker actions, 14 Major actions, 4 Nit groups, 5 reviewer proposals declined. Round 2 had 2 Blockers and 46 Majors; round 1 had 3 Blockers and 55 Majors.

## Stage Status

| Stage | Report | Reviewers | Status | Blocker / Major / Nit |
| --- | --- | --- | --- | --- |
| 5 Initial zoom-out | `zoom_out_report.md` | zoom-out, inventive-catalyst | completed | 0 / 0 / 4 |
| 6 Comprehension | `comprehension_report.md` | comprehension | completed | 0 / 4 / 8 |
| 7 Critic | `critic_report.md` | design, structural, style | completed | 0 / 8 / 16 |
| 8 Intermediate zoom-out | `intermediate_zoom_out_report.md` | zoom-out | completed | 0 / 1 / 5 |
| 9 Implementation readiness | `implementation_readiness_report.md` | implementation-readiness, codebase-details, style | completed | 0 / 13 / 15 |

No reviewer was `not run`.

## Limits of this review

- Nobody re-verified every reviewer citation. Stage 9's synthesizer confirmed two Majors itself: `q6-workspace-edit.ndjson:37` has `"name":"exec_command"` (M1), and `src/acp.ts:971-975` retires the child only when `activeCount <= 1` (M8).
- Stage 7 found that no fixture shows a command running in `read-only` mode. The evidence is text in agent messages. That is a gap in the evidence, not proof that the mode fails.
- The codex-acp README copy is an excerpt of the main branch, not checked on codex-acp 2.2.2.
- Nobody ran `tsc`, `npm test` or `claude plugin validate`.
- Stage 9 M2 describes four root-level review reports. Those six round-2 reports moved to `review-round-2/` before this round, but the five round-3 reports now sit in the root and need the same disposition.

## Already decided (no question needed)

- **Alternative E (Stage 7 #8).** The owner decided on 2026-12-04 to keep "Not selected, not evaluated" (`concepts_brief.md`, D1). I keep it. The Alternatives Rule asks for a rationale; the design states that the owner gave none.
- **Environment variables the child inherits (Stage 7 #3, Stage 8 F4).** Record them (`CODEX_CONFIG`, `INITIAL_AGENT_MODE`, `CODEX_PATH`, `MODEL_PROVIDER`). Do not strip them: stripping is a new mechanism, and Stage 8 declines it.
- **Expired login with a valid `CODEX_API_KEY` (Stage 7 #4, Stage 8 F5).** Document the limit in Risks. Do not widen `withAuth`.

## Decisions that need the owner

None.

## Consolidated Action Items

### 🟡 Major

| Id | Action | Source findings |
| --- | --- | --- |
| M-1 | Mark the `read_only` hard switch as inferred, not proven: no fixture shows a command running in `read-only`, and the "outside the workspace" evidence comes from a `workspace-write` session. Rewrite smoke item 3 so it can detect a gap: it must run a command that writes (and one that reads outside the workspace) under `read_only: true`, and record the real result. | S7 #1, #2; S8 F1 |
| M-2 | Make the `sessionMode` signature readable: state the type of `taskTypeExplicit`, or pass the task-type value, so the function can choose between the `search` and `review`/`code` rows and apply the default `code`. | S6 #1 |
| M-3 | Name the tests that the coverage table and the state-file paragraph cite ("e2e defaults", "e2e crash recovery", "cold load") in the disposition table or the new-test list. | S6 #2 |
| M-4 | State how a warm turn resolves a new `model`: the code already uses the config options that the last `session/set_config_option` returned. Say so, with the code line. Add no pre-resolve step. | S6 #3; S8 F2 |
| M-5 | Add the cold-load default to the MCP tool description and `read_only` text ("an unknown `session_id` runs `read-only`; a call that sets `task_type` overrides the stored mode"). One clause. | S6 #4; S9 N11; S8 F3; S5 "server restart" |
| M-6 | Fix the fake: a failed tool call carries a name (`exec_command`, `q6-workspace-edit.ndjson:37`); specify the `authenticate` handler; the `auth_required` retire test needs a way to see a new pid; the "reported model" test needs a way to tell where the model came from; name the switch that one new test needs; the method log is shared across children, so state that. | S9 M1, M3, M4, M10, N7, N8 |
| M-7 | Fix the retire rows: row 6 relies on a failed-start path that does not retire under concurrency (`src/acp.ts:971-975`, `activeCount <= 1`); row 10 "at most once per child" must say what happens with overlapping calls. Then the `auth_required` retire test follows. | S9 M8, M9 |
| M-8 | Specify the privacy check completely: pattern, allow-list location and contents, command. State exact edits for the split home path. Say that the design body must not quote the strings the scrub removes. Keep the hand scrub and the permanent CI check; do not fix the recorder (Stage 5 agrees). | S9 M5, N3, N9; S6 #9; S5 "hand scrub" |
| M-9 | Complete the repository file table: disposition for the five round-3 reports in the root, and for the lint gate that scans them. Fix the `dist/server.cjs` row (it means "commit", Phase 1 builds it). | S9 M2, N10; S6 #12 |
| M-10 | Fix the `usage` type: "absent" conflicts with the required type. Add the type edit and the `makeError` edit to the change table. Also add the chunk capture site, the chunk type and the module for the new functions (row 15), and the two missing edit sites of row 7. | S9 M6, N1, N2 |
| M-11 | Align the `plugin.json` `userConfig` texts with `readSetting` (they contradict it); state how `claude -p` loads the plugin in smoke item 13 and what installs it before Phase 4. | S9 M7, M11; S6 #8 |
| M-12 | Decide the `tool-errors` e2e rewrite case by case (most agy cases are undecided). | S9 M12 |
| M-13 | Make the Review disposition appendix readable without the excluded review reports: one self-contained line per action, and define "scope filter" and the D1-D3 labels where the appendix first uses them. | S9 M13; S6 #11 |
| M-14 | Correct the factual slips: the size of `src/acp.ts` (1,426 lines at the time, and it has changed), a token figure and its model, the redaction claim (cited evidence the regex does not match), the cost cause stated as fact right after "the split is unknown", "the server never reads `OPENAI_API_KEY`" against the redaction text, "ported runner typechecks" (unattributed, stated twice), Risks saying tests "cover" behaviour that is not written yet, and the unrecorded `authenticate`-then-retry and unknown-session behaviour (label both inferred). Add to Risks the invalid-key cost (about 14.5 s per call) and the turn-1 setup failure that leaves an orphan Codex session. | S7 #5, #6, #7, #9, #10, #11, #12, #14, #15, #16; S5 "turn-1 failures" |

### 🟢 Nit (grouped)

| Id | Action | Source findings |
| --- | --- | --- |
| N-1 | Wording: rewrite the "retire a child" sentence as one explicit condition; define or delete `NO_BROWSER` (delete the sentence, per Stage 8 F6; add no Open Question); give `-32002` its meaning; define the kept fake markers in one line each; describe the log events and fields that smoke items 2 and 11 rely on; make the `ultra` message use caller wording; fix the unclear subject, misplaced sentence and dense risk row. | S6 #5, #6, #7, #10, #11; S7 #17, #18, #19; S9 N6, N14, N15 |
| N-2 | Remove review-process history from the design body and the plan body; the appendix keeps it. | S5 "review-process history"; S9 N13 |
| N-3 | Consistency: one prose name for the `thought_level` concept (or state the exception), complete the decision-label legend, fix Alternative C's mixed labels and its citation, state that the code anchors describe the target state, one citation style, formatting. | S7 #13, #20, #21, #22, #23, #24 |
| N-4 | Plan details: define "drift check" before first use, cite the fixture effort lists exactly, the fake spec's agy-only parts, the missing tooling and Phase 4 steps. | S6 #12; S9 N4, N5, N12 |

## Proposals declined (scope growth)

| Proposal | Why declined |
| --- | --- |
| Pre-resolve the model on every warm turn | The code already resolves from the last `set_config_option` result (Stage 8 F2). State it. |
| Strip or override codex-acp control variables in the child's environment | A new mechanism with no measured need (Stage 8 F4). Record them. |
| Widen `withAuth` for an expired login with a valid key | Adds a second path for a rare case (Stage 8 F5). Document the limit. |
| Fix the recorder so `record.mjs` redacts `label` and `plan` | The hand scrub plus the permanent CI check is smaller (Stage 5). |
| Add an Open Question for `NO_BROWSER` | The server never uses the method it hides, so the question has no decision behind it (Stage 8 F6). |

## Traceability

Every raw finding maps to one action or one declined proposal.

| Stage | Findings | Mapped to |
| --- | --- | --- |
| 5 | Hand scrub vs recorder fix | M-8; declined (recorder) |
| 5 | Review-process history | N-2 |
| 5 | Turn-1 setup failures leave an orphan session | M-14 |
| 5 | Server restart makes a `code` session read-only | M-5 |
| 6 | #1 | M-2 |
| 6 | #2 | M-3 |
| 6 | #3 | M-4 |
| 6 | #4 | M-5 |
| 6 | #5, #6, #7, #10, #11 | N-1 (#11 also M-13) |
| 6 | #8 | M-11 |
| 6 | #9 | M-8 |
| 6 | #12 | M-9, N-4 |
| 7 | #1, #2 | M-1 |
| 7 | #3 | Already decided (record, not strip) |
| 7 | #4 | Already decided (document the limit) |
| 7 | #5, #6, #7, #9, #10, #11, #12, #14, #15, #16 | M-14 |
| 7 | #8 | Already decided (D1) |
| 7 | #13, #20, #21, #22, #23, #24 | N-3 |
| 7 | #17, #18, #19 | N-1 |
| 8 | F1 | M-1 |
| 8 | F2 | M-4; declined (pre-resolve) |
| 8 | F3 | M-5 |
| 8 | F4 | Already decided; declined (strip) |
| 8 | F5 | Already decided; declined (widen `withAuth`) |
| 8 | F6 | N-1; declined (Open Question) |
| 9 | M1, M3, M4, M10, N7, N8 | M-6 |
| 9 | M2, N10 | M-9 |
| 9 | M5, N3, N9 | M-8 |
| 9 | M6, N1, N2 | M-10 |
| 9 | M7, M11 | M-11 |
| 9 | M8, M9 | M-7 |
| 9 | M12 | M-12 |
| 9 | M13 | M-13 |
| 9 | N4, N5, N12 | N-4 |
| 9 | N6, N14, N15 | N-1 |
| 9 | N11 | M-5 |
| 9 | N13 | N-2 |
