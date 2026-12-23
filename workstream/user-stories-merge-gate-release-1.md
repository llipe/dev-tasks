# User Stories: merge-gate, release 1

> **Status: v1.9, amended during implementation with D-59 to D-94 (2026-12-21 to 2026-12-23).** v1.2 was approved by @llipe on 2026-12-21; v1.1 on 2026-12-20.

## Changelog

| Version | Date       | Summary                                                                 | Author                    |
| ------- | ---------- | ----------------------------------------------------------------------- | ------------------------- |
| 1.9 | 2026-12-23 | D-92 to D-94 from the S-009 audit and the PRD rollup: S-008 records D-93 (the lanes lock does not gate merges); S-009 records D-92 (`workflow_run` on its own fleet endpoint, and check 5) and D-94 (the run conclusions that call `after-run`). | @llipe / planner |
| 1.8 | 2026-12-22 | D-88 to D-91 from the S-008 audit: S-008 records the developer's calls; S-009 carries the lanes wording and test fixes. | @llipe / planner |
| 1.7 | 2026-12-22 | D-76 to D-79 from the S-006 audit: S-007 carries the code fixes; S-009 names the workflow run URL. | @llipe / planner |
| 1.6 | 2026-12-22 | D-73 to D-75 from the S-005 audit: S-006 carries the score and post fixes; S-009 tells the owner to report a merged pull request without a gate comment. | @llipe / planner |
| 1.5 | 2026-12-21 | D-70 to D-72 from the S-004 audit: S-005 carries the `evaluate` fixes (merge after a lost answer, no `error` after a merge, JSON line on any exception, default-branch delete guard, hold-issue link, exit-code table); S-009 warns against `GITHUB_TOKEN` and lists the URL limitation. | @llipe / planner |
| 1.4 | 2026-12-21 | D-65 to D-69 from the S-003 audit: S-004 carries the hardening (rules-refusal dedupe, fallback refusal on `fleet_app: null`, tolerant marker read, case-insensitive keyword, `gateCommentFor` and escaping fixes); S-004, S-008 and S-009 state that requests and fallback runs use a user token. | @llipe / planner |
| 1.3 | 2026-12-21 | D-59 to D-64 from the S-001 and S-002 audits: S-002 note on condition order; S-003 gains three hardening criteria (reviewer header, distinct files, empty-segment patterns) and a message fix; S-004 reads the combined status endpoint; S-009 asks for the consumer's deploy-script patterns. | @llipe / planner |
| 1.2 | 2026-12-20 | Acceptance criteria revised for D-45 to D-58 (verifier Design Mode findings), against specification v1.2: S-001 to S-008. S-009 unchanged except the trusted-App check. | @llipe / product-engineer |
| 1.1 | 2026-12-20 | Approved by @llipe as written. | @llipe / product-engineer |
| 1.0     | 2026-12-20 | Initial stories from `specification-merge-gate-release-1.md` v1.1. | @llipe / product-engineer |

Source documents: `docs/requirements/prd-merge-gate.md` v1.3, `workstream/specification-merge-gate-release-1.md` v1.2, `workstream/decisions-merge-gate.md`. All stories are in `llipe/dev-tasks`. The fleet's work is specified from `workstream/brief-fleet-merge-gate.md` in its own repository.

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

