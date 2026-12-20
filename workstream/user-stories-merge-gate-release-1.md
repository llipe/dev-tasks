# User Stories: merge-gate, release 1

> **Status: approved by @llipe on 2026-12-20 (v1.1).**

## Changelog

| Version | Date       | Summary                                                                 | Author                    |
| ------- | ---------- | ----------------------------------------------------------------------- | ------------------------- |
| 1.1 | 2026-12-20 | Approved by @llipe as written. | @llipe / product-engineer |
| 1.0     | 2026-12-20 | Initial stories from `specification-merge-gate-release-1.md` v1.1. | @llipe / product-engineer |

Source documents: `docs/requirements/prd-merge-gate.md` v1.2, `workstream/specification-merge-gate-release-1.md` v1.1, `workstream/decisions-merge-gate.md`. All stories are in `llipe/dev-tasks`. The fleet's work is specified from `workstream/brief-fleet-merge-gate.md` in its own repository.

## Shared rules for every story

- **Test-first.** Tests are written before the code for each behavioural sub-task.
- **Execution commands.** `pnpm run test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run typecheck`, `pnpm run audit`; `pnpm run validate` before the story is done.
- **No new dependency** (`SIMPLICITY.md`).
- **GitHub only through `GhRunner`** (`core/migrate-projects/gh.ts`), REST only, argument vectors, bodies from a temporary file.
- **Migration requirements.** None in any story: there is no database and no existing file changes format.
- **Definition of done.**
  - [ ] Code implemented per `docs/tech.md`
  - [ ] Unit, integration, manual and edge-case tests written and passing
  - [ ] Quality gates passing (`lint`, `format:check`, `typecheck`, `test`, `audit`)
  - [ ] Acceptance criteria verified and mapped to test evidence
  - [ ] `coverage_gate` recorded by `qa-engineer`; `verifier` audit run
  - [ ] `CHANGELOG.md` entry under `[Unreleased]`
  - [ ] Pull request created; the user merges it

## Execution order

```mermaid
flowchart LR
    S1[S-001 rules file and init] --> S2[S-002 doors and conditions]
    S2 --> S3[S-003 request, comment, path]
    S3 --> S4[S-004 evaluate command]
    S4 --> S5[S-005 shadow score]
    S4 --> S6[S-006 after-run and hold]
    S7[S-007 rule text and guard test]
    S3 --> S8[S-008 parallel-lanes]
    S5 --> S9[S-009 runbook]
    S6 --> S9
    S7 --> S9
    S8 --> S9
```

---

### Story S-001: Rules file and `merge-gate init`

**Priority:** Critical
**Estimated Size:** M
**Dependencies:** none

#### User Story

As the owner,
I want one committed file that holds the gate's doors, modes and lists, written for me with every door off,
So that the gate is off until I turn it on and its limits are visible in the repository.

#### Context

Everything else reads this file. It is the first consumer-owned configuration that code parses (D-32), so parsing, validation and the built-in floor are fixed here (specification §5.1, §8.9).

#### Acceptance Criteria

- [ ] `dev-tasks merge-gate init` in a repository without the file writes `.dev-tasks/merge-gate.json` with exactly the content of specification §5.1 and prints the remaining setup steps.
- [ ] Run again, it changes nothing and says the file exists.
- [ ] The parser accepts the default file and rejects, naming the first error: an unknown key, a wrong type, an unknown mode, `version` other than `1`, `fleet_silence_minutes` below 5.
- [ ] The pattern matcher treats `*` as one segment, `**` as any number of segments, everything else as literal, case-sensitive.
- [ ] The floor (`CLAUDE.md`, `AGENTS.md`, `.claude/**`, `.github/**`, `.kiro/**`, `.dev-tasks/**`) is outside every door even when the file lists those paths in `include`.
- [ ] `.dev-tasks/merge-gate.json` is in `consumer_owned_paths`; `dev-tasks update` leaves an edited file untouched.
- [ ] `dev-tasks merge-gate` with an unknown flag or verb exits 2 and changes nothing.

