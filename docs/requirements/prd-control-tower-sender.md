# PRD: control-tower-sender — report this repository's work to the fleet's Control Tower

> **Status: v1.1 (2026-12-31).** v1.0 was approved by @llipe on 2026-12-31, as written; v1.1 records the approval and the glossary append and changes no requirement.

## Changelog

| Version | Date       | Summary                                                                                                                                                                                       | Author           |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1.1     | 2026-12-31 | v1.0 approved by @llipe on 2026-12-31, as written; D-29 approved with it. Vocabulary rows flipped to `existing` after the glossary append (ubiquitous-language v1.6). No requirement changed. | product-engineer |
| 1.0     | 2026-12-31 | Initial version, from the WHAT-phase interview recorded in `workstream/decisions-control-tower-sender.md`.                                                                                    | product-engineer |

## Executive Summary

The agent fleet (`llipe/dev-tasks-agent-fleet`) has a panel, the Control Tower, that shows the progress of work as repository, PRD, wave and issue. The panel receives data and never fetches it: the dev-tasks CLI in each repository pushes it (D-01, D-02). This PRD defines that sending side: the commands `dev-tasks tower login`, `sync`, `emit`, `status` and `logout`, the agent instructions and Claude Code hooks that call them, and a reader for the parallel-lanes registry.

It is the companion of the fleet's `prd-control-tower.md` (v1.6) and cites the fleet's ingestion contract, version 1, without changing it (D-02, D-28). It is delivered in three waves that interleave with the fleet's (D-08, D-11).

## Feature Overview

A repository reports to the Control Tower in two ways (D-03, D-04):

- A **snapshot** states the full current picture: every roadmap row with its wave stages, and issues with their issue steps. `dev-tasks tower sync` builds it from what the workflow already leaves behind (the roadmap, `workstream/` files, the status comment, GitHub) and sends it.
- A **tower event** states one thing that just happened, such as a gate result or a pull request opening. `dev-tasks tower emit` sends it at the moment it happens.

The two are routes to the same facts. `emit` is timely and is the only route for a `failed`, a `skipped` or a block; `sync` corrects whatever an event missed (D-14, D-22, D-23).

Three things call these commands, and none of them may ever hold up work (D-06):

```mermaid
flowchart LR
    A["Agent instructions<br/>planner, developer, verifier, product-engineer"] -->|emit, sync| C["dev-tasks tower"]
    H["Claude Code hooks<br/>pull request opened, waiting for owner, session end"] -->|emit| C
    O["Owner, by hand"] -->|login, sync, status, logout| C
    C -->|push: POST, bearer token| T["Control Tower<br/>ingestion contract v1"]
    C -. unsent tower events .-> Q["Local queue<br/>user-level, outside the repository"]
    Q -. next emit or sync .-> C
```

The feature is opt-in per repository and per machine. A repository whose owner never runs `dev-tasks tower login` makes no network call and sees no change (D-10, D-12).

Delivery, in three waves (D-11, D-17):

| Wave | Name          | Delivers                                                                                                 | Fleet wave it follows and unblocks     |
| ---- | ------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 1    | Sync          | `tower login`, `status`, `logout`; `tower sync` without lanes; the `sync` instruction lines; the runbook | After fleet Wave A; feeds fleet Wave B |
| 2    | Emit          | `tower emit`; the local queue; agent instructions that emit; two Claude Code hooks                       | After fleet Wave B                     |
| 3    | Crew and cost | The lanes registry reader in `sync`; the session-end hook for model and tokens                           | Before fleet Wave C, which waits on it |

## Goals and Objectives

- **G-1.** The owner sees every roadmap row and every open issue of a logged-in repository in the Control Tower after one `sync` (D-13, D-28).
- **G-2.** A result reaches the panel when it happens, including a failed gate and a wait on the owner, without an agent run ever being delayed by more than 5 seconds per event (D-22, D-23, D-28).
- **G-3.** `sync` and `emit` agree: after a full planner run, a `sync` changes no result the run's events already reported (D-28, D-29).
- **G-4.** The owner sees who is working on what, what waits on them, and the tokens each issue cost, where the platform can report them (D-25, D-26).
- **G-5.** Nothing leaves the machine before the owner has seen what will be sent and agreed (D-27).

## Affected Repositories

