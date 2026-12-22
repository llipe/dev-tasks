---
description: "Audit and standardize GitHub artifacts — issues, PRs, branches, labels, milestones — via the github-ops subagent."
argument-hint: "audit | issue #N | pr #N | labels | milestones (repo: owner/repo)"
---

Delegate to the **`github-ops` subagent** (via the Task tool) to enforce GitHub consistency conventions.

**Scope:** $ARGUMENTS

Pass the repository (`owner/repo`) and the requested scope. The subagent produces a compliance report, applies auto-fixable corrections (title format, label taxonomy, body structure), and escalates anything that needs a human decision. It enforces the merge-authority policy: no session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door.