#### Business Rules

- An invalid file is never replaced by defaults (specification §5.1).
- `init` never overwrites.

#### Technical Notes

- New module `core/merge-gate/`: `rules.ts` (types, parse, validate, floor), `patterns.ts` (matcher), `init.ts`.
- Register `merge-gate` in `bin/dev-tasks.ts` (`COMMANDS`, switch, help) and its flags in `bin/parse-args.ts`, following `migrate projects`.

#### Testing Requirements

- **Unit Tests:** parser accept and reject table; matcher table (`docs/**`, `**/CHANGELOG.md`, `*` not crossing `/`, case); floor wins over `include`.
- **Integration Tests:** spawned binary: `init` in a temp directory, second run, unknown flag; `update` over an edited rules file.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** empty file; valid JSON that is an array; `include` empty; pattern with a leading `/`; `merge_hold_issue` as a string.
- **Acceptance-Criteria Mapping:** each criterion to one named test in `test/unit/merge-gate/rules.test.ts`, `patterns.test.ts`, `init-cli.test.ts`.

#### Implementation Steps

1. Write the parser, matcher and floor tests; implement them.
2. Write the `init` CLI tests; implement the command and its registration.
3. Add the manifest entry and the `update` test.

#### Files to Create/Modify

- `core/merge-gate/rules.ts`, `patterns.ts`, `init.ts` - new
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - register the command
- `bundle-manifest.json` - consumer-owned path
- `test/unit/merge-gate/*.test.ts`, `test/unit/cli-flags.test.ts` - tests

---

### Story S-002: Door selection and conditions

**Priority:** Critical
**Estimated Size:** M
**Dependencies:** S-001

#### User Story

As the owner,
I want the gate to assign a pull request to one door from its files and check a fixed list of conditions,
So that the same pull request always gets the same answer and a refusal names its reason.

#### Context

The decision layer: pure functions over a snapshot (specification §4, §8.3, §8.4). The fixture set created here is the regression set for every later story (PRD AC-17).

#### Acceptance Criteria

- [ ] A snapshot changing only `docs/guide.md` and `CHANGELOG.md` gets the documentation door; adding `docs/runbooks/x.md`, `docs/adr/x.md`, `CLAUDE.md` or the rules file gives no door and names the first such file (PRD AC-2).
- [ ] A rename from `docs/runbooks/a.md` to `docs/a.md` gives no door (PRD AC-3).
- [ ] Any other file set gets the standard door; more than 3,000 files gives no door.
- [ ] Each of these alone fails the named condition: draft, closed, base not the default branch, `mergeable` false or unknown (`state`); a failed, pending or running check (`checks`); a `blocking` reviewer comment at the head commit (`review`); an active hold (`hold`) (PRD AC-5).
- [ ] No checks at all passes `checks` (PRD AC-6).
- [ ] The standard door passes `review` only with a `clear` reviewer comment at the head commit; none, or one at an earlier commit, fails (PRD AC-11).
- [ ] A hold is active when `merge_hold_issue` is null, the issue is unreadable, or it is open with the label `merge-hold`; a closed issue or an unlabelled open issue is no hold.
- [ ] A standard door with mode `on` is evaluated as `shadow`, flagged in the decision (PRD AC-12).
- [ ] A door with mode `off` produces "nothing to say" (PRD AC-1).
- [ ] The decision lists every condition's result and names the first failure in the fixed order.

#### Business Rules

- One file outside a door sends the whole pull request to the owner (PRD BR-3).
- The decision layer reads no clock and makes no call.

#### Technical Notes

