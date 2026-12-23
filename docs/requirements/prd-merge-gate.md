# PRD: merge-gate — a deterministic gate that merges two-way-door pull requests without the owner

> **Status: v1.4 (2026-12-21).** v1.3 was approved by @llipe on 2026-12-21; v1.4 records the owner's decision D-64 on FR-9. v1.1 was approved on 2026-12-19; v1.2 was recorded with the specification's approval on 2026-12-20.

## Changelog

| Version | Date       | Summary                                                                                                                                                                                                                                                                                          | Author                    |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| 1.4     | 2026-12-21 | FR-9: no default deploy-script pattern ships; the consumer adds its own (D-64, from the S-001 audit).                                                                                                                                                                                            | @llipe / planner          |
| 1.3     | 2026-12-20 | After the verifier's Design Mode findings: FR-33 and AC-16, `git-guard` also blocks a session's raw API merge (D-57, supersedes D-35 in part); AC-17, fleet and fallback agree on documentation-door and pre-door cases (D-55); FR-12 confirmed as the newest verdict (D-49). Awaiting approval. | @llipe / product-engineer |
| 1.2     | 2026-12-20 | Specification approved by @llipe. FR-14 and FR-15: the request is `/merge <sha>` and names its commit (D-44, refines D-18). OQ-2 and OQ-3 closed by D-38, D-39 and D-41. No other requirement changed.                                                                                           | @llipe / product-engineer |
| 1.1     | 2026-12-19 | Approved by @llipe on 2026-12-19, as written. OQ-1 closed: the standard door's proposed conditions are confirmed (D-28). Vocabulary rows flipped to `existing` after the glossary append (ubiquitous-language v1.5).                                                                             | @llipe / product-engineer |
| 1.0     | 2026-12-19 | Initial draft from the WHAT-phase interview. Decisions D-01 to D-27 in `workstream/decisions-merge-gate.md`.                                                                                                                                                                                     | @llipe / product-engineer |

## Executive Summary

In six weeks on the first consumer repository, the owner approved about 226 merges into the default branch and rejected none, while green pull requests waited 7 to 40 hours for that approval (D-10). The approval costs the owner's attention and the crew's throughput and changes no outcome. This PRD adds a **merge gate**: a deterministic check that merges a pull request without the owner when the change is a two-way door, the owner has switched that door on, and every stated condition holds. Everything else still goes to the owner.

## Feature Overview

The gate is a rule set, not a judge. It reads which files a pull request changes, the state of the pull request, and the state of the repository, and gives one of three answers: merged, not merged (naming the failed condition), or no door (the owner merges). It never reads the content of a change and never weighs risk case by case (D-15).

Changes are grouped into **doors**. A door is a class of change, defined by the files it covers and the conditions a pull request must meet, with its own mode (D-12, D-26):

| Door          | Covers                                                                               | Release 1                                 | Release 2          |
| ------------- | ------------------------------------------------------------------------------------ | ----------------------------------------- | ------------------ |
| Documentation | Documentation and records on an allow-list (D-13)                                    | Shadow, then `on` when the owner flips it | `on`               |
| Standard      | Reviewed code that touches no excluded or one-way path                               | Shadow only (D-11)                        | May be set to `on` |
| None          | Harness, runbooks, contract documents, the gate's rules, infrastructure and releases | Owner merges (D-04, D-13)                 | Owner merges       |

The gate runs in two places that share one rule set. The agent fleet is the primary path: it answers a `/merge` comment on the pull request (D-01, D-18). A local command is the fallback, used only when the fleet is silent or broken, and only for the documentation door (D-02, D-22).

The sequence below shows one request on the primary path.

```mermaid
sequenceDiagram
    participant C as Coordinator or session
    participant PR as Pull request
    participant G as Merge gate (fleet)
    participant O as Owner
    C->>PR: /merge comment at head commit
    PR->>G: webhook
    G->>PR: read files, state, checks, merge hold, rules on default branch
    alt every condition holds and door is on
        G->>PR: merge commit, delete branch, comment "merged"
    else door is shadow
        G->>PR: comment "would merge" or "would not merge: condition"
        O->>PR: merges as today
    else a condition fails or no door applies
        G->>PR: comment "not merged: condition"
        O->>PR: decides
    end
```

## Goals and Objectives

