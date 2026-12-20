# Implementation Plan - merge-gate release 1

## Changelog

| Version | Date       | Summary                                  | Author                    |
| ------- | ---------- | ---------------------------------------- | ------------------------- |
| 1.0     | 2026-12-20 | Initial plan, all nine stories selected. | @llipe / product-engineer |

Source: `workstream/user-stories-merge-gate-release-1.md` v1.1 — all 9 stories selected (#372 to #380).
Wave issue: #370
Spec: `workstream/specification-merge-gate-release-1.md` v1.1
Decisions: `workstream/decisions-merge-gate.md` (D-01 to D-44)
Test plan: none yet — `verifier` Design Mode is recommended before implementation.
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
- `core/merge-gate/after-run.ts` - new (S-006)
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - `after-run`, `--run-url` (S-006)
- `test/unit/merge-gate/after-run-cli.test.ts` - tests (S-006)
- The eight files above, `README.md` - rule text (S-007)
- `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/git-guard-merge-gate.test.ts` - new (S-007)
- `.claude/skills/parallel-lanes/SKILL.md`, `references/lifecycle.md`, `coordinator.md`, `worker.md`, `shared-state.md` (S-008)
- `test/unit/parallel-lanes-merge-gate.test.ts` - new (S-008)
- `docs/runbooks/runbook-operate-merge-gate.md`, `docs/runbooks/README.md` (S-009)
- `CHANGELOG.md` (S-009)

## Tasks

- [ ] 1.0 Implement Story S-001: Rules file and `merge-gate init` (#372)

  - [ ] 1.1 Write the parser, matcher and floor tests; implement them (D-38)
  - [ ] 1.2 Write the `init` CLI tests; implement the command and its registration
  - [ ] 1.3 Add the manifest entry and the `update` test (D-38)
  - [ ] 1.4 Verify Acceptance Criterion: `dev-tasks merge-gate init` in a repository without the file writes `.dev-tasks/merge-gate.json` with exactly the content of specification §5.1 and prints the remaining setup steps.
  - [ ] 1.5 Verify Acceptance Criterion: Run again, it changes nothing and says the file exists.
  - [ ] 1.6 Verify Acceptance Criterion: The parser accepts the default file and rejects, naming the first error: an unknown key, a wrong type, an unknown mode, `version` other than `1`, `fleet_silence_minutes` below 5.
  - [ ] 1.7 Verify Acceptance Criterion: The pattern matcher treats `*` as one segment, `**` as any number of segments, everything else as literal, case-sensitive.
  - [ ] 1.8 Verify Acceptance Criterion: The floor (`CLAUDE.md`, `AGENTS.md`, `.claude/**`, `.github/**`, `.kiro/**`, `.dev-tasks/**`) is outside every door even when the file lists those paths in `include`.
  - [ ] 1.9 Verify Acceptance Criterion: `.dev-tasks/merge-gate.json` is in `consumer_owned_paths`; `dev-tasks update` leaves an edited file untouched.
  - [ ] 1.10 Verify Acceptance Criterion: `dev-tasks merge-gate` with an unknown flag or verb exits 2 and changes nothing.
  - [ ] 1.11 Run Tests (Unit Tests): parser accept and reject table; matcher table (`docs/**`, `**/CHANGELOG.md`, `*` not crossing `/`, case); floor wins over `include`.
  - [ ] 1.12 Run Tests (Integration Tests): spawned binary: `init` in a temp directory, second run, unknown flag; `update` over an edited rules file.
  - [ ] 1.13 Run Tests (Edge-Case Matrix): empty file; valid JSON that is an array; `include` empty; pattern with a leading `/`; `merge_hold_issue` as a string.
  - [ ] 1.14 Record the acceptance-criteria-to-test mapping: each criterion to one named test in `test/unit/merge-gate/rules.test.ts`, `patterns.test.ts`, `init-cli.test.ts`.
  - [ ] 1.15 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 1.16 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 2.0 Implement Story S-002: Door selection and conditions (#373)

  - [ ] 2.1 Define the snapshot and decision types
  - [ ] 2.2 Write the fixture cases and the table-driven test
  - [ ] 2.3 Implement door selection, then conditions, then `decide` (D-15, D-28, D-40)
  - [ ] 2.4 Verify Acceptance Criterion: A snapshot changing only `docs/guide.md` and `CHANGELOG.md` gets the documentation door; adding `docs/runbooks/x.md`, `docs/adr/x.md`, `CLAUDE.md` or the rules file gives no door and names the first such file (PRD AC-2).
  - [ ] 2.5 Verify Acceptance Criterion: A rename from `docs/runbooks/a.md` to `docs/a.md` gives no door (PRD AC-3).
  - [ ] 2.6 Verify Acceptance Criterion: Any other file set gets the standard door; more than 3,000 files gives no door.
  - [ ] 2.7 Verify Acceptance Criterion: Each of these alone fails the named condition: draft, closed, base not the default branch, `mergeable` false or unknown (`state`); a failed, pending or running check (`checks`); a `blocking` reviewer comment at the head commit (`review`); an active hold (`hold`) (PRD AC-5).
  - [ ] 2.8 Verify Acceptance Criterion: No checks at all passes `checks` (PRD AC-6).
  - [ ] 2.9 Verify Acceptance Criterion: The standard door passes `review` only with a `clear` reviewer comment at the head commit; none, or one at an earlier commit, fails (PRD AC-11).
  - [ ] 2.10 Verify Acceptance Criterion: A hold is active when `merge_hold_issue` is null, the issue is unreadable, or it is open with the label `merge-hold`; a closed issue or an unlabelled open issue is no hold.
  - [ ] 2.11 Verify Acceptance Criterion: A standard door with mode `on` is evaluated as `shadow`, flagged in the decision (PRD AC-12).
  - [ ] 2.12 Verify Acceptance Criterion: A door with mode `off` produces "nothing to say" (PRD AC-1).
  - [ ] 2.13 Verify Acceptance Criterion: The decision lists every condition's result and names the first failure in the fixed order.
  - [ ] 2.14 Run Tests (Unit Tests): one table-driven test over the fixture cases.
  - [ ] 2.15 Run Tests (Integration Tests): none (no I/O).
  - [ ] 2.16 Run Tests (Edge-Case Matrix): zero changed files; check conclusion `neutral`, `skipped`, `cancelled`, `timed_out`; commit status `error`; two reviewer comments at the same commit with different verdicts (newest wins for `clear`, any `blocking` fails); reviewer comment from a non-App author.
  - [ ] 2.17 Record the acceptance-criteria-to-test mapping: each criterion to named fixture cases, listed in the test file header.
  - [ ] 2.18 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 2.19 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 3.0 Implement Story S-003: Request, gate comment and path rules (#374)

  - [ ] 3.1 Tests and implementation for request and owner-note parsing (D-44, D-41)
  - [ ] 3.2 Tests and implementation for the comment render and parse (D-37)
  - [ ] 3.3 Tests and implementation for the path rules; wire them into `decide` (D-22)
  - [ ] 3.4 Verify Acceptance Criterion: The request is the newest comment whose first line is `/merge <7 to 40 hex>` from `OWNER`, `MEMBER` or `COLLABORATOR`; one from any other association is ignored (PRD AC-7).
  - [ ] 3.5 Verify Acceptance Criterion: A request whose sha is not a prefix of the head commit yields `not-merged: request`; a bare `/merge` yields the same with the form to use.
  - [ ] 3.6 Verify Acceptance Criterion: A gate comment renders the marker of specification §5.3 on its first line and the body of §8.6; parsing a rendered comment returns the same fields.
  - [ ] 3.7 Verify Acceptance Criterion: A marked comment from an account without write access that is not an App is not trusted.
  - [ ] 3.8 Verify Acceptance Criterion: Fleet path: a request already answered by a trusted gate comment yields "nothing to do".
  - [ ] 3.9 Verify Acceptance Criterion: Fallback path: an unanswered request younger than `fleet_silence_minutes` yields "wait" with the minutes remaining; older yields "evaluate" (PRD AC-14).
  - [ ] 3.10 Verify Acceptance Criterion: Fallback path: a request answered with any outcome other than `error` from the fleet yields "nothing to do"; `error` from the fleet yields "evaluate" (PRD AC-15).
  - [ ] 3.11 Verify Acceptance Criterion: Fallback path: the standard door and no-door yield "no door for the local fallback" and no comment (PRD AC-15).
  - [ ] 3.12 Verify Acceptance Criterion: The comment states the path and, for the fallback, the reason it acted; it carries the no-protection line when the snapshot says the default branch is unprotected.
  - [ ] 3.13 Verify Acceptance Criterion: `/merge miss <reason>` and `/merge unrelated <reason>` are parsed as owner notes, not requests; one without a reason is ignored.
  - [ ] 3.14 Run Tests (Unit Tests): request selection table; render and parse round trip; fallback timing at 29, 30 and 31 minutes.
  - [ ] 3.15 Run Tests (Edge-Case Matrix): two requests, the newer stale; request edited after posting; `/merge` with a non-hex argument; marker inside a quoted block; uppercase sha; a forged gate comment from `NONE`.
  - [ ] 3.16 Record the acceptance-criteria-to-test mapping: each criterion to named cases in `request.test.ts`, `comment.test.ts`, `path-rules.test.ts`.
  - [ ] 3.17 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 3.18 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 4.0 Implement Story S-004: `merge-gate evaluate` (#375)

  - [ ] 4.1 Record the API answer fixtures and write the fake `gh` scenarios
  - [ ] 4.2 Implement `github.ts` read calls and snapshot assembly
  - [ ] 4.3 Implement `evaluate`: path, decide, comment, merge, branch delete, JSON line, errors (D-36, D-14)
  - [ ] 4.4 Verify Acceptance Criterion: With an App installation token the path is `fleet`; with a user token it is `fallback`; with neither the command exits 11 and posts nothing. No flag or environment variable changes the path.
  - [ ] 4.5 Verify Acceptance Criterion: The rules file is read from the default branch; the pull request's copy is never requested (PRD AC-8).
  - [ ] 4.6 Verify Acceptance Criterion: No rules file: one line on stdout, no comment, exit 0 (PRD AC-1).
  - [ ] 4.7 Verify Acceptance Criterion: Documentation door `on`, all conditions hold: the merge call uses `merge_method=merge` and the head `sha`, the branch is deleted, and one `merged` comment is posted (PRD AC-4).
  - [ ] 4.8 Verify Acceptance Criterion: Door `shadow`: one `would-merge` or `would-not-merge` comment, no merge call (PRD AC-9, without the score).
  - [ ] 4.9 Verify Acceptance Criterion: A pull request that changes the rules file to `on` gets `no-door` and no merge call (PRD AC-8).
  - [ ] 4.10 Verify Acceptance Criterion: A rejected merge call yields `not-merged: state` with GitHub's message; a failed branch delete is reported in the comment and the outcome stays `merged`.
  - [ ] 4.11 Verify Acceptance Criterion: `mergeable: null` is re-read up to three times, then fails `state`.
  - [ ] 4.12 Verify Acceptance Criterion: A GitHub error after the request was identified posts an `error` comment and exits 1; an error reading checks is never treated as "no checks".
  - [ ] 4.13 Verify Acceptance Criterion: The command prints one JSON line with outcome, door, sha, path, failed condition and CLI version.
  - [ ] 4.14 Verify Acceptance Criterion: A head branch in a fork is not deleted.
  - [ ] 4.15 Run Tests (Unit Tests): snapshot assembly from recorded API answers, including paging of files and comments.
  - [ ] 4.16 Run Tests (Integration Tests): spawned binary against the fake `gh` for every criterion; assert the call log (no merge call in shadow, `sha` present in the merge call, body passed by file).
  - [ ] 4.17 Run Tests (Manual/UI Testing): credential-gated, recorded in the runbook (S-009): path detection with a real App token and a real user token on the first consumer.
  - [ ] 4.18 Run Tests (Edge-Case Matrix): `gh` missing; 404 on the rules file versus 500; more than 30 pages of files (over 3,000); head moved between read and merge (409); hold issue 404; protection endpoint 403 and 404.
  - [ ] 4.19 Record the acceptance-criteria-to-test mapping: each criterion to a named scenario of the fake `gh`.
  - [ ] 4.20 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 4.21 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 5.0 Implement Story S-005: Shadow score (#376)

  - [ ] 5.1 Tests and implementation for classification and score (D-20, D-42)
  - [ ] 5.2 The comment scan and per-pull-request lookups
  - [ ] 5.3 The score line in the comment
  - [ ] 5.4 Verify Acceptance Criterion: A `would-merge` verdict is clean when its pull request merged at the same commit; a miss when the pull request was closed unmerged, merged at another commit, carries `/merge miss`, or its merge commit has a failed check run with no `/merge unrelated`; pending while open.
  - [ ] 5.5 Verify Acceptance Criterion: The score is the count of clean verdicts after the newest miss, with the date of the first of them; several verdicts for one pull request and commit count once.
  - [ ] 5.6 Verify Acceptance Criterion: After 29 clean verdicts a miss sets the score to zero (PRD AC-10).
  - [ ] 5.7 Verify Acceptance Criterion: 30 clean verdicts whose first is 10 days old: bar not met; 15 days old: bar met (PRD AC-10).
  - [ ] 5.8 Verify Acceptance Criterion: Each shadow comment carries the score line of specification §8.6 for its own door only (PRD AC-9).
  - [ ] 5.9 Verify Acceptance Criterion: Meeting the bar changes no mode and merges nothing.
  - [ ] 5.10 Verify Acceptance Criterion: Only the last 90 days of comments are read.
  - [ ] 5.11 Run Tests (Unit Tests): classification table; ordering; reset; the two-week rule at 13, 14 and 15 days.
  - [ ] 5.12 Run Tests (Integration Tests): fake `gh`: a shadow evaluation with earlier verdicts across three pull requests.
  - [ ] 5.13 Run Tests (Edge-Case Matrix): no earlier verdicts; a miss note and an unrelated note on the same pull request (miss wins); verdicts for both doors interleaved; a forged verdict from a non-write account.
  - [ ] 5.14 Record the acceptance-criteria-to-test mapping: each criterion to named cases in `score.test.ts`.
  - [ ] 5.15 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 5.16 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 6.0 Implement Story S-006: `merge-gate after-run` and the merge hold (#377)

  - [ ] 6.1 Tests; implement detection and the three writes (D-19, D-40)
  - [ ] 6.2 Register the verb and flag
  - [ ] 6.3 Verify Acceptance Criterion: `after-run <sha> --run-url <url>` for a commit whose pull request carries a trusted `merged` gate comment adds the label `merge-hold` to the hold issue, reopens the issue if closed, and comments on the merged pull request with the run URL (PRD AC-13).
  - [ ] 6.4 Verify Acceptance Criterion: For any other commit it prints "not a gate merge", changes nothing, and exits 0.
  - [ ] 6.5 Verify Acceptance Criterion: Run twice for the same commit, it adds no second comment.
  - [ ] 6.6 Verify Acceptance Criterion: With the label set, the next `evaluate` answers `not-merged: hold` (PRD AC-13).
  - [ ] 6.7 Verify Acceptance Criterion: No code path removes the label, closes the issue, or opens a revert.
  - [ ] 6.8 Verify Acceptance Criterion: With `merge_hold_issue` null it reports that no hold issue is configured and exits 1.
  - [ ] 6.9 Run Tests (Unit Tests): gate-merge detection from comments.
  - [ ] 6.10 Run Tests (Integration Tests): fake `gh` for each criterion; a search of the call log for any label removal or revert.
  - [ ] 6.11 Run Tests (Edge-Case Matrix): commit with no pull request; commit with two pull requests; `--run-url` missing (exit 2); hold issue 404.
  - [ ] 6.12 Record the acceptance-criteria-to-test mapping: each criterion to a named scenario.
  - [ ] 6.13 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 6.14 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 7.0 Implement Story S-007: The reworded merge rule and the guard test (#378)

  - [ ] 7.1 Write the parity test and the guard test (both fail or pass as expected)
  - [ ] 7.2 Edit the eight files and the two descriptive paragraphs (D-21, D-35)
  - [ ] 7.3 Verify Acceptance Criterion: The D-21 paragraph appears verbatim in `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `.kiro/steering/git-guard-notice.md`, `docs/tech.md`, `docs/system-overview.md` and `docs/workflow-chains.md`, replacing the old rule there (PRD AC-18).
  - [ ] 7.4 Verify Acceptance Criterion: A parity test asserts the paragraph in each of those files and fails when one differs.
  - [ ] 7.5 Verify Acceptance Criterion: The planner and github-ops statements that "only the user may merge" a specific pull request are unchanged on all three platforms.
  - [ ] 7.6 Verify Acceptance Criterion: `AGENTS.md` § Hooks and `README.md` each gain a paragraph describing the gate and stating that `git-guard` is unchanged.
  - [ ] 7.7 Verify Acceptance Criterion: A test runs the Claude Code `git-guard` against `dev-tasks merge-gate evaluate 12`, `init` and `after-run …` and gets no block; the same test confirms `gh pr merge`, `--admin`, `--auto` and the MCP merge tools into the default branch are still blocked (PRD AC-16).
  - [ ] 7.8 Verify Acceptance Criterion: `git-guard.sh` itself has no diff.
  - [ ] 7.9 Run Tests (Unit Tests): the parity test; the guard test using `test/fixtures/git-guard/bin/gh`.
  - [ ] 7.10 Run Tests (Integration Tests): `test/integration/install-parity.test.ts` still passes.
  - [ ] 7.11 Run Tests (Manual/UI Testing): read the eight files once for sentences left contradicting the paragraph.
  - [ ] 7.12 Run Tests (Edge-Case Matrix): a `git-guard` input that chains the gate command with `gh pr merge` is still blocked.
  - [ ] 7.13 Record the acceptance-criteria-to-test mapping: each criterion to a named test in `test/unit/merge-gate-rule-parity.test.ts` and `test/unit/git-guard-merge-gate.test.ts`.
  - [ ] 7.14 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 7.15 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 8.0 Implement Story S-008: `parallel-lanes` asks the gate and reports it (#379)

  - [ ] 8.1 Write the assertions
  - [ ] 8.2 Edit the five files (D-18, D-23)
  - [ ] 8.3 Verify Acceptance Criterion: `SKILL.md` § 5: the merge row reads that the owner merges, or the merge gate through a door set to `on`.
  - [ ] 8.4 Verify Acceptance Criterion: `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when `.dev-tasks/merge-gate.json` exists; the evidence line gains `gate: <outcome>`.
  - [ ] 8.5 Verify Acceptance Criterion: `references/coordinator.md`: a "Merged without you" section follows "Waiting on you" in the brief, one line per gate merge since the last brief, omitted when empty (PRD AC-19); a refused or no-door pull request stays under "Waiting on you" with the gate's reason.
  - [ ] 8.6 Verify Acceptance Criterion: `references/coordinator.md`: danny runs `dev-tasks merge-gate evaluate <pr>` once when a request has had no answer for 30 minutes, and never after a refusal; danny reports every hold and every fallback merge, and clears a hold only after diagnosing the red run or on the owner's word.
  - [ ] 8.7 Verify Acceptance Criterion: `references/coordinator.md` and `references/worker.md`: only the owner posts `/merge miss` and `/merge unrelated`; a worker never posts `/merge` on its own pull request and never runs the gate.
  - [ ] 8.8 Verify Acceptance Criterion: `references/shared-state.md` lists a `GATE` log kind.
  - [ ] 8.9 Verify Acceptance Criterion: A test asserts each of these statements.
  - [ ] 8.10 Run Tests (Unit Tests): the statement assertions.
  - [ ] 8.11 Run Tests (Manual/UI Testing): read the five files end to end for a sentence that still says only the owner merges without the exception.
  - [ ] 8.12 Run Tests (Edge-Case Matrix): repository without a rules file: the lifecycle reads as today.
  - [ ] 8.13 Record the acceptance-criteria-to-test mapping: one assertion per criterion.
  - [ ] 8.14 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] 8.15 Run the completion gate: `qa-engineer` records `coverage_gate`, then the `verifier` audit

- [ ] 9.0 Implement Story S-009: Runbook and release notes (#380)

  - [ ] 9.1 Write the runbook from the template; link it (D-43)
  - [ ] 9.2 Walk it once; fix what the walk shows
  - [ ] 9.3 Changelog
  - [ ] 9.4 Verify Acceptance Criterion: `docs/runbooks/runbook-operate-merge-gate.md` passes `core/checks/docs-structure.ts` and is linked from `docs/runbooks/README.md`.
  - [ ] 9.5 Verify Acceptance Criterion: It covers: `init`; creating and pinning the hold issue and the `merge-hold` label; the fleet rules (pointing to the fleet's documentation); setting a door to `shadow`; reading verdicts and the score; `/merge miss` and `/merge unrelated`; switching a door on and off by pull request; clearing a hold; the local fallback.
  - [ ] 9.6 Verify Acceptance Criterion: It states the limits: single identity, Kiro and Copilot guards (#369), no server-side protection required, the 90-day score window.
  - [ ] 9.7 Verify Acceptance Criterion: It lists the two checks to run on the first consumer before any door is `on` (path detection, App-token merge starts workflows) with a place to record the result.
  - [ ] 9.8 Verify Acceptance Criterion: `CHANGELOG.md` has the release entry; `docs/roadmap.md` row for release 1 is updated by the delivering run.
  - [ ] 9.9 Run Tests (Unit Tests): `runbook-coverage-parity.test.ts` index check passes.
  - [ ] 9.10 Run Tests (Integration Tests): `pnpm run lint` (docs-structure).
  - [ ] 9.11 Run Tests (Manual/UI Testing): follow the runbook on a scratch repository up to the first shadow verdict using the fallback path.
  - [ ] 9.12 Record the acceptance-criteria-to-test mapping: criteria 1 and 5 to checks; 2 to 4 to a reviewer's read.
  - [ ] 9.13 Run quality gates: `pnpm run validate` and `pnpm run audit`; add the `CHANGELOG.md` entry under `[Unreleased]`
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
| D-35 | `git-guard` needs no exception; a test covers FR-33. |
| D-36 | The path is chosen from the credential, never from a flag. |
| D-37 | Gate comments carry a hidden marker on the first line. |
| D-38 | Rules file at `.dev-tasks/merge-gate.json`, written by `init`, consumer-owned. |
| D-40 | The hold is an open issue with the `merge-hold` label; unreadable counts as a hold. |
| D-41 | The owner records a miss with `/merge miss` or `/merge unrelated`. |
| D-42 | The shadow score is computed on each evaluation and stored nowhere. |
| D-43 | Kiro guard parity is a separate issue (#369). |
| D-44 | The request names its commit: `/merge <sha>`. |