- `core/merge-gate/doors.ts`, `conditions.ts`, `decide.ts`, `snapshot.ts` (the snapshot type).
- Reviewer comment recognition: marker `<!-- code-review-agent:v1 run=… sha=… -->`, App author, header `## Code review: **clear|blocking**`. Unrecognised means not reviewed.
- Fixture cases: `test/fixtures/merge-gate/cases/*.json`, one per case, with the expected outcome and failed condition.

#### Testing Requirements

- **Unit Tests:** one table-driven test over the fixture cases.
- **Integration Tests:** none (no I/O).
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** zero changed files; check conclusion `neutral`, `skipped`, `cancelled`, `timed_out`; commit status `error`; two reviewer comments at the same commit with different verdicts (newest wins for `clear`, any `blocking` fails); reviewer comment from a non-App author.
- **Acceptance-Criteria Mapping:** each criterion to named fixture cases, listed in the test file header.

#### Implementation Steps

1. Define the snapshot and decision types.
2. Write the fixture cases and the table-driven test.
3. Implement door selection, then conditions, then `decide`.

#### Files to Create/Modify

- `core/merge-gate/doors.ts`, `conditions.ts`, `decide.ts`, `snapshot.ts` - new
- `test/fixtures/merge-gate/cases/` - fixture set
- `test/unit/merge-gate/decide.test.ts` - table-driven test

---

### Story S-003: Request, gate comment and path rules

**Priority:** Critical
**Estimated Size:** M
**Dependencies:** S-002

#### User Story

As the coordinator,
I want to ask with `/merge <sha>` and get exactly one marked answer,
So that I know which commit was judged, by which path, and whether the fallback may act.

#### Context

Still pure: which comment is the request, whether it is answered, what the fallback may do, and how the answer is rendered and read back (specification §5.2 to §5.4, §8.2, §8.6).

#### Acceptance Criteria

- [ ] The request is the newest comment whose first line is `/merge <7 to 40 hex>` from `OWNER`, `MEMBER` or `COLLABORATOR`; one from any other association is ignored (PRD AC-7).
- [ ] A request whose sha is not a prefix of the head commit yields `not-merged: request`; a bare `/merge` yields the same with the form to use.
- [ ] A gate comment renders the marker of specification §5.3 on its first line and the body of §8.6; parsing a rendered comment returns the same fields.
- [ ] A marked comment from an account without write access that is not an App is not trusted.
- [ ] Fleet path: a request already answered by a trusted gate comment yields "nothing to do".
- [ ] Fallback path: an unanswered request younger than `fleet_silence_minutes` yields "wait" with the minutes remaining; older yields "evaluate" (PRD AC-14).
- [ ] Fallback path: a request answered with any outcome other than `error` from the fleet yields "nothing to do"; `error` from the fleet yields "evaluate" (PRD AC-15).
- [ ] Fallback path: the standard door and no-door yield "no door for the local fallback" and no comment (PRD AC-15).
- [ ] The comment states the path and, for the fallback, the reason it acted; it carries the no-protection line when the snapshot says the default branch is unprotected.
- [ ] `/merge miss <reason>` and `/merge unrelated <reason>` are parsed as owner notes, not requests; one without a reason is ignored.

#### Business Rules

- A refusal is a decision: the fallback never acts after one (PRD BR-1).
- A request covers one commit (D-44).

#### Technical Notes

- `core/merge-gate/request.ts`, `comment.ts`, `path-rules.ts`. `now` is a parameter.
- Extend the fixture cases with `path` and `now`.

#### Testing Requirements

- **Unit Tests:** request selection table; render and parse round trip; fallback timing at 29, 30 and 31 minutes.
- **Integration Tests:** none.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** two requests, the newer stale; request edited after posting; `/merge` with a non-hex argument; marker inside a quoted block; uppercase sha; a forged gate comment from `NONE`.
- **Acceptance-Criteria Mapping:** each criterion to named cases in `request.test.ts`, `comment.test.ts`, `path-rules.test.ts`.

#### Implementation Steps

