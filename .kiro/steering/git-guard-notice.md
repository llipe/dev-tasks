---
inclusion: always
---

# Git Guard — Three Invariants

1. No agent may push into the default branch `main`.
2. `git commit` messages must follow Conventional Commits.
3. `gh issue`/`pr create|edit|comment|review` must use `--body-file`, never inline `--body`.

**Merges.** No session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door. A session may ask the gate; it never merges, and it never changes the gate's rules or mode.

**Enforcement backstop:** Treat human PR review as the actual gate for these rules on Kiro. The hook (`.kiro/hooks/git-guard.json`) is best-effort due to a known upstream limitation.
