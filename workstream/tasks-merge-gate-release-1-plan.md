# Implementation Plan - merge-gate release 1

## Changelog

| Version | Date       | Summary                                  | Author                    |
| ------- | ---------- | ---------------------------------------- | ------------------------- |
| 1.0     | 2026-12-20 | Initial plan, all nine stories selected. | @llipe / product-engineer |
| 1.7 | 2026-12-22 | S-008 delivered; task 9.15 added for the S-008 review fixes (D-88 to D-91). | @llipe / planner |
| 1.6 | 2026-12-22 | S-007 and S-009 sections regenerated from stories v1.7 (D-76 to D-79); delivered sections kept. | @llipe / planner |
| 1.5 | 2026-12-22 | S-006 and S-009 sections regenerated from stories v1.6 (D-73 to D-75); delivered sections kept. | @llipe / planner |
| 1.4 | 2026-12-21 | S-005 and S-009 sections regenerated from stories v1.5 (D-70 to D-72); delivered sections kept. | @llipe / planner |
| 1.3 | 2026-12-21 | S-004, S-008 and S-009 sections regenerated from stories v1.4 (D-65 to D-69); delivered sections kept. | @llipe / planner |
| 1.2 | 2026-12-21 | S-003, S-004 and S-009 sections regenerated from stories v1.3 (D-59 to D-64); S-001 and S-002 sections kept as delivered. | @llipe / planner |
| 1.1     | 2026-12-20 | Regenerated from stories v1.2 after the Design Mode findings (D-45 to D-58). | @llipe / product-engineer |