1. **Remove the owner from merges that their approval does not change.** Once the documentation door is `on`, at least 80% of pull requests that qualify for it merge with no owner action.
2. **Cut the wait.** A qualifying documentation pull request merges within 15 minutes of its `/merge` request, against 7 to 40 hours today (D-10).
3. **Prove it before it acts.** No door merges anything until it has run in shadow mode and met a stated bar with zero misses (D-03, D-20).
4. **Keep the owner in control.** One setting per door turns the gate off, to shadow, or on; only the owner changes it (D-12).
5. **Keep one-way doors with the owner.** Infrastructure steps, releases, the harness, runbooks and contract documents never pass the gate (D-04, D-13).

## Affected Repositories

| Repo                                        | Role / Impact                                                                                                                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `llipe/dev-tasks`                           | Owns the contract (D-25): the rules file format and defaults, door definitions, the reworded merge rule on all three platforms, the `git-guard` exception, the local fallback command, the `parallel-lanes` changes, and the runbook. |
| `llipe/dev-tasks-agent-fleet`               | Builds the agent that answers `/merge` against that contract, sets the merge hold after a red run, and records each run in the fleet panel. Receives a brief, not a PRD (D-25).                                                       |
| Consumer repositories (first: `llipe/riel`) | Configuration only: the rules file, the pinned merge-hold issue, and the fleet's `/merge` trigger. No code change.                                                                                                                    |

## Target Users

- **Primary: the owner** of a repository that runs dev-tasks, who today approves every merge into the default branch.
- **Secondary: the coordinator** (danny) in a `parallel-lanes` repository, who marks pull requests ready, asks the gate, and reports what merged.
- **Secondary: any session** working outside lanes, which may ask the gate and must never merge.

## User Stories

- **US-1.** As the owner, I want documentation pull requests that meet stated conditions to merge without me, so that my attention goes to decisions I can change.
- **US-2.** As the owner, I want to watch the gate's verdicts before it merges anything, so that I switch a door on from evidence.
- **US-3.** As the owner, I want one setting per door that only I can change, so that I can stop the gate at once.
- **US-4.** As the owner, I want a list of what merged without me in the coordinator's brief, so that I learn of it without opening every pull request.
- **US-5.** As the coordinator, I want to ask the gate with one comment and get one answer, so that I know whether a pull request still waits on the owner.
- **US-6.** As the coordinator, I want gate merges to stop automatically after the default branch goes red, so that one bad merge is not followed by more.
- **US-7.** As a session, I want a fallback when the fleet does not answer, so that a fleet outage does not put documentation merges back in the owner's queue.
- **US-8.** As the owner, I want every refusal to name the condition that failed, so that I can tell a gate problem from a pull-request problem.

## Functional Requirements

### Rules and mode

- **FR-1.** The gate's rules live in one file committed to the consumer repository, read by both the fleet and the local command (D-12). The file holds, per door, the mode and the file patterns it covers; the list of paths that are always outside every door; the fleet-silence threshold; and the reference to the merge-hold issue.
- **FR-2.** Each door has a mode: `off`, `shadow` or `on`. The default is `off`. A repository with no rules file has every door `off` (D-12).
- **FR-3.** The gate reads the rules file from the default branch, never from the pull request under evaluation.
- **FR-4.** The rules file is outside every door. A pull request that changes it is never merged by the gate; the owner merges it. This is how a mode changes (D-12).
- **FR-5.** With a door `off`, both paths refuse to merge through it and give no verdict (D-12).

### Door selection

- **FR-6.** The gate assigns a pull request to exactly one door from its changed files, counting both the old and the new path of a renamed file:
  1. any file on the always-outside list: no door;
  2. every file inside the documentation allow-list: documentation door;
  3. otherwise: standard door.