| Repo                          | Role / Impact                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `llipe/dev-tasks`             | All of this PRD: the `tower` commands, the agent instruction lines in the Claude, Copilot and Kiro trees, the Claude Code hooks, the lanes registry reader, the runbook, and copies of the contract's fixtures.           |
| `llipe/dev-tasks-agent-fleet` | No change required by this PRD. It owns the panel and the ingestion contract (D-02). Its Wave C specification cites the lanes entry fields defined in FR-31 and FR-32 (D-25). Two questions for it are in Open Questions. |

## Target Users

- **The owner of a repository that uses dev-tasks and the fleet.** They log in once, read the panel, and run `sync` by hand when they want a correction.
- **The workflow agents** (`planner`, `developer`, `verifier`, `product-engineer`) on Claude Code, Copilot and Kiro. They call `emit` and `sync` by instruction.
- **The parallel-lanes coordinator.** Its registry becomes visible in the panel without any new duty.

## User Stories

- **US-1.** As the owner, I want to connect a repository to the Control Tower with one command that shows me what will be sent, so that I authorize it knowingly.
- **US-2.** As the owner, I want one command that reports the whole current state of my repository's work, so that the panel is right even when events were missed.
- **US-3.** As the owner, I want to read the exact snapshot before anything is sent, so that I can check it.
- **US-4.** As the owner, I want a failed gate or a wait on me to appear in the panel when it happens, so that I act on it without opening each session.
- **US-5.** As an agent, I want reporting to cost one command at a moment I already record progress, so that I do not forget it and it never blocks me.
- **US-6.** As the owner, I want events that could not be sent to arrive later, so that being offline loses nothing.
- **US-7.** As the owner running parallel lanes, I want the crew and the list of what waits on me in the panel, so that I do not have to open the coordinator's tab.
- **US-8.** As the owner, I want the tokens each issue cost, so that I can see what work is expensive.
- **US-9.** As the owner, I want to see whether a repository is connected and to disconnect it, so that I stay in control of what is sent.
- **US-10.** As a user who does not use the Control Tower, I want dev-tasks to behave exactly as before.

## Functional Requirements

### Login, status and logout (Wave 1)

- **FR-1.** `dev-tasks tower login` takes the panel address and the tower token. The token is typed at a hidden prompt or read from standard input. It is never accepted as a command-line argument (D-27).
- **FR-2.** Login reads the repository (`owner/name`) from the git remote and shows it (D-27).
- **FR-3.** Before saving, login lists what will be sent and what will not, as in Data Requirements, and asks the owner to answer yes. `--yes` skips the question (D-27).
- **FR-4.** Login proves the address and token by sending an empty snapshot, which the contract accepts and which changes nothing on the panel. A refused token is not saved (D-27).
- **FR-5.** The panel address must be `https`, except `localhost` (D-27).
- **FR-6.** The address and token are stored in a user-level file outside every repository, readable only by the user, keyed by `owner/name`. `DEV_TASKS_TOWER_TOKEN` and `DEV_TASKS_TOWER_URL` override the file. The feature writes nothing in the repository (D-12).
- **FR-7.** `dev-tasks tower status` shows whether the repository is logged in, the panel address, whether the token comes from the file or the environment, the number of queued tower events, and the time of the last accepted push. It never shows the token (D-27).
- **FR-8.** `dev-tasks tower logout` removes the repository's entry, its queue and its session totals from the user-level files, and says that the token stays valid until it is revoked in the panel (D-27).
- **FR-9.** With no login, `sync` prints one line saying so and exits 0, and `emit` and every hook do nothing, queue nothing and make no network call (D-12, D-23, D-28).

### Sync (Wave 1)

- **FR-10.** `dev-tasks tower sync` builds one snapshot and sends it. It covers every row of the canonical table in `docs/roadmap.md`, every open issue, and every issue closed in the last 30 days. `--all` covers every issue (D-13).
- **FR-11.** Each roadmap row becomes a wave of its PRD, with its name, its one-line scope, its position in the table and its roadmap status (D-05, D-13).
- **FR-12.** Each issue is placed under its PRD and wave by the mapping `migrate projects` already uses. An issue that maps to none is sent with no PRD (D-09).
- **FR-13.** `sync` decides each issue step from this evidence (D-14):

  | Issue step     | Evidence                                                                      | Source         |
  | -------------- | ----------------------------------------------------------------------------- | -------------- |
  | Plan           | A task list for the issue exists in `workstream/`                             | Local file     |
  | Test design    | A test plan for the issue or its wave exists                                  | Local file     |
  | Build          | The status comment's sub-tasks, done of total; `passed` when all are done     | Status comment |
  | Quality gates  | The status comment's gates                                                    | Status comment |
  | Coverage gate  | The status comment's `coverage_gate`, with its reason when `SKIPPED`          | Status comment |
  | Fidelity audit | The status comment's fidelity value, and the fidelity report file as evidence | Status comment |
  | Merged         | A pull request that closes the issue is merged into a non-default branch      | GitHub         |
  | Shipped        | The issue is closed and its pull request reached the default branch           | GitHub         |

