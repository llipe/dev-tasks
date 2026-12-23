# Traceability Matrix: merge-gate, release 1

## Changelog

| Version | Date       | Summary                                   | Author   |
| ------- | ---------- | ----------------------------------------- | -------- |
| 1.0     | 2026-12-20 | Initial traceability matrix, Design Mode. | verifier |
| 1.2     | 2026-12-23 | PRD-level rollup drift pass (RU-7): every row's status now comes from its cited test IDs. `implemented` means each ID resolves to a real test file, and the file is named in the row; `partial` names the IDs with no named test (CT-*, EC-*, and some MC, E2E and PT IDs) and stays open until a test carries them; manual (MN-*) and outside-this-repository rows say so. `Observed` stays `—`: the per-story verifier reports hold the observed results. | technical-writer |
| 1.1     | 2026-12-22 | S-007 rows re-aligned (re-audit R4-3): AC-6 restated per D-57, D-80 and D-81 instead of "`git-guard.sh` has no diff", with the D-85 regression corpus; AC-3 includes the chore-line change and the D-84 rule 7 and authority-table change. | developer |

Format: `PRD FR/AC -> story AC -> Test-Case-ID(s) -> Observed result -> Status`. The Status cell was written from the test IDs at HEAD, not from a run: `implemented` when every cited ID resolves to a named test file (`decide.test.ts` runs the fixture cases in `test/fixtures/merge-gate/cases/`), `partial` with the unmapped IDs otherwise. `Observed` stays `—`; `verifier` Audit Mode records `Pass`, `Fail` or `Drift` per story. For every `MN` row it records the observed result once the check has run, or `pending` until then.

Test-case IDs are defined in `workstream/test-plan-merge-gate-release-1.md`:

| Series | Layer / kind                                                              | Location                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MU`   | Layer 1 module unit                                                       | `test/unit/merge-gate/{rules,patterns,decide,request,comment,path-rules,score,after-run,github}.test.ts`                                                                |
| `FX`   | Layer 1 decision fixture case, run by one table-driven test               | `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`                                                                                        |
| `RT`   | Layer 1 property and fuzz, seeded                                         | `test/unit/merge-gate/properties.test.ts`                                                                                                                                |
| `PT`   | Layer 1 static parity; presence only, per `TESTING.md` § Known limitations | `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/parallel-lanes-merge-gate.test.ts`, `test/unit/merge-gate-runbook.test.ts`                                        |
| `MC`   | Layer 2 spawned CLI against the fake `gh` on a purpose-built `PATH`       | `test/unit/merge-gate/{init-cli,evaluate-cli,after-run-cli}.test.ts`; fake at `test/fixtures/merge-gate/fake-gh/gh`                                                      |
| `GG`   | Layer 2 `git-guard.sh` subprocess with the stub `gh`                      | `test/unit/git-guard-merge-gate.test.ts`                                                                                                                                 |
| `MN`   | Layer 4 manual; results recorded in the runbook                           | `docs/runbooks/runbook-operate-merge-gate.md`                                                                                                                            |
| `LT`   | existing gates                                                            | as named in the plan                                                                                                                                                     |
| `RV`   | review checks                                                             | Audit Mode                                                                                                                                                               |
| `CT`   | contract shapes                                                           | —                                                                                                                                                                        |
| `EC`   | edge cases                                                                | —                                                                                                                                                                        |
| `E2E`  | composed scenarios (spawned CLI against the fake `gh`)                    | —                                                                                                                                                                        |
| `A`    | Design Mode findings                                                      | —                                                                                                                                                                        |

The two credential-gated checks are manual: `MN-1` (path detection with a real App token and a real user token) and `MN-2` (an App-token merge starts the default-branch workflows). Both are recorded in the runbook and block the first `on`, not the release.

## PRD Acceptance Criteria

| PRD AC | Description (short)                                                                     | Story AC(s)                                    | Positive test(s)                          | Negative/edge test(s)                                         | Layer and target file                                                               | Finding(s)       | Observed | Status  |
| ------ | --------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------- | -------- | ------- |
| AC-1 | No rules file: no merge, no verdict, either path. | S-002/AC-9; S-004/AC-3 | FX-79, MC-12, E2E-3 | FX-19, FX-26, FX-76, MC-13 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | A-1, A-2 | — | implemented |
| AC-2 | Doc files get the documentation door; a runbook, ADR, `CLAUDE.md` or the rules file gives no door. | S-002/AC-1 | FX-1 | FX-2 to FX-6, RT-1 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | A-7, A-8 | — | implemented |
| AC-3 | Rename out of `docs/runbooks/` is outside every door. | S-002/AC-2 | FX-9 | FX-7, FX-8, RT-1 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | — | — | implemented |
| AC-4 | Door `on`, FR-10 met: merge commit, branch deleted, one comment with five passes. | S-004/AC-4 | FX-1, MC-14, E2E-1 | MC-15, MC-18, MC-25 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | — | — | implemented |
| AC-5 | Draft, conflict, failed check, running check, hold, push after `/merge`: "not merged" naming it. | S-002/AC-4; S-003/AC-2 | FX-1 (all pass) | FX-28, FX-32, FX-34, FX-35, FX-53, FX-59, MC-35, E2E-8 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | A-1 | — | partial; unmapped: MC-35, E2E-8 |
| AC-6 | No checks passes condition 3. | S-002/AC-5 | FX-40, MC-36 | FX-34, FX-35 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | A-4 | — | partial; unmapped: MC-36 |
| AC-7 | `/merge` without write access is ignored. | S-003/AC-1 | FX-63 | FX-61, FX-62, MU-29, MC-34, E2E-9 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/request.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | A-6 | — | partial; unmapped: E2E-9 |
| AC-8 | A PR changing the rules file to `on` is not merged. | S-004/AC-2, AC-6 | MC-11 | FX-5, MC-17, E2E-4 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | — | — | implemented |
| AC-9 | Shadow: "would merge", no merge, score shown. | S-004/AC-5; S-005/AC-5 | FX-20, MC-16, MC-45, E2E-2 | FX-21, MU-54 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/score.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/evaluate.test.ts`, `test/unit/merge-gate/score.test.ts` | A-16 | — | implemented |
| AC-10 | 29 clean then a miss gives 0; 30 in ten days not met; over fifteen days met. | S-005/AC-3, AC-4 | MU-51, MU-52 | MU-58, RT-4 | L1 `test/unit/merge-gate/score.test.ts` | A-15, A-16 | — | implemented |
| AC-11 | Standard: `clear` at head would merge; none or earlier commit fails `review`. | S-002/AC-6 | FX-23 | FX-24, FX-25, FX-45 to FX-49 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | A-3, A-5 | — | implemented |
| AC-12 | Release 1: standard `on` treated as `shadow`, comment says so. | S-002/AC-8 | FX-22, MU-36, MC-37 | RT-3, E2E-10 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/comment.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | — | — | partial; unmapped: MC-37, E2E-10 |
| AC-13 | After a gate merge, a failed run sets the hold and comments; next `/merge` refused; no revert. | S-006/AC-1, AC-4, AC-5 | MC-46, MC-49, E2E-5 | MC-47, MC-50, MC-54 | L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | A-19, A-28 | — | implemented (code); check 5 deferred-manual (D-92) |
| AC-14 | Fallback at 10 minutes waits and says how long; after 30 it posts "local fallback". | S-003/AC-6 | FX-66, MC-38, E2E-6 | FX-65, MU-40, RT-8 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/path-rules.test.ts`, `test/unit/merge-gate/properties.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | A-13, A-24 | — | partial; unmapped: E2E-6 |
| AC-15 | Fallback does nothing after the fleet's "not merged", nor for a standard-door PR. | S-003/AC-7, AC-8 | FX-70, MC-40 | FX-67, FX-68, FX-71, MC-39, E2E-7 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | A-20 | — | partial; unmapped: MC-40, MC-39, E2E-7 |
| AC-16 | `git-guard` blocks `gh pr merge` and the MCP merge tools; allows the fallback command. | S-007/AC-5, AC-6 | GG-1, GG-2 | GG-3 to GG-7, GG-9, E2E-13 | L2 `test/unit/git-guard-merge-gate.test.ts` | A-23 | — | implemented (Claude Code guard; Kiro parity in #369) |
| AC-17 | Same fixture set: the fleet and the fallback give the same outcome and failed condition. | S-002 (fixture set); S-003/AC-8 | MU-46, E2E-14 | MU-46 (standard and no-door divergence), MU-47 | L1 `test/unit/merge-gate/decide.test.ts` | **A-20** | — | partial; unmapped: E2E-14 |
| AC-18 | The reworded rule verbatim wherever the old rule was, three platforms and templates. | S-007/AC-1, AC-2 | PT-1, PT-6 | PT-2, PT-3, MN-3 | L1 `test/unit/merge-gate-rule-parity.test.ts` | **A-21** | — | implemented; manual: MN-3 |
| AC-19 | "Merged without you" only when a gate merge happened since the last brief. | S-008/AC-3 | PT-10 | MN-6 | L1 `test/unit/parallel-lanes-merge-gate.test.ts` | A-28 | — | implemented (presence, PT-10); behaviour pending manual MN-6 |

## PRD Functional Requirements

| FR    | Requirement (short form)                                                       | Story AC(s)                      | Test(s)                                         | Finding(s)  | Status  |
| ----- | ------------------------------------------------------------------------------ | -------------------------------- | ----------------------------------------------- | ----------- | ------- |
| FR-1 | One committed rules file read by both paths. | S-001/AC-1, AC-3 | MU-1, MC-1, MC-8, MU-46 | A-10 | implemented (rules.test.ts, init-cli.test.ts, decide.test.ts) |
| FR-2 | Modes `off`, `shadow`, `on`; default `off`; no file means every door `off`. | S-001/AC-1; S-004/AC-3 | MU-1, MU-4, MC-12, FX-79 | — | implemented (rules.test.ts, evaluate-cli.test.ts, decide.test.ts + cases/*.json) |
| FR-3 | Rules read from the default branch only. | S-004/AC-2 | MC-11, E2E-4 | — | implemented (evaluate-cli.test.ts) |
| FR-4 | The rules file is outside every door. | S-001/AC-5; S-004/AC-6 | FX-5, MC-17 | — | implemented (decide.test.ts + cases/*.json, evaluate-cli.test.ts) |
| FR-5 | Door `off`: no merge and no verdict, both paths. | S-002/AC-9 | FX-19, FX-26, FX-76 | A-1, A-2 | implemented (decide.test.ts + cases/*.json) |
| FR-6 | One door from changed files, old and new paths of renames. | S-002/AC-1 to AC-3 | FX-1 to FX-14, RT-1 | A-12 | implemented (decide.test.ts + cases/*.json, git-guard-merge-gate-corpus.test.ts, properties.test.ts) |
| FR-7 | Documentation allow-list is data; default `docs/`, `workstream/`, changelogs. | S-001/AC-1 | MU-1, FX-18b, MU-14 | A-8 | implemented (rules.test.ts, decide.test.ts + cases/*.json, patterns.test.ts) |
| FR-8 | Always-outside list; harness and rules file cannot be removed. | S-001/AC-5 | MU-10, MU-21, FX-16 to FX-18 | A-7 | implemented (decide.test.ts + cases/*.json, rules.test.ts) |
| FR-9 | One-way paths as data for the standard door. | S-001/AC-1 | FX-15, FX-17, MU-18 | A-8 | partial; unmapped: FX-15 |
| FR-10 | Five documentation-door conditions at head. | S-002/AC-4, AC-5, AC-10 | FX-28 to FX-42, FX-57, RT-3 | A-4 | partial; unmapped: FX-42 |
| FR-11 | Standard door adds reviewer `clear` at head. | S-002/AC-6 | FX-23 to FX-25, FX-46 to FX-49 | A-5 | implemented (decide.test.ts + cases/*.json) |
| FR-12 | Latest verdict `blocking` at head never merges. | S-002/AC-4, AC-6 | FX-43 to FX-46 | **A-3** | implemented (decide.test.ts + cases/*.json) |
| FR-13 | Content not judged. | S-004 (all) | MC-30 (no content or patch reads), CT-13 | — | partial; unmapped: CT-13 |
| FR-14 | `/merge <sha>` from write access; no sweeping. | S-003/AC-1 | MU-23, MU-29, FX-61 to FX-63, MC-30 | A-6, A-25 | implemented (decide.test.ts + cases/*.json, request.test.ts, evaluate-cli.test.ts) |
| FR-15 | A push voids the request. | S-003/AC-2 | FX-59, MU-25 | A-1 | implemented (decide.test.ts + cases/*.json, request.test.ts) |
| FR-16 | One answer comment with door, commit, conditions, outcome, path. | S-003/AC-3, AC-9 | MU-30, MU-31, MU-35, MC-41 | A-18, A-26 | implemented (comment.test.ts, evaluate-cli.test.ts) |
| FR-17 | Unprotected-branch line, information only. | S-003/AC-9 | FX-77, MU-34, MC-27 | A-14 | partial; unmapped: FX-77 |
| FR-18 | Merge commit and branch delete; never squash, rebase or admin. | S-004/AC-4, AC-11 | MC-14, MC-15, MC-24 | — | implemented (evaluate-cli.test.ts) |
| FR-19 | Gate merge starts the same workflows. | S-009/AC-4 | MN-2 | A-28 | manual (MN-2; first-consumer check, not run) |
| FR-20 | The hold is a label on the pinned issue. | S-002/AC-7 | FX-51 to FX-56, MU-68 | — | implemented (decide.test.ts + cases/*.json, github.test.ts) |
| FR-21 | After a red run on a gate merge: hold set, comment, no revert. | S-006/AC-1, AC-5 | MC-46, MC-50, E2E-5 | A-16, A-28 | implemented (code); fleet half and check 5 deferred-manual (D-92) |
| FR-22 | The gate never clears a hold. | S-006/AC-5 | MC-50, MC-30 | — | implemented (after-run-cli.test.ts, after-run.test.ts, evaluate-cli.test.ts) |
| FR-23 | Shadow: verdict only, no merge. | S-004/AC-5 | FX-20, FX-21, MC-16, RT-3 | A-1 | implemented (decide.test.ts + cases/*.json, evaluate-cli.test.ts, git-guard-merge-gate-corpus.test.ts, properties.test.ts) |
| FR-24 | Clean and miss definitions. | S-005/AC-1 | MU-48, MU-49 | A-16 | implemented (score.test.ts) |
| FR-25 | Each verdict carries the running score. | S-005/AC-5 | MU-38, MC-45 | A-16 | implemented (comment.test.ts, score.test.ts, evaluate-cli.test.ts, evaluate.test.ts) |
| FR-26 | Bar 30 clean over two weeks; one miss resets; owner switches. | S-005/AC-3, AC-4, AC-6 | MU-51, MU-52, MU-60, RT-4 | **A-15** | implemented (score.test.ts, evaluate.test.ts) |
| FR-27 | Standard door shadow-only in release 1. | S-002/AC-8 | FX-22, MC-37, RT-3 | — | partial; unmapped: MC-37 |
| FR-28 | Local command evaluates one PR against the same rules. | S-004/AC-1 | MC-9, MC-38, MU-46 | — | implemented (evaluate-cli.test.ts, decide.test.ts) |
| FR-29 | Fallback only on silence (threshold) or fleet error, read from comments. | S-003/AC-6, AC-7 | FX-65, FX-66, FX-70, MC-38, MC-40, MC-10 | A-1, A-13 | partial; unmapped: MC-40 |
| FR-30 | Never after "not merged" or "would not merge". | S-003/AC-7 | FX-67, FX-68, MU-41 | A-17 | implemented (decide.test.ts + cases/*.json, path-rules.test.ts) |
| FR-31 | Fallback documentation door only. | S-003/AC-8 | FX-71, FX-72, MC-39 | A-20 | partial; unmapped: MC-39 |
| FR-32 | Same comment marked "local fallback" with reason. | S-003/AC-9 | MU-33, FX-66 | — | implemented (comment.test.ts, decide.test.ts + cases/*.json) |
| FR-33 | `git-guard` allows the command and keeps every block. | S-007/AC-5, AC-6 | GG-1 to GG-9 | A-23 | implemented (git-guard-merge-gate.test.ts) |
| FR-34 | The D-21 paragraph replaces the old rule everywhere. | S-007/AC-1 to AC-3 | PT-1 to PT-6, MN-3 | **A-21** | implemented; manual: MN-3 (merge-gate-rule-parity.test.ts) |
| FR-35 | Coordinator posts `/merge`; a worker never does. | S-008/AC-2, AC-5 | PT-9, PT-13 | A-28 | implemented (skill prose, pinned in parallel-lanes-merge-gate.test.ts); behaviour outside this repository (A-28) |
| FR-36 | "Merged without you" brief section; holds and fallback merges reported. | S-008/AC-3, AC-4 | PT-10, PT-12, MN-6 | A-28 | implemented (skill prose, pinned); manual: MN-6; behaviour outside this repository (A-28) |
| FR-37 | Refused or no-door PRs stay under "Waiting on you" with the reason. | S-008/AC-3 | PT-11 | A-28 | implemented (skill prose, pinned in parallel-lanes-merge-gate.test.ts); behaviour outside this repository (A-28) |
| FR-38 | Runbook ships with the feature. | S-009/AC-1 to AC-4 | PT-17 to PT-20, RV-1, MN-5 | — | partial; unmapped: PT-17, PT-18, PT-19, PT-20; manual: RV-1, MN-5 |

## PRD Business Rules

| BR   | Rule (short form)                                           | Test(s)                                       | Finding(s) | Status  |
| ---- | ----------------------------------------------------------- | --------------------------------------------- | ---------- | ------- |
| BR-1 | A refusal is a decision; no retry or route-around. | FX-67, FX-68, MU-41, PT-12 | A-1, A-17, A-26 | implemented (decide.test.ts + cases/*.json, path-rules.test.ts, parallel-lanes-merge-gate.test.ts) |
| BR-2 | The gate never widens its own authority. | MC-30, MC-50, MU-60 | — | implemented (evaluate-cli.test.ts, after-run-cli.test.ts, after-run.test.ts, evaluate.test.ts, score.test.ts) |
| BR-3 | One file outside sends the whole PR to the owner. | FX-2 to FX-6, FX-11, RT-1 | — | implemented (decide.test.ts + cases/*.json, git-guard-merge-gate-corpus.test.ts, properties.test.ts) |
| BR-4 | Infrastructure and releases are not a door. | FX-15, FX-17 | A-8 | partial; unmapped: FX-15 |
| BR-5 | Fleet and fallback give the same answer. | MU-46, E2E-14 | **A-20** | partial; unmapped: E2E-14 |
| BR-6 | Only the owner switches a door on. | MU-60, MC-30 | — | implemented (evaluate.test.ts, score.test.ts, evaluate-cli.test.ts) |

## Story Acceptance Criteria

| Story AC    | Description (short)                                                   | Positive test(s)                   | Negative/edge test(s)                                   | Layer and target file                                                    | Contract(s)   | Finding(s)        | Observed | Status  |
| ----------- | --------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------ | ------------- | ----------------- | -------- | ------- |
| S-001/AC-1 | `init` writes §5.1 and prints the setup steps | MC-1, MC-6, MC-8 | MC-4 | L2 `test/unit/merge-gate/init-cli.test.ts`, `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/rules.test.ts` | CT-1 | A-11 | — | implemented |
| S-001/AC-2 | Second run changes nothing | MC-2 | MC-3, EC-31 | L2 `test/unit/merge-gate/init-cli.test.ts` | — | — | — | partial; unmapped: EC-31 |
| S-001/AC-3 | Parser accepts the default, rejects five error kinds naming the first | MU-1 | MU-2 to MU-8, MU-11, MU-12, RT-7 | L1 `test/unit/merge-gate/rules.test.ts` | CT-1 | A-10 | — | implemented |
| S-001/AC-4 | Matcher semantics | MU-13, MU-14, MU-15, MU-18, MU-20 | MU-16, MU-17, MU-19, RT-2 | L1 `test/unit/merge-gate/patterns.test.ts`, `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/rules.test.ts` | CT-2 | A-8, A-9 | — | implemented |
| S-001/AC-5 | Floor wins over `include` | MU-10, MU-21 | MU-22, FX-4, FX-5, FX-16 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/rules.test.ts` | CT-3 | A-7 | — | implemented |
| S-001/AC-6 | Consumer-owned; `update` leaves it | PT-7 | MC-7 | L1 `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/merge-gate/init-cli.test.ts`; L2 `test/unit/merge-gate/init-cli.test.ts` | CT-17 | — | — | implemented |
| S-001/AC-7 | Unknown flag or verb exits 2 | MC-1 | MC-5, MC-42, MC-52, LT-1 | L2 `test/unit/merge-gate/init-cli.test.ts`, `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/after-run-cli.test.ts` | CT-10 | — | — | implemented |
| S-002/AC-1 | Documentation versus no door (PRD AC-2) | FX-1 | FX-2 to FX-6, RT-1 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | CT-3 | A-7 | — | implemented |
| S-002/AC-2 | Rename gives no door (PRD AC-3) | FX-9 | FX-7, FX-8, RT-1 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | — | — | — | implemented |
| S-002/AC-3 | Standard door; over 3,000 files no door | FX-10, FX-11 | FX-12, FX-13, FX-14, MC-28 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | — | A-12 | — | implemented |
| S-002/AC-4 | Each condition fails alone (PRD AC-5) | FX-1, FX-41, FX-44 | FX-28 to FX-39, FX-42, FX-43 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | CT-8 | A-3, A-4 | — | partial; unmapped: FX-42 |
| S-002/AC-5 | No checks passes (PRD AC-6) | FX-40 | FX-34, FX-35 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | — | — | — | implemented |
| S-002/AC-6 | Standard `review` needs `clear` at head (PRD AC-11) | FX-23 | FX-24, FX-25, FX-45 to FX-50 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | CT-8 | A-3, A-5 | — | implemented |
| S-002/AC-7 | Hold states | FX-54, FX-55 | FX-51, FX-52, FX-53, FX-56 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | — | — | — | implemented |
| S-002/AC-8 | Standard `on` as `shadow` (PRD AC-12) | FX-22 | RT-3, MC-37 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | — | — | — | partial; unmapped: MC-37 |
| S-002/AC-9 | Mode `off` says nothing (PRD AC-1) | FX-19, FX-26 | FX-27, FX-76 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | — | A-1, A-2 | — | partial; unmapped: FX-27 |
| S-002/AC-10 | Every result listed; first failure named | MU-44 | FX-57, FX-58, RT-3 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/decide.test.ts`, `test/unit/git-guard-merge-gate-corpus.test.ts`, `test/unit/merge-gate/properties.test.ts` | CT-12 | — | — | implemented |
| S-003/AC-1 | Request grammar and association (PRD AC-7) | MU-23, FX-63 | FX-61, FX-62, MU-28, MU-29, RT-6 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/request.test.ts`, `test/unit/merge-gate/properties.test.ts` | CT-4 | A-6, A-25 | — | implemented |
| S-003/AC-2 | Stale and bare request | MU-25 | FX-59, FX-60, MU-23 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/request.test.ts` | CT-4 | A-1, A-25 | — | implemented |
| S-003/AC-3 | Render and parse round trip | MU-30, MU-31 | MU-37, RT-5 | L1 `test/unit/merge-gate/comment.test.ts`, `test/unit/merge-gate/properties.test.ts` | CT-6, CT-7 | A-17, A-18 | — | implemented |
| S-003/AC-4 | Untrusted marked comment | MU-32 (trusted cases) | MU-32 (untrusted cases), FX-74, MC-54 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/comment.test.ts`; L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | CT-6 | A-5 | — | implemented |
| S-003/AC-5 | Fleet path: answered gives nothing | MU-42 | FX-64, MC-41 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/path-rules.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-6 | — | — | implemented |
| S-003/AC-6 | Fallback wait, then evaluate (PRD AC-14) | FX-66, MC-38 | FX-65, MU-40, RT-8 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/path-rules.test.ts`, `test/unit/merge-gate/properties.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | — | A-13, A-24 | — | implemented |
| S-003/AC-7 | Fallback after fleet outcomes (PRD AC-15) | FX-70, MC-40 | FX-67, FX-68, FX-69, FX-73, MU-41 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`, `test/unit/merge-gate/path-rules.test.ts` | CT-15 | — | — | partial; unmapped: MC-40, FX-69 |
| S-003/AC-8 | Fallback: no door for standard and no-door (PRD AC-15) | FX-75 | FX-71, FX-72, MC-39 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts` | — | A-20 | — | partial; unmapped: MC-39 |
| S-003/AC-9 | Path, fallback reason, protection line | MU-33, MU-34, FX-77 | MU-34 (absent when protected), MU-39 | L1 `test/unit/merge-gate/comment.test.ts` | CT-7 | A-14 | — | partial; unmapped: FX-77 |
| S-003/AC-10 | Owner notes parsed, not requests | MU-26 | MU-26 (no reason, `NONE`), MU-59, RT-6 | L1 `test/unit/merge-gate/request.test.ts`, `test/unit/merge-gate/score.test.ts`, `test/unit/merge-gate/properties.test.ts` | CT-5 | — | — | implemented |
| S-004/AC-1 | Path from the credential; exit 11 with neither | MC-9, MU-70 | MC-10, MC-29, E2E-12; MN-1 (real tokens) | L1 `test/unit/merge-gate/github.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts`; L4 `test/integration/merge-gate-e2e.test.ts`, `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/evaluate-qa.test.ts`, `test/unit/merge-gate/evaluate.test.ts`, `test/unit/merge-gate/github.test.ts` | CT-10 | — | — | partial; unmapped: E2E-12 |
| S-004/AC-2 | Rules from the default branch (PRD AC-8) | MC-11 | MC-17, E2E-4 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-004/AC-3 | No rules file (PRD AC-1) | MC-12 | MC-13 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-9 | A-18 | — | implemented |
| S-004/AC-4 | Merge happy path (PRD AC-4) | MC-14, E2E-1 | MC-15, MC-25 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-004/AC-5 | Shadow: one comment, no merge call (PRD AC-9) | MC-16 | MC-30 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-004/AC-6 | Rules-file PR: `no-door`, no merge (PRD AC-8) | MC-14 | MC-17, E2E-4 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-004/AC-7 | Rejected merge; failed branch delete | MC-19 | MC-18, EC-42 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | partial; unmapped: EC-42 |
| S-004/AC-8 | `mergeable: null` re-read | MC-20 (null then true) | MC-20 (four nulls), FX-33 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/evaluate.test.ts` | — | A-24 | — | implemented |
| S-004/AC-9 | Error comment, exit 1; never "no checks" | MC-21, MC-22 | MC-13, E2E-11 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-10 | — | — | implemented |
| S-004/AC-10 | One JSON line | MC-23 | MC-31 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-9 | A-18 | — | implemented |
| S-004/AC-11 | Fork head branch not deleted | MC-14 | MC-24 | L2 `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-005/AC-1 | Clean, miss, pending | MU-48 | MU-49, MU-55, MU-59 | L1 `test/unit/merge-gate/score.test.ts` | CT-5 | A-16 | — | implemented |
| S-005/AC-2 | Score after the newest miss; dedupe | MU-50, MU-53 | MU-57, RT-4 | L1 `test/unit/merge-gate/score.test.ts` | — | — | — | implemented |
| S-005/AC-3 | 29 clean then a miss gives 0 (PRD AC-10) | MU-51 | MU-58 | L1 `test/unit/merge-gate/score.test.ts` | — | **A-15** | — | implemented |
| S-005/AC-4 | Bar at 10 and 15 days (PRD AC-10) | MU-52 (15 days) | MU-52 (10 and 13 days), RT-4 | L1 `test/unit/merge-gate/score.test.ts` | — | A-16 | — | implemented |
| S-005/AC-5 | Score line for its own door (PRD AC-9) | MU-38, MC-45 | MU-54 | L1 `test/unit/merge-gate/comment.test.ts`, `test/unit/merge-gate/score.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/evaluate.test.ts`, `test/unit/merge-gate/score.test.ts` | CT-7 | A-16 | — | implemented |
| S-005/AC-6 | Bar changes no mode, merges nothing | MU-60 | MU-60 (bar met), MC-30 | L1 `test/unit/merge-gate/evaluate.test.ts`, `test/unit/merge-gate/score.test.ts`; L2 `test/unit/merge-gate/evaluate-cli.test.ts` | — | — | — | implemented |
| S-005/AC-7 | Last 90 days only | MC-44 | EC-18 | L2 `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/score.test.ts` | CT-11 | A-16 | — | partial; unmapped: EC-18 |
| S-006/AC-1 | Hold set, issue reopened, comment with run URL (PRD AC-13) | MC-46, E2E-5 | MC-47 | L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | CT-14 | — | — | implemented |
| S-006/AC-2 | Not a gate merge: no change, exit 0 | MU-61 | MC-47, MU-63, MC-54 | L1 `test/unit/merge-gate/after-run.test.ts`; L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | — | — | — | implemented |
| S-006/AC-3 | Twice: no second comment | MC-46 | MC-48 | L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | CT-14 | A-19 | — | implemented |
| S-006/AC-4 | Next `evaluate` refused for the hold (PRD AC-13) | MC-49 | FX-54 | L1 `test/fixtures/merge-gate/cases/*.json` via `test/unit/merge-gate/decide.test.ts`; L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | — | — | — | implemented |
| S-006/AC-5 | No path removes the label, closes the issue or reverts | MC-46 | MC-50, MC-30 | L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts`, `test/unit/merge-gate/evaluate-cli.test.ts` | CT-11 | — | — | implemented |
| S-006/AC-6 | Null hold issue: message, exit 1 | MC-46 | MC-51 | L2 `test/unit/merge-gate/after-run-cli.test.ts`, `test/unit/merge-gate/after-run.test.ts` | CT-10 | A-19 | — | implemented |
| S-007/AC-1 | D-21 paragraph in eight files (PRD AC-18) | PT-1, PT-6 | PT-2, MN-3 | L1 `test/unit/merge-gate-rule-parity.test.ts` | CT-16 | **A-21** | — | implemented; manual: MN-3 |
| S-007/AC-2 | Parity test fails on a difference | PT-1 | PT-3 | L1 `test/unit/merge-gate-rule-parity.test.ts` | CT-16 | — | — | implemented |
| S-007/AC-3 | github-ops chore line names the gate on three platforms (and, by D-84, rule 7 and the authority-table row); the specific-PR planner and github-ops lines unchanged (D-56) | PT-4 | LT-9 | L1 `test/unit/merge-gate-rule-parity.test.ts` | — | A-21 | — | partial; unmapped: LT-9 |
| S-007/AC-4 | Hooks and README paragraphs | PT-5 | GG-9 | L1 `test/unit/merge-gate-rule-parity.test.ts`; L2 `test/unit/git-guard-merge-gate.test.ts` | — | — | — | implemented |
| S-007/AC-5 | Guard allows the gate, blocks every merge form (PRD AC-16) | GG-1, GG-2 | GG-3 to GG-8, E2E-13 | L2 `test/unit/git-guard-merge-gate.test.ts` | — | A-23 | — | implemented |
| S-007/AC-6 | `git-guard.sh` blocks a session's raw API merge into the default branch: REST `PUT` on `pulls/<n>/merge` with the base resolved through `gh pr view`, failing closed, a non-default base allowed (D-57); text naming a REST merge judged like a call (D-81); text naming a GraphQL merge mutation always blocked (D-80) | GG-9 | LT-3, regression corpus (D-85) | L2 `test/unit/git-guard-merge-gate.test.ts` | — | — | — | partial; unmapped: LT-3 |
| S-008/AC-1 | SKILL merge row | PT-8 | PT-15, LT-4 | L1 `test/unit/parallel-lanes-merge-gate-qa.test.ts`, `test/unit/parallel-lanes-merge-gate.test.ts` | — | A-22 | — | partial; unmapped: LT-4 |
| S-008/AC-2 | Lifecycle L5 `/merge <head sha>` and `gate:` evidence | PT-9 | PT-16 | L1 `test/unit/parallel-lanes-merge-gate.test.ts`, `test/unit/parallel-lanes-merge-gate-qa.test.ts` | CT-4 | — | — | implemented |
| S-008/AC-3 | "Merged without you"; refused stays waiting (PRD AC-19) | PT-10, PT-11 | MN-6 | L1 `test/unit/parallel-lanes-merge-gate.test.ts` | — | A-28 | — | implemented; manual: MN-6 |
| S-008/AC-4 | Fallback once after 30 minutes; holds reported and cleared by rule | PT-12 | PT-15 | L1 `test/unit/parallel-lanes-merge-gate.test.ts` | — | — | — | implemented |
| S-008/AC-5 | Owner-only notes; worker never asks or runs the gate | PT-13 | PT-15 | L1 `test/unit/parallel-lanes-merge-gate.test.ts` | CT-5 | — | — | implemented |
| S-008/AC-6 | `GATE` log kind | PT-14 | MN-4 | L1 `test/unit/parallel-lanes-merge-gate.test.ts` | — | — | — | implemented; manual: MN-4 |
| S-008/AC-7 | A test asserts each statement | PT-8 to PT-14 | PT-15, PT-16 | L1 `test/unit/parallel-lanes-merge-gate-qa.test.ts`, `test/unit/parallel-lanes-merge-gate.test.ts` | — | — | — | implemented |
| S-009/AC-1 | Runbook passes docs-structure and is indexed | PT-17 | LT-5, LT-6 | — | — | — | — | partial; unmapped: PT-17, LT-5, LT-6 |
| S-009/AC-2 | Runbook topics | PT-18, RV-1 | MN-5 | — | — | — | — | partial; unmapped: PT-18; manual: RV-1, MN-5 |
| S-009/AC-3 | Limits stated | PT-19 | RV-1 | — | — | — | — | partial; unmapped: PT-19; manual: RV-1 |
| S-009/AC-4 | Two manual checks with a result place | PT-20 | MN-1, MN-2 (recorded there) | L4 `test/integration/merge-gate-e2e.test.ts`, `test/unit/merge-gate/evaluate-cli.test.ts`, `test/unit/merge-gate/evaluate-qa.test.ts`, `test/unit/merge-gate/evaluate.test.ts`, `test/unit/merge-gate/github.test.ts` | — | — | pending | partial; unmapped: PT-20 |
| S-009/AC-5 | CHANGELOG entry; roadmap row | PT-21 | LT-7 | — | — | — | — | partial; unmapped: PT-21, LT-7 |

## Decision Constraints

| Decision   | Test(s)                          | Status  |
| ---------- | -------------------------------- | ------- |
| D-02 | FX-71, FX-72, MC-39 | partial; unmapped: MC-39 |
| D-05 | FX-43, FX-45, FX-46 | implemented (decide.test.ts + cases/*.json) |
| D-08 | FX-24, FX-48 | implemented (decide.test.ts + cases/*.json) |
| D-11 | FX-22, MC-37, RT-3 | partial; unmapped: MC-37 |
| D-12 | MU-1, FX-19, MC-12 | implemented (rules.test.ts, decide.test.ts + cases/*.json, evaluate-cli.test.ts) |
| D-13 | FX-2 to FX-5, MU-21 | implemented (decide.test.ts + cases/*.json, rules.test.ts) |
| D-14 | MC-14, MC-15 | implemented (evaluate-cli.test.ts) |
| D-15 | MC-30, FX set | implemented (evaluate-cli.test.ts) |
| D-18, D-44 | FX-59, MU-23, MC-35 | partial; unmapped: MC-35 |
| D-19 | MC-46, MC-50 | implemented (after-run-cli.test.ts, after-run.test.ts) |
| D-20 | MU-48 to MU-52, RT-4 | implemented (score.test.ts) |
| D-21 | PT-1 to PT-3 | implemented (merge-gate-rule-parity.test.ts) |
| D-22 | FX-64 to FX-76, MU-41 | partial; unmapped: FX-69 |
| D-27 | FX-77, MU-34 | partial; unmapped: FX-77 |
| D-33 | MU-46 | implemented (decide.test.ts) |
| D-35 | GG-1 to GG-9 | implemented (git-guard-merge-gate.test.ts) |
| D-36 | MU-70, MC-9, MC-10, MN-1 | implemented (github.test.ts, evaluate-cli.test.ts, merge-gate-e2e.test.ts, evaluate-qa.test.ts, evaluate.test.ts) |
| D-37 | MU-30 to MU-32 | implemented (comment.test.ts) |
| D-38 | MC-1, MC-7, PT-7 | implemented (init-cli.test.ts, merge-gate-rule-parity.test.ts) |
| D-40 | FX-51 to FX-56, MC-26 | implemented (decide.test.ts + cases/*.json, evaluate-cli.test.ts) |
| D-41 | MU-26, MU-48, MU-59 | implemented (request.test.ts, score.test.ts) |
| D-42 | MU-60, MC-30 | implemented (evaluate.test.ts, score.test.ts, evaluate-cli.test.ts) |

## Coverage Status

| Scope                     | Count | Covered (at least one positive and one negative or edge) | Uncovered | Notes                                                                                                                                                         |
| ------------------------- | ----- | -------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRD ACs                   | 19    | 19                                                       | 0         | AC-17 under A-20's reading; AC-18 against the specification's eight files (A-21); AC-19 behaviour rests on MN-6, pending until a door is `on`.                 |
| PRD FRs                   | 38    | 38                                                       | 0         | FR-19 manual only (MN-2). FR-21's fleet half and FR-35 to FR-37 behaviour are outside this repository's tests (A-28).                                          |
| PRD BRs                   | 6     | 6                                                        | 0         | —                                                                                                                                                             |
| Story ACs                 | 69    | 69                                                       | 0         | 31 carry at least one finding; their affected cases are written after the decision and stay `it.todo` until then.                                             |
| Manual, credential-gated  | 2     | —                                                        | —         | MN-1, MN-2: recorded in the runbook; block the first `on`, not the release.                                                                                   |
| Findings                  | 28    | —                                                        | —         | 13 Major, 15 Minor. Decide A-8, A-9, A-10 before S-001 freezes the rules-file contract.                                                                       |

## Test-Case Counts

| Series | Count                         | Layer                    |
| ------ | ----------------------------- | ------------------------ |
| MU     | 70                            | Layer 1 module unit      |
| FX     | 80                            | Layer 1 decision fixture |
| RT     | 8                             | Layer 1 property, fuzz   |
| PT     | 21                            | Layer 1 static parity    |
| MC     | 54                            | Layer 2 spawned CLI      |
| GG     | 10                            | Layer 2 guard subprocess |
| MN     | 6 (2 credential-gated)        | Layer 4 manual           |
| LT     | 10                            | existing gates           |
| RV     | 3                             | review                   |
| E2E    | 14 scenarios (composed)       | —                        |
| CT     | 17 contracts                  | —                        |
| EC     | 49 edge cases                 | —                        |