- [ ] `dev-tasks merge-gate init` in a repository without the file writes `.dev-tasks/merge-gate.json` holding the object of specification §5.1, serialised with two-space indentation and a final newline, and prints the remaining setup steps (D-46).
- [ ] Run again, it changes nothing and says the file exists.
- [ ] The parser accepts the default file and rejects, naming the first error in key order: a missing or unknown key, a wrong type, a non-integer number, an unknown mode, `version` other than `1`, `fleet_silence_minutes` outside 5 to 1440, `merge_hold_issue` not null and not a positive integer, an invalid pattern (empty, leading or trailing `/`, backslash, `.` or `..` segment) (D-46).
- [ ] The pattern matcher treats `*` as one segment, `**` as zero or more whole segments, everything else as literal; `**/migrations/**` matches `migrations/x.sql`. Exclusion matching ignores case; inclusion matching respects it (D-45, D-46).
- [ ] The floor is outside every door at any depth and in any case, even when the file lists those paths in `include`: `docs/CLAUDE.md`, `workstream/agents.md`, `docs/.claude/x.md` and `.Github/x.yml` are all outside (D-45).
- [ ] `fleet_app` and `reviewer_app` are parsed as `null` or an App slug (D-51).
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
- **Edge-Case Matrix:** empty file; valid JSON that is an array; `include` empty; pattern with a leading `/`; `merge_hold_issue` as a string, 0 or negative; duplicate keys (last wins); `1.0` as `version`.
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
- [ ] Any other file set gets the standard door. A pull request whose `changed_files` is 0, or 3,000 or more, gets no door; a rename counts once and both its paths are checked (D-47).
- [ ] Each of these alone fails the named condition: draft, closed, base not the default branch, `mergeable` false or unknown (`state`); a failed, pending or running check (`checks`); the newest trusted reviewer comment at the head commit saying `blocking` (`review`); an active hold (`hold`); a stale, bare or malformed request (`request`) (PRD AC-5, D-48, D-49).
- [ ] `checks` reads every page: a failed check run on the second page fails the condition (D-50).
- [ ] No checks at all passes `checks` (PRD AC-6).
- [ ] The standard door passes `review` only when the newest trusted reviewer comment at the head commit says `clear`; none, one at an earlier commit, or one from an App other than `reviewer_app` fails (PRD AC-11, D-49, D-51).
- [ ] A hold is active when `merge_hold_issue` is null, the issue is unreadable, or it is open with the label `merge-hold`; a closed issue or an unlabelled open issue is no hold.
- [ ] A standard door with mode `on` is evaluated as `shadow`, flagged in the decision (PRD AC-12).
- [ ] A door with mode `off` produces `nothing` for every reason, a stale request included. A no-door pull request produces `no-door` only when at least one door is not `off` (PRD AC-1, D-48).
- [ ] In `shadow`, a failed condition is `would-not-merge: <condition>`; in `on`, `not-merged: <condition>` (D-48).
- [ ] The decision lists every condition's result and names the first failure in the fixed order.

#### Business Rules

- One file outside a door sends the whole pull request to the owner (PRD BR-3).
- The decision layer reads no clock and makes no call.

#### Technical Notes

- `core/merge-gate/doors.ts`, `conditions.ts`, `decide.ts`, `snapshot.ts` (the snapshot type).
- Reviewer comment recognition: marker `<!-- code-review-agent:v1 run=… sha=… -->`, author `<reviewer_app>[bot]`, header `## Code review: **clear|blocking**`. Unrecognised means not reviewed (D-51).
- Condition names: `rules`, `request`, `files`, `state`, `checks`, `review`, `hold` (D-54); order: `rules` refusal, then `files`, `state`, `checks`, `review`, `hold`, `request` (specification §8.4, D-59).
- Fixture cases: `test/fixtures/merge-gate/cases/*.json`, one per case, with the expected outcome and failed condition.

#### Testing Requirements

- **Unit Tests:** one table-driven test over the fixture cases.
- **Integration Tests:** none (no I/O).
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** zero changed files; check conclusion `neutral`, `skipped`, `cancelled`, `timed_out`; commit status `error`; `blocking` then `clear` at the same commit (passes: newest wins); `clear` then `blocking` (fails); reviewer comment from `github-actions[bot]`; exactly 3,000 changed files.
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

Still pure: which comment is the request, whether it is answered, what the fallback may do, and how the answer is rendered and read back (specification §5.2 to §5.4, §8.2, §8.6). Also the hardening decided during implementation (D-60, D-62, D-63).

