# Lane lifecycle

Phases, the stock dev-tasks command each one runs, who acts, and where the owner must answer. Nothing here replaces a command's own rules; it says who runs it and what to report.

## L0 — Queue (danny)

- Source: `objective.md`, `docs/roadmap.md` rows that are next, open issues without a lane, the owner's requests.
- Each queue entry: lane id, type (prep / wave / issue), why now against the objective, inputs (PRD, task lists, issues), what it conflicts with (modules, schema, shared files), and whether it is ready or what is missing and who is acting on it (`references/coordinator.md` § Keeping what is next ready).
- Sizing: a wave over 5 stories or a PRD over ~8 issues is split before it becomes a lane. Two lanes never touch the same modules or the same tables at the same time; waves of one PRD run in parallel only when the PRD says they are independent. When in doubt, sequence.
- **Owner gate:** opening a lane whose scope is not already on the roadmap.

## L1 — Open (danny)

1. Pick the first idle worker in order (linus → basher → yen; rusty for prep).
2. In the worker's stable worktree (`worktrees.pattern` in config): `git fetch origin main && git switch -c <branch> origin/main` with the branch name the stock command will expect, or leave the branch creation to the command and only ensure the worktree sits on a fresh `main`. Never `git worktree add` a new folder unless the worker has none yet; then copy the files in `worktrees.copy_files` from the owner checkout and run `worktrees.post_install`. Never regenerate secrets or keys. If any copy, install or checkout step fails, the lane does not open: leave the folder as it is, record `blocked` in the registry with the failing step, and tell the owner.
3. Register the lane in `workstream/lanes/registry.md` (state branch). Commit `chore(lanes): open <lane> for <agent>`.
4. **If the worker already has an idle session,** send it the filled-in boot prompt as a message; the owner does nothing. Its session keeps its old name, so record that in the registry. Ask for a fresh session only when its context is nearly full, its permission mode holds danny's messages and the owner cannot change it, or none exists.
5. **Otherwise,** hand the owner one block to paste in a new tab named `<agent>-<lane>`:
   ```
   cd <absolute worktree path> && claude -n <agent>-<lane> "<boot prompt from references/worker.md or references/prep.md, filled in>"
   ```
   Do not add a permission flag; the crew stays in config `crew.session_mode` (`references/shared-state.md` § Messaging). The owner sets that mode in the new tab if it starts in another.

## L2 — Prep (rusty)

Only when the scope has no execution-ready task list.

- Runs `/product-engineer` in Feature Mode (PRD → spec → stories → publish → plan) or Issue Mode (refine → plan), exactly as the command says.
- Runs `/verifier-design` for each story that will become execution work.
- The grill's questions are product decisions: rusty asks the **owner directly** in rusty's tab, one question at a time, as `activity-grill` prescribes. danny is copied on the outcome, not on each question.
- Output message to danny: `DONE` with the list of task-list paths, the wave issues, and a one-line scope statement per task list. danny turns each into a queue entry.

## L3 — Plan (execution worker)

- Wave: `/planner` Phases 0–2. Issue: `/developer` on the task list.
- The worker sends danny a `PLAN` message: story order, dependencies, 1–3 bullets per story, shared files it will touch.
- **Owner gate:** planner's mandatory plan approval. danny's digest names the tab and the reply; the owner answers there.
- **The approval says how far it reaches.** The worker offers three replies and the owner picks one: `Approve` (the stock gates apply as written), `Approve, report per task` (no stop between tasks; a `PROGRESS` after each), `Approve, autonomous` (no stop until the PR). Whatever the reply, the worker still stops for a lock, a number from danny, a change to the approved plan, and anything in the owner's row of SKILL.md § 5.

## L4 — Execute (execution worker)

- Wave: `/planner` Phases 3–4 (developer per story, qa-engineer, verifier audit, story merges into the integration branch). Issue: `/developer` to the PR.
- After each story: `PROGRESS` to danny. Before touching a shared type, contract, config or fixture: `HEADS-UP` to danny, who relays.
- **Owner gates:** only what the stock commands already gate (infra steps, shared-database writes, anything in the "owner" row of SKILL.md § 5).

## L5 — PR ready (worker → danny)

