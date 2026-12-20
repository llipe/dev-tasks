# Specification: merge-gate, release 1

> **Status: approved by @llipe on 2026-12-20 (v1.1).**

## Changelog

| Version | Date       | Summary                                                                                              | Author                    |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| 1.1 | 2026-12-20 | Approved by @llipe as written. The `/merge <sha>` request form is recorded as D-44. | @llipe / product-engineer |
| 1.0     | 2026-12-20 | Initial draft from the HOW-phase interview. Decisions D-29 to D-43 in `workstream/decisions-merge-gate.md`. | @llipe / product-engineer |

## 1. Executive Summary

The merge gate is one evaluator in the dev-tasks CLI: `dev-tasks merge-gate init | evaluate | after-run` (D-33, D-39). The agent fleet runs that same command with its GitHub App credential when a `/merge` comment arrives; a session runs it as the fallback. The command decides which rules apply from the credential it holds (D-36), reads its rules from `.dev-tasks/merge-gate.json` on the default branch (D-38), and writes its answer as one marked pull-request comment (D-37). Release 1 covers PRD FR-1 to FR-38 with the standard door limited to shadow mode.

## 2. Reference Documents

- PRD: `docs/requirements/prd-merge-gate.md` v1.1 (approved).
- Decisions: `workstream/decisions-merge-gate.md` (D-01 to D-43).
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
  "merge_hold_issue": null
}
```

Rules:

- **Built-in floor.** The evaluator always treats these as outside every door, whatever the file says: `CLAUDE.md`, `AGENTS.md`, `.claude/**`, `.github/**`, `.kiro/**`, `.dev-tasks/**` (PRD FR-4, FR-8). The floor is code, not data, so no edit to the file can remove it.
- **One list.** One-way paths (PRD FR-9) are entries of `always_outside`. There is no second list.
- **Patterns.** Repository-relative, `/`-separated. `*` matches within one path segment, `**` matches any number of segments, everything else is literal. Matching is case-sensitive. The matcher is about 30 lines in `core/merge-gate/doors.ts`; no dependency is added (`SIMPLICITY.md`).
- **Validation.** Unknown keys, a wrong type, an unknown mode, `version` other than `1`, or `fleet_silence_minutes` below 5 make the file invalid. An invalid file is a refusal (`not-merged: rules`), never a fallback to defaults.
- **Absent file.** No gate: `evaluate` prints one line, writes no comment, exits 0 (PRD FR-2, AC-1).
- **`merge_hold_issue: null`.** Counts as an active hold (D-40). A door cannot merge until the owner has created the issue.

### 5.2 Request comment (D-18)

A comment whose first line is `/merge <sha>`, where `<sha>` is at least 7 hexadecimal characters and a prefix of the pull request's current head commit. The author's `author_association` must be `OWNER`, `MEMBER` or `COLLABORATOR`.

The commit is written in the request because GitHub's REST API does not expose when a commit was pushed, so "a push after the comment" (PRD FR-15) cannot be read back reliably. Naming the commit makes the request cover one commit by construction: after a push the prefix no longer matches the head and the request is void. A bare `/merge` is answered `not-merged: request` with the form to use.

### 5.3 Gate comment (D-37)

First line, hidden:

```
<!-- merge-gate:v1 request=<comment id> door=<documentation|standard|none> sha=<40 hex> outcome=<outcome> path=<fleet|fallback> -->
```

`outcome` is one of `merged`, `not-merged`, `would-merge`, `would-not-merge`, `no-door`, `error`. The visible body follows §8.6. A gate comment is trusted when it carries the marker and its author is a GitHub App or has write access.

### 5.4 Owner note (D-41)

A comment whose first line is `/merge miss <reason>` or `/merge unrelated <reason>`, from an account with write access. The reason is required.

### 5.5 Merge hold (D-40)

Active when any of these is true: `merge_hold_issue` is `null`; the issue cannot be read; the issue is open and carries the label `merge-hold`. A closed issue, or an open issue without the label, is no hold.

## 6. API Design

The interface is the CLI. Unknown flags exit 2 before any work, as for every command (`test/unit/cli-flags.test.ts`).

| Command                                                  | Purpose                                                                 | Flags                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| `dev-tasks merge-gate init`                              | Write the rules file if absent; print the remaining setup steps.        | none                                 |
| `dev-tasks merge-gate evaluate <pr>`                     | Answer the latest valid request on the pull request.                    | `--repo <owner/name>` (default: cwd) |
| `dev-tasks merge-gate after-run <sha> --run-url <url>`   | Set the hold if `<sha>` is a gate merge whose default-branch run failed. | `--repo`, `--run-url`                |

Exit codes (`core/exit-codes.ts`):

| Code | Meaning                                                                                       |
| ---- | --------------------------------------------------------------------------------------------- |
| 0    | The command did its job: answered (any outcome), had nothing to answer, or has no gate.       |
| 1    | An error of its own. Where a request was identified, an `error` comment was posted first.     |
| 2    | Invalid usage.                                                                                |
| 11   | `gh` missing or not authenticated.                                                            |

`evaluate` also prints the outcome and the failed condition as one JSON line on stdout, so the fleet records it without parsing the comment.

GitHub endpoints used, all REST through `gh api`:

| Use                    | Endpoint                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Path detection         | `GET /installation/repositories?per_page=1`, then `GET /user`                              |
| Repository and default branch | `GET /repos/{o}/{r}`                                                                 |
| Rules file             | `GET /repos/{o}/{r}/contents/.dev-tasks/merge-gate.json?ref=<default branch>`              |
| Pull request           | `GET /repos/{o}/{r}/pulls/{n}`, `.../pulls/{n}/files` (paged, 100 per page)                 |
| Comments               | `GET /repos/{o}/{r}/issues/{n}/comments` (paged)                                           |
| Checks                 | `GET /repos/{o}/{r}/commits/{sha}/check-runs`, `.../commits/{sha}/status`                   |
| Hold                   | `GET /repos/{o}/{r}/issues/{h}`; `POST .../issues/{h}/labels`; `PATCH .../issues/{h}`       |
| Protection notice      | `GET /repos/{o}/{r}/branches/{default}/protection`                                          |
| Merge                  | `PUT /repos/{o}/{r}/pulls/{n}/merge` with `merge_method=merge` and `sha=<head>`             |
| Branch delete          | `DELETE /repos/{o}/{r}/git/refs/heads/{branch}`                                             |
| Answer                 | `POST /repos/{o}/{r}/issues/{n}/comments` (body from a temporary file)                     |
| Score                  | `GET /repos/{o}/{r}/issues/comments?since=<90 days ago>` (paged)                           |
| Gate merge lookup      | `GET /repos/{o}/{r}/commits/{sha}/pulls`                                                    |

## 7. Authentication & Authorization Design

- **Path from credential (D-36).** `GET /installation/repositories` succeeds only for a GitHub App installation token: that is the fleet path. If it fails and `GET /user` succeeds, the credential is a user token: that is the fallback path. If both fail, exit 11. No flag or environment variable selects the path.
- **Who may ask.** `author_association` of the request comment (§5.2). The fleet's webhook rule applies the same filter before starting a job (D-30); the evaluator checks it again and does not rely on the rule.
- **Single identity (D-16).** Where every session shares the owner's account, a session can post a request, an owner note, or a forged gate comment. The gate cannot detect this. The conditions in §8.4 are read from GitHub state and not from comments, so a forged comment cannot make an unqualified pull request merge; it can only distort the shadow score or suppress a fallback. This is stated in the runbook.

## 8. Business Logic Implementation

### 8.1 `evaluate` sequence

The state diagram shows the order of decisions and where each outcome leaves.

```mermaid
stateDiagram-v2
    [*] --> Rules
    Rules --> NoGate: file absent
    Rules --> Refuse: file invalid
    Rules --> Request: file valid
    Request --> Nothing: no valid request, or already answered
    Request --> Wait: fallback path and fleet not yet silent
    Request --> Door
    Door --> Nothing: door mode off
    Door --> NoDoor: file on always-outside list or floor
    Door --> Conditions
    Conditions --> Refuse: a condition fails
    Conditions --> Verdict: all hold, mode shadow
    Conditions --> Merge: all hold, mode on
    Merge --> Refuse: merge API rejects
    NoGate --> [*]
    Nothing --> [*]
    Wait --> [*]
    NoDoor --> [*]
    Refuse --> [*]
    Verdict --> [*]
    Merge --> [*]
```

### 8.2 Request selection

1. Take the newest comment that matches §5.2 by form and author.
2. If its `<sha>` is not a prefix of the current head: answer `not-merged: request` (stale request) once, then nothing.
3. If a trusted gate comment already carries `request=<this id>`:
   - fleet path: nothing to do (idempotent);
   - fallback path: act only if that comment's outcome is `error` and its path is `fleet` (PRD FR-29, FR-30).
4. If no gate comment answers it:
   - fleet path: evaluate now;
   - fallback path: evaluate only when the request is older than `fleet_silence_minutes`; otherwise print the minutes remaining and exit 0 (PRD AC-14).

### 8.3 Door selection (PRD FR-6)

Changed files are the `filename` of every entry, plus `previous_filename` for renames. In order:

1. more than 3,000 files (the API's limit): no door;
2. any file matching the floor or `always_outside`: no door, naming the first such file;
3. every file matching `doors.documentation.include`: documentation door;
4. otherwise: standard door.

Then apply the mode. `off`: no comment (PRD FR-5). On the fallback path, the standard door and no-door both end with a printed line and no comment (PRD FR-31). In release 1 a standard door set to `on` is evaluated as `shadow`, and the comment says so (PRD FR-27, AC-12).

### 8.4 Conditions (PRD FR-10 to FR-12)

Checked in this order; the first failure is the named one, and the comment lists all results.

| #   | Name      | Passes when                                                                                                                                                                              |
| --- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `files`   | Door selection assigned a door.                                                                                                                                                          |
| 2   | `state`   | The pull request is open, not a draft, its base is the default branch, and `mergeable` is `true`. `null` is re-read up to three times, five seconds apart, then fails.                  |
| 3   | `checks`  | Every check run on the head commit is `completed` with conclusion `success`, `neutral` or `skipped`, and no commit status is `pending`, `failure` or `error`. No checks at all passes.   |
| 4   | `review`  | No reviewer comment for the head commit says `blocking`. For the standard door, additionally: the newest reviewer comment for the head commit says `clear`.                              |
| 5   | `hold`    | No merge hold is active (§5.5).                                                                                                                                                          |
| 6   | `request` | The request is valid for the head commit (§8.2).                                                                                                                                         |

The reviewer's comment is recognised by its marker `<!-- code-review-agent:v1 run=… sha=… -->`, an App author, and its header `## Code review: **clear|blocking**` (research Q7). `review` is listed as its own condition so a refusal can name it; for the documentation door it is the PRD's FR-12 and adds nothing to FR-10's five.

### 8.5 Merge (PRD FR-18)

`PUT .../merge` with `merge_method=merge` and `sha=<head>`. GitHub rejects the call if the head moved, which closes the gap between reading and merging. On success, delete the head branch when it lives in the same repository. A rejected merge is `not-merged: state` with GitHub's message. A failed branch delete is reported in the comment and does not change the outcome.

### 8.6 Comment body

```
**Merge gate: <outcome in words>** · <door> door · `<sha7>` · <fleet | local fallback: reason>

| Condition | Result |
| --------- | ------ |
| files     | pass   |
| …         | …      |

<shadow only> Score, <door> door: <n> clean since <date>. Bar: 30 clean over 14 days. <met | not met>.
<if unprotected> Note: the default branch has no server-side protection.
```

### 8.7 Shadow score (D-42, PRD FR-24 to FR-26)

Computed on every shadow verdict, per door, from the last 90 days of the repository's comments:

1. Collect trusted gate comments with outcome `would-merge` for the door. Keep the newest per pull request and commit.
2. Classify each:
   - **miss** when the pull request was closed unmerged; or it merged at a different head commit; or it carries `/merge miss`; or a check run on its merge commit concluded `failure` and it carries no `/merge unrelated`;
   - **clean** when it merged at the verdict's commit and is not a miss;
   - **pending** otherwise (still open).
3. Order by verdict time. The score is the number of clean verdicts after the newest miss, with the date of the first of them.
4. The bar is met when the score is 30 or more and that first date is at least 14 days before now.

Meeting the bar changes no mode (PRD FR-26).

### 8.8 `after-run` (PRD FR-21)

1. Find the pull requests for `<sha>`. If none carries a trusted gate comment with outcome `merged`: print "not a gate merge", exit 0.
2. Otherwise add the `merge-hold` label to the hold issue (reopening it if closed), and comment on the merged pull request with the run URL and the sentence that gate merges are held until the hold is cleared.
3. It never removes the label and never reverts (PRD FR-22).

The command does not check that the run failed; the caller invokes it only for a failed run. Running it twice is harmless.

### 8.9 `init`

Writes §5.1's content when the file is absent and prints: create and pin the merge-hold issue, create the `merge-hold` label, put the issue number in the file, add the fleet rules, open the pull request. If the file exists it changes nothing and says so.

## 9. Integration Details

- **Fleet.** Two webhook rules: `issue_comment` whose body starts with `/merge ` → `evaluate <pr>`; `workflow_run` completed with conclusion `failure` on the default branch → `after-run <head sha> --run-url <url>`. The job exports the App installation token as `GH_TOKEN` and runs `npx @llipe.com/dev-tasks@<pinned> merge-gate …` (D-34). If the job fails before the CLI can post, the fleet posts an `error` comment in §5.3's form so the fallback can recognise a broken fleet.
- **Failure handling.** `evaluate` makes no retry except the `mergeable` re-read. A GitHub error after the request was identified produces an `error` comment and exit 1.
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
- The merge call carries the head `sha`, so the gate cannot merge a commit it did not evaluate.
- `git-guard` is unchanged. A test proves it does not block `dev-tasks merge-gate …` and still blocks every merge form it blocks today (D-35). Kiro and Copilot limitations are documented in the runbook; parity is issue #369 (D-43).

## 13. Error Handling & Logging

| Situation                               | Behaviour                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Rules file absent                       | One line on stdout, no comment, exit 0.                                   |
| Rules file invalid                      | `not-merged: rules` comment naming the first validation error, exit 0.    |
| Hold issue unreadable                   | `hold` fails (fail closed).                                               |
| `mergeable` stays `null`                | `state` fails with "mergeability unknown".                                |
| Checks API error                        | `error` comment, exit 1. Never treated as "no checks".                    |
| Merge API rejects                       | `not-merged: state` with GitHub's message.                                |
| `gh` missing or unauthenticated         | Exit 11, no comment.                                                      |

The command logs each condition's result to stderr. Nothing is written to disk except by `init`.

## 14. Testing Strategy

Test-first, per `TESTING.md`.

- **Decision layer (unit).** A fixture set under `test/fixtures/merge-gate/cases/`: one JSON file per case holding a snapshot (rules, pull request, files, comments, checks, hold, path, now) and the expected outcome, failed condition and marker. One table-driven test runs them all. The set covers PRD AC-2 to AC-15 and the validation and pattern rules of §5.1. This is the PRD's shared fixture set (AC-17): with one evaluator it pins behaviour across CLI versions instead of comparing two implementations.
- **Snapshot layer and CLI (unit, spawned binary).** The `migrate projects` pattern: a fake `gh` on `PATH` with scripted answers; asserts the argument vectors, that the merge call carries `sha`, that nothing is posted when there is no gate, and exit codes.
- **Security-negative.** A pull request that edits the rules file to `on`; a rename out of `docs/runbooks/`; a rules file that lists `.claude/**` in `include`; a request from `author_association: NONE`; a forged gate comment from a non-write account; a `/merge` with a non-hex argument.
- **Guard.** `git-guard` allows the gate command and blocks `gh pr merge`, `--admin`, `--auto` and the MCP merge tools as before (PRD AC-16).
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

The D-21 paragraph replaces the rule in: `CLAUDE.md`, `CLAUDE.md.template`, `AGENTS.md`, `AGENTS.md.template`, `.kiro/steering/git-guard-notice.md`, `docs/tech.md`, `docs/system-overview.md`, `docs/workflow-chains.md`. The agent files that say "only the user may merge" about a specific pull request (planner, github-ops, on three platforms) stay as they are: a session still never merges. `AGENTS.md` § Hooks and `README.md` gain a paragraph on the gate. `bundle-manifest.json` lists `.dev-tasks/merge-gate.json` under `consumer_owned_paths`.

### 15.3 `parallel-lanes` (PRD FR-35 to FR-37)

- `SKILL.md` § 5: the merge row reads "owner, or the merge gate through a door set to `on`".
- `references/lifecycle.md` L5: after marking a pull request ready, danny posts `/merge <head sha>` when the repository has a rules file. The evidence line gains `gate: <outcome>`.
- `references/coordinator.md`: the "Merged without you" brief section; a refused or no-door pull request stays under "Waiting on you" with the gate's reason; after 30 minutes without an answer danny runs `evaluate` once and never after a refusal; a hold is reported and cleared only on the owner's word or after danny has diagnosed the red run; only the owner posts `/merge miss` and `/merge unrelated`.
- `references/worker.md`: a worker never posts `/merge` on its own pull request and never runs the gate.
- `references/shared-state.md`: a `GATE` log kind.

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
| D-35 | `git-guard` needs no exception; a test covers FR-33.                                              |
| D-36 | The path is chosen from the credential, never from a flag.                                        |
| D-37 | Gate comments carry a hidden marker on the first line.                                            |
| D-38 | Rules file at `.dev-tasks/merge-gate.json`, written by `init`, consumer-owned.                    |
| D-39 | Three subcommands: `init`, `evaluate`, `after-run`.                                               |
| D-40 | The hold is an open issue with the `merge-hold` label; unreadable counts as a hold.               |
| D-41 | The owner records a miss with `/merge miss` or `/merge unrelated`.                                |
| D-42 | The shadow score is computed on each evaluation and stored nowhere.                               |
| D-43 | Kiro guard parity is a separate issue (#369).                                                     |

WHAT-phase decisions cited above: D-16, D-18, D-21. D-44 (the request names its commit: `/merge <sha>`) was recorded at approval and refines D-18.

## Vocabulary

| Term        | Status in glossary | Bounded context                  | Definition (proposals only) | Forbidden synonyms (proposals only) |
| ----------- | ------------------ | -------------------------------- | --------------------------- | ----------------------------------- |
| merge gate  | existing           | AI-assisted development workflow |                             |                                     |
| door        | existing           | AI-assisted development workflow |                             |                                     |
| merge hold  | existing           | AI-assisted development workflow |                             |                                     |
| shadow mode | existing           | AI-assisted development workflow |                             |                                     |
| runbook     | existing           | AI-assisted development workflow |                             |                                     |
