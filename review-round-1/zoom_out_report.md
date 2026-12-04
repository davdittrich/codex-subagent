# Goldfish Review Report

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (`1-653`)

Stage 5 (Initial Zoom Out). Two reviewers ran: `zoom-out` gave the verdict "approve after changes". The Synthesizer merged duplicate findings and did not re-verify the cited evidence. Severity counts after merging: 0 Blocker, 8 Major, 9 Nit.

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `zoom-out` | completed |
| `inventive-catalyst` | completed |

Coverage limits that the reviewers reported:
- `inventive-catalyst` could not list `tests/fixtures/`, so it checked only `setup.ndjson` and `q8-load-after-kill.ndjson`.
- `zoom-out` read the fixtures in slices only. Neither reviewer read all of agy `src/*.ts` or the agy tests.

## Prioritized Findings (Blockers -> Major -> Nits)

### 1. `deny_exec` only adds a warning, and `/codex-review` can edit the repo it reviews - Severity: Major
* **Reviewer Lens:** `zoom-out`, `inventive-catalyst`
* **Affected Scope:** `L237-255` (Session mode and `deny_exec`), `L94-95`, `L243`, `L314-315`, `L373-379` (Alternative F), `L493-500`, `L585-586`, `L593`
* **Discrepancy Description:**
  * On Codex, `deny_exec` selects no mode, so every permission request gets `reject_once` either way. Its only effect is the warning "deny_exec was not enforced".
  * Codex never sends a permission request (`L249-250`). It runs reads as `exec_command`, and some of them have the tag `kind:"execute"` (`tests/fixtures/q6-workspace-edit.ndjson:42`). So the warning fires on almost every turn. `concepts_brief.md:62-64` predicted this and said the warning "must be removed or redefined".
  * `/codex-review` passes `review` with `deny_exec` (`L593`, agy `commands/agy-review.md:13`). According to the table at `L243`, that request runs in `workspace-write`. The command meant for critique without side effects can therefore edit the repository it reviews.
  * In agy, `deny_exec` is the default only for tasks that are not `code` (agy `src/routing.ts:661-668`).
* **Rationale & Recommendation:**
  * Minimum fix: `/codex-review` passes `read_only: true`. The spike shows that shell still runs and writes fail in that mode (`q8-load-after-kill.ndjson:12`).
  * `inventive-catalyst` option: map `deny_exec` to `read-only` for `search` and `review` (including the `DENY_READONLY_EXEC` default), and keep the best-effort warning only for `code`.
  * `zoom-out` option: keep accepting `deny_exec` for contract parity. Then drop the warning, the `deny_readonly_exec` option and the rework item at `L497-500`, or say why a warning that fires almost every time is useful.
  * This reopens a decision the owner recorded at `L493-496`. Ask the owner to decide. It is not a spec defect.

### 2. The design never defines what `skill` and `review_skill` mean on Codex - Severity: Major
* **Reviewer Lens:** `zoom-out`, `inventive-catalyst`
* **Affected Scope:** `L202-204` (Request flow step 5), `L314-315`, `L393-402` (Alternative H), `L593`, `L600-601`
* **Discrepancy Description:**
  * The copied prompt still says "Follow your installed skill `X`. Read its SKILL.md..." (`src/routing.ts:108-113`).
  * Skill names from Claude (for example `/caveman:caveman-review`) do not exist in `~/.codex/skills`. `concepts_brief.md:102-103` flagged this gap, and the design leaves it open.
  * The recording shows what Codex does with an unknown skill. `sed` fails on the missing SKILL.md (`q6-workspace-edit.ndjson:37-38`). Codex then runs `rg --files` across `$HOME/.codex` and `$HOME/.claude` (`:42-43`). That turn is the ~193k-token turn (`:89`).
  * Hidden coupling: the skills live in `~/.codex`. A private `CODEX_HOME` would break `skill` as well as login. Alternative H does not say this.
* **Rationale & Recommendation:** Say where a skill name resolves (`~/.codex/skills`, with no plugin prefix) and what the server returns when the skill is missing. If the server cannot support this, drop `skill` and `review_skill` and record the contract difference in the README. Add the `skill` coupling to Alternative H.

