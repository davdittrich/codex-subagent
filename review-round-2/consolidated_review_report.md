# Consolidated Review Report (round 2)

**Target:** `docs/designs/codex-subagent.md` (1,024 lines). **Mode:** Consolidated report, all rubrics, no resolution step. **Date:** 2026-12-04. Round 1 is in `review-round-1/`.

The document was not edited during this round. All five stages saw the same text.

## Verdict

Close, but not ready to build. The scope is right: Stage 8 found no missing core piece and says the three-module port, the mode read-back, live tier resolution, the `ultra` rejection and the `deny_exec` no-op are the simplest workable core. Round 1 had 3 Blockers and 55 Majors; round 2 has 2 Blockers and 46 Majors, and most Majors are plan-level gaps in the fake and the phase gates.

Raw findings: 108 (2 Blocker, 46 Major, 60 Nit). After merging duplicates and applying Stage 8's scope filter: 2 Blocker actions, 13 Major actions, 5 Nit groups, and 6 reviewer proposals declined as scope growth.

## Stage Status

| Stage | Report | Reviewers | Status | Blocker / Major / Nit |
| --- | --- | --- | --- | --- |
| 5 Initial zoom-out | `zoom_out_report.md` | zoom-out, inventive-catalyst | completed | 0 / 6 / 10 |
| 6 Comprehension | `comprehension_report.md` | comprehension | completed | 0 / 4 / 9 |
| 7 Critic | `critic_report.md` | design, structural, style | completed | 1 / 15 / 19 |
| 8 Intermediate zoom-out | `intermediate_zoom_out_report.md` | zoom-out | completed | 0 / 5 / 9 |
| 9 Implementation readiness | `implementation_readiness_report.md` | implementation-readiness, codebase-details, style | completed | 1 / 16 / 13 |

No reviewer was `not run`. I fixed one miscount in the Stage 9 report header ("18 Nit" is 13).

## Limits of this review

- Nobody checked the reviewers' `file:line` citations; the synthesizers merged findings without re-verifying them.
- Stage 8 could not use Grep or Glob and did not read the agy repository, the codex-acp README copies or most fixtures. Stage 5 and Stage 7 reviewers read the fixtures only in part.
- Stage 9: nobody ran `tsc`, `npm test` or `claude plugin validate`. The zod "drops unknown keys" point (F4) comes from what the reviewer knows of the library.
- The codex-acp README copy is an excerpt of the main branch. Features the README names (`DEFAULT_AUTH_REQUEST`, session options, file-change report) are unverified on codex-acp 2.2.2.
- The Stage 7 Blocker on the `deny_exec` record is correct as a fact: the design cites `concepts_brief.md`, which holds the older decision. The owner decision exists only in this session's chat.

## How the stages disagree

Stage 8 judged several earlier findings. I use its judgement, because it applies the scope rule (smallest complete change). Where I follow it, the earlier finding is declined or downgraded below.

- Stage 7 Major "retired child has no kill deadline" is wrong. Stage 8 cites `src/acp.ts:1287-1291` and `1380-1387` and `679-685`, where the child is killed when the last other caller returns. Only the wording of line 41 misled. Confidence 75 (Stage 8 did not check whether sibling turns always carry a timeout).
- Stage 5 Majors on missing skill, auth retry and the soft no-edit rule become Nits. Stage 5 Nit remedy "cache the live model list" is retracted.

## Decisions that need the owner