1. Tests and implementation for request and owner-note parsing.
2. Tests and implementation for the comment render and parse.
3. Tests and implementation for the path rules; wire them into `decide`.

#### Files to Create/Modify

- `core/merge-gate/request.ts`, `comment.ts`, `path-rules.ts` - new
- `core/merge-gate/decide.ts` - wire in
- `test/unit/merge-gate/*.test.ts`, fixture cases - tests

---

### Story S-004: `merge-gate evaluate`

**Priority:** Critical
**Estimated Size:** L
**Dependencies:** S-003

#### User Story

As the owner,
I want one command that reads the pull request from GitHub, decides, answers and, when the door is on, merges,
So that the fleet and a session run exactly the same gate.

#### Context

The snapshot layer and the command (specification §6, §7, §8.1, §8.5, §13). This is where authority is decided from the credential (D-36).

#### Acceptance Criteria

- [ ] With an App installation token the path is `fleet`; with a user token it is `fallback`; with neither the command exits 11 and posts nothing. No flag or environment variable changes the path.
- [ ] The rules file is read from the default branch; the pull request's copy is never requested (PRD AC-8).
- [ ] No rules file: one line on stdout, no comment, exit 0 (PRD AC-1).
- [ ] Documentation door `on`, all conditions hold: the merge call uses `merge_method=merge` and the head `sha`, the branch is deleted, and one `merged` comment is posted (PRD AC-4).
- [ ] Door `shadow`: one `would-merge` or `would-not-merge` comment, no merge call (PRD AC-9, without the score).
- [ ] A pull request that changes the rules file to `on` gets `no-door` and no merge call (PRD AC-8).
- [ ] A rejected merge call yields `not-merged: state` with GitHub's message; a failed branch delete is reported in the comment and the outcome stays `merged`.
- [ ] `mergeable: null` is re-read up to three times, then fails `state`.
- [ ] A GitHub error after the request was identified posts an `error` comment and exits 1; an error reading checks is never treated as "no checks".
- [ ] The command prints one JSON line with outcome, door, sha, path, failed condition and CLI version.
- [ ] A head branch in a fork is not deleted.

#### Business Rules

- The gate never merges a commit it did not evaluate: the merge call carries the head sha.
- The gate never edits the rules file, a mode, or removes a hold label (PRD BR-2).

#### Technical Notes

- `core/merge-gate/github.ts` (all calls, endpoints of specification §6), `evaluate.ts`.
- Path detection: `GET /installation/repositories?per_page=1`, then `GET /user`.
- Tests follow `test/unit/migrate-projects/cli.test.ts`: a fake `gh` on `PATH` with scripted answers and a call log.

#### Testing Requirements

- **Unit Tests:** snapshot assembly from recorded API answers, including paging of files and comments.
- **Integration Tests:** spawned binary against the fake `gh` for every criterion; assert the call log (no merge call in shadow, `sha` present in the merge call, body passed by file).
- **Manual/UI Testing:** credential-gated, recorded in the runbook (S-009): path detection with a real App token and a real user token on the first consumer.
- **Edge-Case Matrix:** `gh` missing; 404 on the rules file versus 500; more than 30 pages of files (over 3,000); head moved between read and merge (409); hold issue 404; protection endpoint 403 and 404.
- **Acceptance-Criteria Mapping:** each criterion to a named scenario of the fake `gh`.

#### Implementation Steps

1. Record the API answer fixtures and write the fake `gh` scenarios.
2. Implement `github.ts` read calls and snapshot assembly.
3. Implement `evaluate`: path, decide, comment, merge, branch delete, JSON line, errors.

#### Files to Create/Modify

- `core/merge-gate/github.ts`, `evaluate.ts` - new
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - `evaluate` verb, `--repo`
- `test/fixtures/merge-gate/fake-gh/`, `test/unit/merge-gate/evaluate-cli.test.ts` - tests

---

