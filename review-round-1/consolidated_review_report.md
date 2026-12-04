# Consolidated Review Report

**Target:** `docs/designs/codex-subagent.md` (653 lines). **Mode:** Consolidated report, all rubrics, no resolution step. **Date:** 2026-12-04.

The document was not edited during the review. All five stages saw the same text.

## Verdict

Not ready to build. Stage 9 returned NOT READY from both technical reviewers. The feature design (lines 1-470) is close: Stages 5 and 8 say "approve after changes". The plan (lines 471-653) has 3 Blockers.

Raw findings: 115 (3 Blocker, 55 Major, 57 Nit). After merging duplicates: 3 Blocker, 17 Major actions, 6 Nit groups.

## Stage Status

| Stage | Report | Reviewers | Status | Blocker / Major / Nit |
| --- | --- | --- | --- | --- |
| 5 Initial zoom-out | `zoom_out_report.md` | zoom-out, inventive-catalyst | completed | 0 / 8 / 9 |
| 6 Comprehension | `comprehension_report.md` | comprehension | completed | 0 / 6 / 10 |
| 7 Critic | `critic_report.md` | design, structural, style | completed | 0 / 16 / 15 |
| 8 Intermediate zoom-out | `intermediate_zoom_out_report.md` | zoom-out | completed | 0 / 13 / 13 |
| 9 Implementation readiness | `implementation_readiness_report.md` | implementation-readiness, codebase-details, style | completed | 3 / 12 / 10 |

No reviewer was `not run`.

## Limits of this review

- Nobody checked the reviewers' `file:line` citations. The synthesizers merged findings and did not re-verify them.
- Stage 5 inventive-catalyst read only 2 fixtures. Stage 7 style could not use Grep. Stage 7 structural read one fixture header and no agy source. Stage 8 read none of agy `acp.ts`, the agy tests or the agy design doc in full.
- Stage 9 M11 (crash recovery after API-key auth) rests on behaviour that no fixture records. It is inferred.
- Stage 6 read the document alone, by design. It checked nothing against code.

## Decisions that need the owner

These actions undo or conflict with a decision the owner already made. I do not apply them without the owner.

1. **`deny_exec` warning (action M-A).** Today the design warns only when an execute tool call ran (the owner accepted this on 2026-12-04). Stages 5, 7, 8 and 9 show that Codex tags ordinary reads as `kind:"execute"` (`tests/fixtures/q6-workspace-edit.ndjson:42`), so the warning fires on almost every turn. The brief predicted this. Stage 8 says the owner must approve the change.
2. **Auth logic size (action M-B).** Stage 8 N3 says the auth steps are larger than needed and undo the approved auth order. Stage 8 N4 says the goal "an API key never appears in a result" cannot be met as written.
3. **Alternatives (action M-M).** Stage 7 says rejections credited to the owner have no link, and Alternative D (`codex mcp-server`) and E were never evaluated. Stage 7's structural reviewer would rate this a Blocker if the standard is read literally. Stage 8 says D is the cheapest option and is still unevaluated.
4. **Risks section (action M-N).** Stage 7 asks for a Risks and Mitigations section. Stage 8 N5 says the proposed mitigations add mechanisms beyond parity.

## Consolidated Action Items

### 🔴 Blocker

| Id | Action | Source findings |
| --- | --- | --- |
| B-1 | Add phases and checkpoints to the plan: an order of work, a verifiable end state per phase, and a stop point. | S9 B1 |
| B-2 | Correct the current-state claim at line 477: "three places" lists only two rework items. State the real differences between the copies and the design, found by diffing `src/` against the design. | S9 B2, S5 #12, S8 S5-12, S6 #1 |
| B-3 | Fix "port the agy test names one to one". The agy tests assume a scripted fake and permission paths that the design drops. Decide which agy tests port, which are rewritten, and which are deleted. This links to M-Q (the fake). | S9 B3, S8 N1, S8 N2 |

### 🟡 Major