1. **Alternative E (the existing `Codex Developer` agent) and the claim that `openai/codex-plugin-cc` exists.** The design says "Not selected, not evaluated" (your Q3 answer). Stages 5 and 7 still ask for an evaluation and a reason. One reviewer could not confirm that `openai/codex-plugin-cc` exists. Evaluate E now, or keep "not evaluated" and remove the unverified plugin claim?
2. **Stray API key and billing.** A stray `OPENAI_API_KEY` can switch billing from the subscription to the API. Stage 7 wants an opt-in setting or a warning. Stage 8 says to add one Risks row, because `auth_method` already reports the billing path. The smallest stronger step is to accept only `CODEX_API_KEY`, which reverses `concepts_brief.md:231-233`. Your choice: Risks row only, or accept only `CODEX_API_KEY`.
3. **Session options that change cost and behaviour (fast-mode, collaboration_mode / plan mode).** Stage 7 wants them pinned each turn. Stage 8 says: if adopted, add the two sets to `applySessionConfig` with no read-back and no new error; if not, add one accepted-risk line. Your choice: pin them, or accept the risk.

## Consolidated Action Items

### 🔴 Blocker

| Id | Action | Source findings |
| --- | --- | --- |
| B-1 | Record the round-1 decisions (the `deny_exec` no-op that supersedes `concepts_brief.md:219-223`, and Q2 to Q8) in `concepts_brief.md` with line numbers. Point the design's citations and the Review disposition at those lines. Make each disposition entry self-describing, so it needs no other report. | S7 Blocker; S6 #4; S8 "Settle deny_exec"; S9 F29 |
| B-2 | Fix the fake's state file. `FAKE_ACP_STATE_FILE` is both the session store (JSON, rewritten whole) and the method log (appended). Give the log its own file or field. | S9 F1 |

### 🟡 Major

| Id | Action | Source findings |
| --- | --- | --- |
| M-1 | Fix the phase order so every gate can pass. Merge Phases 1 and 2 (gate `npm test`), or list the `src/acp.ts:1128` call-site edit in Phase 1. Move the `read_only` schema change early enough for Phase 2 e2e tests. State the `sessionMode` signature and the new pure functions in the plan. No adapter or overload. | S9 F2, F3, F4; S6 #1; S8 "Phase 1 gate" |
| M-2 | Specify the fake and the tests so they can be written: the `withAuth` row for repeated `-32000`; the `-32000` to `auth_required` rule and fake error texts; how the protocol-version message arises; switches for each new test; `[WORKSPACE_REQ]` (a prompt marker cannot work); isolation of the no-credentials tests from the developer's `~/.codex` and environment; `FAKE_ACP_BAD_KEY` semantics; the e2e test title that says "before session/load" while the design is reactive; what `-32002` means. | S9 F5, F6, F7, F9, F10, F11, F24; S6 #2, #7 |
| M-3 | Resolve the tool-errors test dispositions against Codex `toolFailure`; give changed assertions for Port rows; keep tests for the permission handler or state it is deleted with them. | S9 F8, F20, F25 |
| M-4 | Complete the repository and gate plan: the file disposition table (wrong paths), a commit step so the `dist` drift check means something, a gate for the markdown lint that CI runs, a Phase 5 smoke procedure with pass criteria and a record location, the coverage mapping behind the parity claim, a gate for the fixture privacy scrub, one list of CI commands, the README citation check owner, and the CI terms Stage 6 flagged (`npm run ci`, drift check, `rumdl`, the guard on `claude plugin validate`). | S9 F12, F13, F14, F15, F16, F17, F18, F19, F27; S6 #9, #13 |
| M-5 | Correct tier resolution: the live model list depends on the account and the auth method (`astra` resolves on API-key accounts only). Fix CUJ 5 and the resolution text. Add one `routing.test.ts` case with the q13 list. Keep one list in the fake. The smoke step expects `model_not_found` for `astra` on a ChatGPT login only. | S5 #6; S7 "astra"; S8 "Tier resolution" |
| M-6 | Alternatives: rewrite C's con (it also applies to the chosen route) and its credited facts; settle E (owner decision 1); remove or verify the `codex-plugin-cc` claim. | S5 #1, Nit "Alt C con"; S7 "Alt E", "Alt C" x2 |
| M-7 | State all behaviour changes against agy in one table (the list is incomplete). Mark the Overview's API-key support as not observed (valid key path is unrecorded). Add a ported-runner caveat. | S7 "behaviour changes", "Overview API key", Nit "ported-runner" |
| M-8 | Stray-key billing: add one Risks row (owner decision 2). Do not add a setting or a warning. | S7 "stray API key"; S8 "Decline" |
| M-9 | Session options not pinned: apply owner decision 3. | S7 "Session options"; S8 Nit |
| M-10 | Concurrency, scalability, shared quota and session-map growth: answer with explicit "accepted" rows in Risks. Record one overlapping-prompt fixture, or make it a Phase 5 smoke item. Design no fallback. | S7 "Overlapping prompts", "scalability" |
| M-11 | Move unresolved unknowns out of the architecture text into Open Questions. State that close and delete are advertised (`setup.ndjson:2`) but unrecorded. Fix the Risks preamble ("every row has a mitigation"). | S7 "Unresolved unknowns", "Close and delete", "Risks preamble" |
| M-12 | Inherited `~/.codex` cost: add one Open Question for a `CODEX_CONFIG` spike. State that the cause of the 192,941-token turn is an inherited instruction, not a measured per-turn cost. | S5 #4; S7 "Token-cost"; S8 "Inherited cost" |
| M-13 | Mode table: define what "holds" means (two meanings). State that `REVIEW_SKILL` is unset by default, so default review turns trigger no skill lookup; state the `LOG_FILE` default. Add no skill pre-check. | S7 "holds"; S6 #3; S5 "missing skill"; S8 "Missing-skill" |