### Story S-005: Shadow score

**Priority:** High
**Estimated Size:** M
**Dependencies:** S-004

#### User Story

As the owner,
I want every shadow verdict to show how many clean verdicts the door has had since its last miss,
So that I switch a door on from evidence.

#### Context

Specification §8.7. The score is derived from comments and pull-request state and stored nowhere (D-42).

#### Acceptance Criteria

- [ ] A `would-merge` verdict is clean when its pull request merged at the same commit; a miss when the pull request was closed unmerged, merged at another commit, carries `/merge miss`, or its merge commit has a failed check run with no `/merge unrelated`; pending while open.
- [ ] The score is the count of clean verdicts after the newest miss, with the date of the first of them; several verdicts for one pull request and commit count once.
- [ ] After 29 clean verdicts a miss sets the score to zero (PRD AC-10).
- [ ] 30 clean verdicts whose first is 10 days old: bar not met; 15 days old: bar met (PRD AC-10).
- [ ] Each shadow comment carries the score line of specification §8.6 for its own door only (PRD AC-9).
- [ ] Meeting the bar changes no mode and merges nothing.
- [ ] Only the last 90 days of comments are read.

#### Business Rules

- A door is switched on by the owner only (PRD BR-6).

#### Technical Notes

- `core/merge-gate/score.ts` (pure, over a list of verdict records), plus the comment scan in `github.ts`.

#### Testing Requirements

- **Unit Tests:** classification table; ordering; reset; the two-week rule at 13, 14 and 15 days.
- **Integration Tests:** fake `gh`: a shadow evaluation with earlier verdicts across three pull requests.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** no earlier verdicts; a miss note and an unrelated note on the same pull request (miss wins); verdicts for both doors interleaved; a forged verdict from a non-write account.
- **Acceptance-Criteria Mapping:** each criterion to named cases in `score.test.ts`.

#### Implementation Steps

1. Tests and implementation for classification and score.
2. The comment scan and per-pull-request lookups.
3. The score line in the comment.

#### Files to Create/Modify

- `core/merge-gate/score.ts` - new
- `core/merge-gate/github.ts`, `evaluate.ts`, `comment.ts` - scan and score line
- `test/unit/merge-gate/score.test.ts` - tests

---

### Story S-006: `merge-gate after-run` and the merge hold

**Priority:** High
**Estimated Size:** S
**Dependencies:** S-004

#### User Story

As the coordinator,
I want gate merges to stop by themselves after the default branch goes red following one,
So that one bad merge is not followed by more.

#### Context

Specification §8.8. Reading the hold is in S-002; this story sets it.

#### Acceptance Criteria

- [ ] `after-run <sha> --run-url <url>` for a commit whose pull request carries a trusted `merged` gate comment adds the label `merge-hold` to the hold issue, reopens the issue if closed, and comments on the merged pull request with the run URL (PRD AC-13).
- [ ] For any other commit it prints "not a gate merge", changes nothing, and exits 0.
- [ ] Run twice for the same commit, it adds no second comment.
- [ ] With the label set, the next `evaluate` answers `not-merged: hold` (PRD AC-13).
- [ ] No code path removes the label, closes the issue, or opens a revert.
- [ ] With `merge_hold_issue` null it reports that no hold issue is configured and exits 1.

#### Business Rules

- The gate never clears a hold and never reverts (PRD FR-22, D-19).

#### Technical Notes

- `core/merge-gate/after-run.ts`; endpoints in specification §6.

#### Testing Requirements

- **Unit Tests:** gate-merge detection from comments.
- **Integration Tests:** fake `gh` for each criterion; a search of the call log for any label removal or revert.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** commit with no pull request; commit with two pull requests; `--run-url` missing (exit 2); hold issue 404.
- **Acceptance-Criteria Mapping:** each criterion to a named scenario.

#### Implementation Steps