- **FR-14.** `sync` decides each wave stage from this evidence, which is the table of `prd-factory-board` FR-6 (D-09, D-15):

  | Wave stage | Evidence                                                                 | Source               |
  | ---------- | ------------------------------------------------------------------------ | -------------------- |
  | Refine     | The PRD file exists                                                      | Local file           |
  | Spec       | The wave's specification file exists                                     | Local file           |
  | Stories    | The wave's user-stories file exists                                      | Local file           |
  | Publish    | The publication report exists, or at least one issue belongs to the wave | Local file or GitHub |
  | Plan       | The wave's task plan exists                                              | Local file           |
  | Build      | A planner state file names the wave's plan, or every story is merged     | Local file or GitHub |
  | Audit      | The wave's fidelity rollup report exists                                 | Local file           |
  | Ship       | The roadmap row reads `Done`                                             | Roadmap              |

- **FR-15.** Evidence found gives `passed`, with the file, pull request, gate or issue as the evidence. Build is `in_progress` while a planner state file exists and some stories are not merged, and while an issue's sub-tasks are partly done (D-14, D-15).
- **FR-16.** A step or stage whose evidence is a local file that is not there is omitted from the snapshot. The absence of a local file is never reported (D-16).
- **FR-17.** On an issue that has a status comment, a step read from the status comment or from GitHub with no evidence is `pending`. On an issue without one, only what GitHub shows is reported and the other steps are omitted (D-14, D-16).
- **FR-18.** For a wave stage, `sync` never sends `failed` or `skipped`. For an issue step, it sends `failed` or `skipped` only when the status comment records that value (D-15, D-29).
- **FR-19.** The observed time is the evidence's own time, never the time of the sync (D-14, D-16, D-29):
  - a file: its last commit time when git tracks it and it has no local changes, otherwise its modification time;
  - a value from the status comment, including `pending`: the comment's last update time;
  - a merge: the merge time; Merged or Shipped `pending`: the issue's last update time;
  - the Ship stage: the roadmap file's last commit time.
- **FR-20.** `--dry-run` prints the snapshot as JSON and sends nothing. It works without a login (D-18, D-21).
- **FR-21.** A snapshot over 2,000 issues, 200 PRDs or 1 MiB is split into several, each with its own `push_id`. The PRDs and waves are sent before the issues that name them (D-18).
- **FR-22.** On a network error or a `500`, `sync` retries up to 3 times with the same `push_id`, about 15 seconds in total, then gives up. A failed snapshot is not stored (D-18).
- **FR-23.** On `401` or `403`, `sync` does not retry and prints one line that says the token was refused and names `dev-tasks tower login`. On `422` with `supported_versions`, it does not retry and prints one line that names the versions the panel accepts (D-18).
- **FR-24.** `sync` prints one line on success, with the counts sent and the panel's answer. It exits 0 on success and when not logged in, and 1 on any failure (D-18).
- **FR-25.** The `planner` runs `sync` at the start of a run, after each story checkpoint and at close-out. `product-engineer` runs it after each approved phase. The instruction lines are in the Claude, Copilot and Kiro copies of both agents, and tell the agent to continue whatever the exit code (D-17).

### Emit (Wave 2)

