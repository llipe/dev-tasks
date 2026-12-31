# Traceability Matrix: Issue #339 - git-guard push false positives

## Changelog

| Version | Date       | Summary                                     | Author   |
| ------- | ---------- | ------------------------------------------- | -------- |
| 1.2     | 2026-11-03 | Errata from the PR #341 audit (D-D): TC-A1-02 is a regression guard with before 0 | product-engineer |
| 1.1     | 2026-11-02 | Apply D-10 to D-14: AC-3 amended; TC-TR-01 to 03 replace TC-TD-01 to 03, which move to AC-4 as TC-A4-05 to 07; no pinned cases remain | verifier |
| 1.0     | 2026-11-02 | Initial traceability matrix (Design Mode)   | verifier |

Source: `workstream/issue-339-git-guard-push-false-positive-refinement.md`. Test plan: `workstream/test-plan-issue-339-git-guard-push-false-positive.md`. Task list: `workstream/tasks-issue-339-git-guard-push-false-positive.md`. Decisions: `workstream/decisions-issue-339.md`.

Tags:

- **FF** (fail-first): fails on `main` today and must pass after the change.
- **RG** (regression guard): passes before and after.
- Accepted over-blocks are RG rows whose decision keeps a text-only form blocked (D-10, D-14, D-02). No case is pending a spec answer.

`Observed` and `Result` are filled by the Audit Mode run. Until then they read `pending`.

## AC Summary

| AC   | Positive cases (must allow / must hold)                       | Negative / edge cases (must block)                                            | Sub-tasks (write → implement → verify)     | Decisions        | Coverage |
| ---- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------ | ---------------- | -------- |
| AC-1 | TC-A1-01 to 07 (FF), TC-A1-08 to 10 (RG)                      | TC-A1-N1 to N3 (RG); P-339-01                                                  | 1.3, 1.4, 1.6 → 1.10, 1.12, 1.13 → 1.17, 1.26 | D-01, D-06, D-09 | Covered  |
| AC-2 | TC-A2-01 to 06 (FF)                                           | TC-A2-N1, N2, N3 (RG; N3 is an accepted over-block, D-10)                      | 1.5, 1.6 → 1.10 to 1.13 → 1.18             | D-01, D-02       | Covered  |
| AC-3 | TC-TO-01 to 03, 05, 08 to 16 (FF); TC-TR-02, 03 (FF)          | TC-TO-04, 06, 07 and TC-TR-01 (RG, accepted over-blocks, D-10); TC-A3-R1 (RG, rule 3) | 1.1, 1.2, 1.7 → 1.10 to 1.13 → 1.19 | D-02, D-05, D-10, D-11, D-13 | Covered |
| AC-4 | TC-A4-01 to 07 (FF; ENV-F proves no lookup; 05 to 07 from D-11) | TC-A4-N1, N2 (RG); TC-A4-C1 (control)                                          | 1.7 → 1.13 → 1.20                          | D-02, D-11       | Covered  |
| AC-5 | TC-EX-01 to 06 (existing suites, unchanged)                   | TC-MB-01 to 68 (RG, ENV-B); TC-RP-01 to 05 (RG); test plan section 8 B1 to B15; P-339-01 | 1.1, 1.8 → 1.11, 1.12 → 1.21               | D-01, D-05       | Covered  |
| AC-6 | TC-A6-P1, P2 (RG)                                             | TC-A6-01 to 08 (RG)                                                            | 1.8 → 1.13 → 1.22                          | D-02             | Covered  |
| AC-7 | TC-DOC-01, 03, 05 (review)                                    | TC-DOC-02, 04 (automated guards: four-invariants header test, template parity) | 1.15, 1.16 → 1.23                          | D-03, D-07       | Covered (review); negative column is N/A-review |
| AC-8 | TC-G-01 to 05                                                 | TC-G-06 (no `.kiro/` diff; Kiro cases unchanged)                               | 1.14 → 1.24                                | D-03             | Covered (gates); negative column is N/A-gate |

Cross-cutting edge cases with no single AC: TC-EC-01 to 26, TC-T-01 to N6, TC-R-01 to 04, TC-CT-01 to 05 and P-339-02. They trace to sub-tasks 1.9 and 1.27, and to decisions D-01 and D-02. Rule-4 cases (TC-T-*) support AC-5 (blocked forms) and the D-02 scope of the executed view. Rule 2 and 3 cases (TC-R-*, TC-A3-R1) prove D-02's "unchanged".

