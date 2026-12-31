# Fidelity Report: PR #316 (planner follow-ups #305, #307, #308, #310, #311)

| Field                      | Value                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Fidelity**               | **High**                                                                                                  |
| **Highest drift impact**   | **Minor** (0 Critical, 0 Major, 10 Minor; all non-blocking)                                               |
| **Scope**                  | Draft PR #316, branch `chore/planner-followups-305-307-310-311` to `main`, commit `91c6994`               |
| **Sources**                | Issues #305, #307, #308, #310, #311; D-71 to D-78; `fidelity-report-projects-tracking-phase-2-rollup.md` RD-1 to RD-13 |
| **Mode / auditor**         | verifier, Audit Mode (grey-box)                                                                           |
| **Gates observed**         | CI `pnpm run validate` pass; affected unit tests 107/107 pass locally; docs-structure check clean; vocabulary scan: no hits |

Drift in this report is advisory. It does not block PR readiness or issue completion, and it routes to `product-engineer`'s `activity-drift-reconciliation` flow.

## Summary

The PR does what the five issues asked. All three planner copies change in the same way. The first change is a fix for the main problem from the wave 2 run: the planner never showed a story as "PR open" before merging it. That status update now has to happen at closeout, and a new check before each merge confirms it was made. Second, a wave is marked Done only when every story issue is closed, which now matches how the verifier judges a finished wave. Third, several small robustness gaps are closed: long lists are read in full, a branch that was already deleted is fine, and an unchanged checkpoint is no longer committed. Fourth, the PRD and the stories now say where later decisions replaced their original text. Finally, follow-up issues that a run resolves close automatically when the consolidated PR merges, which #285 confirmed.

The remaining findings are edge cases and loose wording. Three need fixes. If the new pre-merge check cannot read the status comment, nothing says what happens. The "same rule as the verifier" claim holds only when the wave has a tracking issue. If the checkpoint commit is skipped, its push is skipped too. One item has no defined trigger: the PRD says `product-engineer` sets the row to Done later, but nothing starts that step. One #308 item was documented but not tested: the planner may not be able to read the Project with a token that lacks the `read:project` permission.

## Per-AC Results