- **FR-26.** `dev-tasks tower emit <kind>` sends one tower event. It takes the issue or wave, the result, the reason when skipped, and the evidence. The CLI adds the repository, the branch, the `push_id`, the times and the workflow agent (D-22).
- **FR-27.** Agents emit at these moments and at no others (D-22):

  | Agent                  | Moment                                           | Tower event                                                         |
  | ---------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
  | `developer`            | Updates the status comment                       | `step_result` for Build, Quality gates and Coverage gate            |
  | `developer`            | Opens the pull request                           | `pull_request_linked`                                               |
  | `developer`, `planner` | Stops to wait for the owner; resumes             | `block_raised`; `block_cleared`                                     |
  | `verifier`             | Finishes a test plan; finishes an audit          | `step_result` for Test design; for Fidelity audit                   |
  | `planner`              | Writes a story checkpoint after a verified merge | `step_result` for Merged                                            |
  | `planner`              | Starts a run; finishes the rollup audit          | `stage_result` for Build; for Audit                                 |
  | `product-engineer`     | A phase is approved                              | `stage_result` for that stage; `step_result` for Plan on each issue |

- **FR-28.** `emit` may send `failed`, and `skipped` with a reason (D-22).
- **FR-29.** `emit` tries once, with a 5-second limit. It always exits 0, and a failure prints one line to standard error (D-23).
- **FR-30.** An event that could not be sent is saved with its original `push_id` and times to a queue file beside the login file. The next `emit` or `sync` for that repository sends the queued events first, oldest first. An event is dropped after 30 days, when the queue passes 500 events (oldest first), and at once when the panel answers `401`, `403` or `422` (D-23).

The sequence below shows one event when the panel cannot be reached, and its later delivery.

```mermaid
sequenceDiagram
    participant A as Agent or hook
    participant C as dev-tasks tower
    participant Q as Local queue
    participant T as Control Tower
    A->>C: emit step_result (quality gates, failed)
    C->>T: push, new push_id (5-second limit)
    T--xC: no answer
    C->>Q: save event with its push_id and observed time
    C-->>A: exit 0
    Note over A: the agent continues
    A->>C: next emit or sync
    C->>Q: read queued events, oldest first
    C->>T: push, same push_id
    T-->>C: 202 accepted (or 200 duplicate)
    C->>Q: remove event
```

### Lanes registry reader (Wave 3)

- **FR-31.** When `.claude/parallel-lanes.json` exists, `sync` reads `workstream/lanes/registry.md` from the state branch that file names (default `coordination`) through git, from any checkout, without switching branches, and adds a `lanes` block to the snapshot (D-25).
- **FR-32.** The block carries (D-25):

  - **crew:** one entry per row of the registry table, with `agent`, `lane`, `status` (`idle`, `active`, `blocked`, `review` or `done`), `assigned` (issue numbers or a wave) and `pull_request` when there is one;
  - **waiting on the owner:** one entry per line of that list, with `text`, `lane` and `since`.

  The Queue section is not sent. The block's observed time is the registry file's last commit time on the state branch.

- **FR-33.** With no parallel-lanes config, the block is omitted. With a config and a registry that is missing or cannot be parsed, the block is sent with `status: unreadable` and no entries, and the rest of the snapshot is sent as usual (D-25).

### Claude Code hooks (Waves 2 and 3)

- **FR-34.** Wave 2 adds two hooks that call `dev-tasks tower emit` (D-24):
  - when a `gh pr create` command has just succeeded: `pull_request_linked`;
  - when the session stops to wait for the owner: `block_raised` for the owner; when the owner replies: `block_cleared`.
- **FR-34a.** "Waiting for the owner" means what Claude Code reports as such: a permission prompt left unanswered, or a session idle after it finished responding. Claude Code reports these after a delay of a few seconds to about a minute, so a wait shorter than that is not sent (D-24).
- **FR-35.** A hook takes the issue from the branch name (`issue/<n>-…` or `story/<n>-…`) and does nothing on any other branch. A hook raises at most one block per issue while one it raised is still open (D-24).
- **FR-36.** Wave 3 adds a hook that fires when a session ends and sends `session_ended` with the model name, `input_tokens` and `output_tokens`, one event per model the session used (D-26).
- **FR-37.** The session-end hook reads only the token counts and model names the session recorded. It sends no prompt, reply or file content. When it cannot read them, it sends nothing; it never estimates (D-26).
- **FR-38.** The target of `session_ended` is the issue in the branch name; on a planner integration branch, the wave the planner state file names; on any other branch nothing is sent (D-26).
- **FR-39.** A session that ends more than once sends only the tokens used since its last send. The last totals sent per session are kept in the user-level state (D-26).
- **FR-40.** Every hook exits 0, has a short time limit, and prints nothing into the session. The hooks ship in the Claude profile through `dev-tasks install` and `update`, and do nothing without a login. Copilot and Kiro get no hooks from this PRD (D-24, D-26).