### 🟢 Nit (grouped)

| Id | Action | Source findings |
| --- | --- | --- |
| N-1 | Reword line 41 (retire a child): "kills the child when the last caller using it has returned; a turn that ignored cancel does not count". Add no kill timer. | S7 "retired child"; S8 Nit |
| N-2 | Structure: Alternatives share one entry format, use the standard header name and section order, one link style, no machine-specific path, move process metadata and the "Review disposition" reference out of the feature range. | S7 structural Nits; S5 "process metadata" |
| N-3 | Wording and precision: state the `--effort` prose-only exception at the `thought_level` section; name `withAuth` in the feature section; tie-break for equal versions; model field source (`configOptions[id=model].currentValue`); describe `/codex` and `/codex-search`; define agy-only terms in the test rows; key test rows by name, not line number; bare line ranges name a file; `auth_method` type and scope; exact message text for rows 3 and 8; correct the q5 citation; expired-login hint is a guess; fail-safe default mode; stale line numbers; repeated caveats; subjective wording; `task-REDACTED` note action; N-B disposition omits close/delete; cold load accepts any session id on disk (accept or state). | S5 Nits; S6 #5, #6, #8, #10, #11, #12; S7 Nits; S9 F21, F22, F23, F26, F28, F30 |
| N-4 | Deletions: the `usage_update` fallback; the `NO_BROWSER` paragraph (replace with one sentence: the server never uses the `chat-gpt` method); the `loadSession` guard (one row, one fake switch, one test); the "Hard deny_exec" Open Question; keep Alternative G only as rejected. Remove repeated `deny_exec` statements at lines 75, 112-113, 337-341, 488. | S8 Nits and "Settle deny_exec"; S5 "loadSession guard" |
| N-5 | Check the claim that `ultra` starts child sessions against the codex-acp README (S7 says the rationale conflicts with it); fix the text if the README differs. | S7 "ultra rationale" |

## Proposals declined (scope growth, per Stage 8)