#### Acceptance Criteria

- [ ] The request is the newest comment whose first line starts with `/merge` and is not an owner note, from an account whose permission is `write`, `maintain` or `admin`; one from any other account is ignored (PRD AC-7, D-51).
- [ ] A well-formed request is `/merge <7 to 64 hex>` and nothing else, matched without regard to case. A stale, bare, non-hexadecimal or extra-argument request fails condition `request`, with the form to use, under the door's mode (D-48, D-58).
- [ ] A gate comment renders the marker of specification §5.3 on its first line and the body of §8.6; parsing a rendered comment returns the same fields.
- [ ] A comment marked `path=fleet` is trusted only from `<fleet_app>[bot]`; one marked `path=fallback` only from an account with write permission. `github-actions[bot]` is never trusted (D-51).
- [ ] Any trusted comment starting `<!-- merge-gate:v<N>` answers its request; a version other than `v1` is "answered, outcome unknown" and the fallback does nothing (D-53).
- [ ] Fleet path: a request already answered by a trusted gate comment yields "nothing to do".
- [ ] Fallback path: an unanswered request younger than `fleet_silence_minutes` yields `wait` with the minutes remaining, rounded up; at or past the threshold yields "evaluate" (PRD AC-14, D-58).
- [ ] Fallback path: a request answered with any outcome other than `error` from the fleet yields "nothing to do"; `error` from the fleet yields "evaluate" (PRD AC-15).
- [ ] Fallback path: the standard door and no-door yield `nothing` and no comment (PRD AC-15, D-55).
- [ ] An invalid rules file is answered once on the fleet path as `not-merged` with condition `rules` and door `none`; on the fallback path it is printed and nothing is posted. On the fleet path `fleet_app: null` is the same refusal (D-48, D-51).
- [ ] The comment states the path and, for the fallback, the reason it acted; it carries the protection notice when the protection read returned 403 or 404 (D-58).
- [ ] `/merge miss <reason>` and `/merge unrelated <reason>` are parsed as owner notes, not requests; one without a reason is ignored.

- [ ] Hardening carried from the S-001 and S-002 audits, in the existing S-001/S-002 modules:
  - a comment by `<reviewer_app>[bot]` whose first line is the reviewer marker for the head commit counts as a verdict even when its header is not recognised, and fails `review` on every door (D-60);
  - door selection counts distinct `filename` values; a count that differs from `changed_files` gives no door, and the detail names the mismatch instead of "no changed files" (D-62);
  - a pattern with an empty segment (`docs//x`) is invalid (D-63).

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
- **Edge-Case Matrix:** two requests, the newer stale; request edited after posting (read as it stands, timed from creation); `/merge` with a non-hex argument; marker inside a quoted block; uppercase sha (matches); a forged gate comment from a read-only collaborator; a `merge-gate:v2` answer.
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

The snapshot layer and the command (specification §6, §7, §8.1, §8.5, §13). This is where authority is decided from the credential (D-36). Also the S-003 audit decisions D-65 to D-69.

#### Acceptance Criteria