1. Tests; implement detection and the three writes.
2. Register the verb and flag.

#### Files to Create/Modify

- `core/merge-gate/after-run.ts` - new
- `bin/dev-tasks.ts`, `bin/parse-args.ts` - `after-run`, `--run-url`
- `test/unit/merge-gate/after-run-cli.test.ts` - tests

---

### Story S-007: The reworded merge rule and the guard test

**Priority:** High
**Estimated Size:** M
**Dependencies:** none

#### User Story

As the owner,
I want every statement of "no agent may merge" to carry the one agreed exception, and proof that sessions are still blocked,
So that the gate's authority is written down once and nothing else gained any.

#### Context

Specification §15.2 and §12; D-21, D-35.

#### Acceptance Criteria

- [ ] The D-21 paragraph appears verbatim in `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `.kiro/steering/git-guard-notice.md`, `docs/tech.md`, `docs/system-overview.md` and `docs/workflow-chains.md`, replacing the old rule there (PRD AC-18).
- [ ] A parity test asserts the paragraph in each of those files and fails when one differs.
- [ ] The planner and github-ops statements that "only the user may merge" a specific pull request are unchanged on all three platforms.
- [ ] `AGENTS.md` § Hooks and `README.md` each gain a paragraph describing the gate and stating that `git-guard` is unchanged.
- [ ] A test runs the Claude Code `git-guard` against `dev-tasks merge-gate evaluate 12`, `init` and `after-run …` and gets no block; the same test confirms `gh pr merge`, `--admin`, `--auto` and the MCP merge tools into the default branch are still blocked (PRD AC-16).
- [ ] `git-guard.sh` itself has no diff.

#### Business Rules

- A session never merges and never changes the gate's rules or mode (D-21).

#### Technical Notes

- Each `.template` twin is edited by hand to match; no generator exists (research Q3).
- The Kiro guard is not changed here (#369, D-43).

#### Testing Requirements

- **Unit Tests:** the parity test; the guard test using `test/fixtures/git-guard/bin/gh`.
- **Integration Tests:** `test/integration/install-parity.test.ts` still passes.
- **Manual/UI Testing:** read the eight files once for sentences left contradicting the paragraph.
- **Edge-Case Matrix:** a `git-guard` input that chains the gate command with `gh pr merge` is still blocked.
- **Acceptance-Criteria Mapping:** each criterion to a named test in `test/unit/merge-gate-rule-parity.test.ts` and `test/unit/git-guard-merge-gate.test.ts`.

#### Implementation Steps

1. Write the parity test and the guard test (both fail or pass as expected).
2. Edit the eight files and the two descriptive paragraphs.

#### Files to Create/Modify

- The eight files above, `README.md` - rule text
- `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/git-guard-merge-gate.test.ts` - new

---

### Story S-008: `parallel-lanes` asks the gate and reports it

**Priority:** High
**Estimated Size:** S
**Dependencies:** S-003

#### User Story

As the owner of a lanes repository,
I want danny to ask the gate for every pull request danny marks ready and to tell me what merged without me,
So that only pull requests the gate refused wait on me.

#### Context

Specification §15.3. Skill text only; Claude Code only.

#### Acceptance Criteria

- [ ] `SKILL.md` § 5: the merge row reads that the owner merges, or the merge gate through a door set to `on`.
- [ ] `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when `.dev-tasks/merge-gate.json` exists; the evidence line gains `gate: <outcome>`.
- [ ] `references/coordinator.md`: a "Merged without you" section follows "Waiting on you" in the brief, one line per gate merge since the last brief, omitted when empty (PRD AC-19); a refused or no-door pull request stays under "Waiting on you" with the gate's reason.
- [ ] `references/coordinator.md`: danny runs `dev-tasks merge-gate evaluate <pr>` once when a request has had no answer for 30 minutes, and never after a refusal; danny reports every hold and every fallback merge, and clears a hold only after diagnosing the red run or on the owner's word.
- [ ] `references/coordinator.md` and `references/worker.md`: only the owner posts `/merge miss` and `/merge unrelated`; a worker never posts `/merge` on its own pull request and never runs the gate.
- [ ] `references/shared-state.md` lists a `GATE` log kind.
- [ ] A test asserts each of these statements.