| Id | Action | Source findings |
| --- | --- | --- |
| M-A | **Owner decision.** Redefine or remove the `deny_exec` warning. State what `deny_exec` does on Codex, how `/codex-review` runs tests without editing, and what `read_only` guarantees. Align Step 4 with the mode table. | S5 #1, #11; S7 #1; S8 S5-1; S9 M1, M9; S6 #13 |
| M-B | **Owner decision.** Simplify and make the auth design enforceable: the server cannot force `CODEX_API_KEY` before `OPENAI_API_KEY`. Define the retry at `session/prompt` and its cost. Define crash recovery under API-key auth. Define `auth_method` values and source. Fix the redaction scope against the goal on API keys. | S7 #4, #5, #6, #12; S8 N3, N4; S9 M11, M12; S5 #10, #15; S6 #7, #11 |
| M-C | Mark the expired-login (`-32603`) and quota mappings as unrecorded. Add a recording or an explicit "inferred" label. | S7 #7; S5 #9; S8 S5-9 |
| M-D | Define `skill` and `review_skill` on Codex. Define the other `agy_run` options the design keeps (`digest`, `verbose`, `deny_readonly_exec`). | S5 #2; S8 S5-2; S6 #2 |
| M-E | Fix the token-cost claims. 193K tokens is a result of one task and one user's `~/.codex`, not a per-turn cost. State units and conditions. | S5 #3; S7 #15; S8 S5-3 |
| M-F | Read back `mode` after `session/set_config_option`. A failed set leaves a wider sandbox. | S5 #4; S8 S5-4 |
| M-G | Revisit `json_schema` validation. The transcript marks message boundaries, so a failure on narration is avoidable. | S5 #5; S8 S5-5 |
| M-H | Fix the `thought_level` check (wrong list). Decide what `ultra` does, because it starts Codex child sessions. State the default effort per task type. | S5 #6, #13; S7 #3; S8 S5-6; S6 #9; S9 N7 |
| M-I | Drop or redefine "generic code ranges stay identical to agy". The copy already differs. Remove the `diff`-based port-tracking claim or add a step that produces it. | S5 #7; S8 S5-7; S9 N3; S6 #16 |
| M-J | Remove the pin on `agentInfo.version`. It breaks the plugin on every codex-acp release. | S5 #8; S8 S5-8 |
| M-K | Add one table row for a cold `session/load` with an unknown `task_type`. Decide `read_only` on follow-ups and cold loads. | S7 #2; S9 M10; S8 N7 |
| M-L | Weaken the parity claim to what the fixtures show. Concurrency on one child is not observed. | S7 #8 |
| M-M | **Owner decision.** Evaluate Alternatives D and E, or record why not. Replace owner-attributed rejections that have no link. | S7 #9; S8 N8 |
| M-N | **Owner decision.** Add a Risks and Mitigations section, limited to parity-level mitigations. | S7 #10; S8 N5 |
| M-O | Decide whether agy alias names and the per-task default effort are dropped. If dropped, say so. | S7 #11; S8 N6 |
| M-P | Fix CUJ 1 (the server does not set `luna`). Use one name for the decision-maker, use consistent decision labels, and settle the unverified third-party claim. | S7 #13, #14, #16; S6 #6 |
| M-Q | Make the plan buildable. Define `initialize` check behaviour, align the `acp.ts` list with the Request flow on permissions and model fallback, specify the fake ACP server, cover every designed behaviour in the test list, specify the plugin manifest, give working files and unshipped references a disposition, and replace "exact text left to the implementer" with the text. | S9 M2, M3, M4, M5, M6, M7, M8; S8 N1 |
| M-R | Define terms for a new reader: tier order (`astra` is not in the live list), the retire behaviour, settings variable names (`CODEX_SUBAGENT_*` against `CODEX_SUBAGENT_CFG_*`), and the retire rule. | S6 #3, #4, #5; S8 N9 |

### 🟢 Nit (grouped)