### Runbook

- **FR-41.** `docs/runbooks/control-tower.md` ships in Wave 1 and is updated in Waves 2 and 3, each time in the pull request that delivers the change. It covers login, what is sent, `sync`, `--dry-run`, `status`, `logout`, the queue, the hooks and each failure line (D-28).

## Business Rules

- **BR-1. Never block.** No command or hook of this feature may stop or delay the workflow. An agent continues whatever the exit code, `emit` and hooks always exit 0, and one event waits at most 5 seconds (D-06, D-17, D-23, D-24).
- **BR-2. The sender decides; the evidence is its own.** A result is sent only with evidence the sender read, and with the time that evidence came to exist (D-04, D-14, D-29).
- **BR-3. Absence is claimed only from shared sources.** `pending` is sent only for a cell backed by the status comment, GitHub or the roadmap. A missing local file is not reported (D-16).
- **BR-4. Inert until login.** Without a login there is no network call, no queue and no output from agents' calls or hooks (D-12).
- **BR-5. Nothing in the repository.** The address, the token, the queue and the session totals live in user-level files. `DEV_TASKS_TOWER_TOKEN` and `DEV_TASKS_TOWER_URL` override them (D-12).
- **BR-6. A retry reuses its `push_id`.** A new push always gets a new one (D-03, D-18, D-23).
- **BR-7. Token counts.** Input tokens count new input and cache writes. Cache reads are not counted (D-26).
- **BR-8. One contract version.** The sender speaks ingestion contract version 1. It does not fall back to another version; a `422` naming other versions is reported to the owner (D-18).

## Data Requirements

The feature stores three things, all in user-level files readable only by the user (D-12, D-23, D-26):

| Stored         | Content                                                          | Removed by                            |
| -------------- | ---------------------------------------------------------------- | ------------------------------------- |
| Login          | Per `owner/name`: panel address, tower token, last accepted push | `tower logout`                        |
| Queue          | Unsent tower events with their `push_id` and times               | Delivery, 30 days, 500 events, logout |
| Session totals | Per session: the token totals already sent                       | `tower logout`                        |

What a push may carry, which is also what login shows (FR-3). The list follows the contract's fields:

- the repository name, the branch name, whether it is the default branch, the CLI version and the platform;
- PRD slugs and titles, roadmap status; wave keys, names, one-line scopes and positions;
- issue numbers and titles, sub-task counts, the coverage gate value and its reason, the count of drift findings;
- results with their observed times, skip reasons, and evidence references (file paths, pull request and issue numbers, gate names);
- pull request numbers, addresses, states and base branches;
- for a wait on the owner: since when, and a note when an agent gives one;
- the lanes registry entries of FR-32, including the text of the "Waiting on the owner" lines;
- the name of the workflow agent that reported, model names and token counts.

Never sent: source code, file contents, prompts, replies, the tower token in a body, or anything from another repository (D-27).

## Non-Goals (Out of Scope)

- The panel and its contracts. The fleet owns them; this PRD changes nothing in the ingestion contract (D-02, D-28).
- Reading from the panel. The tower token grants no read (D-28).
- A CI or scheduled `sync` (D-17).
- `changes_requested` events (D-22).
- Hooks on gate commands such as `pnpm test`, and hooks for Kiro or Copilot (D-24).
- Hosts other than GitHub (D-28).
- Revoking a token; that is done in the panel (D-27, D-28).
- A new runtime dependency (D-10, D-28).
- A consent setting stored in the repository (D-12, D-27).
- Reviving `prd-factory-board`. Its evidence table is reused here; its static page stays parked (D-09).

## Design Considerations

There is no graphical interface. The surface is the command line:

- Every outcome is one plain line. A failure line names what failed and the command that fixes it (D-18).
- The consent text at login is a short list in plain words, in the order of Data Requirements (D-27).
- `--dry-run` output is the JSON that would be sent, unchanged, so it can be compared with the contract (D-18, D-21).
- Calls made by agents and hooks are silent unless something failed.

## Technical Considerations

