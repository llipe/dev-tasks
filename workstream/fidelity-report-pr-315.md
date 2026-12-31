# Fidelity Report: PR #315 (conventions follow-ups #286, #287, #306, #309)

**Fidelity: High** | **Highest drift impact: Major** | Scope: PR #315 (`chore/conventions-followups-286-287-306-309` at `3fc4900`, base `main`), issues #286, #287, #306, #309, plus decisions D-73, D-75, D-76 and D-78 (rows in companion PR #316)

Mode: Audit. Verifier run: 2026-10-22. Drift findings are advisory and **non-blocking** to PR readiness and issue completion. They route to `product-engineer`'s `activity-drift-reconciliation`.

---

## 1. Human-readable summary

This PR changes written agent instructions only. It does not change application code. The PR does five things:

- The GitHub helper's instructions now say the same thing on all three platforms: a PR or issue body is always written to a file first and never typed inline. Inline bodies are what the safety hook blocks.
- No agent may close a story or wave tracking issue by hand. These issues close only when the PR that delivers them merges into the main branch.
- A general `chore/<issue>-<description>` branch type now exists. The planner's close-out branch is named as the one exception.
- The developer's instructions now cover both ways an issue gets closed: through the planner's combined PR, or through the story's own PR when no planner is involved. The wave progress comment now says what goes in its header lines when no planner is running.
- When product decisions are saved to the shared memory store, each decision is now saved as its own record. This prevents a repeat of the 2026-10-20 incident, in which 26 decisions were merged into one record.

Every acceptance criterion is met, and the three platform copies are identical where they should be. The new test fails on `main` (all 12 checks) and passes on this branch, so it does pin the changes it claims to pin.

The gaps are in nearby text the PR did not touch:

- The same GitHub helper file still has a command table that tells agents to use the inline form the PR just banned.
- The documentation agent still saves its architecture decisions in the "merge duplicates" mode, which is the mode behind the incident.
- The companion PR's decision log still describes the old, narrower `chore` branch rule.

None of these blocks the PR.

---

## 2. Per-AC result table