| Id | Action | Source findings |
| --- | --- | --- |
| N-A | Fix factual slips: "1,400-line AcpRunner", "model ids carry no tier word", `NO_BROWSER` claim, the harness default of `NO_BROWSER=1`, and the `record.mjs` note. | S7 #17, #18, #19; S5 #17; S8 S5-17; S9 N5 |
| N-B | Close probe sessions after model resolution. Say when resolution runs. Say what happens when `luna` is missing. A missing `codex` binary needs an error class. | S5 #14; S7 #20, #21 |
| N-C | Remove the history replay on crash recovery that the server then discards. Review the `resume` alternative. | S5 #16; S8 S5-16 |
| N-D | Structure: move Open Questions later, move Additional Resources and Future Improvements out of NFR, use the standard header names, make references links, wrap the long line, and remove repeated rules. | S7 #25, #27, #28, #29, #30, #31 |
| N-E | Wording: remove subjective or unmeasurable claims, stop calling the document "the design", fix overloaded terms and the ambiguous model goal, drop the AGENTS.md caveat if it drives no decision. | S7 #22, #23, #24, #26; S9 N9, N10; S6 #14 |
| N-F | Plan details: CI workflow, which test the mutation check names, `package.json` test list, `.gitignore` content, item 14 "Create" for a file that exists, `hydrogen\|neon\|carbon` grep gate explained, mode precedence, task type default, reported-model fallback, `-32602` mapping location. | S9 N1, N2, N4, N6, N8; S6 #8, #10, #12, #15; S8 N7 |

## Traceability

Every raw finding maps to one action. Stage 8 repeats the 17 Stage 5 findings (ids `S5-n`) and adds 9 new ones (`N1` to `N9`). I counted these 17 once, under their Stage 5 id.

| Stage | Findings | Mapped to |
| --- | --- | --- |
| 5 | #1, #11 | M-A |
| 5 | #2 | M-D |
| 5 | #3 | M-E |
| 5 | #4 | M-F |
| 5 | #5 | M-G |
| 5 | #6, #13 | M-H |
| 5 | #7 | M-I |
| 5 | #8 | M-J |
| 5 | #9 | M-C |
| 5 | #10, #15 | M-B |
| 5 | #12 | B-2 |
| 5 | #14 | N-B |
| 5 | #16 | N-C |
| 5 | #17 | N-A |
| 6 | #1 | B-2 |
| 6 | #2 | M-D |
| 6 | #3, #4, #5 | M-R |
| 6 | #6 | M-P |
| 6 | #7, #11 | M-B |
| 6 | #8, #10, #12, #15 | N-F |
| 6 | #9 | M-H |
| 6 | #13 | M-A |
| 6 | #14 | N-E |
| 6 | #16 | M-I |
| 7 | #1 | M-A |
| 7 | #2 | M-K |
| 7 | #3 | M-H |
| 7 | #4, #5, #6, #12 | M-B |
| 7 | #7 | M-C |
| 7 | #8 | M-L |
| 7 | #9 | M-M |
| 7 | #10 | M-N |
| 7 | #11 | M-O |
| 7 | #13, #14, #16 | M-P |
| 7 | #15 | M-E |
| 7 | #17, #18, #19 | N-A |
| 7 | #20, #21 | N-B |
| 7 | #22, #23, #24, #26 | N-E |
| 7 | #25, #27, #28, #29, #30, #31 | N-D |
| 8 | N1 | B-3, M-Q |
| 8 | N2 | B-3 |
| 8 | N3, N4 | M-B |
| 8 | N5 | M-N |
| 8 | N6 | M-O |
| 8 | N7 | M-K, N-F |
| 8 | N8 | M-M |
| 8 | N9 | M-R |
| 9 | B1 | B-1 |
| 9 | B2 | B-2 |
| 9 | B3 | B-3 |
| 9 | M1, M9 | M-A |
| 9 | M2, M3, M4, M5, M6, M7, M8 | M-Q |
| 9 | M10 | M-K |
| 9 | M11, M12 | M-B |
| 9 | N1, N2, N4, N6, N8 | N-F |
| 9 | N3 | M-I |
| 9 | N5 | N-A |
| 9 | N7 | M-H |
| 9 | N9, N10 | N-E |

Stage 8 `S5-n` findings keep the mapping of their Stage 5 `#n`, with this shift: `S5-1` to M-A, `S5-2` to M-D, `S5-3` to M-E, `S5-4` to M-F, `S5-5` to M-G, `S5-6` to M-H, `S5-7` to M-I, `S5-8` to M-J, `S5-9` to M-C, `S5-10` to M-B, `S5-11` to M-A, `S5-12` to B-2, `S5-13` to M-H, `S5-14` to N-B, `S5-15` to M-B, `S5-16` to N-C, `S5-17` to N-A.