- [ ] With an App installation token the path is `fleet`; with a user token it is `fallback`; with neither the command exits 11 and posts nothing. No flag or environment variable changes the path.
- [ ] The rules file is read from the default branch; the pull request's copy is never requested (PRD AC-8).
- [ ] No rules file: the JSON line with outcome `nothing`, no comment, exit 0 (PRD AC-1).
- [ ] Documentation door `on`, all conditions hold: the merge call uses `merge_method=merge` and the head `sha`, the branch is deleted, and one `merged` comment is posted (PRD AC-4).
- [ ] Door `shadow`: one `would-merge` or `would-not-merge` comment, no merge call (PRD AC-9, without the score).
- [ ] A pull request that changes the rules file to `on` gets `no-door` and no merge call (PRD AC-8).
- [ ] A rejected merge call yields `not-merged: state` with GitHub's message; a failed branch delete is reported in the comment and the outcome stays `merged`.
- [ ] `mergeable: null` is re-read up to three times, then fails `state`; the delay is a parameter, tested in process (D-54).
- [ ] A GitHub error after the request was identified posts an `error` comment and exits 1; an error on any page of checks or statuses is never treated as "no checks" (D-50). Statuses come from the combined `commits/{sha}/status` endpoint, every page (D-61).
- [ ] Write access is read from the collaborator permission endpoint for the request author (D-51).
- [ ] Immediately before the merge call the comments are re-read; another trusted answer to the same request ends with `nothing`. A merge call answered "already merged" ends with `nothing` and no comment (D-58).
- [ ] With no `--repo`, the repository comes from `gh repo view --json nameWithOwner` in the working directory (D-54).
- [ ] No environment variable changes the path, the clock or the retry delay (D-54).
- [ ] Every run that exits 0 or 1 prints exactly one JSON line on stdout with the keys `marker`, `cli`, `outcome`, `door`, `sha`, `path`, `condition`, `detail`, and nothing else on stdout (D-54).
- [ ] A head branch in a fork is not deleted.

- [ ] Hardening carried from the S-003 audit, in the existing S-003 modules:
  - to find its earlier rules refusal the fleet accepts a `path=fleet` refusal with condition `rules` for the same request from any `[bot]` account (D-65);
  - on the fallback path `fleet_app: null` is a `rules` refusal: printed, nothing posted (D-66);
  - v1 marker fields are read in any order and the sha in any case; the gate writes the canonical form (D-67);
  - `/merge`, `miss` and `unrelated` are matched without regard to case (D-68);
  - a `merge` decision reported as `not-merged` must name the failed condition and GitHub's message; extras cannot override the outcome's condition otherwise;
  - details in the comment cannot create a mention or cross-reference (`@name`, `owner/repo#N`, `#N`) and carry no bidirectional or other control characters.
- [ ] The user manual's `evaluate` section states that a request, an owner note and a fallback run use a user token; an App token is the fleet's alone.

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
- **Edge-Case Matrix:** `gh` missing; 404 on the rules file versus 500; `changed_files` of 3,000; head moved between read and merge (409); hold issue 404; protection endpoint 403 and 404 (notice line); a failed check run on page 2; an answer that appears between read and merge.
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

Specification §8.7. The score is derived from comments and pull-request state and stored nowhere (D-42). Also the S-004 review fixes (D-54, D-70, D-71).

#### Acceptance Criteria

- [ ] A `would-merge` verdict is clean when its pull request merged at the same commit; a miss when the pull request was closed unmerged, merged at another commit, carries `/merge miss`, or its merge commit has a failed check run (a deploy workflow included) with no `/merge unrelated`. A miss is dated when it became known (D-52).
- [ ] The score counts clean verdicts whose merge came after the newest miss became known, with the date of the first such merge; several verdicts for one pull request and commit count once (D-52).
- [ ] After 29 clean verdicts a miss sets the score to zero, including a `/merge miss` posted late on an old verdict (PRD AC-10, D-52).
- [ ] 30 clean verdicts whose first is 10 days old: bar not met; exactly 14 times 24 hours: met; 15 days: met. Times are UTC (PRD AC-10, D-52).
- [ ] Each shadow comment carries the score line of specification §8.6 for its own door only; a score of 0 reads "0 clean" with no date (PRD AC-9, D-52).
- [ ] Meeting the bar changes no mode and merges nothing.
- [ ] Only comments created in the last 90 days count; an old verdict edited recently is excluded (D-52).

