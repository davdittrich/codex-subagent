# Comprehension Report (Stage 6)

**Target:** `$HOME/Gemini/codex-subagent/docs/designs/codex-subagent.md` (FeatureRange 1-470, DetailedRange 471-653)

Reviewer: `egm-comprehension`, status: completed. It read the design document alone, with no context files and no standard. It checked nothing against the source code, `concepts_brief.md` or the agy design doc.

## What this proposes

The document proposes `codex-subagent`, a Claude Code plugin that lets Claude run OpenAI Codex models as long-lived subagents that can take several turns. It exposes one MCP tool, `codex_run`, and four slash commands. The tool keeps the inputs, results and session behaviour of an existing sibling tool, `agy_run`, and adds one new flag, `read_only`. The server starts one `codex-acp` child process and talks to it over the Agent Client Protocol (ACP). Callers choose a model by tier name (`luna`, `terra`, `sol` or `astra`), and the server matches that name against the live model list, so the plugin stores no model ids. The server maps the task type and `read_only` to a Codex sandbox mode. `deny_exec` stays best effort and only produces a warning. Login uses a saved ChatGPT login first, then an API key read from the environment. Failures come back as typed errors, with `auth_required` replacing the agy error for a missing login.

The detailed plan (lines 471-653) covers several kinds of work. It finishes three source modules that were copied from agy and partly edited: `routing.ts` for rules, `acp.ts` for the runner and `server.ts` for the MCP adapter. It also adds a fake `codex-acp` that replays recorded spike transcripts, so tests need no credentials. Finally, it adds the plugin manifest, slash commands, a skill, the README and CI. Verification uses typecheck, a check that the committed bundle matches a fresh build, tests that need no credentials, a mutation check, a grep gate for leftover agy terms, a scan for secrets and one live smoke run.

## How the existing system works, per this document

`agy-subagent` is a working plugin that does the same job for Google Antigravity models. It runs `agy acp` as an ACP child process. It offers `task_type` routing, warm sessions that recover from a child crash, cancel that is safe for sibling sessions, timeouts that return a partial reply, `digest` and `json_schema` output contracts, and typed errors. It is built from three modules: an MCP adapter, a rules module with no I/O, and a runner of about 1,400 lines. On 2026-12-04 the `codex-subagent` repo holds the spike harness, the recorded fixtures and edited copies of the agy sources. The copies typecheck but have never been run. Codex differs from agy in four ways. Its model ids carry no tier word. It has two login paths. Its sandbox is a session mode that never asks for permission. It loads the user's `~/.codex` skills and `AGENTS.md` on every turn.

## Findings

1. **Severity: Major.** **Scope:** line 477, `src/routing.ts` item (lines 482-505).
   Line 477 says the copies differ from the design "in three places that the first source file below names". The `routing.ts` item marks only two **Rework** points: the mode choice (line 493) and the deny_exec warning (line 498). I cannot find the third. Either one is missing, or the count is wrong.

2. **Severity: Major.** **Scope:** `agy_run` inputs and options (lines 34-36, 60-63, 202-203, 253-254, 314-315, 497-499).
   Most of the `agy_run` contract is listed but never explained. Undefined items: `digest`, `skill`, `verbose`, `REVIEW_SKILL` and `deny_readonly_exec` / `DENY_READONLY_EXEC`.
   - Lines 253-254 say `deny_readonly_exec` "keep[s] their agy meaning for the warning decision". A reader cannot tell what that meaning is or how it changes the warning.
   - Line 202 calls `skill` an "output contract", which reads oddly for something named a skill.
   - The only pointer is the agy design doc in Additional Resources (line 451). That is a local path with no section reference.

   A new reader cannot verify the parity claims.

3. **Severity: Major.** **Scope:** the "retire" behaviour (lines 273, 289-291, 518).
   "Retire the child" is never defined. Line 285 says one child serves all sessions. Line 290 says the server retires a stalled child "so siblings finish". It is unclear how sibling turns on that same child can finish if it is retired. The document does not say whether "retire" means "stop sending it new work, let running turns finish, then kill it" or something else. Line 273 has the same gap: retiring after `auth_required` could break other sessions that are running on that child.