## Case-Level Matrix

`AC-ID -> Test-Case-ID -> Observed-Result -> Pass/Fail/Drift`. The Before and After values are exit codes.

| AC   | Test case         | Before | After | Tag | Sub-task(s)       | Decision(s)      | Observed | Result  |
| ---- | ----------------- | ------ | ----- | --- | ----------------- | ---------------- | -------- | ------- |
| AC-1 | TC-A1-01          | 2 | 0 | FF  | 1.4, 1.6, 1.17    | D-06, D-09       | pending  | pending |
| AC-1 | TC-A1-02          | 0 | 0 | RG  | 1.4, 1.6, 1.17    | D-06, D-09       | pending  | pending |
| AC-1 | TC-A1-03          | 2 | 0 | FF  | 1.4, 1.6, 1.10, 1.17 | D-01, D-09    | pending  | pending |
| AC-1 | TC-A1-04 (riel Case 1, strict path) | 2 | 0 | FF | 1.4, 1.6, 1.10, 1.17, 1.26 | D-01, D-06, D-09 | pending | pending |
| AC-1 | TC-A1-05 (riel Case 1, relax path)  | 2 | 0 | FF | 1.4, 1.6, 1.12, 1.17 | D-01, D-06   | pending  | pending |
| AC-1 | TC-A1-06, 07      | 2 | 0 | FF  | 1.4, 1.10, 1.17   | D-01, D-09       | pending  | pending |
| AC-1 | TC-A1-08 to 10    | 0 | 0 | RG  | 1.4, 1.17         | D-09             | pending  | pending |
| AC-1 | TC-A1-N1 to N3    | 2 | 2 | RG  | 1.8, 1.17         | D-01             | pending  | pending |
| AC-2 | TC-A2-01 to 06    | 2 | 0 | FF  | 1.5, 1.6, 1.18    | D-01             | pending  | pending |
| AC-2 | TC-A2-N1, N2      | 2 | 2 | RG  | 1.5, 1.18         | D-01             | pending  | pending |
| AC-2 | TC-A2-N3          | 2 | 2 | RG  | 1.9, 1.18         | D-01, D-10       | pending  | pending |
| AC-3 | TC-TO-01          | 2 | 0 | FF  | 1.1, 1.7, 1.11, 1.19 | D-05, D-13    | pending  | pending |
| AC-3 | TC-TO-02, 03, 05, 08 to 16 | 2 | 0 | FF | 1.1, 1.7, 1.19 | D-02, D-05     | pending  | pending |
| AC-3 | TC-TO-04          | 2 | 2 | RG  | 1.1, 1.7, 1.19    | D-01, D-10       | pending  | pending |
| AC-3 | TC-TO-06, 07      | 2 | 2 | RG  | 1.1, 1.7, 1.19    | D-01, D-10       | pending  | pending |
| AC-3 | TC-TR-01          | 2 | 2 | RG  | 1.1, 1.7, 1.19    | D-10, D-11       | pending  | pending |
| AC-3 | TC-TR-02, 03      | 2 | 0 | FF  | 1.1, 1.7, 1.19    | D-11             | pending  | pending |
| AC-3 | TC-A3-R1          | 2 | 2 | RG  | 1.2, 1.19         | D-02             | pending  | pending |
| AC-4 | TC-A4-01 to 04    | 2 | 0 | FF  | 1.7, 1.20         | D-02             | pending  | pending |
| AC-4 | TC-A4-05 to 07    | 2 | 0 | FF  | 1.7, 1.20         | D-02, D-11       | pending  | pending |
| AC-4 | TC-A4-N1, N2, C1  | 2, 2, 0 | 2, 2, 0 | RG | 1.7, 1.20  | D-02             | pending  | pending |
| AC-5 | TC-MB-01 to 18 (runners, prefixes)       | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-MB-19 to 33 (fed into a shell)        | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-MB-34 to 43 (substitution)            | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-MB-44 to 52 (merge beside gh body)    | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-MB-53 to 55 (gh-run commands)         | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-MB-56 to 68 (lexer traps)             | 2 | 2 | RG | 1.1, 1.8, 1.21 | D-01, D-05 | pending | pending |
| AC-5 | TC-RP-01 to 05    | 2 | 2 | RG  | 1.8, 1.21         | D-02, D-05       | pending  | pending |
| AC-5 | TC-EX-01 to 06    | pass | pass | RG | 1.21          | D-03, D-05       | pending  | pending |
| AC-5 | P-339-01          | pass (expected, unmeasured; a failure is a pre-existing bypass finding) | pass | RG | 1.9, 1.21     | D-01             | pending  | pending |
| AC-6 | TC-A6-01 to 08    | 2 | 2 | RG  | 1.8, 1.22         | D-02             | pending  | pending |
| AC-6 | TC-A6-P1, P2      | 0 | 0 | RG  | 1.8, 1.22         | D-02             | pending  | pending |
| AC-7 | TC-DOC-01 to 05   | n/a | review | — | 1.15, 1.16, 1.23 | D-03, D-07    | pending  | pending |
| AC-8 | TC-G-01 to 06     | n/a | green | — | 1.14, 1.24      | D-03             | pending  | pending |
| —    | TC-EC-01, 05, 06, 10 | 2 | 0 | FF | 1.9, 1.10, 1.27 | D-01, D-12      | pending  | pending |
| —    | TC-EC-02, 09     | 2 | 2 | RG  | 1.9, 1.27         | D-01, D-12       | pending  | pending |
| —    | TC-EC-20         | 2 | 2 | RG  | 1.9, 1.27         | D-14             | pending  | pending |
| —    | TC-EC-21         | 2 | 2 | RG  | 1.9, 1.27         | D-13             | pending  | pending |
| —    | TC-EC-23         | 2 | 2 | RG  | 1.9, 1.27         | D-10             | pending  | pending |
| —    | TC-EC-03, 04, 07, 08, 11 to 19, 22, 24 to 26 | 2 (EC-11: 0) | 2 (EC-11: 0) | RG | 1.9, 1.27 | D-01 | pending | pending |
| —    | TC-T-01 to 03     | 2 | 0 | FF  | 1.9, 1.13, 1.27   | D-02             | pending  | pending |
| —    | TC-T-N1 to N6     | 2 | 2 | RG  | 1.9, 1.27         | D-02             | pending  | pending |
| —    | TC-R-01, 02, 04   | 2, 2, 0 | 2, 2, 0 | RG | 1.9, 1.27 | D-02           | pending  | pending |
| —    | TC-R-03           | 2 | 2 | RG  | 1.9, 1.27         | D-02             | pending  | pending |
| —    | TC-CT-01 to 05    | see plan | see plan | RG | 1.9         | D-01             | pending  | pending |
| —    | P-339-02          | fail | pass | FF | 1.9, 1.27      | D-01             | pending  | pending |
| —    | TC-MAN-01, 02     | n/a | allow / block | — | 1.26      | D-06, D-09       | pending  | pending |