- [ ] Fixes carried from the S-004 review, in `core/merge-gate/evaluate.ts` and `comment.ts`:
  - a merge call with no answer, followed by a re-read showing the pull request merged at the sha sent, is `merged`, with the comment posted and the branch deleted; GitHub's "already merged" (405) stays `nothing` (D-70);
  - once a merge has succeeded, a failure to delete the branch, read protection or post the comment is reported on stderr and never turns the outcome into `error` (D-70);
  - any unexpected exception during `evaluate` still prints the one JSON line, outcome `error`, and exits 1 (D-54);
  - the branch delete never targets the repository's default branch;
  - the gate's own text, such as the hold issue's `#N` link, is not escaped; only untrusted text is;
  - the user manual's exit-code table covers `merge-gate evaluate`, and the manual says never to run it with `GITHUB_TOKEN` (D-71).

#### Business Rules

- A door is switched on by the owner only (PRD BR-6).

#### Technical Notes

- `core/merge-gate/score.ts` (pure, over a list of verdict records), plus the comment scan in `github.ts`.

#### Testing Requirements

- **Unit Tests:** classification table; ordering; reset; the two-week rule at 13, 14 and 15 days.
- **Integration Tests:** fake `gh`: a shadow evaluation with earlier verdicts across three pull requests.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** no earlier verdicts; a miss note and an unrelated note on the same pull request (miss wins); verdicts for both doors interleaved; a forged verdict from `github-actions[bot]` or a read-only collaborator.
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

Specification §8.8. Reading the hold is in S-002; this story sets it. Also the S-005 review fixes (D-73 to D-75).

#### Acceptance Criteria

- [ ] `after-run <sha> --run-url <url>` for a commit whose pull request carries a trusted `merged` gate comment adds the label `merge-hold` to the hold issue, reopens the issue if closed, and comments on the merged pull request with the run URL (PRD AC-13).
- [ ] For any other commit it prints "not a gate merge", changes nothing, and exits 0.
- [ ] Its comment starts with `<!-- merge-gate-hold:v1 sha=<sha> -->`; run twice for the same commit, it adds no second comment (D-58).
- [ ] With the label set, the next `evaluate` answers `not-merged: hold` (PRD AC-13).
- [ ] No code path removes the label, closes the issue, or opens a revert.
- [ ] With `merge_hold_issue` null, or a hold issue that is not found, it reports the reason and exits 1 (D-58).

- [ ] Fixes carried from the S-005 review, in `core/merge-gate/score.ts`, `github.ts` and `evaluate.ts`:
  - a merge-commit check run is a miss when it concluded other than `success`, `neutral` or `skipped`; every run is read (`filter=all`), so a failure re-run green still counts; `/merge unrelated` excuses it (D-73);
  - a gate comment that cannot be posted after a merge is retried up to three times, then the run exits 1 with the JSON line saying `merged` (D-74);
  - a GitHub error while reading the score keeps the verdict and prints `Score: unavailable (<reason>)`, never counted toward the bar (D-75);
  - after a merge call with no answer, the re-read is retried up to three times before `error`.

#### Business Rules

- The gate never clears a hold and never reverts (PRD FR-22, D-19).

#### Technical Notes

- `core/merge-gate/after-run.ts`; endpoints in specification §6.

#### Testing Requirements

- **Unit Tests:** gate-merge detection from comments.
- **Integration Tests:** fake `gh` for each criterion; a search of the call log for any label removal or revert.
- **Manual/UI Testing:** none.
- **Edge-Case Matrix:** commit with no pull request; commit with two pull requests; `--run-url` missing (exit 2); hold issue 404 (exit 1).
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

Specification §15.2 and §12; D-21, D-35, D-56, D-57. Also the S-006 review fixes (D-76 to D-79).

#### Acceptance Criteria