- **Placement.** The feature follows the `core/merge-gate` precedent: a command group in `bin/` and a module under `core/` (D-09).
- **Transport.** Node 24's built-in `fetch`; no new dependency (D-10).
- **GitHub.** Read through `gh`, as the rest of the CLI does (D-05).
- **Contract fixtures.** The contract's valid and invalid fixtures are copied into this repository under a path that names the contract version, and the snapshots and events the sender builds are tested against them. Neither repository depends on the other at build time (D-28).
- **Registry shape.** A test reads the `parallel-lanes` skill's own registry template, so a change to the registry's shape fails here first (D-25).
- **Expected advisory findings.** The glossary check scans new exported identifiers for forbidden synonyms. Names such as `dryRun` or `lanes` will produce `glossary-forbidden-synonym` findings, which are advisory and do not block. They are expected, and are settled by D-20 and D-21.
- **Tracked `workstream/` files.** On 2026-12-30 the owner removed the rule that ignored `workstream/*.md` in this repository, so its evidence files are committed. FR-16 still holds, because a consumer repository may ignore them and an uncommitted file exists in one checkout only (D-16).
- **Cross-repo order** (D-08): fleet Wave A, then Wave 1 here, then fleet Wave B, then Wave 2 here, then Wave 3 here, then fleet Wave C.

## Acceptance Criteria

- **AC-1.** Given no login, when `sync`, `emit`, `status` and each hook run, then no network call is made, `sync` and `status` each print one line, and every exit code is 0. (FR-9)
- **AC-2.** Given `tower login` with a token on the command line, then the command refuses it. Given a token the panel refuses, then nothing is saved. (FR-1, FR-4)
- **AC-3.** Given `tower login`, then the list of what is sent is shown before the question, and nothing is saved on any answer but yes. (FR-3)
- **AC-4.** Given a login, then no file inside the repository is created or changed by any `tower` command or hook. (FR-6)
- **AC-5.** Given this repository, when `sync --dry-run` runs, then the output has one wave per roadmap row, every open issue and every issue closed in the last 30 days, and it passes the contract's snapshot rules. (FR-10, FR-11, FR-20)
- **AC-6.** Given an issue whose task list file is not in the checkout, then its Plan step is absent from the snapshot, not `pending`. (FR-16)
- **AC-7.** Given an issue with a status comment and no merged pull request, then Merged is `pending` with the issue's last update time. Given an issue without a status comment, then only steps GitHub shows are present. (FR-17, FR-19)
- **AC-8.** Given a roadmap row that reads `Done` and no rollup report, then Ship is `passed` and Audit is absent. (FR-14, FR-16)
- **AC-9.** Given any snapshot, then no observed time equals the time of the sync, and no wave stage is `failed` or `skipped`. (FR-18, FR-19)
- **AC-10.** Given 2,500 issues, when `sync --all` runs, then more than one push is sent, each within the contract's limits and each with its own `push_id`. (FR-21)
- **AC-11.** Given a panel that answers `500` and then `202`, then `sync` succeeds and both requests carry the same `push_id`. Given `401`, then one request is made and the line names `dev-tasks tower login`. (FR-22, FR-23)
- **AC-12.** Given an unreachable panel, when `emit` runs, then it returns within 5 seconds with exit code 0 and the event is in the queue. When the panel is back and `emit` or `sync` runs, then the queued event is sent first with its original `push_id` and observed time, and leaves the queue. (FR-29, FR-30)
- **AC-13.** Given a queued event the panel answers with `422`, then it is dropped and not sent again. (FR-30)
- **AC-14.** Given the instruction files of the four agents in the Claude, Copilot and Kiro trees, then each carries the `emit` and `sync` lines of FR-25 and FR-27, and each line says to continue on failure. (FR-25, FR-27)
- **AC-15.** Given a session on branch `issue/12-x` in which `gh pr create` succeeds, then one `pull_request_linked` for issue 12 is emitted. Given the same on branch `main`, then nothing is emitted. (FR-34, FR-35)
- **AC-16.** Given a parallel-lanes config and a registry of three crew rows and two waiting lines, then the `lanes` block has `status: ok`, three crew entries and two waiting entries. Given a registry that cannot be parsed, then `status: unreadable` and the rest of the snapshot is unchanged. Given no config, then no `lanes` block. (FR-31 to FR-33)
- **AC-17.** Given a session that used two models on an issue branch, then two `session_ended` events are sent. Given the same session resumed and ended again, then only the tokens used since the first end are sent. (FR-36, FR-39)
- **AC-18.** Given any output of any `tower` command, including errors and `--dry-run`, then the token does not appear in it. (FR-7, FR-20)
- **AC-19.** The runbook exists in the Wave 1 pull request and is changed in the Wave 2 and Wave 3 pull requests. (FR-41)