## Sub-Task Coverage Check

| Sub-task | Covered by |
| -------- | ---------- |
| 1.1, 1.2 | TC-MB-*, TC-TO-*, TC-TR-* (port), TC-A3-R1 (empty rule-3 exception set) |
| 1.3      | Harness, test plan section 3.1 |
| 1.4      | TC-A1-* |
| 1.5      | TC-A2-* |
| 1.6      | FF rows of TC-A1 and TC-A2 (D-06 stop on TC-A1-01 to 05) |
| 1.7      | TC-TO-*, TC-TR-*, TC-A4-* |
| 1.8      | TC-MB-*, TC-RP-*, TC-A6-*, TC-A1-N*, TC-A2-N* |
| 1.9      | TC-EC-*, TC-T-*, TC-R-*, TC-CT-*, P-339-01, P-339-02 |
| 1.10 to 1.13 | Every FF row flips to After |
| 1.14     | TC-G-06 |
| 1.15, 1.16 | TC-DOC-01 to 05 |
| 1.17 to 1.24 | Verify rows per AC above |
| 1.25     | This matrix |
| 1.26     | TC-MAN-01, 02 |
| 1.27     | Edge-case rows |

Uncovered acceptance criteria: none. Untestable acceptance criteria: none. AC-7 is review-based, with two automated guards. AC-3 is amended by D-10: 4 of its 19 forms (TC-TO-04, 06, 07, TC-TR-01) are accepted over-blocks at exit 2. Open spec questions: none (D-10 to D-14).