- Worker: `/planner` Phase 5 (rollup qa-engineer and verifier audit, consolidated PR) or the developer's PR-ready gate. Local gates green; one push. The PR opens as a **draft**.
- Worker sends `DONE` with the PR link and the roadmap row change (before → after, in words).
- **danny marks it ready, not the worker,** and only when the PR is mergeable against the current `main` and its checks are green. A PR that conflicts or is red stays a draft.
- **danny asks the merge gate** when `.dev-tasks/merge-gate.json` exists on `main`, unless it parses and every door in it is `off` (an invalid file is asked too, so the gate's `rules` refusal reaches the owner): right after marking the PR ready, danny posts `/merge <head sha>` as a comment on it, with the full head commit and nothing else on the line, with a user token, never an App token (the gate ignores a request from an App account). The request covers that commit only: after a push, danny asks again only when the new head is marked ready. danny then waits for the gate's answer on the PR (`references/coordinator.md` § The merge gate).
- **Not while merges are held:** danny neither posts `/merge` nor runs the fallback while the `production-infra` lock is held or `main` is red; the request waits until the lock is released and `main` is green, the fallback waits until the lock is released and `main` is green, and still never runs after a refusal.
- **The gate does not read lanes locks** (D-93): a `/merge` posted before the `production-infra` lock was taken is not held by that lock and can still be answered, and merged, during the lock. For a production window, the owner sets the merge hold. danny reports a red `main` after a gate merge with no hold to the owner and does not set the hold.
- **Not danny's own:** danny does not ask the gate about danny's own pull requests, the roadmap PR included; the owner merges them.
- **Without the file, or with every door `off`, skip that step: the merge request, the evidence line and the owner's merge read exactly as before.**
- danny checks the PR closes every issue in the lane, then sends the owner the **merge request**: what it delivers, who built it, the link, what to look at first, and the evidence line below. When the gate has merged the PR, there is no merge request: it goes under "Merged without you" in the next brief.
- **Owner gate:** review and merge to `main`, unless the merge gate merged the PR through a door the owner has set to `on`. No session merges: danny asks the gate, and no session changes its rules or a door's mode.

### The evidence line

Every merge request carries one line of evidence, each item read at the PR's current head commit:

```
Evidence at <short sha>: CI <green | red: which job> · review <clear | blocking | not reviewed: why> · verifier <confidence, worst finding> · coverage_gate <PASS | SKIPPED(reason)> · mergeable <yes | no> · on merge: <what deploys or migrates, or "nothing"> · gate: <outcome>
```

- **A verdict belongs to a commit.** A review or an audit of an earlier commit says nothing about the head. After a push, the verdict is `not reviewed` until it is given again.
- **`not reviewed` is not `clear`.** Reviewers skip documentation-only changes, diffs over their size budget, and runs that error. Say which, in words.
- **`gate: <outcome>` is the gate's answer to the request for this head:** `not-merged: <condition>`, `would-merge` or `would-not-merge: <condition>` (a door in `shadow`), `no-door`, `error`, or `no answer` with what danny's fallback run printed. Leave the `gate` item out when the gate was not asked.

### The review loop

A review is whatever reviews the code: a reviewer bot, a reviewer subagent, a person. The loop is the same for each, and it is danny's. In real use the reviewer was right about 49 findings in 50, and its findings on the last commit of a PR were still never read: two PRs merged at the commit it had marked blocking.

1. **Read every verdict at the head commit** before the merge request, and again when the reviewer posts after it. The reviewer's label is a starting point, not the weight: a finding about money, credentials, data loss or an operator following a runbook is high whatever it is labelled.
2. **`blocking` takes the PR back to draft.** danny sends the finding to the lane as `REVIEW`. The PR is not offered to the owner again until the reviewer is clear at the new head, or the owner has read the finding and said in the lane's tab to merge anyway. That reply is quoted in the PR body. This holds for every PR, infrastructure records and runbooks included.
3. **Every other finding ends in exactly one of three states**, written in the PR body under `## Review` with the finding's id: `fixed in <sha>`, `not a defect: <one-line reason>`, or `follow-up #<issue>`. Fixes go in one push per batch, never one per finding. A finding with no state means the PR is not ready.
4. **A finding that arrives after the merge** is a `FOLLOW-UP`: danny files it, or records `not a defect` in the log. Nothing is dropped because the PR is closed.
5. **The same kind of finding twice is a rule, not two fixes.** Raise it for the template, the check or the skill that would prevent it (a stale version header belongs in `validate`; a rollback script documented wrongly belongs in the template).
6. **`not reviewed` is an open state.** For a diff over the reviewer's budget, ask for the review per story PR before the consolidated one, or say in the merge request that nothing reviewed it. For documentation, nothing more is needed.

- **Several PRs ready at once:** give the owner the merge order and why (which one turns `main` green, which one the others rebase onto).

## L6 — Close (danny)

1. On merge: the worker runs `/planner` Phase 6 except the roadmap and the `chore(roadmap)` PR (see Deviations), and sends its retro (`RETRO`, 1–3 procedural lessons).
2. danny applies the roadmap row(s) in one `chore(roadmap)` PR to `main`, batched with every other merge of the same day (`roadmap.pr_batching`).
3. danny marks the lane `done`, releases any lock the lane held, sets the worker `idle`, and sends `HEADS-UP` to the other lanes: rebase onto `main`, and sync any fix that rode along to `main` into their integration branches.
4. The worker writes its retro to memory (§ Storing lessons). danny stores coordination lessons in `danny-memory` the same way; a lesson seen in two workers is promoted to `kb` with the tag in `memory.crew_tag` and proposed for `CLAUDE.md`. `kb` stays in this repository: a rule every project should get belongs in this skill, proposed by PR.
5. **Tell the owner the worker is free**, in the same message as the close: `linus is free. Next in the queue: <lane, in words> (ready | waiting on <what>). Say "open it" or name something else.` Next wave of the same PRD waiting? Propose it to the same worker first. A free worker is never left silently idle; if the queue is empty, say so and propose what to prep.

## What real use taught

These come from six weeks of a five-session crew on one repository. Each cost at least one lost day or one wrong statement to the owner.

| What happened                                                                                                  | The rule                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A gate's output was piped through a filter three times; the filter's exit code hid the failure                 | No pipe in a gate chain. Chain gates with `&&` under `set -e`; write full output to a file and read the file             |
| A subagent's cleanup command killed almost every process on the machine, Docker included                       | A subagent never stops a process it did not start. Stop by the PID you recorded at start                                 |
| A subagent wrote a credential-shaped literal; the secret scanner failed the PR after a full CI run             | Run the secret scan locally before the first push of any commit a subagent wrote                                         |
| A key id was committed in a rollback script and stays in history                                               | Identifiers of production secrets are secrets. A reviewer's suggestion about a secret is handled before merge, not after |
| A toolchain bump passed CI and review, then failed the deploy on an image path nobody built locally            | After a runtime, package-manager or base-image change, build every deployable image locally before `DONE`                |
| A paid external run spent its budget with a cap nobody had named, and the missing data could not be re-fetched | A plan for a paid or metered run names every limit that bounds it, and the owner approves those numbers                  |
| A merge removed a job that other scripts and workflows still called                                            | Before removing or renaming a job, script or fixture, search every caller across scripts, workflows and tests            |
| Local end-to-end tests were skipped to save time; CI failed on exactly those specs                             | A skipped local gate is reported as skipped in `DONE`, with the reason. danny does not mark the PR ready on a skip       |
| A push with a failing test went out on a draft PR because CI does not run on drafts                            | "CI will not run" is never a reason to push red. Local gates are green before every push                                 |
| Shared-document version rows collided on almost every PR, each costing a rebase and a CI run                   | danny hands out the number (coordinator § Numbers are yours to hand out)                                                 |

## Storing lessons

Your bank follows you to every repository, so write each lesson for a project that has never heard of this one. Write the retro once, then each lesson that generalises:

```bash
memo write --kind episodic --session <lane> --bank <agent>-memory \
  --rationale "RETRO <lane>: <what happened, in plain language>" \
  --tags "retro,lesson,<lane>" --on-duplicate create-new --json

memo write --kind semantic --bank <agent>-memory --source agent --provenance <id from above> \
  --rationale "<the general rule first>. On <repo>: <the specific case, if it helps>." \
  --tags "<topic>,lesson,<memory.crew_tag>" --entry-type decision --on-duplicate create-new --json
```

- `--kind semantic` is what makes a lesson come back. Episodic entries expire and never appear in `MINE`.
- Always `--on-duplicate create-new`. `consolidate` can merge a lesson into another one and lose its text.
- Leave `--repo`, `--org` and `--domain` to config. They record where the lesson was learned and do not limit where it returns.
- A fact true only of this repository does not go in your bank, because tags and `repo` do not keep it home. Write it to `kb` with `--kind semantic --bank kb --manual --on-duplicate create-new`.

## Deviations from the stock commands

These two behaviours are changed by the boot prompt, not by editing any file.

| Stock behaviour                                                                                              | In a lane                                                                                                                 | Why                                                                                      |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `/planner` Phase 5 step 5 and Phase 6 steps 7 and 11 edit `docs/roadmap.md` and open the `chore(roadmap)` PR | The worker **reports** the row's before → after to danny and does not edit the file. danny applies it                     | One roadmap writer. Each lane editing its row produced a version conflict on every merge |
| `/planner` Phase 6 recommends a fresh session on `main`                                                      | The closeout runs in the worker's own session, in its worktree, on the integration branch; the roadmap part goes to danny | The worker has the context; the owner checkout stays untouched                           |

Expected consequence: the verifier's rollup audit reports a roadmap-mismatch finding until danny's PR lands. It is advisory and never blocks. danny's roadmap PR cites the lane's PR.

## Handovers (context budget)

- **danny** writes `workstream/lanes/handover.md` when her context passes `coordinator.handover_tokens`: open lanes and their next step, what the owner still owes, what she is watching. Commits it. The owner starts a new `danny-coordination` session with the boot prompt in `references/coordinator.md` § Boot. The new danny rebuilds from the state branch and `git worktree list`, never from the old session.
- **Workers** inside a planner run are already covered by planner's checkpoint file: a new session with the same boot prompt resumes. Inside a developer run, finish the current sub-task, push, then hand over.
