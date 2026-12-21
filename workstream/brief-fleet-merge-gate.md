# Brief: the agent-fleet side of the merge gate

For the `product-engineer` session in `llipe/dev-tasks-agent-fleet`. This is input to a PRD there, not a PRD. It records what was decided in `llipe/dev-tasks` and what is left for the fleet to decide.

## Changelog

| Version | Date       | Summary                                                                                                                                      | Author                    |
| ------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 1.3 | 2026-12-21 | v1 marker has exactly five fields; never `GITHUB_TOKEN` (D-67, D-71). | @llipe / planner |
| 1.2 | 2026-12-21 | Webhook match is case-insensitive (D-68); answer markers are read in any field order and sha case (D-67); the rules refusal is deduplicated against any `[bot]` fleet refusal (D-65). | @llipe / planner |
| 1.1     | 2026-12-20 | Rewritten after the HOW phase: one evaluator in the dev-tasks CLI (`merge-gate#D-33`). The fleet runs it; it does not re-implement the rules. | @llipe / product-engineer |
| 1.0     | 2026-12-19 | `prd-merge-gate` v1.1 approved; brief released. D-28 added.                                                                                  | @llipe / product-engineer |
| 0.1     | 2026-12-19 | Draft, written with `prd-merge-gate` v1.0 (not yet approved).                                                                                | @llipe / product-engineer |

## What exists

- **PRD:** `llipe/dev-tasks` → `docs/requirements/prd-merge-gate.md` (v1.1, approved). A deterministic gate that merges a pull request without the owner through a door the owner has set to `on`.
- **Specification:** `workstream/specification-merge-gate-release-1.md` in that repository. §6 is the command interface, §5.3 the comment marker, §9 what the fleet does.
- **Decisions:** `workstream/decisions-merge-gate.md` in that repository, D-01 to D-43. Cite them as `merge-gate#D-NN`.
- **Split:** dev-tasks owns the whole evaluation as a CLI command. The fleet runs that command with its GitHub App credential (`merge-gate#D-25`, `D-33`).

## What the fleet must deliver

| #   | Deliverable                                                                                                                                                                                    | Source                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | A webhook rule: `issue_comment` whose body starts with `/merge ` in any letter case (D-68), from `OWNER`, `MEMBER` or `COLLABORATOR`, starts a job that runs `dev-tasks merge-gate evaluate <pr>`.                       | `merge-gate#D-18`, `D-30`      |
| 2   | A webhook rule: `workflow_run` completed with conclusion `failure` on the default branch starts a job that runs `dev-tasks merge-gate after-run <head sha> --run-url <url>`.                   | `merge-gate#D-19`, `D-39`      |
| 3   | A job image with Node and `@llipe.com/dev-tasks` at a pinned version, with the App installation token exported as `GH_TOKEN`.                                                                  | `merge-gate#D-34`, `D-36`      |
| 4   | When the job fails before the CLI can answer: one pull-request comment in the gate's marker form with `outcome=error path=fleet`, so the local fallback recognises a broken fleet.             | specification §5.3, §9         |
| 5   | A run record in the panel for every job, taken from the JSON line the command prints.                                                                                                          | `merge-gate#D-23`              |

## Constraints already decided

- **The fleet decides nothing about a merge.** No model call, no rule, no condition of its own. It routes two events to one command (`merge-gate#D-33`).
- **The App token is the gate's authority.** The command gives full authority only to a GitHub App installation token; with any other credential it applies the fallback's limits (`merge-gate#D-36`).
- **Never widen authority.** The fleet does not edit `.dev-tasks/merge-gate.json`, change a mode, or clear a merge hold.
- **Pin the CLI version.** A rule change ships as a dev-tasks release; the fleet moves its pin deliberately.
- **Vocabulary.** merge gate, door, merge hold, shadow mode. Not: auto-merge, merge bot, tier, risk level, freeze, lock, dry run (`merge-gate#D-26`).

- **Marker v1 has exactly five fields** (`request`, `door`, `sha`, `outcome`, `path`). They may appear in any order and the sha in any case (D-67); a new field means a `v2` marker, which the CLI reads as "answered, outcome unknown".
- **Token:** the fleet job uses its own App installation token, never a workflow's `GITHUB_TOKEN` (D-71).

## Open for the fleet to decide

1. Whether the job is a new lightweight runtime or a step of an existing one. It needs no model.
2. How the pinned version is configured, per consumer or fleet-wide.
3. Whether failed deploy workflows reach rule 2 as `workflow_run` events in each consumer, or need a second rule.

## To verify before the first `on`

1. `GET /installation/repositories` succeeds with the App installation token and fails with a user token (the command's path detection, specification §7).
2. A merge made with the App installation token starts the consumer's default-branch workflows (PRD FR-19).

## Not ready yet

Start the fleet PRD after the dev-tasks specification is approved. Build against a published dev-tasks version that contains `merge-gate`; none does yet.