- [ ] The D-21 paragraph appears verbatim in `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `docs/tech.md`, `docs/system-overview.md`, `docs/workflow-chains.md` and `docs/product.md`, replacing the old rule there; `.kiro/steering/git-guard-notice.md` keeps its push rule and gains the paragraph (PRD AC-18, D-56).
- [ ] A parity test asserts the paragraph in each of those files and fails when one differs.
- [ ] The github-ops chore line, on three platforms, reads that only the user may merge, or the merge gate through a door the user has set to `on`; the other planner and github-ops statements that "only the user may merge" a specific pull request are unchanged (D-56).
- [ ] `AGENTS.md` § Hooks and `README.md` each gain a paragraph describing the gate and the new raw API block.
- [ ] A test runs the Claude Code `git-guard` against `dev-tasks merge-gate evaluate 12`, `init` and `after-run …` and gets no block; the same test confirms `gh pr merge`, `--admin`, `--auto` and the MCP merge tools into the default branch are still blocked (PRD AC-16).
- [ ] `git-guard.sh` blocks a session's `gh api` merge of a pull request into the default branch: `-X PUT` (or `--method PUT`) on `repos/<o>/<r>/pulls/<n>/merge`, and `gh api graphql` with the `mergePullRequest` or `enablePullRequestAutoMerge` mutation. The base is resolved like `gh pr merge` and the block fails closed when it cannot be. A raw merge into a non-default base is allowed (PRD AC-16, D-57).

- [ ] Fixes carried from the S-006 review, in `core/merge-gate/evaluate.ts`, `after-run.ts` and `bin/parse-args.ts`:
  - after a merge, the answer post is retried only after a network error or a 5xx, and each retry first re-reads the comments and stops if a trusted `merged` answer to the same request is already there (D-76);
  - only a GitHub read error makes the score `unavailable`; any other exception is the normal `error` answer (D-77);
  - `after-run` strips a trailing `#fragment` from the run URL before checking it (D-78);
  - `after-run` on an App token with `fleet_app: null` prints the reason and exits 1 (D-79).

#### Business Rules

- A session never merges and never changes the gate's rules or mode (D-21).

#### Technical Notes

