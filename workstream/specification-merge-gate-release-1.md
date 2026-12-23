# Specification: merge-gate, release 1

> **Status: v1.12, amended during implementation with the owner's decisions D-59 to D-94 (2026-12-21 to 2026-12-23).** v1.2 was approved by @llipe on 2026-12-21; v1.1 on 2026-12-20.

## Changelog

| Version | Date       | Summary                                                                                              | Author                    |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| 1.12 | 2026-12-23 | PRD-level rollup audit (RU-4, RU-6, RU-10): the fleet's `after-run` rule calls for conclusions `failure`, `timed_out` and `startup_failure`, not `cancelled` (§9, D-94); §2 cites PRD v1.4 and decisions D-01 to D-94; §8.6 and §8.9 show the comment's extra lines and `init`'s `fleet_app` and `reviewer_app` steps. The decision row for D-94 is in §18. | @llipe / planner |
| 1.11 | 2026-12-23 | S-009 audit resolved with D-92 (failed-run events reach `after-run` past the fleet's bot guard) and D-93 (production windows and a red `main` without a hold). | @llipe / planner |
| 1.10 | 2026-12-22 | S-008 audit resolved with D-88 to D-91 and the developer's recorded calls (§15.3): when danny asks, the fleet-`error` fallback, the lock and red-`main` deferral, own pull requests, and the scope of the merged-without-comment report. | @llipe / planner |
| 1.9 | 2026-12-22 | S-007 closed with D-84 to D-87: the github-ops merge-authority wording carries the gate exception (D-84); the closing rule is a green regression corpus, later findings are limits (D-85); the raw API block adds a text backstop beside its parser (D-86) with no later-method override (D-87). | @llipe / planner |
| 1.8 | 2026-12-22 | S-007 audits resolved with D-80 to D-83: the raw API block reads command text like the `gh pr merge` check, so text naming a REST merge into the default branch is blocked (§12, D-81) and text naming a GraphQL merge is always blocked (§12, D-80); other API writes are a follow-up (D-82); old merge wording outside the §15.2 list is updated (§15.2, D-83). | @llipe / planner |
| 1.7 | 2026-12-22 | S-006 audit resolved with D-76 to D-79: post retry only on a network error or 5xx, with a re-read for a duplicate first (§8.5, D-76); score unavailable only for a GitHub read error (§8.7, D-77); `after-run` strips a URL fragment (§8.8, D-78) and refuses an App token when `fleet_app` is null (§8.8, D-79). | @llipe / planner |
| 1.6 | 2026-12-22 | S-005 audit resolved with D-73 to D-75: a failed merge-commit run is any conclusion but success, neutral or skipped, over all runs (§8.7, D-73); post retried, exit 1 if it fails after a merge (§8.5, D-74); score unavailable on a read error (§8.6, §8.7, D-75); §9 failure handling aligned with D-74. `path` is `null` when the run fails before the credential is read (§6); a miss with several reasons is dated by the earliest (§8.7). | @llipe / planner |
| 1.5 | 2026-12-21 | S-004 audit resolved with D-70 to D-72: merge reported after a lost answer (§8.5, D-70); `GITHUB_TOKEN` and issue-URL risks recorded (§16, D-71, D-72). | @llipe / planner |
| 1.4 | 2026-12-21 | S-003 audit resolved with D-65 to D-69: rules refusal dedupe (§8.1, D-65); fallback refuses on `fleet_app: null` (§5.1, D-66); tolerant v1 marker read (§5.3, D-67); `/merge` keyword without regard to case (§5.2, §5.4, D-68); parity scope (§14, D-69); requests and fallback runs use a user token (§7). | @llipe / planner |
| 1.3 | 2026-12-21 | Implementation findings resolved with D-59 to D-64: condition order is §8.4 (§8.4, D-59); a marked reviewer comment with an unrecognised header fails `review` (§8.4, D-60); statuses from the combined endpoint (§6, §8.4, D-61); distinct file names counted (§8.3, D-62); empty-segment patterns invalid (§5.1, D-63); no default deploy-script pattern (§5.1, D-64). | @llipe / planner |
| 1.2 | 2026-12-20 | Resolves the verifier's Design Mode findings A-1 to A-27 (`workstream/test-plan-merge-gate-release-1.md`) with D-45 to D-58: floor at any depth (§5.1), pattern and validation rules (§5.1), named trusted Apps and write permission (§5.1, §5.3, §7), decision order (§8.1, §8.2), empty and very large pull requests (§8.3), newest review verdict and paged checks (§8.4), race re-check (§8.5), score timing (§8.7), `after-run` marker (§8.8), output contract (§6), `git-guard` blocks the raw merge API (§12, §15.2), rule-text files (§15.2). | @llipe / product-engineer |
| 1.1 | 2026-12-20 | Approved by @llipe as written. The `/merge <sha>` request form is recorded as D-44. | @llipe / product-engineer |
| 1.0     | 2026-12-20 | Initial draft from the HOW-phase interview. Decisions D-29 to D-43 in `workstream/decisions-merge-gate.md`. | @llipe / product-engineer |

## 1. Executive Summary

The merge gate is one evaluator in the dev-tasks CLI: `dev-tasks merge-gate init | evaluate | after-run` (D-33, D-39). The agent fleet runs that same command with its GitHub App credential when a `/merge` comment arrives; a session runs it as the fallback. The command decides which rules apply from the credential it holds (D-36), reads its rules from `.dev-tasks/merge-gate.json` on the default branch (D-38), and writes its answer as one marked pull-request comment (D-37). Release 1 covers PRD FR-1 to FR-38 with the standard door limited to shadow mode.

## 2. Reference Documents

- PRD: `docs/requirements/prd-merge-gate.md` v1.4.
- Decisions: `workstream/decisions-merge-gate.md` (D-01 to D-94).
- Research: `workstream/research-merge-gate.md` v1.0.
- Fleet brief: `workstream/brief-fleet-merge-gate.md`.
- `docs/tech.md`: package map, canonical scripts, exit codes; `SIMPLICITY.md`; `TESTING.md`.

## 3. Affected Repositories

| Repository                    | Role                      | Scope of Changes                                                                                                                                                              |
| ----------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `llipe/dev-tasks`             | Owns the gate             | New `core/merge-gate/` module and `merge-gate` subcommand; fixtures and tests; reworded merge rule; `parallel-lanes` changes; manifest entry; runbook; README and CHANGELOG. |
| `llipe/dev-tasks-agent-fleet` | Runs the gate             | Webhook rules for `/merge` and failed default-branch runs; a job image with Node and the pinned CLI; panel run record. Specified in its own PRD from the brief.              |
| Consumer (first: `llipe/riel`) | Configures the gate       | `.dev-tasks/merge-gate.json`, the merge-hold issue and label, the fleet rules. No code.                                                                                       |

## 4. System Architecture

The diagram shows the two callers, the one evaluator, and what each reads and writes.

```mermaid
flowchart LR
    subgraph Consumer repository on GitHub
        PR[Pull request and its comments]
        RF[.dev-tasks/merge-gate.json on default branch]
        HI[Merge-hold issue and label]
        CK[Checks on head and merge commits]
    end
    subgraph Fleet
        WH[Webhook rules] --> JOB[Job: Node + pinned CLI, App token]
    end
    subgraph Session
        S[Coordinator or session, user token]
    end
    S -- "/merge sha comment" --> PR
    PR -- issue_comment --> WH
    CK -- workflow_run failed --> WH
    JOB --> EV[dev-tasks merge-gate evaluate / after-run]
    S -- "fallback" --> EV
    EV -- reads --> RF
    EV -- reads --> PR
    EV -- reads --> CK
    EV -- reads and sets --> HI
    EV -- "comment, merge, delete branch" --> PR
```

The evaluator has two layers (D-33):

- **Snapshot layer** (`core/merge-gate/github.ts`): every GitHub read and write, through the existing `GhRunner` (`core/migrate-projects/gh.ts`), REST only.
- **Decision layer** (pure functions): rules parsing, door selection, conditions, score, comment rendering. It takes a snapshot and returns a decision. It makes no call and reads no clock except the `now` it is given.

PRD BR-5 holds because both callers run the same decision layer (D-33). The fixture set in §14 pins its behaviour across versions.

## 5. Data Model & Database Design

There is no database. Three records exist, all in the consumer repository on GitHub.

```mermaid
erDiagram
    RULES_FILE ||--|{ DOOR : defines
    RULES_FILE ||--o| HOLD_ISSUE : names
    PULL_REQUEST ||--o{ REQUEST_COMMENT : receives
    REQUEST_COMMENT ||--o| GATE_COMMENT : "answered by"
    PULL_REQUEST ||--o{ OWNER_NOTE : receives
    DOOR {
        string name "documentation | standard"
        string mode "off | shadow | on"
        string[] include "documentation only"
    }
    RULES_FILE {
        int version "1"
        string[] always_outside
        int fleet_silence_minutes
        int merge_hold_issue
    }
    GATE_COMMENT {
        int request "request comment id"
        string door
        string sha "40 hex"
        string outcome
        string path "fleet | fallback"
    }
    OWNER_NOTE {
        string kind "miss | unrelated"
        string reason
    }
```

### 5.1 Rules file (D-38)

Path: `.dev-tasks/merge-gate.json`. `init` writes exactly this:

```json
{
  "version": 1,
  "doors": {
    "documentation": {
      "mode": "off",
      "include": ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"]
    },
    "standard": { "mode": "off" }
  },
  "always_outside": [
    "docs/runbooks/**",
    "docs/adr/**",
    "docs/tech.md",
    "docs/product.md",
    "DESIGN.md",
    "TESTING.md",
    "infra/**",
    "**/migrations/**"
  ],
  "fleet_silence_minutes": 30,
  "merge_hold_issue": null,
  "fleet_app": null,
  "reviewer_app": null
}
```

Rules:

- **Layout.** `init` writes this object serialised with two-space indentation and a final newline; the block above shows its meaning, not its byte layout (D-46).
- **Built-in floor.** The evaluator always treats these as outside every door, whatever the file says, at any depth: a path with a segment named `CLAUDE.md` or `AGENTS.md`, or with a segment `.claude`, `.github`, `.kiro` or `.dev-tasks` (PRD FR-4, FR-8; D-45). The floor is code, not data, so no edit to the file can remove it.
- **One list.** One-way paths (PRD FR-9) are entries of `always_outside`. There is no second list.
- **Patterns.** Repository-relative, `/`-separated. `*` matches within one path segment, `**` matches zero or more whole segments, everything else is literal (D-46). Matching that keeps a file out of a door (the floor and `always_outside`) ignores case; matching that lets a file in (`include`) respects case (D-45). A pattern is invalid when it is empty, starts or ends with `/`, contains a backslash, or has an empty, `.` or `..` segment (D-46, D-63). The matcher is about 30 lines in `core/merge-gate/patterns.ts`; no dependency is added (`SIMPLICITY.md`).
- **Validation (D-46).** Every key is required. `version` is the integer `1`; each `mode` is `off`, `shadow` or `on`; `include` and `always_outside` are arrays of valid patterns; `fleet_silence_minutes` is an integer from 5 to 1440; `merge_hold_issue` is `null` or a positive integer; `fleet_app` and `reviewer_app` are `null` or a GitHub App slug. Errors are reported in key order (`version`, `doors`, `always_outside`, `fleet_silence_minutes`, `merge_hold_issue`, `fleet_app`, `reviewer_app`), then unknown keys; the first is named. Duplicate keys follow `JSON.parse`: the last wins. An invalid file is never replaced by defaults; how it is answered is §8.1.
- **Deploy scripts.** No default pattern names deploy scripts; layouts differ too much. PRD FR-9 is met by the consumer adding its own patterns to `always_outside`, which the runbook asks for (D-64).
- **Trusted Apps (D-51).** `fleet_app` names the App whose `[bot]` account may post fleet answers; `reviewer_app` names the App whose `[bot]` account may post review verdicts. `null` trusts no App for that role. On the fleet path, `fleet_app: null` is a `rules` refusal; on the fallback path it is too, printed and not posted, because without a named fleet App a fleet refusal cannot be told from silence (D-66).
- **Absent file.** No gate: `evaluate` prints its JSON line with outcome `nothing`, writes no comment, exits 0 (PRD FR-2, AC-1).
- **`merge_hold_issue: null`.** Counts as an active hold (D-40). A door cannot merge until the owner has created the issue.

### 5.2 Request comment (D-18, D-44, D-58)

A comment whose first line starts with `/merge` followed by a space or the end of the line, and is not an owner note (§5.4). Its author must have write permission on the repository: `GET /repos/{o}/{r}/collaborators/{user}/permission` answers `admin`, `maintain` or `write` (D-51). A comment from anyone else is ignored.

A well-formed request is `/merge <sha>` and nothing else, where `<sha>` is 7 to 64 hexadecimal characters; the keyword and the sha are compared without regard to case (D-68). Whether it names the current head commit is condition `request` (§8.4), so a stale, bare or malformed request is answered like any other failed condition, under the door's mode (D-48). An edited request is read as it now stands; the fallback's timing uses its creation time.

The commit is written in the request because GitHub's REST API does not expose when a commit was pushed, so "a push after the comment" (PRD FR-15) cannot be read back reliably. Naming the commit makes the request cover one commit by construction.

### 5.3 Gate comment (D-37)

First line, hidden:

```
<!-- merge-gate:v1 request=<comment id> door=<documentation|standard|none> sha=<40 or 64 hex> outcome=<outcome> path=<fleet|fallback> -->
```

`outcome` is one of `merged`, `not-merged`, `would-merge`, `would-not-merge`, `no-door`, `error`. For a `rules` refusal `door` is `none`. The visible body follows §8.6.

Trust (D-51): a comment marked `path=fleet` counts only from `<fleet_app>[bot]`; one marked `path=fallback` only from an account with write permission. Versions (D-53): any trusted comment whose first line starts with `<!-- merge-gate:v<N>` counts as an answer to its `request=`; only `v1` fields are read, in any order and with the sha in any case, and any other version is "answered, outcome unknown". The gate always writes the canonical form above (D-67).

### 5.4 Owner note (D-41)

A comment whose first line is `/merge miss <reason>` or `/merge unrelated <reason>` (words matched without regard to case, D-68), from an account with write permission (D-51). An App account (`[bot]`) never has write permission for requests, notes or fallback answers, so these are posted with a user token. The reason is required; one without a reason is ignored.

### 5.5 Merge hold (D-40)

Active when any of these is true: `merge_hold_issue` is `null`; the issue cannot be read; the issue is open and carries the label `merge-hold`. A closed issue, or an open issue without the label, is no hold.

## 6. API Design

The interface is the CLI. Unknown flags exit 2 before any work, as for every command (`test/unit/cli-flags.test.ts`).

| Command                                                  | Purpose                                                                 | Flags                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| `dev-tasks merge-gate init`                              | Write the rules file if absent; print the remaining setup steps.        | none                                 |
| `dev-tasks merge-gate evaluate <pr>`                     | Answer the newest request on the pull request.                          | `--repo <owner/name>` (default: `gh repo view --json nameWithOwner` in the working directory) |
| `dev-tasks merge-gate after-run <sha> --run-url <url>`   | Set the hold if `<sha>` is a gate merge whose default-branch run failed. | `--repo`, `--run-url`                |

Exit codes (`core/exit-codes.ts`):

| Code | Meaning                                                                                       |
| ---- | --------------------------------------------------------------------------------------------- |
| 0    | The command did its job: answered (any outcome), had nothing to answer, or has no gate.       |
| 1    | An error of its own. Where a request was identified, an `error` comment was posted first.     |
| 2    | Invalid usage.                                                                                |
| 11   | `gh` missing or not authenticated.                                                            |

Every run of `evaluate` that exits 0 or 1 prints exactly one JSON line on stdout and nothing else there (D-54):

```json
{"marker":"merge-gate:v1","cli":"<version>","outcome":"<outcome>","door":"<door or null>","sha":"<head or null>","path":"<fleet, fallback, or null before the credential is read>","condition":"<name or null>","detail":"<text>"}
```

`outcome` is one of the six comment outcomes, or `nothing` (no gate, door `off`, already answered, fallback with no door) or `wait` (fallback before fleet silence). Condition names are `rules`, `request`, `files`, `state`, `checks`, `review`, `hold`. Human-readable lines go to stderr.

GitHub endpoints used, all REST through `gh api`:

| Use                    | Endpoint                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Path detection         | `GET /installation/repositories?per_page=1`, then `GET /user`                              |
| Repository and default branch | `GET /repos/{o}/{r}`                                                                 |
| Rules file             | `GET /repos/{o}/{r}/contents/.dev-tasks/merge-gate.json?ref=<default branch>`              |
| Pull request           | `GET /repos/{o}/{r}/pulls/{n}`, `.../pulls/{n}/files` (paged, 100 per page)                 |
| Write permission       | `GET /repos/{o}/{r}/collaborators/{user}/permission`                                        |
| Comments               | `GET /repos/{o}/{r}/issues/{n}/comments` (paged)                                           |
| Checks                 | `GET /repos/{o}/{r}/commits/{sha}/check-runs?per_page=100` and `.../commits/{sha}/status?per_page=100` (combined: newest status per context), every page (D-50, D-61) |
| Hold                   | `GET /repos/{o}/{r}/issues/{h}`; `POST .../issues/{h}/labels`; `PATCH .../issues/{h}`       |
| Protection notice      | `GET /repos/{o}/{r}/branches/{default}/protection`                                          |
| Merge                  | `PUT /repos/{o}/{r}/pulls/{n}/merge` with `merge_method=merge` and `sha=<head>`             |
| Branch delete          | `DELETE /repos/{o}/{r}/git/refs/heads/{branch}`                                             |
| Answer                 | `POST /repos/{o}/{r}/issues/{n}/comments` (body from a temporary file)                     |
| Score                  | `GET /repos/{o}/{r}/issues/comments?since=<90 days ago>` (paged), then filtered by creation time (D-52) |
| Gate merge lookup      | `GET /repos/{o}/{r}/commits/{sha}/pulls`                                                    |

## 7. Authentication & Authorization Design

- **Path from credential (D-36).** `GET /installation/repositories` succeeds only for a GitHub App installation token: that is the fleet path. If it fails and `GET /user` succeeds, the credential is a user token: that is the fallback path. If both fail, exit 11. No flag or environment variable selects the path, and none sets the clock or the retry delay (D-54).
- **Who may ask.** Write permission on the repository, read from the collaborator permission endpoint (§5.2, D-51). The fleet's webhook rule filters on `author_association` before starting a job (D-30); the evaluator checks permission itself and does not rely on the rule.
- **Which Apps are trusted.** Only the two named in the rules file (§5.1, D-51). Any other App, `github-actions[bot]` included, can neither answer for the fleet nor give a review verdict.
- **User token for requests and fallback runs.** An App account (`[bot]`) never counts as having write permission for a request, an owner note or a fallback answer (§5.2, §5.4). A coordinator posts `/merge` and runs the fallback with a user token; only the fleet uses an App token.
- **Single identity (D-16).** Where every session shares the owner's account, a session can post a request, an owner note, or a forged gate comment. The gate cannot detect this. The conditions in §8.4 are read from GitHub state and not from comments, so a forged comment cannot make an unqualified pull request merge; it can only distort the shadow score or suppress a fallback. This is stated in the runbook.

## 8. Business Logic Implementation

### 8.1 `evaluate` sequence (D-48)

The state diagram shows the order of decisions and where each outcome leaves. A door set to `off` produces no comment for any reason.

```mermaid
stateDiagram-v2
    [*] --> Rules
    Rules --> NoGate: file absent
    Rules --> RulesRefusal: file invalid, or fleet path with fleet_app null
    Rules --> Request: file valid
    Request --> Nothing: no request, already answered, or fallback may not act
    Request --> Wait: fallback path and fleet not yet silent
    Request --> Door
    Door --> Nothing: door mode off, or every door off for a no-door PR
    Door --> NoDoor: floor, always-outside, no files, or 3000 or more files
    Door --> Conditions
    Conditions --> Refuse: a condition fails
    Conditions --> Verdict: all hold, mode shadow
    Conditions --> Merge: all hold, mode on
    Merge --> Refuse: merge API rejects
    Merge --> Nothing: another answer appeared, or already merged
    NoGate --> [*]
    RulesRefusal --> [*]
    Nothing --> [*]
    Wait --> [*]
    NoDoor --> [*]
    Refuse --> [*]
    Verdict --> [*]
    Merge --> [*]
```

- **Rules refusal.** On the fleet path only, one `not-merged` comment with condition `rules`, door `none`, naming the first validation error; not repeated for the same request. To find its earlier refusal the fleet accepts a `path=fleet` refusal with condition `rules` for that request from any `[bot]` account, since `fleet_app` may be unreadable (D-65). On the fallback path the error is printed and nothing is posted.
- **No door.** On the fleet path, a `no-door` comment when at least one door is not `off`; nothing when every door is `off`. On the fallback path, nothing is posted (PRD FR-31).
- **Refuse and Verdict.** In `on`, a failed condition is `not-merged: <condition>`; in `shadow` it is `would-not-merge: <condition>` (PRD FR-23).

### 8.2 Request selection

1. Take the newest comment that is a request by form and author (§5.2). None: `nothing`.
2. Look for a trusted answer to it (§5.3), any marker version:
   - fleet path: an answer exists → `nothing` (idempotent);
   - fallback path: an answer exists → act only if it is `v1`, its outcome is `error` and its path is `fleet` (PRD FR-29, FR-30; D-53); otherwise `nothing`.
3. No answer:
   - fleet path: continue;
   - fallback path: continue when the request is at least `fleet_silence_minutes` old; otherwise `wait`, printing the minutes remaining, rounded up (D-58).
4. Whether the request names the current head commit is condition `request` (§8.4).

### 8.3 Door selection (PRD FR-6, D-47)

Changed files are the `filename` of every entry, plus `previous_filename` for renames; a rename counts once toward the limit. In order:

1. the pull request's `changed_files` is 0, or 3,000 or more (the files API stops at 3,000), or the number of distinct `filename` values read differs from `changed_files`: no door, naming the reason (D-62);
2. any file matching the floor or `always_outside`: no door, naming the first such file;
3. every file matching `doors.documentation.include`: documentation door;
4. otherwise: standard door.

Then apply the mode (§8.1). In release 1 a standard door set to `on` is evaluated as `shadow`, and the comment says so (PRD FR-27, AC-12).

### 8.4 Conditions (PRD FR-10 to FR-12)

Checked in this order (D-59); the first failure is the named one, and the comment lists all results. A `rules` refusal (§8.1) comes before all of them.

| #   | Name      | Passes when                                                                                                                                                                              |
| --- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `files`   | Door selection assigned a door.                                                                                                                                                          |
| 2   | `state`   | The pull request is open, not a draft, its base is the default branch, and `mergeable` is `true`. `null` is re-read up to three times, five seconds apart, then fails.                  |
| 3   | `checks`  | Every check run on the head commit, over every page, is `completed` with conclusion `success`, `neutral` or `skipped`, and the newest status of every context (combined endpoint) is `success` (D-61). No checks at all passes. An error reading any page is an `error` answer (D-50). |
| 4   | `review`  | The newest trusted reviewer comment for the head commit does not say `blocking`. For the standard door it must exist and say `clear` (D-49).                                            |
| 5   | `hold`    | No merge hold is active (§5.5).                                                                                                                                                          |
| 6   | `request` | The request is well formed and its sha is a prefix of the head commit, without regard to case (§5.2). A bare `/merge` fails with the form to use.                                       |

The reviewer's comment is recognised by its marker `<!-- code-review-agent:v1 run=… sha=… -->`, the author `<reviewer_app>[bot]` (D-51), and its header `## Code review: **clear|blocking**` (research Q7). A comment with that author and the marker for the head commit is a verdict even when its header is not recognised; as the newest verdict it fails `review` on every door (D-60). `review` is listed as its own condition so a refusal can name it; for the documentation door it is the PRD's FR-12 and adds nothing to FR-10's five.

### 8.5 Merge (PRD FR-18)

Immediately before the call, re-read the pull request's comments; if another trusted answer to the same request has appeared, end with `nothing` (D-58). Then `PUT .../merge` with `merge_method=merge` and `sha=<head>`. GitHub rejects the call if the head moved, which closes the gap between reading and merging. A call answered "already merged" (405) ends with `nothing` and no comment. A call that gets no answer is followed by a re-read; if the pull request is merged at the sha the gate sent, the outcome is `merged` (D-70). Once the merge succeeded, a failure to delete the branch, read protection or post the comment is reported but never changes the outcome to `error` (D-70). The post is retried up to three times, only after a network error or a 5xx; before each retry the comments are re-read, and the retries stop if a trusted `merged` answer to the same request is already there (D-76). If it still fails, the run exits 1 with the JSON line saying `merged` (D-74). After a merge call with no answer, the re-read is retried up to three times before the run answers `error`. On success, delete the head branch when it lives in the same repository. A rejected merge is `not-merged: state` with GitHub's message. A failed branch delete is reported in the comment and does not change the outcome.

### 8.6 Comment body

```
**Merge gate: <outcome in words>** · <door> door · `<sha7>` · <fleet | local fallback: reason>

<detail: `<failed condition>: <that condition's detail>`, or the outcome's own detail>
<if the standard door is on, in release 1> The standard door is set to on and is evaluated as shadow in release 1.

| Condition | Result |
| --------- | ------ |
| files     | pass   |
| …         | …      |

<shadow only> Score, <door> door: <n> clean since <date>. Bar: 30 clean over 14 days. <met | not met>.
<shadow only, when no clean verdict counts> Score, <door> door: 0 clean. Bar: 30 clean over 14 days. <met | not met>.
<shadow only, when the score cannot be read (D-75)> Score: unavailable (<reason>).
<if protection read returns 403 or 404> Note: no server-side protection found, or not readable with this credential.
<if the head branch could not be deleted after a merge (§8.5)> Note: the head branch was not deleted: <GitHub's message>.
```

The detail line and the standard-door notice are the gate's own text. The score line has the dated form and the `0 clean.` form, as `core/merge-gate/comment.ts` writes them.

### 8.7 Shadow score (D-42, PRD FR-24 to FR-26)

Computed on every shadow verdict, per door, from comments created in the last 90 days (D-52). Times are UTC.

1. Collect trusted gate comments with outcome `would-merge` for the door. Keep the newest per pull request and commit.
2. Classify each:
   - **miss** when the pull request was closed unmerged; or it merged at a different head commit; or it carries `/merge miss`; or a check run on its merge commit, over all runs including re-runs, concluded other than `success`, `neutral` or `skipped` and it carries no `/merge unrelated` (D-73). A miss with several reasons is dated by the earliest. A deploy that runs as a GitHub Actions workflow on the merge commit is such a check run. A miss is dated when it became known: the close, the merge, the `/merge miss` comment, or the failed run's completion;
   - **clean** when it merged at the verdict's commit and is not a miss;
   - **pending** otherwise (still open).
3. The score is the number of clean verdicts whose merge came after the newest miss became known, with the date of the first such merge. With no miss, all clean verdicts count.
4. A GitHub error while reading the score leaves the verdict standing; the score line reads `Score: unavailable (<reason>)`, which never counts toward the bar (D-75). Any other exception is the normal `error` answer (D-77).
5. The bar is met when the score is 30 or more and that first date is at least 14 times 24 hours before now.

Meeting the bar changes no mode (PRD FR-26).

### 8.8 `after-run` (PRD FR-21, D-58)

0. Strip a trailing `#fragment` from the run URL, then check it; a URL that is still unsafe exits 2 before any call (D-78). On an App token with `fleet_app: null`, print the reason and exit 1 (D-79).
1. Find the pull requests for `<sha>`. If none carries a trusted gate comment with outcome `merged`: print "not a gate merge", exit 0.
2. If `merge_hold_issue` is `null`, or the issue is not found: print the reason, exit 1.
3. Add the `merge-hold` label to the hold issue (reopening it if closed). If the merged pull request has no comment starting `<!-- merge-gate-hold:v1 sha=<sha> -->`, post one with the run URL and the sentence that gate merges are held until the hold is cleared.
4. It never removes the label and never reverts (PRD FR-22).

The command does not check that the run failed; the caller invokes it only for a failed run. Running it twice adds no second comment.

### 8.9 `init`

Writes §5.1's content when the file is absent and prints the setup steps of `MERGE_GATE_SETUP_STEPS` (`core/merge-gate/init.ts`): create and pin the merge-hold issue, create the `merge-hold` label, put the issue number in `merge_hold_issue` and the fleet's and the reviewer's GitHub App slugs in `fleet_app` and `reviewer_app` (D-51), add the fleet rules, open the pull request. If the file exists it changes nothing and says so.

## 9. Integration Details

- **Fleet.** Two webhook rules: `issue_comment` whose body starts with `/merge ` in any letter case (D-68) → `evaluate <pr>`; `workflow_run` completed with conclusion `failure`, `timed_out` or `startup_failure` on the default branch → `after-run <head sha> --run-url <url>`; `cancelled` is not a trigger, because it is usually a newer push superseding the run (D-94). The job exports the App installation token as `GH_TOKEN` and runs `npx @llipe.com/dev-tasks@<pinned> merge-gate …` (D-34). If the job fails before the CLI can post, the fleet posts an `error` comment in §5.3's form so the fallback can recognise a broken fleet.
- **Failure handling.** `evaluate` retries only the `mergeable` re-read, and after a merge the answer post and the re-read after a merge call with no answer (D-74, §8.5). Each delay is a function parameter, so tests run the re-read in process without waiting (D-54). A GitHub error after the request was identified produces an `error` comment and exit 1.
- **No other integration.** No model call, no memo write, no network host other than GitHub through `gh`.

## 10. User Interface & Client Behavior

None beyond the comment (§8.6), the CLI output, and the coordinator's brief section (§15.3).

## 11. Performance & Scalability Approach

One evaluation makes about 12 API calls plus one page per 100 files and per 100 comments. A shadow verdict adds the 90-day comment scan and one or two calls per earlier `would-merge` verdict; at the first consumer's rate (about 6 merges a day) that is well under GitHub's hourly limit. No cache.

## 12. Security Implementation

- Rules are read from the default branch only (PRD FR-3). The pull request's copy of the file is never read.
- The floor is code (§5.1).
- Every `gh` call is an argument vector with no shell (`GhRunner`). Comment bodies go through a temporary file, never inline.
- No value from a comment is used as a command argument except the request's `<sha>`, which is validated as hexadecimal and only compared.
- Only the two named Apps and accounts with write permission are trusted (§5.1, §7, D-51).
- The merge call carries the head `sha`, so the gate cannot merge a commit it did not evaluate.
- `git-guard` gains one block (D-57): a session's `gh api` call that merges a pull request, `PUT` on `pulls/<n>/merge` or the GraphQL `mergePullRequest` and `enablePullRequestAutoMerge` mutations, when the base is the default branch, resolved and failing closed like `gh pr merge`. A test proves it does not block `dev-tasks merge-gate …`, still blocks every form it blocks today, and now blocks the raw API forms. Kiro and Copilot limitations are documented in the runbook; Kiro parity is issue #369 (D-43).
- The raw API block reads the command text the way the `gh pr merge` check does. Text that names a REST merge, such as a commit message or a grep pattern, is judged like a call and blocked when the named pull request targets the default branch (D-81); text that names a GraphQL merge mutation is always blocked (D-80). Other API writes to the default branch (branch merges, ref updates, contents writes) are not blocked by this release (D-82); branch protection refuses them.
- A second, coarser check runs beside that parser (D-86): it reads the text that runs, with quotes and backslashes removed, and counts a `gh` word, `api`, any PUT method and a `pulls/<n>/merge` endpoint anywhere, or `gh api graphql` with a merge mutation, as a merge, with the same base resolution and fail-closed rules. No later method word overrides a PUT in this check (D-87). A command is blocked if either check catches it. Forms neither check sees are documented limits (D-85).

## 13. Error Handling & Logging

| Situation                               | Behaviour                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Rules file absent                       | JSON line with `nothing`, no comment, exit 0.                             |
| Rules file invalid                      | Fleet path: one `not-merged: rules` comment naming the first error. Fallback: printed only. Exit 0. |
| Hold issue unreadable                   | `hold` fails (fail closed).                                               |
| `mergeable` stays `null`                | `state` fails with "mergeability unknown".                                |
| Checks API error on any page            | `error` comment, exit 1. Never treated as "no checks".                    |
| Protection read 403 or 404              | The notice line of §8.6; no outcome changes.                              |
| Hold issue not found (`after-run`)      | Exit 1 with the reason.                                                   |
| Merge API rejects                       | `not-merged: state` with GitHub's message.                                |
| `gh` missing or unauthenticated         | Exit 11, no comment.                                                      |

The command logs each condition's result to stderr. Nothing is written to disk except by `init`.

## 14. Testing Strategy

Test-first, per `TESTING.md`.

- **Decision layer (unit).** A fixture set under `test/fixtures/merge-gate/cases/`: one JSON file per case holding a snapshot (rules, pull request, files, comments, checks, hold, path, now) and the expected outcome, failed condition and marker. One table-driven test runs them all. The set covers PRD AC-2 to AC-15 and the validation and pattern rules of §5.1. This is the PRD's shared fixture set (AC-17): with one evaluator it pins behaviour across CLI versions, and it pins the fleet and fallback answers to be equal on documentation-door and request cases decided before the door, except rules refusals and timing, and the fallback to give `nothing` elsewhere (D-69).
- **Snapshot layer and CLI (unit, spawned binary).** The `migrate projects` pattern: a fake `gh` on `PATH` with scripted answers; asserts the argument vectors, that the merge call carries `sha`, that nothing is posted when there is no gate, and exit codes.
- **Security-negative.** A pull request that edits the rules file to `on`; a rename out of `docs/runbooks/`; a rules file that lists `.claude/**` in `include`; a request from `author_association: NONE`; a forged gate comment from a non-write account; a `/merge` with a non-hex argument.
- **Guard.** `git-guard` allows the gate command, blocks `gh pr merge`, `--admin`, `--auto` and the MCP merge tools as before, and blocks the raw API merge forms (PRD AC-16, D-57).
- **Time.** Clock and retry delay are parameters of the decision and snapshot functions; spawned-CLI tests set comment times relative to the real clock. No environment variable controls either (D-54).
- **Parity.** The D-21 text appears verbatim in every file listed in §15.2; the lanes statements of §15.3 are present; the runbook is indexed.
- **Not automatable here.** Path detection with a real App token, and that an App-token merge starts workflows (PRD FR-19). Both are checked once on the first consumer during shadow and recorded in the runbook.

## 15. Deployment & Rollout

### 15.1 Order

1. dev-tasks ships the evaluator, rule text, lanes changes and runbook in one package release.
2. The fleet builds its rules and job against that version.
3. The first consumer runs `init`, creates the hold issue, sets both doors to `shadow`, and adds the fleet rules.
4. The owner sets the documentation door to `on` by pull request after the bar is met.

Rollback at any point is one pull request setting a mode to `off`, or closing the fleet rules. No data migration exists.

### 15.2 Rule text (PRD FR-34, D-21)

The D-21 paragraph replaces the rule in: `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `docs/tech.md`, `docs/system-overview.md`, `docs/workflow-chains.md`, `docs/product.md` (D-56). Copilot reads `AGENTS.md`. `.kiro/steering/git-guard-notice.md` keeps its push rule and gains the D-21 paragraph for merges. The github-ops chore line, on three platforms, reads that only the user may merge, or the merge gate through a door the user has set to `on`. The other agent lines that say "only the user may merge" about a specific pull request (planner, github-ops, on three platforms) stay: a session still never merges. `.claude/hooks/git-guard.sh` gains the raw API block (D-57). `AGENTS.md` § Hooks and `README.md` gain a paragraph on the gate. `bundle-manifest.json` lists `.dev-tasks/merge-gate.json` under `consumer_owned_paths`. The older merge wording in `.claude/commands/github-ops.md`, `activity-init` on three platforms and the second sentence on merges in `docs/product.md` is updated to agree with it (D-83).

### 15.3 `parallel-lanes` (PRD FR-35 to FR-37)

- `SKILL.md` § 5: the merge row reads "owner, or the merge gate through a door set to `on`".
- `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when `.dev-tasks/merge-gate.json` exists on `main`, unless it parses and sets every door to `off`; an invalid file is asked, so the gate's `rules` refusal reaches the owner (D-89). danny does not ask about her own pull requests (D-90). danny waits for the gate's answer before sending the owner the merge request. The evidence line gains `gate: <outcome>`.
- `references/coordinator.md`: the "Merged without you" brief section; a refused or no-door pull request stays under "Waiting on you" with the gate's reason; after 30 minutes without an answer, or on a fleet `error` answer, danny runs `evaluate` once and never after a refusal; danny neither posts `/merge` nor runs that fallback while the `production-infra` lock is held or `main` is red (D-88); a pull request danny asked about that was merged without a gate comment is reported (D-74, D-91); a hold is reported and cleared only on the owner's word or after danny has diagnosed the red run; only the owner posts `/merge miss` and `/merge unrelated`.
- `references/worker.md`: a worker never posts `/merge` on its own pull request and never runs the gate.
- `references/shared-state.md`: a `GATE` log kind.
- `test/unit/parallel-lanes-field-lessons.test.ts` is updated where it pins the old wording (D-56).

### 15.4 Runbook (PRD FR-38)

`docs/runbooks/runbook-operate-merge-gate.md`: set up, read shadow results, switch a door, clear a hold, use the fallback, the single-identity and Kiro/Copilot limits, and the two manual checks of §14.

## 16. Dependencies & Risks

| Risk                                                                                      | Mitigation                                                                                                    |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /installation/repositories` does not separate the two token kinds as expected.       | Verified on the first consumer before any door is `on`; if it fails, D-36 is reopened with the owner.         |
| An App-token merge does not start the consumer's workflows.                               | Verified in shadow by the fleet with a test repository; blocks the first `on` (PRD FR-19).                    |
| A session forges a gate comment or owner note (single identity).                          | Cannot cause a merge (§7); runbook states it; lanes rule forbids it.                                          |
| The fleet pins an old CLI version after a rule change.                                    | The gate comment's marker version and the CLI version are printed in the JSON line; the runbook lists the check. |
| The reviewer changes its comment format.                                                  | `review` fails closed: an unrecognised comment is "not reviewed". A fixture holds the current format.         |
| 90-day score window hides older verdicts.                                                 | The bar needs 14 days; 90 is ample. Stated in the runbook.                                                    |
| `evaluate` runs in a workflow with `GITHUB_TOKEN`, which takes the fleet path and answers as `github-actions[bot]`. | Documented in the manual and runbook as never to do; checked on the first consumer (D-71). |
| A file name containing a GitHub issue URL creates a cross-reference from the gate comment. | Accepted (D-72). |
| `fleet_app` names the wrong App, so fleet answers are not trusted.                        | The fallback would then act after 30 minutes and a second answer appears. The runbook's first-consumer check compares the fleet's comment author with `fleet_app`. |

## 17. Open Questions

None.

## 18. Decisions (HOW phase)

| ID   | Decision (short form)                                                                             |
| ---- | ------------------------------------------------------------------------------------------------- |
| D-29 | The CLI is TypeScript, the fleet's agents are Python; no shared code today.                       |
| D-30 | `/review` is a webhook rule; the fleet writes with a GitHub App token.                            |
| D-31 | The three platforms' guards differ; only the Claude Code guard blocks merges fully.               |
| D-32 | No precedent for a consumer-owned configuration file that code reads.                             |
| D-33 | One evaluator in the dev-tasks CLI, run by the fleet at a pinned version.                         |
| D-34 | The package is on public npm; the fleet's job needs Node.                                         |
| D-35 | `git-guard` needs no exception for the gate's CLI; superseded in part by D-57, which adds a block. |
| D-36 | The path is chosen from the credential, never from a flag.                                        |
| D-37 | Gate comments carry a hidden marker on the first line.                                            |
| D-38 | Rules file at `.dev-tasks/merge-gate.json`, written by `init`, consumer-owned.                    |
| D-39 | Three subcommands: `init`, `evaluate`, `after-run`.                                               |
| D-40 | The hold is an open issue with the `merge-hold` label; unreadable counts as a hold.               |
| D-41 | The owner records a miss with `/merge miss` or `/merge unrelated`.                                |
| D-42 | The shadow score is computed on each evaluation and stored nowhere.                               |
| D-43 | Kiro guard parity is a separate issue (#369).                                                     |
| D-45 | The floor applies at any depth; exclusion ignores case, inclusion respects it.                    |
| D-46 | `**` matches zero or more segments; pattern and key validation rules.                             |
| D-47 | Zero files, or 3,000 or more, means no door.                                                      |
| D-48 | Decision order: rules, request and timing, door and mode, conditions. `off` stays silent.         |
| D-49 | The newest trusted review verdict at the head commit counts.                                      |
| D-50 | Every page of check runs and statuses is read.                                                    |
| D-51 | Trusted Apps are named in the rules file; write access is read from the permission endpoint.      |
| D-52 | A miss resets the score when it becomes known; times in UTC.                                      |
| D-53 | Any marker version counts as an answer; only `v1` fields are read.                                |
| D-54 | Fixed condition names and JSON line; no environment clock.                                        |
| D-55 | Fleet and fallback agree on documentation-door and pre-door cases (superseded by D-69).           |
| D-56 | Rule-text file list, Kiro push rule kept, chore line reworded.                                    |
| D-57 | `git-guard` blocks the raw merge API call for sessions.                                           |
| D-58 | Fallback timing, protection notice, `after-run` marker, request form, race re-check.              |
| D-59 | Condition order is §8.4; D-54 lists names only. |
| D-60 | A marked reviewer comment with an unrecognised header fails `review`. |
| D-61 | Statuses come from the combined endpoint; only `success` passes. |
| D-62 | Distinct file names must equal `changed_files`, or no door. |
| D-63 | A pattern with an empty segment is invalid. |
| D-64 | No default deploy-script pattern; the consumer adds its own (FR-9). |
| D-65 | Rules-refusal dedupe accepts a fleet refusal from any `[bot]` account. |
| D-66 | The fallback refuses on `rules` when `fleet_app` is `null`. |
| D-67 | v1 marker fields are read in any order, sha in any case. |
| D-68 | `/merge`, `miss` and `unrelated` are matched without regard to case. |
| D-69 | Fleet and fallback agree except on rules refusals and timing. |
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
| D-80 | Text naming a GraphQL merge mutation is always blocked by `git-guard`. |
| D-81 | Text naming a REST merge is judged like a call by `git-guard`. |
| D-82 | Other API writes to the default branch are a follow-up issue. |
| D-83 | Old merge wording outside the §15.2 list is updated. |
| D-84 | github-ops rule 7 and its merge-authority table carry the gate exception. |
| D-85 | S-007 closes after one bounded pass with the regression corpus green; later findings are documented limits. |
| D-86 | A text backstop beside the parser reads the text that runs with quotes and backslashes removed; either check blocks. |
| D-87 | The backstop has no later-method override: any PUT plus a merge endpoint counts as a merge. |
| D-88 | No `/merge` and no fallback run while the `production-infra` lock is held or `main` is red. |
| D-89 | danny asks whenever the rules file exists, unless it parses and sets every door to `off`. |
| D-90 | danny does not ask the gate about her own pull requests. |
| D-91 | Only a pull request danny asked about, merged without a gate comment, is reported. |
| D-92 | `workflow_run` reaches the fleet on its own endpoint with the bot guard off; a first-consumer check proves the hold is set. |
| D-93 | The owner sets the hold for a production window; danny reports a red `main` with no hold. |
| D-94 | The fleet's `workflow_run` rule calls `after-run` for `failure`, `timed_out` and `startup_failure`, not `cancelled`; `after-run` does not read the conclusion, and the miss rule (D-73) is unchanged. |

WHAT-phase decisions cited above: D-16, D-18, D-21. D-44 (the request names its commit: `/merge <sha>`) was recorded at approval and refines D-18.

## Vocabulary

| Term        | Status in glossary | Bounded context                  | Definition (proposals only) | Forbidden synonyms (proposals only) |
| ----------- | ------------------ | -------------------------------- | --------------------------- | ----------------------------------- |
| merge gate  | existing           | AI-assisted development workflow |                             |                                     |
| door        | existing           | AI-assisted development workflow |                             |                                     |
| merge hold  | existing           | AI-assisted development workflow |                             |                                     |
| shadow mode | existing           | AI-assisted development workflow |                             |                                     |
| runbook     | existing           | AI-assisted development workflow |                             |                                     |