## Success Metrics

| Wave | It worked when                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------------- |
| 1    | A `sync` of this repository is accepted by the fleet's deployed panel, and every roadmap row and open issue appears there  |
| 1    | Every snapshot `sync` can build passes the contract's valid fixtures, copied here by contract version                      |
| 2    | After one full planner run, a `sync` changes no result that the run's events already reported                              |
| 2    | With the panel unreachable, an agent run finishes as it does today, and no `emit` call takes longer than 5 seconds         |
| 3    | The lanes block is accepted with every crew row of the registry, and an issue's token total equals the sum of its sessions |
| All  | With no login, the commands and hooks make no network call                                                                 |

This repository is the first tower repository; each wave is checked here before release (D-28).

## Assumptions

- **A-1.** The fleet's panel is deployed and reachable before Wave 1 is checked against it. Its live deploy was pending on 2026-12-30 (D-01).
- **A-2.** Ingestion contract version 1 stays as its document v1.4 describes it while the three waves are built (D-01).
- **A-3.** The status comment keeps the shape `github-ops` defines, since four issue steps are read from it (D-14).
- **A-4.** Claude Code keeps telling a hook when a session waits for the owner (its permission and idle notifications, checked in its hooks reference on 2026-12-31), and keeps recording token counts by model in the session's transcript. The second is not a documented format: Claude Code's documentation says the transcript's entry format is internal and changes between versions. FR-37 therefore sends nothing when the counts cannot be read, and a test pins the format this feature reads (D-24, D-26).
- **A-5.** The lanes registry keeps its three sections and its table columns (D-25).

## Constraints and Dependencies

- Node `>=24`; the only runtime dependency stays `execa` (D-10).
- `gh` must be installed and authenticated for `sync`.
- Wave 1 needs fleet Wave A deployed. Wave 2 is checked against fleet Wave B. Fleet Wave C waits on Wave 3 here (D-08).
- `docs/tech.md` forbids exposing a network API and sending project data to a third party without explicit authorization. This feature exposes nothing and sends only after FR-3 (D-10, D-27).

## Security and Compliance

- **Authorization to send.** Given once per repository and machine at login, after the list of what is sent is shown (FR-3).
- **The token.** Never on a command line, never printed, never written in the repository, never in a request body or address; sent only in the `Authorization` header over `https` (FR-1, FR-5, FR-6, AC-18).
- **Storage.** User-level files readable only by the user (FR-6).
- **Scope of a leak.** A tower token writes Control Tower data for one repository and reads nothing (fleet PRD FR-4), so a leaked token can add false progress for that repository and nothing else.
- **Free text.** Titles, skip reasons, block notes and "Waiting on the owner" lines are sent as written. The owner is told so at login, and the runbook says not to put secrets in them (FR-3, FR-41).
- **Hooks.** They run a fixed command, take only the branch name and the session's own records as input, and never run text taken from a tool's output (FR-34 to FR-40).

## Open Questions

- **OQ-1 (fleet).** The contract does not say whether an issue may name a PRD or wave that is not in the same push. FR-21 sends PRDs and waves first; the fleet should confirm that a later push may refer to them.
- **OQ-2 (fleet).** The contract does not say what a second `block_raised` does while a wait is open. FR-35 avoids it for hooks; an agent and a hook may still both raise one.
- **OQ-3 (specification).** The session-end hook has a budget of about 1.5 seconds, shared by all such hooks, so it must hand its work to a process that outlives it. Sub-agent use is recorded in separate transcript files; the specification decides whether it is counted. It also confirms that a hook can read the pull request address from the output of `gh pr create` (A-4).
- **OQ-4 (specification).** The exact path and format of the user-level files, on macOS, Linux and Windows.

## Decisions

All IDs are from `workstream/decisions-control-tower-sender.md`. A fleet decision is always named as such.