- Each `.template` twin is edited by hand to match; no generator exists (research Q3).
- The Kiro guard is not changed here (#369, D-43); #369 also covers the raw API merge block.
- The raw API block reuses the base resolution and fail-closed path of the `gh pr merge` check; it does not touch the gate command's allow path.

#### Testing Requirements

- **Unit Tests:** the parity test; the guard test using `test/fixtures/git-guard/bin/gh`.
- **Integration Tests:** `test/integration/install-parity.test.ts` still passes.
- **Manual/UI Testing:** read the eight files once for sentences left contradicting the paragraph.
- **Edge-Case Matrix:** a `git-guard` input that chains the gate command with `gh pr merge` is still blocked; `gh api -XPUT`, `--method=PUT`, a URL with a leading `/`, and the merge endpoint inside quoted heredoc text that never runs (allowed).
- **Acceptance-Criteria Mapping:** each criterion to a named test in `test/unit/merge-gate-rule-parity.test.ts` and `test/unit/git-guard-merge-gate.test.ts`.

#### Implementation Steps

1. Write the parity test and the guard test (both fail or pass as expected).
2. Edit the eight files, the Kiro notice, the github-ops chore line and the two descriptive paragraphs.
3. Add the raw API merge block to `git-guard.sh` until the guard test passes.
4. Update `test/unit/parallel-lanes-field-lessons.test.ts` only if it pins wording this story changes.

#### Files to Create/Modify

- The eight files above, `.kiro/steering/git-guard-notice.md`, `README.md` - rule text
- `test/unit/merge-gate-rule-parity.test.ts`, `test/unit/git-guard-merge-gate.test.ts` - new
- `.claude/hooks/git-guard.sh` - raw API merge block (D-57)
- `.claude/agents/github-ops.md`, `.github/agents/github-ops.agent.md`, `.kiro/agents/github-ops.md` - chore line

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
- [ ] `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when `.dev-tasks/merge-gate.json` exists, with a user token, never an App token (D-68, §7); the evidence line gains `gate: <outcome>`.
- [ ] `references/coordinator.md`: a "Merged without you" section follows "Waiting on you" in the brief, one line per gate merge since the last brief, omitted when empty (PRD AC-19); a refused or no-door pull request stays under "Waiting on you" with the gate's reason.
- [ ] `references/coordinator.md`: danny runs `dev-tasks merge-gate evaluate <pr>` once when a request has had no answer for 30 minutes, and never after a refusal; danny reports every hold and every fallback merge, and clears a hold only after diagnosing the red run or on the owner's word.
- [ ] `references/coordinator.md` and `references/worker.md`: only the owner posts `/merge miss` and `/merge unrelated`; a worker never posts `/merge` on its own pull request and never runs the gate.
- [ ] `references/shared-state.md` lists a `GATE` log kind.
- [ ] A test asserts each of these statements, and `test/unit/parallel-lanes-field-lessons.test.ts` is updated where it pins the old owner-only wording (D-56).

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
- `test/unit/parallel-lanes-field-lessons.test.ts` - updated pins

#### Recorded during implementation

The owner's decisions D-88 to D-91 refine these criteria; S-009 carries the wording fixes. danny asks whenever the rules file exists on `main` unless it parses and sets every door to `off` (D-89), never about her own pull requests (D-90), and waits for the gate's answer before sending the owner the merge request. A fleet `error` answer also triggers the single fallback run (PRD FR-29). Neither a `/merge` nor the fallback runs while the `production-infra` lock is held or `main` is red (D-88). Only a pull request danny asked about that merged without a gate comment is reported (D-91). The owner's decision D-93 refines the lock wording: the gate does not read the lanes lock, so a `/merge` posted before the lock can still be answered and merged during it, and for a production window the owner sets the merge hold; danny reports a red `main` with no hold and does not set it (`references/coordinator.md`).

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
- [ ] It covers: `init`; adding the consumer's own deploy-script and other one-way patterns to `always_outside`, since none ships by default (D-64); setting `fleet_app` and `reviewer_app` and checking that `fleet_app` matches the author of the fleet's first gate comment (D-51); creating and pinning the hold issue and the `merge-hold` label; the fleet rules (pointing to the fleet's documentation); setting a door to `shadow`; reading verdicts and the score; `/merge miss` and `/merge unrelated`; switching a door on and off by pull request; clearing a hold; the local fallback.
- [ ] It states the limits: requests and fallback runs need a user token (§7); never run `evaluate` with a workflow's `GITHUB_TOKEN` (D-71); a GitHub issue URL in a file name can create a cross-reference (D-72); when posting the answer fails, the JSON line's outcome is the one to trust, and a merged pull request without a gate comment is reported to the owner (D-74); the fleet passes the workflow run's own URL (`workflow_run.html_url`) to `after-run` (D-78); single identity, Kiro and Copilot guards including the raw API merge (#369), no server-side protection required, the 90-day score window.
- [ ] It lists the two checks to run on the first consumer before any door is `on` (path detection, App-token merge starts workflows) with a place to record the result.
- [ ] `CHANGELOG.md` has the release entry; `docs/roadmap.md` row for release 1 is updated by the delivering run.
- [ ] The S-008 review fixes: the lanes files state D-88 to D-91 in one wording; the CHANGELOG lanes entry names the fleet-`error` fallback trigger; tests pin the `error` trigger, the lock and red-`main` deferral of both the request and the fallback, the own-pull-request rule and the D-91 report scope.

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

#### Recorded during implementation

The owner's decisions D-92 to D-94 refine these criteria. The fleet's `workflow_run` rule goes on a fleet endpoint of its own with the bot guard off, because the gate's own merge starts that run as the fleet's bot (D-92); check 5 of "Before any door is on" confirms that a red run after a gate merge sets the hold. The rule calls `after-run` for the conclusions `failure`, `timed_out` and `startup_failure`, not `cancelled` (D-94). The score's miss rule (D-73) is unchanged.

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