#### Business Rules

- Sessions ask; they never merge (D-21).

#### Technical Notes

- Extend `test/unit/parallel-lanes-field-lessons.test.ts` or add `parallel-lanes-merge-gate.test.ts`.

#### Testing Requirements

- **Unit Tests:** the statement assertions.
- **Integration Tests:** none.
- **Manual/UI Testing:** read the five files end to end for a sentence that still says only the owner merges without the exception.
- **Edge-Case Matrix:** repository without a rules file: the lifecycle reads as today.
- **Acceptance-Criteria Mapping:** one assertion per criterion.

#### Implementation Steps

1. Write the assertions.
2. Edit the five files.

#### Files to Create/Modify

- `.claude/skills/parallel-lanes/SKILL.md`, `references/lifecycle.md`, `coordinator.md`, `worker.md`, `shared-state.md`
- `test/unit/parallel-lanes-merge-gate.test.ts` - new

---

### Story S-009: Runbook and release notes

**Priority:** Medium
**Estimated Size:** S
**Dependencies:** S-005, S-006, S-007, S-008

#### User Story

As the owner,
I want one runbook that takes me from nothing to a door in shadow, and from shadow to on and back,
So that I can operate the gate without reading the specification.

#### Context

Specification §15.4; PRD FR-38.

#### Acceptance Criteria