| AC-ID | Description | Codebase evidence | Workstream evidence | Test evidence | Result |
| ----- | ----------- | ----------------- | ------------------- | ------------- | ------ |
| 286-1 | Claude Multi-Line Body section is `--body-file` only | `.claude/agents/github-ops.md:279-298` (approach 1 `--body-file` only; `$'...'` and `printf` approaches removed) | Issue #286 | `conventions-followups-parity.test.ts:712-727` (negative matches on `$'...'`, ANSI-C **MAY**, `printf` piping, "in order of preference") | Pass |
| 286-2 | Same verification statement and rule citations as .github/.kiro | Mandatory Verification After Write subsection and non-negotiable rule 8 added: `.claude/agents/github-ops.md:289-298, 507` | Issue #286 | Whole section pinned identical (`:726`); rule 8 pinned (`:730-740`) | Pass |
| 286-3 | Parity test pins three trees to identical Multi-Line guidance | New test, section-scoped `expectIdentical` | — | Fails 12/12 on `origin/main`, passes 12/12 on the PR head (verified by the verifier) | Pass |
| 286-4 | `git-guard-mcp.test.ts` self-check passes | `test/unit/git-guard-mcp.test.ts` (39 tests) passes on the PR head | — | It passes, but it has no assertion on the body guidance (`:308-322` covers merge-table agreement only). AC is met by the test passing; nothing new is pinned there | Pass (see F-8) |
| 287-1 | Claude product-engineer Decision Write-Back distinguishes create-new/consolidate | `.claude/commands/product-engineer.md:167, 173` | D-78 (PR #316) | `:957-980` | Pass |
| 287-2 | Claude memo-cli-usage Agent Mode Rules updated | `.claude/skills/memo-cli-usage/SKILL.md:169-170` | D-78 | `:982-1004` | Pass |
| 287-3 | `.github` copies carry same guidance | `.github/agents/product-engineer.agent.md:166, 172`; `.github/skills/memo-cli-usage/SKILL.md:169-170` (the issue named `.github/commands/`, which does not exist) | — | identical-pinned | Pass (Intended drift, F-9) |
| 287-4 | `.kiro` copies carry same guidance | `.kiro/agents/product-engineer.md:206, 212`; `.kiro/skills/memo-cli-usage/SKILL.md:169-170` (the issue named `.kiro/commands/`, which does not exist) | — | identical-pinned | Pass (F-9) |
| 287-5 | Per-decision example uses `create-new` in all trees | The fenced bash block in all three product-engineer copies | — | Fence asserted to contain `create-new` and not `consolidate` | Pass |
| 287-6 | Parity test pins memo guidance | Agent Mode Rules D-78 line and the whole Decision Write-Back section pinned; the three SKILL.md copies are byte-identical (md5 `8a060d49…`) | — | `:956-1005` | Pass |
| 306-1 | Story/wave carve-out in § Issue Closure Attribution | `.claude/agents/github-ops.md:186`, `.github/…agent.md:183`, `.kiro/…md:197` | D-76 | `:743-761` | Pass |
| 306-2 | Carve-out on the "Close issue with attribution" row | `.claude/agents/github-ops.md:43` (and `:41` in .github/.kiro) | D-76 | `:764-773` | Pass |
| 306-3 | `chore` type in § Branch Naming with `chore/<plan-id>-closeout` | Table row + rule: `.claude/agents/github-ops.md:319, 327`; `.github/…:316, 324`; `.kiro/…:330, 338`. General issue-keyed type, closeout as the one exception, per the brief's D-76 | D-76 row in #316 still says "used only by planner Phase 6" (F-3) | `:777-804` (asserts no "Only the planner creates") | Pass (cross-PR drift F-3) |
| 306-4 | Document when the branch type is created/used | The rule names the use (maintenance/tooling/docs tied to an issue) and the Phase 6 exception. Planner Phase 6 step 6 already creates `chore/<plan-id>-closeout` (`.claude/commands/planner.md:610`) | — | markers "Phase 6", "close-out", "no issue of its own" | Pass |
| 309-1 | Copilot developer states both closing paths (rule 6, gate 12) | `.github/agents/developer.agent.md:73, 305` | RD-15 | `:895-939` | Pass |
| 309-2 | Kiro developer states both closing paths | `.kiro/agents/developer.md:92, 323` (and Claude `:83, 316` kept identical) | RD-15 | same | Pass |
| 309-3 | Define main-thread wave-comment header fill | `.claude/skills/implement/SKILL.md:139`, `.github/instructions/implement.instructions.md:138`, `.kiro/steering/implement.md:143`; template `Integration HEAD: \`<sha>\` or none` in all three github-ops copies | D-75 (PR #316, text matches) | `:807-816, 865-881` | Pass (structure nit F-6) |
| D-73 | Pre-hierarchy wave keeps a PRD-table row with `—` | Template cell `#<issue> or —` + paragraph: `.claude/agents/github-ops.md:182`, `.github/…:179`, `.kiro/…:193` | D-73 (PR #316) agrees | `:819-851` | Pass |
| D-75 | Header fill semantics | As 309-3. The wording matches the D-75 row exactly | D-75 | as above | Pass |
| D-76 | Never closed by an agent; `chore` general + closeout exception | As 306-1..3 | Mismatch with #316 D-76 text (F-3) | as above | Drift (F-3) |
| D-78 | `create-new` for distinct decisions; `consolidate` only for the same decision | As 287-x. The developer's episodic writes stay on consolidate (asserted `:999-1000`) | D-78 agrees | as above | Pass. Adjacent gaps F-2, F-4 |

**Constraint checks**

- **git-guard agreement:** new item 4 is accurate. `.claude/hooks/git-guard.sh:609-613` (and `.kiro/hooks/scripts/git-guard.sh:188ff`) block inline `--body` on `gh issue|pr create|edit|comment|review`. Nothing new in the PR contradicts the guard. The pre-existing Command Map does (F-1).
- **implement rule 12:** developer rule 6 and gate 12 now agree with implement rule 12 (`.claude/skills/implement/SKILL.md:172`) and rule 13. Wording differs ("single-issue work without a planner" vs "main-thread run with no planner"), but the meaning is the same. The planner's "never closes a story or wave issue" (`.claude/commands/planner.md:539`) also agrees.
- **Three-tree agreement:** the full-file diff of github-ops across trees shows only the pre-existing platform differences (the #178 MCP note in Claude, the Invocation section in Kiro). Every changed line or section is pinned identical by the test.

---

## 3. Drift catalog (all items non-blocking)

**F-1. Command Map still prescribes inline `--body`, the form item 4 now forbids. Major, Unintended.**

- Evidence: `.claude/agents/github-ops.md:40-42, 46-49`; `.github/agents/github-ops.agent.md:38-40, 44-47`; `.kiro/agents/github-ops.md:38-40, 44-47`. Each of these rows shows `--body "<body>"` / `--body "<comment>"` for issue create/edit/comment and PR create/edit/comment/review.
- Problem: an agent that translates conventions through this table gets blocked by git-guard. Under the "blocked guard is a decision" rule, it must then stop that line of work.
- Why it is in scope: #286's summary asks for alignment "with the guard rules". The ACs are scoped to the Multi-Line section, so this is adjacent drift, not an AC failure. The PR rewrote this same table (the Close row) without fixing the other rows.
- Aside: the close row's `--comment "<closing summary + Assisted-by line>"` is a multi-line inline value. The guard does not cover `gh issue close`, but this goes against the spirit of item 4.

**F-2. technical-writer ADR write template still uses `--on-duplicate consolidate` for distinct `kb` decisions. Major, Undetermined.**

- Evidence: `.claude/agents/technical-writer.md:386`, `.github/agents/technical-writer.agent.md:384`, `.kiro/agents/technical-writer.md:407`.
- memo's duplicate key is `repo + commit + story + entry_type + source` (`.claude/skills/memo-cli-usage/REFERENCE.md:338`). Two ADRs written in one run on the same commit and story collide and merge, which is the D-78 failure class.
- This contradicts the new Agent Mode rule (`SKILL.md:170`: "Pass `create-new` for distinct decisions"). The file is outside #287's named files, so the intent is undetermined.

**F-3. Companion PR #316's D-76 row contradicts the delivered (and briefed) `chore` rule. Major, Unintended.**

- Evidence: `origin/chore/planner-followups-305-307-310-311:workstream/decisions-projects-tracking.md:98` reads "Add a `chore` branch type, `chore/<plan-id>-closeout`, used only by planner Phase 6."
- PR #315 commit `3fc4900` made `chore` a general issue-keyed type with the close-out as the one exception (`.claude/agents/github-ops.md:327`). The test even asserts against a planner-only restriction (`conventions-followups-parity.test.ts:799`).
- Result: the decision log and the delivered convention disagree.

**F-4. memo-cli-usage's own Decision/ADR example passes no `--on-duplicate`. Minor, Unintended.**

- Evidence: `.claude/skills/memo-cli-usage/SKILL.md:110-121` (and the identical .github/.kiro copies). The example contradicts the new rule at `:169` ("Always pass `--on-duplicate` for writes").
- This is the one example in the skill where `create-new` belongs. The same applies to `REFERENCE.md:285-292`.
- Related wording nit at `:170`: it calls a story's episodic intent and outcome entries "restating or updating the same decision". They are distinct entries with auto-incremented `--seq`, so they do not collide. The example is a weak illustration of "the same decision".

**F-5. Branch-Type Merge Rules do not cover `chore`. Minor, Undetermined.**

- Evidence: `.claude/agents/github-ops.md:329-332` (`.github` `:326`, `.kiro` `:340`) covers issue/story/integration PRs only.
- A `chore` PR targets `main` and is user-merged. That follows from the general rules but is not stated next to the new type.

**F-6. D-75 header-fill bullet is a sibling of the `200`/`404` outcome bullets. Minor, Unintended.**

- Evidence: `.claude/skills/implement/SKILL.md:139` (`.github` `:138`, `.kiro` `:143`).
- It sits between the `200` and `404` branches at the same indent, so it reads as a third response outcome. It applies only to the `200` path, so nesting it under `200` would be clearer.

**F-7. Test pins less than "each change" in two places. Minor, Unintended.**

- `SKILL.md:169` ("Always pass `--on-duplicate` for writes; in `--json` mode…") is not asserted, though the files are byte-identical today.
- The new rule 4 ban is not asserted against the Command Map (F-1) or against other `--on-duplicate consolidate` decision templates (F-2). So the test pins what it names but would not catch F-1 or F-2 regressions.
- The test otherwise holds up:
  - Every `it` fails on `main`.
  - The negative assertions (old ANSI-C/printf text, "merges near-duplicates", old gate 12 text) are real.
  - The PRD-cell split index (`split("|")[3]`) correctly targets the Wave issue column.

**F-8. #286 AC-4 has no corresponding assertion. Minor, Intended.**

- `git-guard-mcp.test.ts` has no check of the body guidance. The AC is satisfied only in that the file passes (39/39).

**F-9. #287 ACs name `.github/commands/` and `.kiro/commands/` paths that do not exist. Minor, Intended.**

- The implementation correctly targets `.github/agents/product-engineer.agent.md` and `.kiro/agents/product-engineer.md`. The error is in the issue text only.

**F-10. This PR's own branch name does not follow the new `chore` rule. Minor, Intended.**

- `chore/conventions-followups-286-287-306-309` is not `chore/<issue-number>-<short-description>`: the issue number does not lead, and the PR spans four issues.
- The PR predates the rule, and its example (`chore/306-github-ops-carve-outs`) is compliant.

---

## 4. Documentation structure, vocabulary, runbook, roadmap

- **Docs structure:** `tsx core/checks/run.ts` on the PR head exits 0 with no findings.
- **Vocabulary conformance:** the PR's added lines contain no `export` declarations, so there are no findings.
- **Runbook coverage:** not triggered. The PR touches no scripts or workflows and has no configuration, environment or data steps.
- **Roadmap mismatch:** not applicable. The PR completes no PRD phase or wave.
- **Quality gates:** the PR body reports test/lint/format:check/typecheck/audit as passing. The verifier re-ran `conventions-followups-parity`, `projects-tracking-parity`, `git-guard-mcp` and `memo-write-reliability`: 138/138 pass.

---

## 5. Recommendations (none applied by the verifier)

| Finding | Next step | Owner |
| ------- | --------- | ----- |
| F-1 | Replace the inline `--body "<…>"` cells in the Command Map with `--body-file <path>` in all three trees. Add a parity assertion that the Command Map has no inline `--body "`. | `developer` (this PR or a follow-up) |
| F-2 | Switch the technical-writer ADR template to `--on-duplicate create-new` in all three trees and pin it in the test. | `developer`, follow-up issue via `product-engineer` |
| F-3 | Amend the D-76 row in PR #316 to read "general issue-keyed `chore/<issue-number>-<short-description>`; the one exception is planner Phase 6's `chore/<plan-id>-closeout`". | `product-engineer` (decision log), applied on #316 |
| F-4 | Add `--on-duplicate create-new` to the SKILL.md Decision/ADR example (and REFERENCE.md semantic example). Optionally reword the "same decision" example. | `developer` |
| F-5 | Add one line to Branch-Type Merge Rules: chore PRs merge to `main` by merge commit, user-merged. | `developer` |
| F-6 | Indent the D-75 bullet under the `200` bullet in all three implement copies (keep the text identical so the test still matches). | `developer` |
| F-7 | Covered by the test additions in F-1, F-2 and F-4. | `developer` |
| F-8, F-9, F-10 | No action needed. | — |
