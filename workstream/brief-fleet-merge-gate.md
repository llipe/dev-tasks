# Brief: the agent-fleet side of the merge gate

For the `product-engineer` session in `llipe/dev-tasks-agent-fleet`. This is input to a PRD there, not a PRD. It records what was decided in `llipe/dev-tasks` and what is left for the fleet to decide.

## Changelog

| Version | Date       | Summary                                                       | Author                    |
| ------- | ---------- | ------------------------------------------------------------- | ------------------------- |
| 1.0 | 2026-12-19 | `prd-merge-gate` v1.1 approved; brief released. D-28 added. | @llipe / product-engineer |
| 0.1     | 2026-12-19 | Draft, written with `prd-merge-gate` v1.0 (not yet approved). | @llipe / product-engineer |

## What exists

- **PRD:** `llipe/dev-tasks` → `docs/requirements/prd-merge-gate.md` (v1.1, approved). A deterministic gate that merges a pull request without the owner through a door the owner has set to `on`.
- **Decisions:** `workstream/decisions-merge-gate.md` in that repository, D-01 to D-28. Cite them as `merge-gate#D-NN`.
- **Split:** dev-tasks owns the contract: rules file, doors, conditions, comment content, the local fallback. The fleet builds the agent that answers `/merge` against that contract (`merge-gate#D-25`).

## What the fleet must deliver

| #   | Deliverable                                                                                                                                                                            | Source                              | Release |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------- |
| 1   | A `/merge` trigger: a pull-request comment from a write-access account, routed like `/review`.                                                                                         | `merge-gate#D-17`, `D-18`; PRD FR-14 | 1       |
| 2   | The evaluation: read the rules file from the default branch, select the door, check the conditions at the head commit, answer with one comment.                                        | PRD FR-1 to FR-17                   | 1       |
| 3   | Shadow mode: "would merge" or "would not merge: <condition>", nothing merged, running score in each comment, miss detection.                                                           | `merge-gate#D-20`; PRD FR-23 to FR-27 | 1       |
| 4   | The merge for a door set to `on`: merge commit, branch deleted, no squash, rebase or admin.                                                                                            | `merge-gate#D-14`; PRD FR-18        | 1       |
| 5   | The hold after a red run: when the default-branch run or its deploy fails after a gate merge, set the merge-hold label and comment on the merged pull request. Never revert, never clear. | `merge-gate#D-19`; PRD FR-20 to FR-22 | 1       |
| 6   | A run record in the panel for every evaluation.                                                                                                                                        | `merge-gate#D-23`                   | 1       |
| 7   | The standard door live, with its own exit bar.                                                                                                                                         | `merge-gate#D-11`                   | 2       |

## Constraints already decided

- **Deterministic.** No model decides whether to merge. The gate does not read the content of a change (`merge-gate#D-15`).
- **Same answer as the local command.** For the same pull request, commit and rules, both paths give the same outcome and the same failed condition (PRD BR-5, AC-17).
- **Rules from the default branch only.** Never from the pull request's head (PRD FR-3).
- **A request covers one commit.** A push after the comment voids it (`merge-gate#D-18`).
- **Never widen authority.** The agent does not edit the rules file, change a mode, or clear a hold (PRD BR-2).
- **Default off.** No rules file means no merge and no verdict (`merge-gate#D-12`).
- **Standard door is shadow-only in release 1,** whatever the rules file says (PRD FR-27).
- **Vocabulary.** merge gate, door, merge hold, shadow mode. Not: auto-merge, merge bot, tier, risk level, freeze, lock, dry run (`merge-gate#D-26`).

## Reuse from the fleet

- **`prd-webhook-triggers` and `prd-code-review-agent`.** The `/review` route and its write-access check carry over to `/merge`.
- **Code-review verdict comments.** The standard door reads the reviewer's verdict and commit from the reviewer's marker comment. Goal 4 of `prd-code-review-agent` ("the verdict gates nothing") changes when the standard door goes live in release 2, not before.

## Open for the fleet to decide

1. Which credential merges. The merge must start the same default-branch workflows an owner's merge starts (PRD FR-19); a default workflow token does not. Confirm before the first `on`.
2. How the agent learns of a failed default-branch run or deploy after its own merge, and how long it watches.
3. How it answers when it fails for a reason of its own, in a form the local command recognises as "broken" (PRD FR-29).
4. Whether the evaluation logic is shared code with dev-tasks or a second implementation held to a shared fixture set.
5. Cost and model: the evaluation needs no model. Whether it runs as an agent or as a plain workflow step is the fleet's call.

## Not ready yet

The contract (rules file schema, comment format and marker, fixture set) does not exist until the dev-tasks specification is approved. Start the fleet PRD's WHAT phase after `prd-merge-gate` is approved; do not start its specification before the contract is published.