### 3. The 193k-token figure is a per-task model choice, not a cost of every turn - Severity: Major
* **Reviewer Lens:** `inventive-catalyst`
* **Affected Scope:** `L51-52`, `L292-293`, `L396`, `L435-437`
* **Discrepancy Description:** `L292` says "Every turn pays for them", and `L396` cites 193,000 tokens. But `L436-437` and `concepts_brief.md:160-162` give about 35k for a bare turn. The 193k turn came from the model reading skill files (see finding 2). So the rejection of Alternative H uses the wrong cost driver.
* **Rationale & Recommendation:**
  * Change `L292`, `L396` and `L436` so they separate the fixed cost (~35k) from the cost of the model reading skill files (up to ~193k).
  * Optional: add one line to the existing output contracts that tells Codex not to open skill files unless a SKILL contract names one. This is soft enforcement and it costs prompt tokens. Measure it in the live smoke run.

### 4. The server does not read back the `mode` after it sets it, so a failed set leaves a wider sandbox - Severity: Major
* **Reviewer Lens:** `inventive-catalyst`
* **Affected Scope:** `L198-201` (Request flow step 4), `L245-246`, `L513-515`, `L560`
* **Discrepancy Description:** New and loaded sessions start in `agent` (`setup.ndjson:5`, `q8-load-after-kill.ndjson:13`), and a user's `config.toml` can set a wider default (`concepts_brief.md:56-58`). The design reads back `model` (`L213-214`) but not `mode`. The fake has an "ignored set" fault (`L560`), but no server behaviour is defined for it.
* **Rationale & Recommendation:** After each set, compare `configOptions[id=mode].currentValue` with the requested value (`record.mjs:76` already reads this field). If the values differ, fail closed with `protocol_error` before `session/prompt`. Apply the same check to `reasoning_effort`. Add one test that uses the ignored-set fault.

### 5. `json_schema` accepts likely failures, but the transcript already marks message boundaries - Severity: Major
* **Reviewer Lens:** `inventive-catalyst`
* **Affected Scope:** `L103-106` (Open Questions), `L202-205`, `L459-460`
* **Discrepancy Description:** The narration between tool calls and the final answer have different `messageId` values (`q8-load-after-kill.ndjson:8-9`, `:11-12`). agy's `checkJsonReply` parses all the joined text (agy `src/routing.ts:130-150`), so narration breaks the parse. The design postpones a fix until tests show frequent failures.
* **Rationale & Recommendation:** Group the reply text by `messageId`. Validate the last message first, then fall back to the full text. Return the last message as `structured_output`, and keep `response` the same as agy. The fake must emit `messageId`.

### 6. The `thought_level` check uses the wrong list, and `ultra` starts Codex child sessions - Severity: Major
* **Reviewer Lens:** `inventive-catalyst`, `zoom-out`
* **Affected Scope:** `L92-93`, `L109-110`, `L185-188`, `L231-233`, `L404-411`, `L487-488`
* **Discrepancy Description:**
  * The design hard-codes `low...ultra` and also calls the live option list "the final check". Alternative I rejected hard-coded model ids because they drift, and this list has the same problem.
  * Codex describes `ultra` as "Maximum reasoning with automatic task delegation" (`setup.ndjson:5`). That is the trigger for the subagent path, and the spike never observed it.
  * `availableModels` has no `[ultra]` entry for the luna models, and luna is the default tier. The recordings do not show whether luna with `ultra` returns `-32602`.
* **Rationale & Recommendation:** The reviewers proposed different fixes. Choose one:
  * `inventive-catalyst`: take the allowed efforts for each model from the `[effort]` suffixes in `models.availableModels`. Reject `ultra`, or warn when it is used, until child sessions are observed.
  * `zoom-out`: check only that the value is a non-empty string, and treat Codex's `-32602` as the single authority.

### 7. The port-tracking plan depends on identical code ranges that the copy already lacks - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L326-329` (Alternative A, rejection reason)
* **Discrepancy Description:** The design claims that generic code ranges "stay identical to agy so that a `diff` shows pending ports". But the copy is already renamed: `src/` has no `agy|gemini|orchestrator|hydrogen` match, and the settings are `CODEX_SUBAGENT_*` (`src/routing.ts:515-523`). The grep gate at `L633` also forbids agy strings in `src`.
* **Rationale & Recommendation:** Use agy's own history as the port queue, for example `git -C agy-subagent log/diff 504ae4b..HEAD -- src tests`, and apply each change by hand. Replace the claim about identical ranges.