- [ ] `docs/runbooks/runbook-operate-merge-gate.md` passes `core/checks/docs-structure.ts` and is linked from `docs/runbooks/README.md`.
- [ ] It covers: `init`; creating and pinning the hold issue and the `merge-hold` label; the fleet rules (pointing to the fleet's documentation); setting a door to `shadow`; reading verdicts and the score; `/merge miss` and `/merge unrelated`; switching a door on and off by pull request; clearing a hold; the local fallback.
- [ ] It states the limits: single identity, Kiro and Copilot guards (#369), no server-side protection required, the 90-day score window.
- [ ] It lists the two checks to run on the first consumer before any door is `on` (path detection, App-token merge starts workflows) with a place to record the result.
- [ ] `CHANGELOG.md` has the release entry; `docs/roadmap.md` row for release 1 is updated by the delivering run.

#### Business Rules

- The runbook ships before the feature is called done.

#### Technical Notes

- Follow `docs/runbooks/runbook-template.md` and its five frontmatter keys.

#### Testing Requirements

- **Unit Tests:** `runbook-coverage-parity.test.ts` index check passes.
- **Integration Tests:** `pnpm run lint` (docs-structure).
- **Manual/UI Testing:** follow the runbook on a scratch repository up to the first shadow verdict using the fallback path.
- **Edge-Case Matrix:** none.
- **Acceptance-Criteria Mapping:** criteria 1 and 5 to checks; 2 to 4 to a reviewer's read.

#### Implementation Steps

1. Write the runbook from the template; link it.
2. Walk it once; fix what the walk shows.
3. Changelog.

#### Files to Create/Modify

- `docs/runbooks/runbook-operate-merge-gate.md`, `docs/runbooks/README.md`
- `CHANGELOG.md`

---

## Coverage Validation

### Summary

- **Total PRD Requirements:** 63 (38 functional, 6 business rules, 19 acceptance criteria)
- **Total User Stories:** 9
- **Coverage:** 61 of 63 in this repository; 2 delivered by the fleet
- **Status:** Complete for `llipe/dev-tasks`. FR-19 and the fleet half of FR-21 are verified, not built, here.

### Requirement Mapping

| PRD Requirement                         | Story ID(s)         | Status                                     |
| --------------------------------------- | ------------------- | ------------------------------------------ |
| FR-1, FR-2                              | S-001               | ✅ Covered                                 |
| FR-3, FR-4                              | S-001, S-004        | ✅ Covered                                 |
| FR-5                                    | S-002               | ✅ Covered                                 |
| FR-6                                    | S-002               | ✅ Covered                                 |
| FR-7, FR-8, FR-9                        | S-001               | ✅ Covered                                 |
| FR-10, FR-11, FR-12, FR-13              | S-002               | ✅ Covered                                 |
| FR-14, FR-15, FR-16, FR-17              | S-003               | ✅ Covered                                 |
| FR-18                                   | S-004               | ✅ Covered                                 |
| FR-19                                   | S-009 (check), fleet | ✅ Verified on the first consumer; built by the fleet |
| FR-20                                   | S-002               | ✅ Covered                                 |
| FR-21                                   | S-006, fleet        | ✅ Command here; event routing by the fleet |
| FR-22                                   | S-006               | ✅ Covered                                 |
| FR-23                                   | S-004               | ✅ Covered                                 |
| FR-24, FR-25, FR-26                     | S-005               | ✅ Covered                                 |
| FR-27                                   | S-002               | ✅ Covered                                 |
| FR-28                                   | S-004               | ✅ Covered                                 |
| FR-29, FR-30, FR-31, FR-32              | S-003               | ✅ Covered                                 |
| FR-33, FR-34                            | S-007               | ✅ Covered                                 |
| FR-35, FR-36, FR-37                     | S-008               | ✅ Covered                                 |
| FR-38                                   | S-009               | ✅ Covered                                 |
| BR-1                                    | S-003, S-008        | ✅ Covered                                 |
| BR-2                                    | S-004, S-006        | ✅ Covered                                 |
| BR-3                                    | S-002               | ✅ Covered                                 |
| BR-4                                    | S-001 (default list) | ✅ Covered                                 |
| BR-5                                    | S-002 (one evaluator, fixture set) | ✅ Covered                  |
| BR-6                                    | S-005               | ✅ Covered                                 |
| AC-1                                    | S-001, S-002, S-004 | ✅ Covered                                 |
| AC-2, AC-3, AC-5, AC-6, AC-11, AC-12    | S-002               | ✅ Covered                                 |
| AC-4, AC-8                              | S-004               | ✅ Covered                                 |
| AC-7, AC-14, AC-15                      | S-003               | ✅ Covered                                 |
| AC-9, AC-10                             | S-005               | ✅ Covered                                 |
| AC-13                                   | S-006               | ✅ Covered                                 |
| AC-16, AC-18                            | S-007               | ✅ Covered                                 |
| AC-17                                   | S-002               | ✅ Covered, as a regression set (specification §14) |
| AC-19                                   | S-008               | ✅ Covered                                 |

### Gaps

None in this repository. The fleet's five deliverables are outside these stories by decision (D-25) and are listed in `workstream/brief-fleet-merge-gate.md`.

### Non-Goals Validation

- [ ] A session or the coordinator merging: not in any story.
- [ ] Judging the content of a change: not in any story.
- [ ] Automatic revert: not in any story; S-006 tests its absence.
- [ ] Requiring branch protection: not in any story.
- [ ] Notifications or a dashboard: not in any story.
- [ ] Standard door `on`: not in any story; S-002 forces shadow.
- [ ] Kiro guard parity: not in any story (#369).
- [ ] Model escalation: not in any story.

## Summary and execution plan

Nine stories: four critical (S-001 to S-004) in a chain that ends with a working `evaluate`; two that complete the gate's behaviour (S-005, S-006); two text stories that can run in parallel from the start (S-007) or after S-003 (S-008); one runbook story last. Estimated sizes: 1 L, 5 M, 3 S. The package release that contains all nine is what the fleet builds against.