| Proposal | Why declined |
| --- | --- |
| `MAX_CONCURRENT_TURNS` setting; one child per busy session | New setting and a new runner topology with no measured need. Answered by M-10 "accepted" rows. |
| Warnings for forced read-only on cold load, for a changed `agentInfo.version`, or for API-key billing | Revives the unused `warnings` path and reverses the choice to set no warnings. Billing is answered by M-8. |
| Per-turn file-change report, or a temporary git worktree, for the review no-edit rule | Needs a capability no fixture records, or path mapping. `read_only: true` is the hard switch; `workspace-write` was your choice (`concepts_brief.md:225-229`). Keep the Risks rows as accepted. |
| Switch auth to `DEFAULT_AUTH_REQUEST` | Replaces tested code (`withAuth`, 9 lines) with a main-branch README option that nobody checked on 2.2.2. At most a one-line Open Question. |
| Cache the live model list per child; close probe sessions | Adds state and invalidation to save a few session files. Document the side effect. Revisit after a `session/close` spike. |
| Reject a missing `skill` before sending (check against `available_commands_update`) | The cost came from an inherited instruction, not from the skill. The update arrives after `session/prompt`, so the check needs a wait or a cache. |

## Traceability

Every raw finding maps to one action or one declined proposal. Stage 8 re-judges many Stage 5 and 7 findings; each is mapped once, to the stronger place.

| Stage | Findings | Mapped to |
| --- | --- | --- |
| 5 | No check for an existing Codex integration; Alt C con | M-6 |
| 5 | Soft no-edit; own auth retry; probe sessions on disk | Declined |
| 5 | `~/.codex` cost | M-12 |
| 5 | Missing skill | M-13, declined (pre-check) |
| 5 | Tier resolution only for ChatGPT login | M-5 |
| 5 | `loadSession` guard | N-4 |
| 5 | Source line numbers stale; two thought_level paths; q5 citation; expired-login hint; fail-safe default mode; test table keyed by line | N-3 |
| 5 | Process metadata | N-2 |
| 6 | #1 | M-1 |
| 6 | #2, #7 | M-2 |
| 6 | #3 | M-13 |
| 6 | #4 | B-1 |
| 6 | #5, #6, #8, #10, #11, #12 | N-3 |
| 6 | #9, #13 | M-4 |
| 7 | Blocker (`deny_exec` record) | B-1 |
| 7 | Alternative E; Alternative C (two findings); Alt C facts | M-6 |
| 7 | Behaviour changes incomplete; Overview API key; ported-runner claim | M-7 |
| 7 | Stray API key | M-8 |
| 7 | astra / live list differs by auth | M-5 |
| 7 | Session options not pinned | M-9 |
| 7 | Retired child kill deadline | N-1 |
| 7 | Overlapping prompts; scalability and quota | M-10 |
| 7 | Unresolved unknowns; close/delete advertised; Risks preamble | M-11 |
| 7 | Token-cost cause | M-12 |
| 7 | "holds" two meanings | M-13 |
| 7 | Alternatives structure; header name; section order; link styles; Review disposition reference | N-2 |
| 7 | Metadata vs "Drafter's reason"; repeated caveats; "Two name generations"; two thought_level rules; subjective wording; read-only evidence; cold load any id; smaller auth gaps | N-3 |
| 7 | `usage` fallback; NO_BROWSER | N-4 |
| 7 | Missing skill rejected early | Declined |
| 7 | `ultra` rationale | N-5 |
| 8 | Tier resolution | M-5 |
| 8 | Decline Stage 7 growth | M-8, M-10, Declined |
| 8 | Settle `deny_exec` | B-1, N-4 |
| 8 | `~/.codex` cost | M-12 |
| 8 | Phase 1 gate | M-1 |
| 8 | Kill deadline | N-1 |
| 8 | Missing-skill; auth retry; soft no-edit; probe cache | M-13, Declined |
| 8 | NO_BROWSER; `usage_update`; `loadSession` guard | N-4 |
| 8 | Session options | M-9 |
| 9 | F1 | B-2 |
| 9 | F2, F3, F4 | M-1 |
| 9 | F5, F6, F7, F9, F10, F11, F24 | M-2 |
| 9 | F8, F20, F25 | M-3 |
| 9 | F12, F13, F14, F15, F16, F17, F18, F19, F27 | M-4 |
| 9 | F21, F22, F23, F26, F28, F30 | N-3 |
| 9 | F29 | B-1 |