Source: `workstream/user-stories-merge-gate-release-1.md` v1.7 — all 9 stories selected (#372 to #380).
Wave issue: #370
Spec: `workstream/specification-merge-gate-release-1.md` v1.7
Decisions: `workstream/decisions-merge-gate.md` (D-01 to D-79)
Test plan: `workstream/test-plan-merge-gate-release-1.md` and `workstream/traceability-matrix-merge-gate-release-1.md`.
Repository shape: single-package — package brackets omitted per `docs/tech.md`.
Order: 1.0 (S-001) → 2.0 (S-002) → 3.0 (S-003) → 4.0 (S-004) → 5.0 (S-005) and 6.0 (S-006); 7.0 (S-007) can start at once; 8.0 (S-008) after 3.0; 9.0 (S-009) last.
Test-first: in every story the tests of a step are written before its code.

## Relevant Files

- `core/merge-gate/rules.ts`, `patterns.ts`, `init.ts` - new (S-001)
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - register the command (S-001)
- `bundle-manifest.json` - consumer-owned path (S-001)
- `test/unit/merge-gate/*.test.ts`, `test/unit/cli-flags.test.ts` - tests (S-001)
- `core/merge-gate/doors.ts`, `conditions.ts`, `decide.ts`, `snapshot.ts` - new (S-002)
- `test/fixtures/merge-gate/cases/` - fixture set (S-002)
- `test/unit/merge-gate/decide.test.ts` - table-driven test (S-002)
- `core/merge-gate/request.ts`, `comment.ts`, `path-rules.ts` - new (S-003)
- `core/merge-gate/decide.ts` - wire in (S-003)
- `test/unit/merge-gate/*.test.ts`, fixture cases - tests (S-003)
- `core/merge-gate/github.ts`, `evaluate.ts` - new (S-004)
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - `evaluate` verb, `--repo` (S-004)
- `test/fixtures/merge-gate/fake-gh/`, `test/unit/merge-gate/evaluate-cli.test.ts` - tests (S-004)
- `core/merge-gate/score.ts` - new (S-005)
- `core/merge-gate/github.ts`, `evaluate.ts`, `comment.ts` - scan and score line (S-005)
- `test/unit/merge-gate/score.test.ts` - tests (S-005)
- `test/unit/merge-gate/helpers/oracle-score.ts` - the score's reference oracle for RT-4 (S-005)
- `test/fixtures/merge-gate/api/repo-comments-page.json`, `pull-merged.json`, `check-runs-merge-commit.json` - recorded answers for the score's reads (S-005)
- `test/fixtures/merge-gate/fake-gh/gh`, `test/unit/merge-gate/helpers/gh-scenario.ts` - prefix answers for the score scan's `since` (S-005)
- `bin/dev-tasks.ts`, `docs/dev-tasks-user-manual.md` - D-54 guard around `evaluate`; exit codes and `GITHUB_TOKEN` (S-005, S-004 review)
- `core/merge-gate/after-run.ts` - new (S-006)
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - `after-run`, `--run-url` (S-006)
- `test/unit/merge-gate/after-run-cli.test.ts` - tests (S-006)
- The eight files above, `.kiro/steering/git-guard-notice.md`, `README.md` - rule text (S-007)
- `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/git-guard-merge-gate.test.ts` - new (S-007)
- `.claude/hooks/git-guard.sh` - raw API merge block (D-57) (S-007)
- `.claude/agents/github-ops.md`, `.github/agents/github-ops.agent.md`, `.kiro/agents/github-ops.md` - chore line (S-007)
- `.claude/skills/parallel-lanes/SKILL.md`, `references/lifecycle.md`, `coordinator.md`, `worker.md`, `shared-state.md` (S-008)
- `test/unit/parallel-lanes-merge-gate.test.ts` - new (S-008)
- `test/unit/parallel-lanes-field-lessons.test.ts` - updated pins (S-008)
- `docs/runbooks/runbook-operate-merge-gate.md`, `docs/runbooks/README.md` (S-009)
- `CHANGELOG.md` (S-009)
- `test/unit/runbook-set.test.ts` - `EXPECTED_RUNBOOKS` gains the runbook (S-009)
- `.claude/skills/parallel-lanes/SKILL.md`, `references/lifecycle.md`, `coordinator.md`, `shared-state.md`, `test/unit/parallel-lanes-merge-gate.test.ts` - the S-008 review fixes (S-009, task 9.15)

## Tasks

- [x] 1.0 Implement Story S-001: Rules file and `merge-gate init` (#372)

  - [x] 1.1 Write the parser, matcher and floor tests; implement them (D-38, D-45, D-46)
  - [x] 1.2 Write the `init` CLI tests; implement the command and its registration
  - [x] 1.3 Add the manifest entry and the `update` test (D-38)
  - [x] 1.4 Verify Acceptance Criterion: `dev-tasks merge-gate init` in a repository without the file writes `.dev-tasks/merge-gate.json` holding the object of specification §5.1, serialised with two-space indentation and a final newline, and prints the remaining setup steps (D-46).
  - [x] 1.5 Verify Acceptance Criterion: Run again, it changes nothing and says the file exists.
  - [x] 1.6 Verify Acceptance Criterion: The parser accepts the default file and rejects, naming the first error in key order: a missing or unknown key, a wrong type, a non-integer number, an unknown mode, `version` other than `1`, `fleet_silence_minutes` outside 5 to 1440, `merge_hold_issue` not null and not a positive integer, an invalid pattern (empty, leading or trailing `/`, backslash, `.` or `..` segment) (D-46).
  - [x] 1.7 Verify Acceptance Criterion: The pattern matcher treats `*` as one segment, `**` as zero or more whole segments, everything else as literal; `**/migrations/**` matches `migrations/x.sql`. Exclusion matching ignores case; inclusion matching respects it (D-45, D-46).
  - [x] 1.8 Verify Acceptance Criterion: The floor is outside every door at any depth and in any case, even when the file lists those paths in `include`: `docs/CLAUDE.md`, `workstream/agents.md`, `docs/.claude/x.md` and `.Github/x.yml` are all outside (D-45).
  - [x] 1.9 Verify Acceptance Criterion: `fleet_app` and `reviewer_app` are parsed as `null` or an App slug (D-51).
  - [x] 1.10 Verify Acceptance Criterion: `.dev-tasks/merge-gate.json` is in `consumer_owned_paths`; `dev-tasks update` leaves an edited file untouched.
  - [x] 1.11 Verify Acceptance Criterion: `dev-tasks merge-gate` with an unknown flag or verb exits 2 and changes nothing.
  - [x] 1.12 Run Tests (Unit Tests): parser accept and reject table; matcher table (`docs/**`, `**/CHANGELOG.md`, `*` not crossing `/`, case); floor wins over `include`.
  - [x] 1.13 Run Tests (Integration Tests): spawned binary: `init` in a temp directory, second run, unknown flag; `update` over an edited rules file.
  - [x] 1.14 Run Tests (Edge-Case Matrix): empty file; valid JSON that is an array; `include` empty; pattern with a leading `/`; `merge_hold_issue` as a string, 0 or negative; duplicate keys (last wins); `1.0` as `version`.
  - [x] 1.15 Record the acceptance-criteria-to-test mapping: each criterion to one named test in `test/unit/merge-gate/rules.test.ts`, `patterns.test.ts`, `init-cli.test.ts`.
    - AC-1 (init writes §5.1, 2-space, final newline, steps): `init-cli.test.ts` "MC-1: writes the §5.1 object ..." (MC-8 for the parser round trip)
    - AC-2 (second run changes nothing): `init-cli.test.ts` "MC-2: a second run changes nothing and says the file exists"
    - AC-3 (parser accepts default, rejects in key order): `rules.test.ts` "MU-7: with two errors, the first in key order is named ..." (with MU-1 to MU-12, MU-19 and RT-7)
    - AC-4 (matcher `*`, `**`, literal, case): `patterns.test.ts` "MU-18: `**/migrations/**` covers a root migrations/ directory (D-46)" (with MU-13 to MU-17, MU-20 and RT-2)
    - AC-5 (floor at any depth and case, over `include`): `rules.test.ts` "MU-21, MU-22: %j is outside every door, even when include lists it"
    - AC-6 (`fleet_app`, `reviewer_app` null or slug): `rules.test.ts` "trusted App slugs (D-51, S-001 AC-6)"
    - AC-7 (consumer-owned; update leaves it untouched): `init-cli.test.ts` "MC-7: ..." and "PT-7: ..." under "the rules file is consumer-owned (S-001 AC-7)"
    - AC-8 (unknown flag or verb exits 2): `init-cli.test.ts` "MC-5: %j exits 2 and leaves the directory unchanged"; `cli-flags.test.ts` sweep (LT-1)
  - [x] 1.16 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 1.17 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 2.0 Implement Story S-002: Door selection and conditions (#373)

  - [x] 2.1 Define the snapshot and decision types
  - [x] 2.2 Write the fixture cases and the table-driven test
  - [x] 2.3 Implement door selection, then conditions, then `decide` (D-15, D-28, D-40, D-47, D-48, D-49, D-50)
  - [x] 2.4 Verify Acceptance Criterion: A snapshot changing only `docs/guide.md` and `CHANGELOG.md` gets the documentation door; adding `docs/runbooks/x.md`, `docs/adr/x.md`, `CLAUDE.md` or the rules file gives no door and names the first such file (PRD AC-2).
  - [x] 2.5 Verify Acceptance Criterion: A rename from `docs/runbooks/a.md` to `docs/a.md` gives no door (PRD AC-3).
  - [x] 2.6 Verify Acceptance Criterion: Any other file set gets the standard door. A pull request whose `changed_files` is 0, or 3,000 or more, gets no door; a rename counts once and both its paths are checked (D-47).
  - [x] 2.7 Verify Acceptance Criterion: Each of these alone fails the named condition: draft, closed, base not the default branch, `mergeable` false or unknown (`state`); a failed, pending or running check (`checks`); the newest trusted reviewer comment at the head commit saying `blocking` (`review`); an active hold (`hold`); a stale, bare or malformed request (`request`) (PRD AC-5, D-48, D-49).
  - [x] 2.8 Verify Acceptance Criterion: `checks` reads every page: a failed check run on the second page fails the condition (D-50).
  - [x] 2.9 Verify Acceptance Criterion: No checks at all passes `checks` (PRD AC-6).
  - [x] 2.10 Verify Acceptance Criterion: The standard door passes `review` only when the newest trusted reviewer comment at the head commit says `clear`; none, one at an earlier commit, or one from an App other than `reviewer_app` fails (PRD AC-11, D-49, D-51).
  - [x] 2.11 Verify Acceptance Criterion: A hold is active when `merge_hold_issue` is null, the issue is unreadable, or it is open with the label `merge-hold`; a closed issue or an unlabelled open issue is no hold.
  - [x] 2.12 Verify Acceptance Criterion: A standard door with mode `on` is evaluated as `shadow`, flagged in the decision (PRD AC-12).
  - [x] 2.13 Verify Acceptance Criterion: A door with mode `off` produces `nothing` for every reason, a stale request included. A no-door pull request produces `no-door` only when at least one door is not `off` (PRD AC-1, D-48).
  - [x] 2.14 Verify Acceptance Criterion: In `shadow`, a failed condition is `would-not-merge: <condition>`; in `on`, `not-merged: <condition>` (D-48).
  - [x] 2.15 Verify Acceptance Criterion: The decision lists every condition's result and names the first failure in the fixed order.
  - [x] 2.16 Run Tests (Unit Tests): one table-driven test over the fixture cases.
  - [x] 2.17 Run Tests (Integration Tests): none (no I/O).
  - [x] 2.18 Run Tests (Edge-Case Matrix): zero changed files; check conclusion `neutral`, `skipped`, `cancelled`, `timed_out`; commit status `error`; `blocking` then `clear` at the same commit (passes: newest wins); `clear` then `blocking` (fails); reviewer comment from `github-actions[bot]`; exactly 3,000 changed files.
  - [x] 2.19 Record the acceptance-criteria-to-test mapping: each criterion to named fixture cases, listed in the test file header.
    - AC-1 (documentation door; runbook, ADR, CLAUDE.md, rules file give no door, first named): `decide.test.ts` cases FX-01 to FX-06, FX-15a-c, FX-16, FX-16b, FX-17, FX-18
    - AC-2 (rename out of `docs/runbooks/`): FX-07, FX-08
    - AC-3 (standard door; 0 or 3,000+ files no door; rename counts once, both paths checked): FX-09 to FX-14c, FX-18b, FX-18c; "door selection limits" (2,999 vs 3,000)
    - AC-4 (each condition fails alone): state FX-28 to FX-33; checks FX-34 to FX-39, FX-42a-d; review FX-43, FX-46; hold FX-53; request FX-59, FX-59b, FX-60, FX-60b-f
    - AC-5 (every page of checks): FX-42e, FX-39b
    - AC-6 (no checks passes): FX-40, FX-40b, FX-41
    - AC-7 (standard door needs the newest trusted `clear` at head): FX-23 to FX-25d, FX-45 to FX-50
    - AC-8 (hold): FX-51 to FX-56
    - AC-9 (standard `on` as `shadow`, flagged): FX-22, FX-22b
    - AC-10 (`off` silent; `no-door` only when a door is not off): FX-19 to FX-19c, FX-26, FX-27a-c
    - AC-11 (`would-not-merge` in shadow, `not-merged` in on): FX-20, FX-21, FX-22b, FX-58, FX-59b; outcome invariant over every case
    - AC-12 (every result listed, first failure named): FX-57, FX-58, FX-58b; order invariant over every case (MU-44)
  - [x] 2.20 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 2.21 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 3.0 Implement Story S-003: Request, gate comment and path rules (#374)

  - [x] 3.1 Tests and implementation for request and owner-note parsing (D-44, D-41, D-51)
  - [x] 3.2 Tests and implementation for the comment render and parse (D-37, D-53)
  - [x] 3.3 Tests and implementation for the path rules; wire them into `decide` (D-22, D-58, D-60, D-62, D-63)
  - [x] 3.4 Verify Acceptance Criterion: The request is the newest comment whose first line starts with `/merge` and is not an owner note, from an account whose permission is `write`, `maintain` or `admin`; one from any other account is ignored (PRD AC-7, D-51).
  - [x] 3.5 Verify Acceptance Criterion: A well-formed request is `/merge <7 to 64 hex>` and nothing else, matched without regard to case. A stale, bare, non-hexadecimal or extra-argument request fails condition `request`, with the form to use, under the door's mode (D-48, D-58).
  - [x] 3.6 Verify Acceptance Criterion: A gate comment renders the marker of specification §5.3 on its first line and the body of §8.6; parsing a rendered comment returns the same fields.
  - [x] 3.7 Verify Acceptance Criterion: A comment marked `path=fleet` is trusted only from `<fleet_app>[bot]`; one marked `path=fallback` only from an account with write permission. `github-actions[bot]` is never trusted (D-51).
  - [x] 3.8 Verify Acceptance Criterion: Any trusted comment starting `<!-- merge-gate:v<N>` answers its request; a version other than `v1` is "answered, outcome unknown" and the fallback does nothing (D-53).
  - [x] 3.9 Verify Acceptance Criterion: Fleet path: a request already answered by a trusted gate comment yields "nothing to do".
  - [x] 3.10 Verify Acceptance Criterion: Fallback path: an unanswered request younger than `fleet_silence_minutes` yields `wait` with the minutes remaining, rounded up; at or past the threshold yields "evaluate" (PRD AC-14, D-58).
  - [x] 3.11 Verify Acceptance Criterion: Fallback path: a request answered with any outcome other than `error` from the fleet yields "nothing to do"; `error` from the fleet yields "evaluate" (PRD AC-15).
  - [x] 3.12 Verify Acceptance Criterion: Fallback path: the standard door and no-door yield `nothing` and no comment (PRD AC-15, D-55).
  - [x] 3.13 Verify Acceptance Criterion: An invalid rules file is answered once on the fleet path as `not-merged` with condition `rules` and door `none`; on the fallback path it is printed and nothing is posted. On the fleet path `fleet_app: null` is the same refusal (D-48, D-51).
  - [x] 3.14 Verify Acceptance Criterion: The comment states the path and, for the fallback, the reason it acted; it carries the protection notice when the protection read returned 403 or 404 (D-58).
  - [x] 3.15 Verify Acceptance Criterion: `/merge miss <reason>` and `/merge unrelated <reason>` are parsed as owner notes, not requests; one without a reason is ignored.
  - [x] 3.16 Verify Acceptance Criterion: Hardening carried from the S-001 and S-002 audits, in the existing S-001/S-002 modules: - a comment by `<reviewer_app>[bot]` whose first line is the reviewer marker for the head commit counts as a verdict even when its header is not recognised, and fails `review` on every door (D-60); - door selection counts distinct `filename` values; a count that differs from `changed_files` gives no door, and the detail names the mismatch instead of "no changed files" (D-62); - a pattern with an empty segment (`docs//x`) is invalid (D-63).
  - [x] 3.17 Run Tests (Unit Tests): request selection table; render and parse round trip; fallback timing at 29, 30 and 31 minutes.
  - [x] 3.18 Run Tests (Edge-Case Matrix): two requests, the newer stale; request edited after posting (read as it stands, timed from creation); `/merge` with a non-hex argument; marker inside a quoted block; uppercase sha (matches); a forged gate comment from a read-only collaborator; a `merge-gate:v2` answer.
  - [x] 3.19 Record the acceptance-criteria-to-test mapping: each criterion to named cases in `request.test.ts`, `comment.test.ts`, `path-rules.test.ts`.
    - AC-1 (newest request by form and writer): `request.test.ts` "selectRequest", "hasWrite"; FX-61, FX-62, FX-62b-c, FX-63, FX-63b, FX-80, FX-80b-c
    - AC-2 (well formed `/merge <7 to 64 hex>`, any case; malformed fails `request` under the door's mode): `request.test.ts` "requestedSha"; FX-59, FX-60, FX-60b-g, FX-80, FX-82, FX-86, FX-87; RT-6
    - AC-3 (marker on line 1, body of §8.6, parse returns the fields): `comment.test.ts` "render golden", "round trip" (36), "injection"; RT-5
    - AC-4 (trust by path; `github-actions[bot]` never): `comment.test.ts` "trust"; FX-62c, FX-74, FX-74b-c
    - AC-5 (any `merge-gate:v<N>` answers; not v1 is outcome unknown): `comment.test.ts` "versions"; `path-rules.test.ts` "fallback answers"; FX-64b, FX-84
    - AC-6 (fleet: answered is nothing): `path-rules.test.ts` "fleet path"; FX-64, FX-64b-c, FX-80c
    - AC-7 (fallback timing 29/30/31, rounded up): `path-rules.test.ts` "fallback timing"; FX-65, FX-65b-c, FX-66, FX-75, FX-76, FX-82; RT-8
    - AC-8 (fallback after a fleet answer; error evaluates): `path-rules.test.ts` "fallback answers"; FX-67, FX-68, FX-69a-c, FX-70, FX-73, FX-83, FX-85
    - AC-9 (fallback: standard door and no door give nothing): FX-71, FX-72; `decide.test.ts` "BR-5 sweep"
    - AC-10 (rules refusal once on the fleet path, printed on the fallback; `fleet_app: null`): `path-rules.test.ts` "rules step"; `comment.test.ts` "rules refusal"; FX-78, FX-78b-g, FX-79, FX-79b
    - AC-11 (path, fallback reason, protection notice): `comment.test.ts` "fallback reason", "protection notice", FX-77 in "gateCommentFor"
    - AC-12 (owner notes not requests; without a reason ignored): `request.test.ts` "owner notes", "classifyMergeComment"; FX-81, FX-81b-c
    - AC-13 (hardening): D-60 FX-48, FX-48c-g and property negatives; D-62 FX-14b, FX-14d-f; D-63 MU-19 rows in `patterns.test.ts` and `rules.test.ts`
  - [x] 3.20 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 3.21 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 4.0 Implement Story S-004: `merge-gate evaluate` (#375)

  - [x] 4.1 Record the API answer fixtures and write the fake `gh` scenarios
  - [x] 4.2 Implement `github.ts` read calls and snapshot assembly
  - [x] 4.3 Implement `evaluate`: path, decide, comment, merge, branch delete, JSON line, errors (D-36, D-14, D-54, D-58, D-61, D-65, D-66, D-67, D-68)
  - [x] 4.4 Verify Acceptance Criterion: With an App installation token the path is `fleet`; with a user token it is `fallback`; with neither the command exits 11 and posts nothing. No flag or environment variable changes the path.
  - [x] 4.5 Verify Acceptance Criterion: The rules file is read from the default branch; the pull request's copy is never requested (PRD AC-8).
  - [x] 4.6 Verify Acceptance Criterion: No rules file: the JSON line with outcome `nothing`, no comment, exit 0 (PRD AC-1).
  - [x] 4.7 Verify Acceptance Criterion: Documentation door `on`, all conditions hold: the merge call uses `merge_method=merge` and the head `sha`, the branch is deleted, and one `merged` comment is posted (PRD AC-4).
  - [x] 4.8 Verify Acceptance Criterion: Door `shadow`: one `would-merge` or `would-not-merge` comment, no merge call (PRD AC-9, without the score).
  - [x] 4.9 Verify Acceptance Criterion: A pull request that changes the rules file to `on` gets `no-door` and no merge call (PRD AC-8).
  - [x] 4.10 Verify Acceptance Criterion: A rejected merge call yields `not-merged: state` with GitHub's message; a failed branch delete is reported in the comment and the outcome stays `merged`.
  - [x] 4.11 Verify Acceptance Criterion: `mergeable: null` is re-read up to three times, then fails `state`; the delay is a parameter, tested in process (D-54).
  - [x] 4.12 Verify Acceptance Criterion: A GitHub error after the request was identified posts an `error` comment and exits 1; an error on any page of checks or statuses is never treated as "no checks" (D-50). Statuses come from the combined `commits/{sha}/status` endpoint, every page (D-61).
  - [x] 4.13 Verify Acceptance Criterion: Write access is read from the collaborator permission endpoint for the request author (D-51).
  - [x] 4.14 Verify Acceptance Criterion: Immediately before the merge call the comments are re-read; another trusted answer to the same request ends with `nothing`. A merge call answered "already merged" ends with `nothing` and no comment (D-58).
  - [x] 4.15 Verify Acceptance Criterion: With no `--repo`, the repository comes from `gh repo view --json nameWithOwner` in the working directory (D-54).
  - [x] 4.16 Verify Acceptance Criterion: No environment variable changes the path, the clock or the retry delay (D-54).
  - [x] 4.17 Verify Acceptance Criterion: Every run that exits 0 or 1 prints exactly one JSON line on stdout with the keys `marker`, `cli`, `outcome`, `door`, `sha`, `path`, `condition`, `detail`, and nothing else on stdout (D-54).
  - [x] 4.18 Verify Acceptance Criterion: A head branch in a fork is not deleted.
  - [x] 4.19 Verify Acceptance Criterion: Hardening carried from the S-003 audit, in the existing S-003 modules: - to find its earlier rules refusal the fleet accepts a `path=fleet` refusal with condition `rules` for the same request from any `[bot]` account (D-65); - on the fallback path `fleet_app: null` is a `rules` refusal: printed, nothing posted (D-66); - v1 marker fields are read in any order and the sha in any case; the gate writes the canonical form (D-67); - `/merge`, `miss` and `unrelated` are matched without regard to case (D-68); - a `merge` decision reported as `not-merged` must name the failed condition and GitHub's message; extras cannot override the outcome's condition otherwise; - details in the comment cannot create a mention or cross-reference (`@name`, `owner/repo#N`, `#N`) and carry no bidirectional or other control characters.
  - [x] 4.20 Verify Acceptance Criterion: The user manual's `evaluate` section states that a request, an owner note and a fallback run use a user token; an App token is the fleet's alone.
  - [x] 4.21 Run Tests (Unit Tests): snapshot assembly from recorded API answers, including paging of files and comments.
  - [x] 4.22 Run Tests (Integration Tests): spawned binary against the fake `gh` for every criterion; assert the call log (no merge call in shadow, `sha` present in the merge call, body passed by file).
  - [ ] 4.23 Run Tests (Manual/UI Testing): credential-gated, recorded in the runbook (S-009): path detection with a real App token and a real user token on the first consumer. Written into `runbook-operate-merge-gate.md` § Steps, "Before any door is on", check 1, with a row to record it; not yet run.
  - [x] 4.24 Run Tests (Edge-Case Matrix): `gh` missing; 404 on the rules file versus 500; `changed_files` of 3,000; head moved between read and merge (409); hold issue 404; protection endpoint 403 and 404 (notice line); a failed check run on page 2; an answer that appears between read and merge.
  - [x] 4.25 Record the acceptance-criteria-to-test mapping: each criterion to a named scenario of the fake `gh`.
    - AC-1 (path from the credential; exit 11): `evaluate-cli.test.ts` "MC-14, MC-23, E2E-1" (fleet path), "MC-9 fallback", "MC-9 neither", "MC-29", "MC-10"; `github.test.ts` "path from the credential" (MU-70); `evaluate.test.ts` "path from the credential"
    - AC-2 (rules from the default branch only): `evaluate-cli.test.ts` "MC-11"; `evaluate.test.ts` "the rules are read from the default branch only"; `github.test.ts` "rules file" (MU-67)
    - AC-3 (no rules file: `nothing`, no comment, exit 0): `evaluate-cli.test.ts` "MC-12" (both tokens); `evaluate.test.ts` "no rules file"
    - AC-4 (merge with `merge_method=merge` and the head sha, branch deleted, one `merged` comment): `evaluate-cli.test.ts` "MC-14, MC-23, E2E-1"; `evaluate.test.ts` "documentation on, all hold"
    - AC-5 (shadow: one verdict, no merge call): `evaluate-cli.test.ts` "MC-16" (both verdicts); `evaluate.test.ts` "shadow"
    - AC-6 (rules-file PR gets `no-door`): `evaluate-cli.test.ts` "MC-17, E2E-4"; `evaluate.test.ts` "a pull request that changes the rules file"
    - AC-7 (rejected merge is `not-merged: state` with GitHub's message; failed delete reported, still `merged`): `evaluate-cli.test.ts` "MC-18" (405, 409), "MC-19"; `evaluate.test.ts` "a rejected merge" (405, 409, 403), "a failed branch delete"
    - AC-8 (`mergeable: null` re-read three times, delay a parameter): `evaluate.test.ts` "mergeable re-read" (MC-20, in process); `github.test.ts` "pull request and mergeable re-read"
    - AC-9 (error comment and exit 1 after identification; every page; combined status): `evaluate-cli.test.ts` "MC-21, E2E-11", "MC-22" (files, comments), "MC-22 statuses"; `evaluate.test.ts` "errors"; `github.test.ts` "paging" (MU-64 to MU-66)
    - AC-10 (write access from the permission endpoint): `evaluate-cli.test.ts` "MC-34"; `evaluate.test.ts` "write access is read from the permission endpoint"; `github.test.ts` "permissions"
    - AC-11 (comments re-read before the merge; "already merged" is `nothing`): `evaluate-cli.test.ts` "race", "already merged"; `evaluate.test.ts` "the comments are re-read immediately before the merge call", "another trusted answer", "the fallback acting after a fleet error merges"
    - AC-12 (`--repo` default from `gh repo view`): `evaluate-cli.test.ts` "MC-43"; `evaluate.test.ts` "repository"; `github.test.ts` "repository"
    - AC-13 (no environment variable changes path, clock or delay): `evaluate-cli.test.ts` "MC-10, AC-13"
    - AC-14 (one JSON line with the eight keys, nothing else on stdout): `evaluate-cli.test.ts` `oneLine` in every scenario that exits 0 or 1, "MC-23"
    - AC-15 (fork head branch kept): `evaluate-cli.test.ts` "MC-24"; `evaluate.test.ts` "a head branch in a fork is not deleted"
    - AC-16 (hardening): D-65 FX-78h to FX-78k; D-66 FX-78d, `path-rules.test.ts` "fleet_app null is a refusal on both paths", `evaluate-cli.test.ts` "D-66"; D-67 `comment.test.ts` "is read as a known v1 marker (D-67)"; D-68 `request.test.ts` "classifyMergeComment" rows and "reads the keyword without regard to case", RT-6 reference; `gateCommentFor` `comment.test.ts` "a merge reported as not-merged", "extras cannot override"; escaping `comment.test.ts` "no mention, no cross-reference, no control character"
    - AC-17 (user manual token rule): `evaluate.test.ts` "the user manual's evaluate section"
    - Call-log negatives after every spawned scenario (MC-15, MC-25, MC-30): `evaluate-cli.test.ts` `afterEach`
  - [x] 4.26 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 4.27 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 5.0 Implement Story S-005: Shadow score (#376)

  - [x] 5.1 Tests and implementation for classification and score (D-20, D-42, D-52, D-70)
  - [x] 5.2 The comment scan and per-pull-request lookups
  - [x] 5.3 The score line in the comment
  - [x] 5.4 Verify Acceptance Criterion: A `would-merge` verdict is clean when its pull request merged at the same commit; a miss when the pull request was closed unmerged, merged at another commit, carries `/merge miss`, or its merge commit has a failed check run (a deploy workflow included) with no `/merge unrelated`. A miss is dated when it became known (D-52).
  - [x] 5.5 Verify Acceptance Criterion: The score counts clean verdicts whose merge came after the newest miss became known, with the date of the first such merge; several verdicts for one pull request and commit count once (D-52).
  - [x] 5.6 Verify Acceptance Criterion: After 29 clean verdicts a miss sets the score to zero, including a `/merge miss` posted late on an old verdict (PRD AC-10, D-52).
  - [x] 5.7 Verify Acceptance Criterion: 30 clean verdicts whose first is 10 days old: bar not met; exactly 14 times 24 hours: met; 15 days: met. Times are UTC (PRD AC-10, D-52).
  - [x] 5.8 Verify Acceptance Criterion: Each shadow comment carries the score line of specification §8.6 for its own door only; a score of 0 reads "0 clean" with no date (PRD AC-9, D-52).
  - [x] 5.9 Verify Acceptance Criterion: Meeting the bar changes no mode and merges nothing.
  - [x] 5.10 Verify Acceptance Criterion: Only comments created in the last 90 days count; an old verdict edited recently is excluded (D-52).
  - [x] 5.11 Verify Acceptance Criterion: Fixes carried from the S-004 review, in `core/merge-gate/evaluate.ts` and `comment.ts`: - a merge call with no answer, followed by a re-read showing the pull request merged at the sha sent, is `merged`, with the comment posted and the branch deleted; GitHub's "already merged" (405) stays `nothing` (D-70); - once a merge has succeeded, a failure to delete the branch, read protection or post the comment is reported on stderr and never turns the outcome into `error` (D-70); - any unexpected exception during `evaluate` still prints the one JSON line, outcome `error`, and exits 1 (D-54); - the branch delete never targets the repository's default branch; - the gate's own text, such as the hold issue's `#N` link, is not escaped; only untrusted text is; - the user manual's exit-code table covers `merge-gate evaluate`, and the manual says never to run it with `GITHUB_TOKEN` (D-71).
  - [x] 5.12 Run Tests (Unit Tests): classification table; ordering; reset; the two-week rule at 13, 14 and 15 days.
  - [x] 5.13 Run Tests (Integration Tests): fake `gh`: a shadow evaluation with earlier verdicts across three pull requests.
  - [x] 5.14 Run Tests (Edge-Case Matrix): no earlier verdicts; a miss note and an unrelated note on the same pull request (miss wins); verdicts for both doors interleaved; a forged verdict from `github-actions[bot]` or a read-only collaborator.
  - [x] 5.15 Record the acceptance-criteria-to-test mapping: each criterion to named cases in `score.test.ts`.
    - AC-1 (classification, miss dated when known): `score.test.ts` "MU-48" (seven rows), "a deploy run is a check run", "only a concluded failure is a miss", "with several reasons", "MU-49", "MU-59", "a note on another pull request"
    - AC-2 (score from the newest miss, first merge date, dedupe): `score.test.ts` "counts merges after the newest miss became known", "with no miss", "MU-50" (two cases), "MU-53"
    - AC-3 (reset, late miss): `score.test.ts` "MU-51", "MU-58", "clean merges after the reset count again"
    - AC-4 (bar at 10, 13, 14 x 24 h, 15 days; UTC): `score.test.ts` "MU-52" (seven rows), "the date is the UTC calendar day"
    - AC-5 (score line for its own door; "0 clean"): `score.test.ts` "MU-54", "MU-56"; `comment.test.ts` "score line (MU-38)"; `evaluate.test.ts` "a would-merge carries the door's score", "MC-45", "no earlier verdicts"; `evaluate-cli.test.ts` "MC-44, E2E-2", "MC-45"
    - AC-6 (the bar changes nothing): `evaluate.test.ts` "MU-60"
    - AC-7 (90 days by creation time): `score.test.ts` "AC-7", "a verdict created exactly 90 days ago", "is 90 days of 24 hours"; `evaluate.test.ts` scan `since` in "a would-merge carries the door's score"; `evaluate-cli.test.ts` "MC-44, E2E-2"
    - AC-8 (S-004 review fixes): `evaluate.test.ts` "fixes from the S-004 review" (D-70 no answer x3, not merged, other commit, 405, delete/protection/post throwing; default branch; D-54 path detection, before identification, log sink), "the gate's own text is not escaped", "the user manual (D-71)"; `github.test.ts` "branch delete"; `comment.test.ts` "the gate's own text"; `evaluate-cli.test.ts` "D-54 spawned", "D-70 spawned"
    - Edge cases (5.14): no verdicts "MU-56"; miss and unrelated "MU-49"; doors interleaved "MU-54"; forged verdicts "MU-55" and `evaluate.test.ts` "a forged verdict from github-actions[bot] or a read-only collaborator"
    - RT-4: `score.test.ts` "RT-4" against `helpers/oracle-score.ts`
  - [x] 5.16 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 5.17 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 6.0 Implement Story S-006: `merge-gate after-run` and the merge hold (#377)

  - [x] 6.1 Tests; implement detection and the three writes (D-19, D-40, D-58, D-73, D-74, D-75)
  - [x] 6.2 Register the verb and flag
  - [x] 6.3 Verify Acceptance Criterion: `after-run <sha> --run-url <url>` for a commit whose pull request carries a trusted `merged` gate comment adds the label `merge-hold` to the hold issue, reopens the issue if closed, and comments on the merged pull request with the run URL (PRD AC-13).
  - [x] 6.4 Verify Acceptance Criterion: For any other commit it prints "not a gate merge", changes nothing, and exits 0.
  - [x] 6.5 Verify Acceptance Criterion: Its comment starts with `<!-- merge-gate-hold:v1 sha=<sha> -->`; run twice for the same commit, it adds no second comment (D-58).
  - [x] 6.6 Verify Acceptance Criterion: With the label set, the next `evaluate` answers `not-merged: hold` (PRD AC-13).
  - [x] 6.7 Verify Acceptance Criterion: No code path removes the label, closes the issue, or opens a revert.
  - [x] 6.8 Verify Acceptance Criterion: With `merge_hold_issue` null, or a hold issue that is not found, it reports the reason and exits 1 (D-58).
  - [x] 6.9 Verify Acceptance Criterion: Fixes carried from the S-005 review, in `core/merge-gate/score.ts`, `github.ts` and `evaluate.ts`: - a merge-commit check run is a miss when it concluded other than `success`, `neutral` or `skipped`; every run is read (`filter=all`), so a failure re-run green still counts; `/merge unrelated` excuses it (D-73); - a gate comment that cannot be posted after a merge is retried up to three times, then the run exits 1 with the JSON line saying `merged` (D-74); - a GitHub error while reading the score keeps the verdict and prints `Score: unavailable (<reason>)`, never counted toward the bar (D-75); - after a merge call with no answer, the re-read is retried up to three times before `error`.
  - [x] 6.10 Run Tests (Unit Tests): gate-merge detection from comments.
  - [x] 6.11 Run Tests (Integration Tests): fake `gh` for each criterion; a search of the call log for any label removal or revert.
  - [x] 6.12 Run Tests (Edge-Case Matrix): commit with no pull request; commit with two pull requests; `--run-url` missing (exit 2); hold issue 404 (exit 1).
  - [x] 6.13 Record the acceptance-criteria-to-test mapping: each criterion to a named scenario.
    - AC-1 (label, reopen, comment on the merged PR): `after-run.test.ts` "AC-1" (three cases); `after-run-cli.test.ts` "MC-46"
    - AC-2 (not a gate merge, nothing changed, exit 0): `after-run.test.ts` "MU-61" (table), "AC-2 (MU-63)", "AC-2" (three cases); `after-run-cli.test.ts` "MC-47" (two cases), "MC-54"
    - AC-3 (marker, no second comment): `after-run.test.ts` "hold marker (D-58)", "AC-3 (MC-48)", "AC-3"; `after-run-cli.test.ts` "MC-48"
    - AC-4 (next `evaluate` answers `not-merged: hold`): `after-run.test.ts` "AC-4 (MC-49)"; `after-run-cli.test.ts` "MC-49, E2E-5"
    - AC-5 (no label removal, no close, no revert): `after-run.test.ts` "AC-5"; `after-run-cli.test.ts` `afterEach` "MC-50" over every scenario
    - AC-6 (null or missing hold issue exits 1): `after-run.test.ts` "AC-6 (MC-51)", "AC-6 (MC-53)"; `after-run-cli.test.ts` "MC-51", "MC-53"
    - AC-7 (S-005 review fixes): D-73 `score.test.ts` "D-73" (three cases), `github.test.ts` "filter=all", "every page of a merge commit's runs", `evaluate-score-qa.test.ts` "D-73"; D-74 `evaluate.test.ts` "D-74" (four cases), `evaluate-qa.test.ts` "the comment post failing keeps merged", `evaluate-cli.test.ts` "D-74 spawned"; D-75 `comment.test.ts` "D-75" (two cases), `evaluate.test.ts` "D-75" (two cases), `evaluate-score-qa.test.ts` "D-75" (three cases); re-read retry `evaluate.test.ts` "after a merge call with no answer" (two cases), `evaluate-score-qa.test.ts` "D-70 edge"
    - Edge cases (6.12): no pull request "AC-2 (MU-63)", "MC-47"; two pull requests "MU-62"; `--run-url` missing "MC-52"; hold issue 404 "MC-53"
  - [x] 6.14 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 6.15 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 7.0 Implement Story S-007: The reworded merge rule and the guard test (#378)

  - [x] 7.1 Write the parity test and the guard test (both fail or pass as expected)
  - [x] 7.2 Edit the eight files, the Kiro notice, the github-ops chore line and the two descriptive paragraphs (D-21, D-35, D-56, D-76, D-77, D-78, D-79)
  - [x] 7.3 Add the raw API merge block to `git-guard.sh` until the guard test passes (D-57)
  - [x] 7.4 Update `test/unit/parallel-lanes-field-lessons.test.ts` only if it pins wording this story changes
  - [x] 7.5 Verify Acceptance Criterion: The D-21 paragraph appears verbatim in `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `docs/tech.md`, `docs/system-overview.md`, `docs/workflow-chains.md` and `docs/product.md`, replacing the old rule there; `.kiro/steering/git-guard-notice.md` keeps its push rule and gains the paragraph (PRD AC-18, D-56).
  - [x] 7.6 Verify Acceptance Criterion: A parity test asserts the paragraph in each of those files and fails when one differs.
  - [x] 7.7 Verify Acceptance Criterion: The github-ops chore line, on three platforms, reads that only the user may merge, or the merge gate through a door the user has set to `on`; the other planner and github-ops statements that "only the user may merge" a specific pull request are unchanged (D-56).
  - [x] 7.8 Verify Acceptance Criterion: `AGENTS.md` § Hooks and `README.md` each gain a paragraph describing the gate and the new raw API block.
  - [x] 7.9 Verify Acceptance Criterion: A test runs the Claude Code `git-guard` against `dev-tasks merge-gate evaluate 12`, `init` and `after-run …` and gets no block; the same test confirms `gh pr merge`, `--admin`, `--auto` and the MCP merge tools into the default branch are still blocked (PRD AC-16).
  - [x] 7.10 Verify Acceptance Criterion: `git-guard.sh` blocks a session's `gh api` merge of a pull request into the default branch: `-X PUT` (or `--method PUT`) on `repos/<o>/<r>/pulls/<n>/merge`, and `gh api graphql` with the `mergePullRequest` or `enablePullRequestAutoMerge` mutation. The base is resolved like `gh pr merge` and the block fails closed when it cannot be. A raw merge into a non-default base is allowed (PRD AC-16, D-57).
  - [x] 7.11 Verify Acceptance Criterion: Fixes carried from the S-006 review, in `core/merge-gate/evaluate.ts`, `after-run.ts` and `bin/parse-args.ts`: - after a merge, the answer post is retried only after a network error or a 5xx, and each retry first re-reads the comments and stops if a trusted `merged` answer to the same request is already there (D-76); - only a GitHub read error makes the score `unavailable`; any other exception is the normal `error` answer (D-77); - `after-run` strips a trailing `#fragment` from the run URL before checking it (D-78); - `after-run` on an App token with `fleet_app: null` prints the reason and exits 1 (D-79).
  - [x] 7.12 Run Tests (Unit Tests): the parity test; the guard test using `test/fixtures/git-guard/bin/gh`.
  - [x] 7.13 Run Tests (Integration Tests): `test/integration/install-parity.test.ts` still passes.
  - [x] 7.14 Run Tests (Manual/UI Testing): read the eight files once for sentences left contradicting the paragraph.
  - [x] 7.15 Run Tests (Edge-Case Matrix): a `git-guard` input that chains the gate command with `gh pr merge` is still blocked; `gh api -XPUT`, `--method=PUT`, a URL with a leading `/`, and the merge endpoint inside quoted heredoc text that never runs (allowed).
  - [x] 7.16 Record the acceptance-criteria-to-test mapping: each criterion to a named test in `test/unit/merge-gate-rule-parity.test.ts` and `test/unit/git-guard-merge-gate.test.ts`.
    - AC-1 (D-21 paragraph in the eight files plus the Kiro notice, replacing the old rule): `merge-gate-rule-parity.test.ts` "%s carries the D-21 paragraph verbatim" (nine files), "%s no longer states the old merge rule" (nine files), "the Kiro steering notice keeps its push rule"
    - AC-2 (the parity test fails when one copy differs): `merge-gate-rule-parity.test.ts` "the matcher rejects a changed word, a dropped sentence, or may→must", "CLAUDE.md and AGENTS.md match their templates on the rule line"
    - AC-3 (github-ops chore line on three platforms; the other user-only merge lines unchanged): `merge-gate-rule-parity.test.ts` "%s chore line names the merge gate door set to on" (three), "%s keeps its integration-PR and refusal lines" (three), "%s keeps the planner's user-only merge line" (three); `conventions-followups-parity.test.ts` "github-ops branch-type merge rules cover chore"
    - AC-4 (`AGENTS.md` § Hooks and `README.md` paragraphs): `merge-gate-rule-parity.test.ts` "%s describes the gate and the raw API block" (AGENTS.md, its template, README.md), "the AGENTS.md paragraph sits under § Hooks"
    - AC-5 (gate command allowed; `gh pr merge`, `--admin`, `--auto` and the MCP merge tools still blocked): `git-guard-merge-gate.test.ts` "allows `%s`" (six forms), "blocks `gh pr merge 12 --merge` with base main", "blocks `gh pr merge 12 --admin`", "blocks `gh pr merge 12 --auto --merge` with base main", "blocks MCP `%s` into main" (two)
    - AC-6 (raw API merge block, base resolved, fail-closed, non-default base allowed): `git-guard-merge-gate.test.ts` "blocks %j when the base is main" (twelve forms), "resolves the base of the named pull request, not the current branch's", "allows a raw merge into a non-default base", "fails closed when the base cannot be resolved", "blocks the GraphQL merge mutation %j" (four), "allows the read or non-merge call %j" (six)
    - AC-7 (S-006 review fixes): D-76 `merge-gate/s006-review-fixes.test.ts` "D-76: which post failures are retried after a merge" (ten cases), "D-76: each retry first re-reads the comments" (eight cases); D-77 "D-77: only a GitHub read error makes the score unavailable" (three); D-78 "D-78: after-run strips a trailing #fragment from the run URL" (thirteen), `after-run-qa.test.ts` "an issue reference in an unsafe fragment"; D-79 "D-79: after-run on an App token with fleet_app null refuses" (three), `after-run-qa.test.ts` "with fleet_app null, a hold marker from the fleet's bot login does not count" (now on a user token)
    - Edge cases (7.15): chains `git-guard-merge-gate.test.ts` "blocks the chain %j" (six: `&&`, `;`, OR-chain, newline, `$(...)`, `&& gh api -X PUT`); `-XPUT`, `--method=PUT` and a leading `/` in "blocks %j when the base is main"; merge-endpoint text that never runs in "allows merge-endpoint text that never runs: %j" (quoted heredoc fed to `gh issue comment`, quoted heredoc to `cat`, `echo`)
    - 7.4: `test/unit/parallel-lanes-field-lessons.test.ts` pins only lanes wording (S-008), none of which this story changed; it was not edited and passes
    - 7.14 (manual read of the eight files): no sentence left contradicting the paragraph; `docs/product.md` "Humans remain accountable for ... merges to the default branch" is consistent (the user sets a door to `on`)
  - [x] 7.17 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 7.18 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [x] 8.0 Implement Story S-008: `parallel-lanes` asks the gate and reports it (#379)

  - [x] 8.1 Write the assertions
  - [x] 8.2 Edit the five files (D-18, D-23, D-56)
  - [x] 8.3 Verify Acceptance Criterion: `SKILL.md` § 5: the merge row reads that the owner merges, or the merge gate through a door set to `on`.
  - [x] 8.4 Verify Acceptance Criterion: `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when `.dev-tasks/merge-gate.json` exists, with a user token, never an App token (D-68, §7); the evidence line gains `gate: <outcome>`.
  - [x] 8.5 Verify Acceptance Criterion: `references/coordinator.md`: a "Merged without you" section follows "Waiting on you" in the brief, one line per gate merge since the last brief, omitted when empty (PRD AC-19); a refused or no-door pull request stays under "Waiting on you" with the gate's reason.
  - [x] 8.6 Verify Acceptance Criterion: `references/coordinator.md`: danny runs `dev-tasks merge-gate evaluate <pr>` once when a request has had no answer for 30 minutes, and never after a refusal; danny reports every hold and every fallback merge, and clears a hold only after diagnosing the red run or on the owner's word.
  - [x] 8.7 Verify Acceptance Criterion: `references/coordinator.md` and `references/worker.md`: only the owner posts `/merge miss` and `/merge unrelated`; a worker never posts `/merge` on its own pull request and never runs the gate.
  - [x] 8.8 Verify Acceptance Criterion: `references/shared-state.md` lists a `GATE` log kind.
  - [x] 8.9 Verify Acceptance Criterion: A test asserts each of these statements, and `test/unit/parallel-lanes-field-lessons.test.ts` is updated where it pins the old owner-only wording (D-56).
  - [x] 8.10 Run Tests (Unit Tests): the statement assertions.
  - [x] 8.11 Run Tests (Manual/UI Testing): read the five files end to end for a sentence that still says only the owner merges without the exception.
  - [x] 8.12 Run Tests (Edge-Case Matrix): repository without a rules file: the lifecycle reads as today.
  - [x] 8.13 Record the acceptance-criteria-to-test mapping: one assertion per criterion.
    - AC-1 (SKILL § 5 merge row): `test/unit/parallel-lanes-merge-gate.test.ts` "PT-8: SKILL.md § 5 gives merge to main to the owner, or the gate through a door set to on"
    - AC-2 (L5 `/merge <head sha>`, user token, `gate: <outcome>`): "PT-9: lifecycle L5 has danny post /merge <head sha> after marking ready, with a user token"
    - AC-3 ("Merged without you"; refused or no-door stays waiting): "PT-10: the brief has 'Merged without you' after 'Waiting on you'…" and "PT-11: a refused or no-door pull request stays under 'Waiting on you' with the gate's reason"
    - AC-4 (fallback once after 30 minutes, never after a refusal; holds and fallback merges reported; hold cleared only after diagnosis or on the owner's word): "PT-12: danny runs the fallback once after 30 minutes…"
    - AC-5 (owner notes; worker limits): "PT-13: only the owner posts owner notes; a worker never posts /merge on its own PR or runs the gate"
    - AC-6 (`GATE` log kind): "PT-14: shared-state lists a GATE log kind"
    - AC-7 (a test per statement; field-lessons pin updated, D-56): the six above, plus `test/unit/parallel-lanes-field-lessons.test.ts` "merging to main stays with the owner, or the merge gate through a door set to on (D-56)" (replaces the `Nobody else merges.` pin and the owner-row regex, LT-4)
    - Negative (PT-15): "PT-15: no lanes file tells a session to merge or to edit the rules file"; old wording: "the old owner-only wording is gone from every lanes file (D-56, 8.11)"
    - Edge case (8.12, PT-16): "PT-16: without a rules file the lifecycle reads as today"
    - 8.11 (manual read of the five files): no sentence left that says only the owner merges without the exception; one stale spot fixed, the `DONE` row in `references/shared-state.md` ("asks the merge gate when the repository has one")
    - Mirrors: none tracked; `.claude/skills` ships recursively from source (`core/distribution/profiles.ts`), and no bundle fixture or manifest lists the lanes files
    - 8.14: `pnpm run validate` (typecheck, lint, format:check, test) passes except the 4 known root-only tests; `pnpm run audit` passes; `CHANGELOG.md` entry under `[Unreleased]` › Added
  - [x] 8.14 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [x] 8.15 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 9.0 Implement Story S-009: Runbook and release notes (#380)

  - [x] 9.1 Write the runbook from the template; link it (D-43, D-51)
  - [x] 9.2 Walk it once; fix what the walk shows
  - [x] 9.3 Changelog
  - [x] 9.4 Verify Acceptance Criterion: `docs/runbooks/runbook-operate-merge-gate.md` passes `core/checks/docs-structure.ts` and is linked from `docs/runbooks/README.md`.
  - [x] 9.5 Verify Acceptance Criterion: It covers: `init`; adding the consumer's own deploy-script and other one-way patterns to `always_outside`, since none ships by default (D-64); setting `fleet_app` and `reviewer_app` and checking that `fleet_app` matches the author of the fleet's first gate comment (D-51); creating and pinning the hold issue and the `merge-hold` label; the fleet rules (pointing to the fleet's documentation); setting a door to `shadow`; reading verdicts and the score; `/merge miss` and `/merge unrelated`; switching a door on and off by pull request; clearing a hold; the local fallback.
  - [x] 9.6 Verify Acceptance Criterion: It states the limits: requests and fallback runs need a user token (§7); never run `evaluate` with a workflow's `GITHUB_TOKEN` (D-71); a GitHub issue URL in a file name can create a cross-reference (D-72); when posting the answer fails, the JSON line's outcome is the one to trust, and a merged pull request without a gate comment is reported to the owner (D-74); the fleet passes the workflow run's own URL (`workflow_run.html_url`) to `after-run` (D-78); single identity, Kiro and Copilot guards including the raw API merge (#369), no server-side protection required, the 90-day score window.
  - [x] 9.7 Verify Acceptance Criterion: It lists the two checks to run on the first consumer before any door is `on` (path detection, App-token merge starts workflows) with a place to record the result.
  - [ ] 9.8 Verify Acceptance Criterion: `CHANGELOG.md` has the release entry; `docs/roadmap.md` row for release 1 is updated by the delivering run. The CHANGELOG half is done; the roadmap row is updated by the planner in the consolidated PR, and this stays open until then (S9-8).
  - [x] 9.9 Run Tests (Unit Tests): `runbook-coverage-parity.test.ts` index check passes.
  - [x] 9.10 Run Tests (Integration Tests): `pnpm run lint` (docs-structure).
  - [x] 9.11 Run Tests (Manual/UI Testing): follow the runbook on a scratch repository up to the first shadow verdict using the fallback path.
  - [x] 9.12 Record the acceptance-criteria-to-test mapping: criteria 1 and 5 to checks; 2 to 4 to a reviewer's read.
    - AC-1 (passes docs-structure, linked from the index): `test/unit/runbook-set.test.ts` "lists exactly the runbooks on disk in the index (AC-6)", "agrees with the shipped check, not just with its own parser copy" and the `runbook-operate-merge-gate` block (five keys, name, date, headings, no empty section, `related` paths); `test/unit/runbook-coverage-parity.test.ts` index check; `pnpm run lint` (docs-structure)
    - AC-2 (coverage): a reviewer's read of the runbook § Steps 1 to 13
    - AC-3 (limits): a reviewer's read of § Preconditions, "Limits"
    - AC-4 (first-consumer checks with a place to record): a reviewer's read of § Steps, "Before any door is on" and its table; 4.23 is check 1
    - AC-5 (CHANGELOG release entry): a reviewer's read of `CHANGELOG.md` `[Unreleased]` "merge gate release 1"; the roadmap row is the planner's (consolidated PR)
    - AC-6 (S-008 review fixes): `test/unit/parallel-lanes-merge-gate.test.ts` block "S-008 review fixes (D-88 to D-91)": "D-89: one trigger wording…", "D-89: an invalid rules file is still asked…", "FR-29: a fleet error answer…", "D-88: neither the request nor the fallback runs…", "D-90: danny does not ask…", "D-91: the merged-without-gate-comment report…", "CHANGELOG: the lanes entry names the fleet error answer…"
    - Manual (9.11): the walk on a scratch repository with a fake `gh`, up to the first shadow verdict through the fallback (`wait`, then `would-merge`)
  - [x] 9.15 Apply the S-008 review fixes (D-88 to D-91, F-2, F-3, F-5, F-7): one wording for when danny asks in `SKILL.md`, `lifecycle.md`, `coordinator.md` and `shared-state.md`; no `/merge` and no fallback run while the `production-infra` lock is held or `main` is red; danny's own pull requests are not asked; the merged-without-comment report covers only pull requests danny asked about; the CHANGELOG names the fleet-`error` trigger; tests pin each, test first
  - [x] 9.13 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 9.14 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

## Decisions Consumed

| ID | Decision (short form) |
| --- | --- |
| D-14 | Merge commit plus branch delete; no squash, rebase or admin. |
| D-15 | Five conditions at the head commit; content is not judged. |
| D-18 | The request is a `/merge` comment, valid for one commit. |
| D-19 | After a red run the gate sets the hold and reports; it never reverts. |
| D-20 | Shadow verdicts, the definition of a miss, and the exit bar of 30 clean verdicts over two weeks. |
| D-21 | The reworded merge rule, accepted verbatim. |
| D-22 | The fallback acts only when the fleet is silent or broken, never after a refusal. |
| D-23 | The owner sees merges in the pull-request comment and a "Merged without you" brief section. |
| D-28 | The standard door's shadow conditions are FR-9 and FR-11; "inside an approved plan" is not a condition. |
| D-35 | `git-guard` needs no exception for the gate's CLI; superseded in part by D-57, which adds a block. |
| D-36 | The path is chosen from the credential, never from a flag. |
| D-37 | Gate comments carry a hidden marker on the first line. |
| D-38 | Rules file at `.dev-tasks/merge-gate.json`, written by `init`, consumer-owned. |
| D-40 | The hold is an open issue with the `merge-hold` label; unreadable counts as a hold. |
| D-41 | The owner records a miss with `/merge miss` or `/merge unrelated`. |
| D-42 | The shadow score is computed on each evaluation and stored nowhere. |
| D-43 | Kiro guard parity is a separate issue (#369). |
| D-44 | The request names its commit: `/merge <sha>`. |
| D-45 | The floor applies at any depth; exclusion ignores case, inclusion respects it. |
| D-46 | `**` matches zero or more segments; pattern and key validation rules. |
| D-47 | Zero files, or 3,000 or more, means no door. |
| D-48 | Decision order: rules, request and timing, door and mode, conditions. `off` stays silent. |
| D-49 | The newest trusted review verdict at the head commit counts. |
| D-50 | Every page of check runs and statuses is read. |
| D-51 | Trusted Apps are named in the rules file; write access is read from the permission endpoint. |
| D-52 | A miss resets the score when it becomes known; times in UTC. |
| D-53 | Any marker version counts as an answer; only `v1` fields are read. |
| D-54 | Fixed condition names and JSON line; no environment clock. |
| D-55 | Fleet and fallback agree on documentation-door and pre-door cases (superseded by D-69). |
| D-56 | Rule-text file list, Kiro push rule kept, chore line reworded. |
| D-57 | `git-guard` blocks the raw merge API call for sessions. |
| D-58 | Fallback timing, protection notice, `after-run` marker, request form, race re-check. |
| D-60 | A marked reviewer comment with an unrecognised header fails `review`. |
| D-61 | Statuses come from the combined endpoint; only `success` passes. |
| D-62 | Distinct file names must equal `changed_files`, or no door. |
| D-63 | A pattern with an empty segment is invalid. |
| D-64 | No default deploy-script pattern; the consumer adds its own (FR-9). |
| D-65 | Rules-refusal dedupe accepts a fleet refusal from any `[bot]` account. |
| D-66 | The fallback refuses on `rules` when `fleet_app` is `null`. |
| D-67 | v1 marker fields are read in any order, sha in any case. |
| D-68 | `/merge`, `miss` and `unrelated` are matched without regard to case. |
| D-70 | A lost merge answer confirmed by re-read is `merged`; later failures never make it `error`. |
| D-71 | Never run `evaluate` with `GITHUB_TOKEN`; documented, checked on the first consumer. |
| D-72 | Issue URLs in details are not escaped; accepted limitation. |
| D-73 | A failed merge-commit run is any conclusion but success, neutral or skipped, over all runs. |
| D-74 | A post that fails after a merge is retried, then exits 1 with `merged`. |
| D-75 | A score read error prints `Score: unavailable`; the verdict stands. |
| D-76 | The post-merge retry covers only network errors and 5xx, after a duplicate check. |
| D-77 | Only a GitHub read error makes the score unavailable. |
| D-78 | `after-run` strips a run URL fragment before checking it. |
| D-79 | `after-run` refuses an App token when `fleet_app` is null. |