4. **Severity: Major.** **Scope:** settings variable names (lines 189-190, 313-315, 585-587).
   The design names settings `CODEX_SUBAGENT_ACP_CMD`, `CODEX_SUBAGENT_DENY_READONLY_EXEC` and so on. The manifest item maps `userConfig` to `CODEX_SUBAGENT_CFG_*`. The document does not say how the two naming schemes relate, which one the server reads, or which one wins.

5. **Severity: Major.** **Scope:** tier ordering (lines 24, 67-69, 229-230, 438).
   The document says "never moves up a tier" and "a higher tier", and line 438 calls `luna` the cheapest. It never gives the full order of `terra`, `sol` and `astra`, or what separates them. `astra` does not appear in the spike's live list (lines 220-221), so a reader cannot tell whether it is real.

6. **Severity: Major.** **Scope:** who decided what (lines 326, 339-343, 351, 362, 390).
   The document refers to the "author", the "owner", the "drafter" and "the brief". Only the author (dd) is identified. Line 339 says "The reason is the drafter's, not a decision of the author", which makes the decision status of Alternative B unclear. "The brief" is only linked later, as `concepts_brief.md` at line 449.

7. **Severity: Nit.** **Scope:** the authentication retry rule (lines 264-269, 516-518).
   Step 3 calls `authenticate` "once per child". Step 4 says "the same retry rule applies" when the first prompt fails. It is unclear whether the prompt path calls `authenticate` again, which would break "once per child", or only retries the prompt. It is also unclear what happens with no key set: does `auth_required` come back immediately with no retry?

8. **Severity: Nit.** **Scope:** session mode table (lines 239-243).
   The table gives no precedence. For example, `task_type: "code"` with `read_only: true` hits two rows. "First row wins" can be inferred from line 496 but is not stated. The default `task_type`, and whether it is required, is also not given. The three task types appear at line 27 ("all three task types") before they are named.

9. **Severity: Nit.** **Scope:** effort naming (lines 61, 121, 186-188, 198).
   `thought_level`, `reasoning_effort` and "effort" (also the `--effort` flag) are one concept under three names, and the mapping between them is only implied. "The default effort" (line 121) is never specified.

10. **Severity: Nit.** **Scope:** the reported model (lines 212-214).
    "Or from the value that the last set call returned" does not say when this fallback applies. It may mean when `_meta.quota` is missing, but that is not stated.

11. **Severity: Nit.** **Scope:** `auth_method` (lines 122, 275-276).
    The possible values of `auth_method` (the `kind` field) are never listed.

12. **Severity: Nit.** **Scope:** static grep gate (line 633).
    `hydrogen|neon|carbon` are unexplained. A reader would guess they are agy tier names, but the document never says so.

13. **Severity: Nit.** **Scope:** `codex-review` (line 593) versus CUJ 3 (lines 132-139).
    `codex-review` runs `review` with `deny_exec`. In `workspace-write` mode that means commands still run and only a warning appears. The document does not say whether this is the intended UX for the slash command.

14. **Severity: Nit.** **Scope:** unlinked project terms (lines 39, 449, 455, 651-653).
    "Spike" as a project artifact, "Goldfish review", "beads ticket `cdx-9qq.1`" and "EGM" are not explained or linked.

15. **Severity: Nit.** **Scope:** item 14 (lines 613-617).
    The plan marks this very file as "Create", although it already exists as the draft under review.

16. **Severity: Nit.** **Scope:** line 328 versus the `src/acp.ts` changes.
    Line 328 says "generic code ranges stay identical to agy so that a `diff` shows pending ports". This sits uneasily with the many in-place edits to `acp.ts`. The document does not define which ranges count as "generic".

Severity counts: 0 Blocker, 6 Major, 10 Nit. Mode assumed by the reviewer: REVIEW.