### 8. A version pin on `agentInfo.version` would break the plugin on each codex-acp release - Severity: Major
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L442-445` (Rollout and rollback)
* **Discrepancy Description:** `initialize` reports both `protocolVersion` and `agentInfo.version` (`setup.ndjson:2`). The design returns `protocol_error` "when `initialize` reports another version" and does not say which field it means. If the check covers `agentInfo.version`, every codex-acp patch release disables the plugin.
* **Rationale & Recommendation:** Fail hard only when `protocolVersion` is not 1. Report a different `agentInfo.version` in a log line or in `warnings`. The README pins then list only the tested versions.

### 9. The `-32603` expired-login error is not recorded and is mapped from one sample - Severity: Nit
* **Reviewer Lens:** `zoom-out`, `inventive-catalyst`
* **Affected Scope:** `L55-56`, `L270-272`, `L559-560`
* **Discrepancy Description:** No fixture contains "workspace requirements". The recorded errors are `-32602` (`q3-stale-model.ndjson:7,9`) and `-32000` (`q13-no-login.ndjson:4`, `q13-bogus-api-key.ndjson:14`). The same internal error can have other causes, so the hint "run `codex login`" can mislead.
* **Rationale & Recommendation:** Record the error, or mark it "observed, not recorded" and build the fake case from the tolerant match in `src/routing.ts:576-584`. Add the raw `data.details` to the message, after redaction.

### 10. The design gives the wrong path for `auth_method` - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L275-276`, `L520-521`
* **Discrepancy Description:** The recordings carry the field at `params.authStatus.kind`, with the values `"account"` and `"api_key"` (`q13-bogus-api-key.ndjson:4`, `setup.ndjson:4`).
* **Rationale & Recommendation:** Give the real path and the set of values.

### 11. Step 4 contradicts the mode table on `deny_exec` - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L200-201` against `L248` and `L494-496`
* **Discrepancy Description:** Step 4 resets the mode "so a changed `read_only` or `deny_exec` takes effect". Elsewhere the design says that `deny_exec` never selects a mode.
* **Rationale & Recommendation:** Delete "or `deny_exec`" from `L201`. The resolution of finding 1 may make this line moot.

### 12. The text says "three places" but lists only two rework items - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L476-478` against `L492-500`
* **Discrepancy Description:** `L477` says the copy differs in three places, but only two items have the **Rework** mark.
* **Rationale & Recommendation:** Name the third difference or correct the count.

### 13. The default effort for each task type is not stated - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L24-27`, `L120-121`
* **Discrepancy Description:** The copy keeps agy's `review: "high"` (`src/routing.ts:160-162`). Codex defaults to `medium` after `session/load` (`concepts_brief.md:143-144`). The design says only "the default effort".
* **Rationale & Recommendation:** Add one line with the default effort for each task type.

### 14. The design does not say when model resolution runs, and it leaves probe sessions open - Severity: Nit
* **Reviewer Lens:** `zoom-out`, `inventive-catalyst`
* **Affected Scope:** `L183-215`, `L219`, `L311-313`
* **Discrepancy Description:** The live model ids come from `session/new`. So each `model_not_found` and each `/codex-models` probe opens a real session that is never closed. codex-acp advertises `close` and `delete` (`setup.ndjson:2`, `q8-load-after-kill.ndjson:2`).
* **Rationale & Recommendation:** Say that resolution runs right after `session/new`. Close the probe session, or cache the model list for each child and state that the cache can go stale.

### 15. "Retires the child" after `auth_required` can hit sibling sessions - Severity: Nit
* **Reviewer Lens:** `zoom-out`
* **Affected Scope:** `L273-274`
* **Discrepancy Description:** The child is shared, so retiring it can interrupt sibling sessions in the middle of a turn.
* **Rationale & Recommendation:** Say that it uses the same retirement as cancel, which is safe for siblings (`L289-291`).

### 16. Crash recovery replays history that the server then throws away - Severity: Nit
* **Reviewer Lens:** `inventive-catalyst`
* **Affected Scope:** `L128-130`, `L195-197`
* **Discrepancy Description:** codex-acp advertises `sessionCapabilities.resume` (`q8-load-after-kill.ndjson:2`). The replay notifications arrive before the load result (`:6-12`, then `:13`).
* **Rationale & Recommendation:** List `resume` as an alternative to test in a spike. It is an unstable ACP method, and no recording covers it.

### 17. The spike harness sets `NO_BROWSER=1` by default, but the design forbids it - Severity: Nit
* **Reviewer Lens:** `inventive-catalyst`
* **Affected Scope:** `L193-194`, `L574-579`
* **Discrepancy Description:** `record.mjs:26` sets `NO_BROWSER=1` by default.
* **Rationale & Recommendation:** In item 9, list the fixtures that were recorded with `CDX_NOBROWSER=0`. Then the fake replays the correct `authMethods`.
