# GitHub Publication Report: merge-gate, release 1

## Changelog

| Version | Date       | Summary             | Author                    |
| ------- | ---------- | ------------------- | ------------------------- |
| 1.0     | 2026-12-20 | Initial publication | @llipe / product-engineer |

## Target Repository

- Repo: llipe/dev-tasks
- Date: 2026-12-20

## Tracking Issues

- PRD issue: #371 (created)
- Wave issue: #370 (created)
- Hierarchy: verified(9 of 9)
- prd_status: written

## Created Issues

| Story ID | Story Title | Issue URL | Labels | Milestone | Assignee |
| -------- | ----------- | --------- | ------ | --------- | -------- |
| S-001 | Rules file and `merge-gate init` | https://github.com/llipe/dev-tasks/issues/372 | type: enhancement, priority: high, level: story | — | — |
| S-002 | Door selection and conditions | https://github.com/llipe/dev-tasks/issues/373 | type: enhancement, priority: high, level: story | — | — |
| S-003 | Request, gate comment and path rules | https://github.com/llipe/dev-tasks/issues/374 | type: enhancement, priority: high, level: story | — | — |
| S-004 | `merge-gate evaluate` | https://github.com/llipe/dev-tasks/issues/375 | type: enhancement, priority: high, level: story | — | — |
| S-005 | Shadow score | https://github.com/llipe/dev-tasks/issues/376 | type: enhancement, priority: high, level: story | — | — |
| S-006 | `merge-gate after-run` and the merge hold | https://github.com/llipe/dev-tasks/issues/377 | type: enhancement, priority: high, level: story | — | — |
| S-007 | The reworded merge rule and the guard test | https://github.com/llipe/dev-tasks/issues/378 | type: enhancement, priority: high, level: story | — | — |
| S-008 | `parallel-lanes` asks the gate and reports it | https://github.com/llipe/dev-tasks/issues/379 | type: enhancement, priority: high, level: story | — | — |
| S-009 | Runbook and release notes | https://github.com/llipe/dev-tasks/issues/380 | type: docs, priority: medium, level: story | — | — |

## Notes

- No story skipped.
- Priority mapping: the stories' own "Critical" and "High" are published as `priority: high` (current wave); `priority: critical` is reserved for release blockers with a blocking link (`projects-tracking#D-84`). S-009 is `priority: medium`.
- The wave issue's artifact links resolve on the default branch only after branch `claude/parallel-lanes-decision-automation-g9gl19` is merged; the wave issue says so.
- Related issue filed during the HOW phase, outside the hierarchy: #369 (Kiro guard parity, `merge-gate#D-43`).
- `github-ops` delegation was not used; its conventions were applied directly.
- Execution method used: `gh-cli` (`gh api`, REST).
