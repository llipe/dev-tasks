# Brief: the agent-fleet side of the merge gate

For the `product-engineer` session in `llipe/dev-tasks-agent-fleet`. This is input to a PRD there, not a PRD. It records what was decided in `llipe/dev-tasks` and what is left for the fleet to decide.

## Changelog

| Version | Date       | Summary                                                                                                                                      | Author                    |
| ------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 1.5 | 2026-12-29 | dev-tasks 0.19.0 is published with `merge-gate`, so the fleet PRD can start. Added "Fleet state on 2026-12-29": what the fleet already has, and four gaps found in its `main` (no runtime that runs the CLI, a case-sensitive `prefix` operator against D-68, the bot guard of llipe/dev-tasks-agent-fleet#578, the fleet's own dev-tasks pin at 0.16.4). | @llipe / Claude Code |
| 1.4 | 2026-12-23 | Brought up to the PRD-level rollup: the score and the post retry (D-73, D-74, D-76); `after-run` takes `workflow_run.html_url` and strips its fragment (D-78); the App-token rule for `after-run` (D-79); the separate `workflow_run` endpoint with the bot guard off, and llipe/dev-tasks-agent-fleet#578 (D-92); the run conclusions that call `after-run` (D-94). Decisions cited to D-94, specification v1.12, PRD v1.4. | @llipe / planner |
| 1.3 | 2026-12-21 | v1 marker has exactly five fields; never `GITHUB_TOKEN` (D-67, D-71). | @llipe / planner |
| 1.2 | 2026-12-21 | Webhook match is case-insensitive (D-68); answer markers are read in any field order and sha case (D-67); the rules refusal is deduplicated against any `[bot]` fleet refusal (D-65). | @llipe / planner |
| 1.1     | 2026-12-20 | Rewritten after the HOW phase: one evaluator in the dev-tasks CLI (`merge-gate#D-33`). The fleet runs it; it does not re-implement the rules. | @llipe / product-engineer |
| 1.0     | 2026-12-19 | `prd-merge-gate` v1.1 approved; brief released. D-28 added.                                                                                  | @llipe / product-engineer |
| 0.1     | 2026-12-19 | Draft, written with `prd-merge-gate` v1.0 (not yet approved).                                                                                | @llipe / product-engineer |

## What exists

- **PRD:** `llipe/dev-tasks` → `docs/requirements/prd-merge-gate.md` (v1.4). A deterministic gate that merges a pull request without the owner through a door the owner has set to `on`.
- **Specification:** `workstream/specification-merge-gate-release-1.md` in that repository (v1.12). §6 is the command interface, §5.3 the comment marker, §8.5 to §8.8 the merge, the post and `after-run`, §9 what the fleet does.
- **Decisions:** `workstream/decisions-merge-gate.md` in that repository, D-01 to D-94. Cite them as `merge-gate#D-NN`.
- **Split:** dev-tasks owns the whole evaluation as a CLI command. The fleet runs that command with its GitHub App credential (`merge-gate#D-25`, `D-33`).

## What the fleet must deliver

| #   | Deliverable                                                                                                                                                                                    | Source                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | A webhook rule: `issue_comment` whose body starts with `/merge ` in any letter case (D-68), from `OWNER`, `MEMBER` or `COLLABORATOR`, starts a job that runs `dev-tasks merge-gate evaluate <pr>`.                       | `merge-gate#D-18`, `D-30`      |
| 2   | A webhook rule: `workflow_run` completed with conclusion `failure`, `timed_out` or `startup_failure` on the default branch (not `cancelled`, D-94) starts a job that runs `dev-tasks merge-gate after-run <head sha> --run-url <workflow_run.html_url>`. The URL is passed as it is; the command strips a trailing `#fragment` (D-78). The rule goes on a separate endpoint (see the constraints below). | `merge-gate#D-19`, `D-39`, `D-78`, `D-92`, `D-94` |
| 3   | A job image with Node and `@llipe.com/dev-tasks` at a pinned version, with the App installation token exported as `GH_TOKEN`.                                                                  | `merge-gate#D-34`, `D-36`      |
| 4   | When the job fails before the CLI can answer: one pull-request comment in the gate's marker form with `outcome=error path=fleet`, so the local fallback recognises a broken fleet.             | specification §5.3, §9         |
| 5   | A run record in the panel for every job, taken from the JSON line the command prints. A job whose line says `merged` but whose pull request has no gate comment is a failure to report (see the constraints below). | `merge-gate#D-23`, `D-74`      |

## Constraints already decided

- **The fleet decides nothing about a merge.** No model call, no rule, no condition of its own. It routes two events to one command (`merge-gate#D-33`).
- **The App token is the gate's authority.** The command gives full authority only to a GitHub App installation token; with any other credential it applies the fallback's limits (`merge-gate#D-36`).
- **Never widen authority.** The fleet does not edit `.dev-tasks/merge-gate.json`, change a mode, or clear a merge hold.
- **Pin the CLI version.** A rule change ships as a dev-tasks release; the fleet moves its pin deliberately.
- **Vocabulary.** merge gate, door, merge hold, shadow mode. Not: auto-merge, merge bot, tier, risk level, freeze, lock, dry run (`merge-gate#D-26`).

- **Marker v1 has exactly five fields** (`request`, `door`, `sha`, `outcome`, `path`). They may appear in any order and the sha in any case (D-67); a new field means a `v2` marker, which the CLI reads as "answered, outcome unknown".
- **Token:** the fleet job uses its own App installation token, never a workflow's `GITHUB_TOKEN` (D-71).
- **`after-run` needs an App token and a `fleet_app`.** On an App token with `fleet_app: null` the command refuses: exit 1 with the reason, and nothing is written (D-79, the rule `evaluate` applies, D-66).
- **A failed post after a merge.** The command retries the post only after a network error or a `5xx`, never after a `4xx`, re-reading the comments before each retry (D-76). If the post still fails, the line says `merged` and the command exits 1 (D-74). The job must report that as a failure, and the pull request has no gate comment, so `after-run` does not treat it as a gate merge (D-74, D-91).
- **Score.** The command counts a shadow miss as any check run on the merge commit that concluded other than `success`, `neutral` or `skipped`, over every run, and the owner excuses a run with `/merge unrelated` (D-73). The fleet reads the score from the command's output and does not count it itself.
- **Run conclusions that call `after-run` (D-94).** `failure`, `timed_out` and `startup_failure`. `cancelled` is left out, because it is usually a newer push superseding the run. `after-run` does not read the conclusion, so the list lives only in the fleet's rule.
- **Separate `workflow_run` endpoint (D-92).** A gate merge is made with the fleet App, so the run it starts is sent as the fleet's bot, and the fleet's default bot guard drops it; `after-run` then never sets the hold. Put the `workflow_run` rule on a second endpoint of the fleet, with `workflow_run` as its only event in the allowlist and "Ignore events from the fleet's bot" off. That endpoint has its own signing secret and its own GitHub webhook registration, sending only "Workflow runs". The `/merge` rule keeps its guard on. `after-run` only adds a label, reopens the hold issue if it was closed, and posts a comment, once per merge, so no loop starts. The fleet issue llipe/dev-tasks-agent-fleet#578 asks for `workflow_run` to be exempt from the bot guard; once it lands, the separate endpoint is not needed.

## Open for the fleet to decide

1. Whether the job is a new lightweight runtime or a step of an existing one. It needs no model.
2. How the pinned version is configured, per consumer or fleet-wide.
3. Whether failed deploy workflows reach rule 2 as `workflow_run` events in each consumer, or need a second rule.

## To verify before the first `on`

1. `GET /installation/repositories` succeeds with the App installation token and fails with a user token (the command's path detection, specification §7).
2. A merge made with the App installation token starts the consumer's default-branch workflows (PRD FR-19).
3. A red run on `main` after a gate merge sets the merge hold through the separate endpoint (D-92, runbook "Before any door is on", check 5).

## Ready to start

dev-tasks `0.19.0` is on npm since 2026-12-29 and contains `merge-gate` (`init`, `evaluate`, `after-run`). The specification is approved (v1.12). The fleet PRD can start; pin `@llipe.com/dev-tasks@0.19.0`.

## Fleet state on 2026-12-29

Read from `llipe/dev-tasks-agent-fleet` at `main` `72e1485`. No merge-gate PRD, story, branch or code exists there yet. The only merge-gate item is the open issue llipe/dev-tasks-agent-fleet#578.

**Already there (`prd-webhook-triggers`, Waves A to E, live since 2026-10-20):**

- A signed inbound endpoint with a delivery log, and rules that start a run.
- `issue_comment` and `workflow_run` among the events an endpoint can allow.
- Rule conditions `equals`, `not_equals`, `contains`, `prefix`, `suffix`, `in`, `exists` and `matches_event`. `in` covers the author association of deliverable 1 and the three conclusions of deliverable 2.
- A per-endpoint "Ignore events from the fleet's bot" setting, so the separate `workflow_run` endpoint of D-92 can be set up today.
- Working `/review`, `/audit` and `/bug-fix` comment rules to copy from.

**Gaps:**

| #   | Gap                                                                                                                                                                                                                              | Affects            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 1   | No runtime runs the CLI. A rule starts an agent, and the agents are `bug-fix`, `code-review`, `dependency-update` and `security-analyst`. Open decision 1 below is therefore the first thing the PRD must settle.                | Deliverables 1 to 5 |
| 2   | `prefix` is case-sensitive (`field.startsWith(value)` in `panel/lib/domain/webhook-routing.ts`). D-68 needs `/merge ` in any letter case. The fleet needs a case-insensitive match, or a rule per spelling it chooses to accept. | Deliverable 1      |
| 3   | The bot guard drops a `workflow_run` sent as the fleet's bot (llipe/dev-tasks-agent-fleet#578, open). The separate endpoint is the workaround until it is fixed.                                                                 | Deliverable 2      |
| 4   | The fleet repository's own dev-tasks install is pinned at `0.16.4`. This matters only when the fleet repository becomes a consumer of the gate; the job image's pin (deliverable 3) is separate.                                 | First consumer     |

A rule value is a literal, so the default-branch condition of deliverable 2 names the branch (`workflow_run.head_branch equals main`) per rule.