- **FR-7.** The documentation allow-list is data in the rules file. The shipped default covers everything under `docs/`, the records under `workstream/`, and changelogs (D-13).
- **FR-8.** The shipped always-outside list covers the harness (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.github/`, `.kiro/`), runbooks (`docs/runbooks/`), contract documents (`DESIGN.md`, `TESTING.md`, `docs/tech.md`, `docs/product.md`, `docs/adr/`), and the rules file. A consumer may add paths. The harness and the rules file cannot be removed from the list (D-13).
- **FR-9.** For the standard door, the shipped always-outside list also names one-way paths as data: database migrations and infrastructure definitions. Deploy scripts have no default pattern: the consumer adds the patterns that match its layout, as for every one-way path (D-04, D-64).

### Conditions

- **FR-10.** The gate merges a documentation pull request only when all five conditions hold at the head commit, read at the moment of merging (D-15):
  1. every changed file is inside the allow-list;
  2. the pull request is open, ready for review, and mergeable against the current default branch;
  3. every check that ran on the head commit has passed; no check having run passes this condition, a failed or still-running check does not;
  4. no merge hold is active;
  5. the pull request was requested for merge by name, for this commit.
- **FR-11.** The standard door uses conditions 2 to 5 and adds one: the fleet reviewer's verdict at the head commit is `clear`. A pull request the reviewer did not review does not pass (D-07, D-08).
- **FR-12.** A pull request whose latest review verdict at the head commit is `blocking` is never merged through any door (D-05, D-49).
- **FR-13.** The gate does not judge the content of a change (D-15).

### Request and answer

- **FR-14.** The request is a `/merge <sha>` comment, naming the head commit (D-44), on the pull request from an account with write access (D-18). The gate never sweeps open pull requests.
- **FR-15.** A request covers the head commit at the time of the comment. A push after the comment voids it; a new request is needed (D-18).
- **FR-16.** The gate answers every request with one pull-request comment: the door, the commit, each condition checked and its result, the outcome (merged, not merged, would merge, would not merge, no door), and whether the fleet or the local fallback answered (D-18, D-23).
- **FR-17.** When the default branch has no server-side protection, the gate's comment says so in one line. The line is information; it changes no outcome (D-27).
- **FR-18.** The gate merges with a merge commit and deletes the branch. It never squashes, rebases, or uses an admin override (D-14).
- **FR-19.** A merge made by the gate starts the same default-branch workflows an owner's merge starts.

### Merge hold

- **FR-20.** A merge hold is a repository-wide stop on gate merges, shown as a label on the repository's pinned merge-hold issue. The coordinator or the owner sets and clears it (D-15).
- **FR-21.** When the default-branch run, or the deploy it triggers, fails after a merge the gate made, the gate sets the merge hold and comments on the merged pull request with the failing run. It never reverts (D-19).
- **FR-22.** The gate never clears a merge hold (D-19).

### Shadow mode

- **FR-23.** With a door in `shadow`, the gate evaluates every request exactly as in `on`, answers "would merge" or "would not merge: <condition>", and merges nothing. The owner keeps merging (D-20).
- **FR-24.** A "would merge" verdict is clean when the owner merges the pull request at the same commit. It is a miss when the owner closes the pull request unmerged, the pull request changes before it merges, the owner records that it should not have merged, or the default-branch run fails on its merge commit and the owner does not record the failure as unrelated (D-20).
- **FR-25.** Each verdict comment carries the door's running score: clean verdicts since the last miss, and the date of the first of them (D-20).
- **FR-26.** The exit bar for the documentation door is 30 clean verdicts with zero misses over at least two weeks. One miss resets the count. Meeting the bar changes nothing by itself: the owner sets the door to `on` (D-20).
- **FR-27.** The standard door runs in `shadow` for all of release 1 and cannot be set to `on` in release 1. Its exit bar is set in release 2 from the shadow results (D-11, D-20).

### Local fallback

- **FR-28.** dev-tasks ships a local command that evaluates one pull request, by number, against the same rules file, conditions and mode (D-22).
- **FR-29.** The command acts only when the fleet is silent or broken: a `/merge` request for the current head commit has had no gate answer for the threshold in the rules file (default 30 minutes), or the fleet's answer reports an error of its own. The command establishes this from the pull request's comments; it takes no flag that asserts it (D-22).
- **FR-30.** The command never acts after the fleet answered "not merged" or "would not merge" for that commit (D-22).
- **FR-31.** The command covers the documentation door only. For any other pull request it reports "no door for the local fallback" and does nothing (D-02).
- **FR-32.** The command posts the same comment as the fleet, marked "local fallback" with the reason it acted (D-22).
- **FR-33.** `git-guard` allows the gate's own command, keeps every block it has today, and also blocks a session's raw API merge of a pull request into the default branch (D-22, D-57).

### Rules for sessions and the coordinator

- **FR-34.** Every statement of "no agent may merge into `main`", on all three platforms and in the templates, is replaced by this text (D-21):

  > No session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door. A session may ask the gate; it never merges, and it never changes the gate's rules or mode.

- **FR-35.** In a `parallel-lanes` repository the coordinator posts `/merge` as the last step of marking a pull request ready. A worker never posts it on its own pull request (D-18).
- **FR-36.** The coordinator's brief gains a "Merged without you" section after "Waiting on you": one plain-language line per gate merge since the last brief, shown only when there is one. The coordinator also reports every merge hold and every fallback merge (D-23).
- **FR-37.** A pull request the gate refused, or for which there is no door, stays under "Waiting on you" with the gate's reason.

### Documentation

- **FR-38.** A runbook ships with the feature: how to install the rules file, read shadow results, switch a door on or off, clear a merge hold, and use the local fallback.

## Business Rules

- **BR-1.** A refusal is a decision. No session and no fallback retries, rewords, or routes around a "not merged" (D-22).
- **BR-2.** The gate never widens its own authority: it does not edit the rules file, change a mode, or clear a hold (D-12, D-19).
- **BR-3.** One file outside a door sends the whole pull request to the owner. The gate never merges part of a pull request (D-15).
- **BR-4.** Infrastructure and release steps are not a door. They stay with the owner, one step at a time for anything that modifies or destroys (D-04).
- **BR-5.** The fleet and the local command give the same answer for the same pull request, commit and rules, in every case the local command covers (D-55).
- **BR-6.** A door is switched on by the owner only. Meeting an exit bar is evidence, not a switch (D-20).

## Data Requirements

- **Rules file** (committed, consumer repository): door modes, file patterns per door, always-outside list, fleet-silence threshold, merge-hold issue reference. No secret.
- **Gate comment** (pull request): door, commit, conditions and results, outcome, path, running score in shadow. The comments are the record; the score is derived from them and stored nowhere else.
- **Merge hold** (label on the pinned issue): present or absent.
- **Run record** (fleet panel): one per fleet evaluation; the audit trail (D-23).
- No personal data. Nothing is stored outside GitHub and the fleet panel.

## Non-Goals (Out of Scope)

- Merging by the coordinator, a worker, or any session. Sessions ask; the gate merges (D-21).
- Judging the content, quality or risk of a change (D-15).
- Reverting a merge automatically (D-19).
- Requiring server-side branch protection for any door (D-27).
- Per-merge push or email notifications, and a new dashboard (D-23).
- Infrastructure and release steps (D-04).
- Setting the standard door to `on` in release 1 (D-11).
- Escalating a decision to a more capable model. The gate is deterministic; reviewer model selection is a separate topic for the fleet.
- Removing the owner from plan approvals, product rulings, release steps or staging walks, where the owner did change outcomes (D-10).

## Design Considerations

There is no screen. The only interfaces are the pull-request comment and the brief section. Both use plain language and one line per fact: the outcome first, then the door, then the conditions. A refusal names exactly one failed condition first, then the rest.

## Technical Considerations

- **One implementation of the rules, two callers.** BR-5 holds only if the fleet and the local command share the evaluation logic or a shared test fixture set. The specification chooses which.
- **Existing trigger.** The fleet already routes a `/review` comment from a write-access account to an agent (D-17). `/merge` uses the same route.
- **One GitHub identity.** On the first consumer every session acts through the owner's account (D-16). The gate cannot tell the coordinator from a worker, so FR-35 is a skill rule, not a gate check.
- **Merge identity and workflows.** FR-19 depends on the credential the fleet merges with. A merge made with a default workflow token does not start other workflows. The fleet brief asks for this to be confirmed before the first `on`.
- **Reviewer coverage.** The fleet reviewer skips documentation-only pull requests and pull requests over its size budget: 118 of 255 merged pull requests were reviewed (D-08). The standard door's shadow results will show how many pull requests it can reach.
- **Advisory enforcement.** On a repository without branch protection, `git-guard` is the only thing that stops a session from merging, and it is advisory (D-06). This PRD accepts that (D-27).
- **Platforms.** The reworded rule and the fallback command apply on Claude Code, Copilot and Kiro. The coordinator rules apply where `parallel-lanes` runs (Claude Code only).

## Acceptance Criteria

- **AC-1.** With no rules file, a `/merge` request produces no merge and no verdict on either path (FR-2, FR-5).
- **AC-2.** A pull request changing only `docs/guide.md` and `CHANGELOG.md` is assigned the documentation door; one that also changes `docs/runbooks/x.md`, `docs/adr/x.md`, `CLAUDE.md` or the rules file is assigned no door (FR-6 to FR-8).
- **AC-3.** A file renamed from `docs/runbooks/a.md` to `docs/a.md` puts the pull request outside every door (FR-6).
- **AC-4.** With the documentation door `on`, a pull request meeting FR-10 is merged with a merge commit, its branch is deleted, and one comment lists the five conditions as passed (FR-10, FR-16, FR-18).
- **AC-5.** Each of these alone produces "not merged" naming the condition: a draft pull request; a merge conflict; one failed check; one running check; an active merge hold; a push after the `/merge` comment (FR-10, FR-15).
- **AC-6.** A pull request with no checks on its head commit passes condition 3 (FR-10).
- **AC-7.** A `/merge` comment from an account without write access is ignored (FR-14).
- **AC-8.** A pull request that changes the rules file to set a door `on` is not merged by the gate, including when the pull request's own version of the file would allow it (FR-3, FR-4).
- **AC-9.** With the door in `shadow`, the same pull request as AC-4 gets "would merge", is not merged, and the comment shows the running score (FR-23, FR-25).
- **AC-10.** After 29 clean verdicts, a miss sets the score to zero; 30 clean verdicts in ten days do not meet the bar; 30 over fifteen days do (FR-24, FR-26).
- **AC-11.** A standard-door pull request with a `clear` review at the head commit gets "would merge" in shadow; one not reviewed, or reviewed at an earlier commit, gets "would not merge: review" (FR-11).
- **AC-12.** In release 1, a rules file that sets the standard door to `on` is treated as `shadow` and the gate's comment says so (FR-27).
- **AC-13.** After a gate merge, a failed default-branch run sets the merge-hold label and adds a comment on the merged pull request; the next `/merge` is refused for the hold; no revert pull request exists (FR-21).
- **AC-14.** The local command, run 10 minutes after an unanswered `/merge`, does nothing and says how long remains; run after 30 minutes, it evaluates and posts a comment marked "local fallback" (FR-29, FR-32).
- **AC-15.** The local command does nothing when the fleet answered "not merged" for the same commit, and nothing for a standard-door pull request (FR-30, FR-31).
- **AC-16.** `git-guard` still blocks `gh pr merge` and the MCP merge tools into the default branch from a session, now also blocks a session's `gh api` merge of a pull request into the default branch, and allows the gate's command (FR-33, D-57).
- **AC-17.** For one fixture set of pull requests, the fleet and the local command produce the same outcome and the same failed condition for every documentation-door case and every case decided before the door; for standard-door and no-door cases the local command posts nothing (BR-5, FR-31, D-55).
- **AC-18.** The reworded rule appears verbatim wherever the old rule appeared, on all three platforms and in the templates; the parity tests cover it (FR-34).
- **AC-19.** The coordinator's brief shows "Merged without you" only when a gate merge happened since the last brief (FR-36).

## Success Metrics

| Metric                                                                   | Baseline (riel, 2026-11-04 to 2026-12-16) | Target                                    |
| ------------------------------------------------------------------------ | ----------------------------------------- | ----------------------------------------- |
| Owner merge approvals per week                                           | about 38 (226 in six weeks)               | Down by the documentation share once `on` |
| Share of qualifying documentation pull requests merged without the owner | 0%                                        | 80% or more                               |
| Time from `/merge` to merge, documentation door                          | 7 to 40 hours from green to merged        | Under 15 minutes                          |
| Misses in shadow before `on`                                             | n/a                                       | 0 over 30 verdicts and two weeks          |
| Gate merges followed by a red default-branch run caused by the merge     | n/a                                       | 0                                         |
| Fallback merges as a share of gate merges                                | n/a                                       | Under 10%                                 |

96 of the 255 pull requests merged in the baseline window were documentation-only (D-08). The share that qualifies is lower, because runbooks, ADRs and contract documents are outside the door; shadow mode measures it.

## Assumptions

- The fleet can merge with a credential that starts default-branch workflows (FR-19).
- The fleet receives default-branch run results for merges it made, so it can set the hold (FR-21).
- A documentation change inside the allow-list is a two-way door: a wrong one is fixed by another pull request at low cost.
- The owner reads the coordinator's brief; it is enough notice for a documentation merge (D-23).

## Constraints and Dependencies

- Release 1 needs both repositories: the contract and fallback from dev-tasks, the `/merge` agent from the fleet. The contract is specified first; the fleet builds against a published version of it.
- The standard door depends on the fleet reviewer's verdict being available at the head commit, and on the review loop already in `parallel-lanes` (D-05).
- The first consumer has no branch protection (D-06).
- `memo-cli` is not required.

## Security and Compliance

- **Who can ask.** Only a write-access account's `/merge` is honoured (FR-14). On a single-identity repository every session has that access; the request is therefore not a control, the conditions are.
- **Rules from the default branch only** (FR-3), so a pull request cannot grant itself a door.
- **The harness and the rules file are permanently outside every door** (FR-8), so the gate cannot be used to change agent instructions, hooks, or its own limits.
- **The fallback runs on the requester's machine and is guarded by an advisory hook.** That is why it is limited to the documentation door (D-02) and verifies fleet silence itself (D-22).
- **Residual risk, accepted (D-27).** Without branch protection, a session that ignores its instructions and the hook can still merge. The gate does not add this risk and does not remove it.
- No secret is stored in the rules file or in any gate comment.

## Open Questions

- **OQ-1.** Closed at approval (D-28): the standard door's shadow conditions are FR-9 and FR-11 as written. "Inside an approved plan" (D-11) is not a condition.
- **OQ-2.** Closed (D-38, D-39): `.dev-tasks/merge-gate.json` and `dev-tasks merge-gate`.
- **OQ-3.** Closed (D-41): `/merge miss` and `/merge unrelated` comments.

## Decisions

| ID   | Decision (short form)                                                                                    |
| ---- | -------------------------------------------------------------------------------------------------------- |
| D-01 | The gate runs in the agent fleet, with a local command as fallback.                                      |
| D-02 | The local fallback covers the documentation door only.                                                   |
| D-03 | Shadow first: verdicts before merges.                                                                    |
| D-04 | Infrastructure and release steps stay with the owner.                                                    |
| D-05 | A blocking review verdict is never mergeable.                                                            |
| D-06 | The first consumer has no server-side branch protection.                                                 |
| D-07 | The fleet reviewer's verdict has no authority today; measured precision is high under the current model. |
| D-08 | Not every pull request is reviewed; "not reviewed" is its own state.                                     |
| D-09 | Three standing rules contradict the feature and must be reworded.                                        |
| D-10 | The owner's merge approval is not working as a quality gate.                                             |
| D-11 | Release 1 merges through the documentation door only; the standard door stays in shadow.                 |
| D-12 | One mode per door (`off`, `shadow`, `on`), default `off`, owner-only.                                    |
| D-13 | The documentation door is an allow-list; harness, runbooks and contract documents are always outside.    |
| D-14 | Merge commit plus branch delete; no squash, rebase or admin.                                             |
| D-15 | Five conditions at the head commit; content is not judged.                                               |
| D-16 | One GitHub identity acts for every session on the first consumer.                                        |
| D-17 | The fleet already takes `/review` comment requests.                                                      |
| D-18 | The request is a `/merge` comment, valid for one commit.                                                 |
| D-19 | After a red run the gate sets the hold and reports; it never reverts.                                    |
| D-20 | Shadow verdicts, the definition of a miss, and the exit bar of 30 clean verdicts over two weeks.         |
| D-21 | The reworded merge rule, accepted verbatim.                                                              |
| D-22 | The fallback acts only when the fleet is silent or broken, never after a refusal.                        |
| D-23 | The owner sees merges in the pull-request comment and a "Merged without you" brief section.              |
| D-24 | Control Tower is the precedent for a feature split across the two repositories.                          |
| D-25 | The PRD lives in dev-tasks; the fleet gets a brief.                                                      |
| D-26 | Four terms: merge gate, door, merge hold, shadow mode.                                                   |
| D-27 | Branch protection is not required for any door; the notice in the comment is information only.           |
| D-28 | The standard door's shadow conditions are FR-9 and FR-11; "inside an approved plan" is not a condition.  |

## Vocabulary

| Term        | Status in glossary | Bounded context                  | Definition (proposals only) | Forbidden synonyms (proposals only) |
| ----------- | ------------------ | -------------------------------- | --------------------------- | ----------------------------------- |
| merge gate  | existing           | AI-assisted development workflow |                             |                                     |
| door        | existing           | AI-assisted development workflow |                             |                                     |
| merge hold  | existing           | AI-assisted development workflow |                             |                                     |
| shadow mode | existing           | AI-assisted development workflow |                             |                                     |
| runbook     | existing           | AI-assisted development workflow |                             |                                     |