| AC-ID | Description | Codebase evidence | Workstream evidence | Test evidence | Result |
| --- | --- | --- | --- | --- | --- |
| 305-1 | Invariant states `Done` only when every story merged | `.claude/commands/planner.md:667` (already fixed by #304; now adds the closed-issue condition) | RD-2 | `roadmap-parity.test.ts` pin updated | Pass |
| 305-2 | Roadmap Maintenance matches | `.claude/commands/planner.md:625` | RD-2 | pinned | Pass |
| 305-3 | `docs/workflow-chains.md` Done condition | `docs/workflow-chains.md:195-198` (only one occurrence exists; the issue said "both") | RD-2 | `planner-followups-parity` "workflow-chains states the same condition" | Pass |
| 305-4 | Decide the missed-`Closes` case | Phase 6 step 7, `planner.md:611`: `In progress` + `#N open (missed Closes keyword)` | D-72 (decisions:94) | D-72 tests | Pass, see F-2 and F-3 |
| 305-5 | Record in the PRD v1.9 changelog | `prd-projects-tracking.md:7`, FR-14 at :100 | — | — | Pass |
| 307-1 | `--paginate` on both `sub_issues` reads | `planner.md:563`, `:607` | RD-7 | count pin | Pass |
| 307-2 | `--limit` on fallback lists | `planner.md:563` (issue list + pr list), `:608` | RD-7 | pinned | Pass |
| 307-3 | "Already deleted counts as done" | Phase 6 step 12, `planner.md:616` (the issue says "Phase 5 step 12"; Phase 6 is the right place) | RD-7 | pinned | Pass |
| 307-4 | "Commit only if changed" | Merge rule step 13, `planner.md:533` | RD-13 | pinned (clause) | Drift (F-5) |
| 307-5 | Pass `Wave issue` to the rollup verifier | `planner.md:560`; matches `verifier.md:254` | RD-9 | pinned | Pass |
| 307-6 | Define the `Fidelity report:` default | `planner.md:561` | RD-11 | pinned | Pass |
| 308-1 | Drop "wave 2 runbook" sentences | `prd-projects-tracking.md:61` now says wave 3 (FR-22); :162 already fixed in v1.8 | RD-3 | — | Pass |
| 308-2 | Annotate S-008 resume backfill | `user-stories-...-phase-2.md:34-35` | RD-4 | — | Pass |
| 308-3 | Annotate S-009 AC-1 | `user-stories-...:108-109` (nine events matches planner event list) | RD-4 | — | Pass |
| 308-4 | Annotate S-010 AC-2/3/4, spec §8.2/§8.5 | stories :180-181; spec :123 (§8.2), :146 (§8.5) | RD-4 | — | Pass |
| 308-5 | Decide the pre-hierarchy PRD row | `planner.md:505` ("keeps its row"); D-73 | D-73 (decisions:95) | D-73 test | Pass; creation side is in #315 (see F-9) |
| 308-6 | Verify the `read:project` claim | `planner.md:567`, `:609`; PRD :158, :190 | RD-6 | D-68/RD-6 pins | Drift (F-7): documented, not tested |
| 310-1 | Decide whether folding is allowed | No, per D-71 | D-71 (decisions:93) | D-71 tests | Pass |
| 310-2 | Merge gate verifies `PR open` | Merge rule 10, `planner.md:530`; event 4 at :494; never-blocks exception at :501 | — | pinned | Pass, see F-1 and F-10 |
| 310-3 | Document in Phase 4 and Phase 5 step 7 | Wave Status Comment + merge rule changed; Phase 4 line `planner.md:379` and Phase 5 step 7 not changed | — | — | Drift (F-6) |
| 310-4 | Record in the PRD v1.9 changelog | `prd-projects-tracking.md:7`, FR-12 at :98 | RD-1 | — | Pass |
| 311-1 | Verify #285 closes at merge | #285 CLOSED 2026-10-22T20:59:54Z, `closedByPullRequestsReferences: [312]` | D-74 | — | Pass |
| 311-2 | Decide if it did not close | Not needed (the "yes" branch applies) | D-74 | — | Pass (n/a) |
| 311-3 | Record in Phase 5 step 7 | `planner.md:566` Closes lines; Phase 6 confirm at :607 | D-74 | D-74 test | Pass, see F-4 |
| X-1 | Three planner copies agree | Changed lines identical in `.kiro`; `.github` differs only in the pre-existing step 13 opening (D-60) | D-60 | byte-identity pins | Pass |

## Drift Catalog

| ID | Description | Evidence | Impact | Intent | Owner |
| --- | --- | --- | --- | --- | --- |
| F-1 | Gate 10 does not cover a refused re-read of the status comment. "If any merge gate fails, stop" (:535) then applies, so a transient GET failure blocks the merge. That conflicts with D-71's intent that a refused write never deadlocks a run. | `planner.md:530`, `:501`, `:535` | Minor | Unintended | developer |
| F-2 | Phase 6 step 7 and D-72 say the Done rule "is" verifier trigger 1. That holds only with a wave issue. Without one, the planner requires story issues closed (step 3 reads them) but trigger 1 requires only merged PRs. A missed keyword then produces a false roadmap-mismatch finding. | `planner.md:611`; `verifier.md:261`; decisions:94 | Minor | Unintended | product-engineer → developer |
| F-3 | D-72 defers `Done` to `product-engineer` "during drift reconciliation". Reconciliation starts only from a confirmed verifier roadmap-mismatch finding, and no audit runs after Phase 6, so nothing triggers it. | `planner.md:611`; `.claude/commands/product-engineer.md:82` | Minor | Undetermined | product-engineer |
| F-4 | D-74 keys on "a follow-up issue that the task plan names as resolved". The `plan` skill has no field for this (no match in `.claude/skills/plan/SKILL.md`). Phase 6 step 3 confirms that follow-ups are closed, but its "still open" handling names only story issues. | `planner.md:566`, `:607` | Minor | Undetermined | product-engineer |
| F-5 | When nothing is staged, the "skip the commit … otherwise commit … and push" wording also skips the push. Example: a resumed run after a commit that was never pushed leaves the checkpoint off the remote. | `planner.md:533` (and ×3) | Minor | Unintended | developer |
| F-6 | #310 AC-3 asks for the rule in Phase 4 and Phase 5 step 7. The Phase 4 sentence is unchanged and has no gate 10 reference. Phase 5 step 7 (the consolidated PR) is untouched; the issue likely meant merge rule 10. | `planner.md:379` | Minor | Intended | developer |
| F-7 | #308 AC-6 asks to verify the `read:project` claim. The PR records the claim as fact but did not test it (stated in the PR and PRD v1.9). The local token carries `project`, so the auditor could not exercise the failing case. `Closes #308` closes the issue with this AC open. | `planner.md:567`, `:609`; PRD :7, :158 | Minor | Intended | product-engineer |
| F-8 | D-74 to D-78 copy the Answer text into Recommended with `n/a` accepted. The log's own convention for self-resolved rows (D-60) is `n/a (self-resolved)` in Recommended. | decisions:96-100 vs :82 | Minor | Unintended | product-engineer |
| F-9 | D-73 is split across PRs. #316's planner only keeps an existing pre-hierarchy row; the rule that creates it is in #315's github-ops. If #316 merges alone, D-73 lands only partly. The PR body says any order works. | `planner.md:505`; PR #315 github-ops diff | Minor | Intended | — (note) |
| F-10 | Event 4 says "once the closeout payload validates, before any merge gate runs", but merge gates 3 and 4 are themselves payload validation. The ordering is ambiguous. | `planner.md:494`, `:523-524` | Minor | Undetermined | developer |

All items are non-blocking to PR readiness and issue completion.

Checked with no finding:

- No contradiction with Invariants (`:667-668`), the Output Contract (`:683`, `wave_status` values), Error Handling, or verifier triggers 2 and 4. Gate 10 is stated as the one exception to the never-blocks rule.
- Runbook coverage: no script or workflow changed, so not applicable.
- Roadmap mismatch: this PR does not complete a wave, so not applicable.
- Pre-existing and outside scope: the `.github` copy's merge rule 13 lacks the "verify the merge actually happened" clause (D-60).

## Edge-case and Randomized Outcomes

No Design Mode test plan exists for this scope.

**Documentation structure.** `tsx core/checks/run.ts` exits 0 with no output.

**Vocabulary conformance.** The added lines yield no hits.

## Recommendations

| ID | Next step |
| --- | --- |
| F-1 | developer: in gate 10, treat a refused re-read like a refused edit. Record `wave_status: failed(<reason>) at merge gate 10` in the Decisions Log and continue. |
| F-2 | product-engineer → developer: extend verifier trigger 1's fallback to "every story PR merged and every story issue closed", or qualify the planner and D-72 text with "with a wave issue". |
| F-3 | product-engineer: name a trigger. Options: the Phase 6 run summary lists the open issue as a product-engineer follow-up, or product-engineer's session-start roadmap read checks `missed Closes keyword` cells. |
| F-4 | product-engineer: add a resolved-follow-ups line to the task plan or Run Info, and extend step 3's "still open" sentence to follow-ups. |
| F-5 | developer: "skip the commit; push the integration branch in either case". |
| F-6 | developer: append "merge gate 10 checks it (D-71)" to `planner.md:379`, ×3. |
| F-7 | product-engineer: test once with a token lacking `read:project`, or change `Closes #308` to `Refs #308` and keep AC-6 open. |
| F-8 | product-engineer: set Recommended to `n/a (self-resolved)` for D-74 to D-78. |
| F-9 | no action needed if #315 merges in the same window; otherwise note the dependency in the PR body. |
| F-10 | developer: "once the closeout payload parses (Phase 4 payload validation), before merge gate 1". |