| ID   | Decision (short form)                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| D-01 | The receiver is the fleet's Control Tower, PRD v1.6, ingestion contract version 1                                       |
| D-02 | The fleet owns the panel and contracts; this repository owns the sending side and cites the contract by version         |
| D-03 | One POST address, bearer token, 1 MiB limit, `push_id` for retries                                                      |
| D-04 | The sender decides each result, with observed time and evidence; omitted means not reported                             |
| D-05 | Sources: roadmap, PRDs, `workstream/`, lanes registry, GitHub through `gh`                                              |
| D-06 | Three triggers (instructions, hooks, by hand), never blocking                                                           |
| D-07 | Model and tokens only where Claude Code hooks run                                                                       |
| D-08 | Cross-repo order: fleet A, sync, fleet B, emit and hooks, fleet C                                                       |
| D-09 | Prior art reused: factory-board FR-6, projects-tracking mapping, roadmap parser, `core/merge-gate` layout               |
| D-10 | Opt-in per repository, consumer-owned credentials, Node 24 `fetch`, no new dependency                                   |
| D-11 | One PRD, three waves: Sync; Emit; Crew and cost                                                                         |
| D-12 | Login stored in a user-level file with environment override; nothing in the repository                                  |
| D-13 | `sync` covers every roadmap row, open issues and issues closed in the last 30 days; `--all` for everything              |
| D-14 | Evidence per issue step; three rules (rule 1 superseded in part by D-16)                                                |
| D-15 | Evidence per wave stage from factory-board FR-6; the glossary's wave stage keeps its name and gets a reworded invariant |
| D-16 | A missing local file is omitted, never sent as `pending`                                                                |
| D-17 | Agents run `sync` at batch boundaries, shipped in Wave 1; no CI run                                                     |
| D-18 | Retries, no stored snapshot, split oversized snapshots, exit codes, the option that prints without sending              |
| D-19 | Nine new terms                                                                                                          |
| D-20 | Lane is its own glossary term, with the owner's definition; the door entry keeps its ban                                |
| D-21 | The option is named `--dry-run`; "dry run" stays forbidden for shadow mode                                              |
| D-22 | Agents emit at the moments they already record progress                                                                 |
| D-23 | A local queue for unsent tower events                                                                                   |
| D-24 | Two Wave 2 hooks: pull request opened, waiting for the owner; Claude Code only                                          |
| D-25 | The lanes registry is read from the state branch through git; `unreadable` when it cannot be parsed                     |
| D-26 | Session-end hook: one event per model, targeted by branch, only unsent tokens, cache reads not counted                  |
| D-27 | Login shows what is sent and asks; `status` and `logout`                                                                |
| D-28 | Exclusions and success measures; this repository is the first tower repository                                          |
| D-29 | A `pending` carries the update time of the shared source that shows it (chosen while drafting; approved with PRD v1.0)  |

## Vocabulary

| Term           | Status in glossary | Bounded context                  | Definition (proposals only) | Forbidden synonyms (proposals only) |
| -------------- | ------------------ | -------------------------------- | --------------------------- | ----------------------------------- |
| Control Tower  | existing           | AI-assisted development workflow |                             |                                     |
| tower token    | existing           | AI-assisted development workflow |                             |                                     |
| push           | existing           | AI-assisted development workflow |                             |                                     |
| snapshot       | existing           | AI-assisted development workflow |                             |                                     |
| tower event    | existing           | AI-assisted development workflow |                             |                                     |
| issue step     | existing           | AI-assisted development workflow |                             |                                     |
| result         | existing           | AI-assisted development workflow |                             |                                     |
| evidence       | existing           | AI-assisted development workflow |                             |                                     |
| observed time  | existing           | AI-assisted development workflow |                             |                                     |
| wave stage     | conflict → D-15    | AI-assisted development workflow |                             |                                     |
| lane           | conflict → D-20    | AI-assisted development workflow |                             |                                     |
| status comment | existing           | AI-assisted development workflow |                             |                                     |
| runbook        | existing           | AI-assisted development workflow |                             |                                     |
| tracking issue | existing           | AI-assisted development workflow |                             |                                     |
| door           | existing           | AI-assisted development workflow |                             |                                     |
| shadow mode    | existing           | AI-assisted development workflow |                             |                                     |

Appended on approval (ubiquitous-language v1.6): the nine new terms; the **lane** entry with the definition, invariants and forbidden synonyms of D-20; a note in the **door** entry's invariants that lane is its own term; and the **wave stage** invariant reworded as D-15 says.
