# dev-tasks

Portable, repo-installed workflow harness for structured, PRD-driven AI-assisted development. Agents orchestrate the workflow end-to-end with branch discipline, test-first design, and GitHub-as-source-of-truth.

## Contracts

| File              | Owner              | Purpose                                        |
| ----------------- | ------------------ | ---------------------------------------------- |
| `/DESIGN.md`      | `ux-engineer`      | Canonical design-system tokens and UI guidance |
| `/TESTING.md`     | `qa-engineer`      | Layer taxonomy, runners, thresholds, fixtures  |
| `docs/roadmap.md` | `product-engineer` | PRD phases/waves: done, in progress, missing   |

If `/DESIGN.md` is missing and scope includes UI work, agents **MUST** create a baseline before finalizing design-dependent outputs. An unfilled `/TESTING.md` placeholder means "no standard established", never permission.

## Taxonomy

| Concept         | Purpose                                      | Loaded When             |
| --------------- | -------------------------------------------- | ----------------------- |
| **Agent**       | Autonomous role with decisions and handoffs  | Invoked by name         |
| **Skill**       | Reusable on-demand procedure                 | On demand by agent      |
| **Instruction** | Scoped rule auto-applied to matching context | Auto-applied by runtime |

## Agents

| Agent                | Purpose                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| **product-engineer** | Preparation — PRD, spec, stories, plan. Owns drift-reconciliation.                                        |
| **developer**        | Execution — implements from task lists with mandatory verifier audit pre-PR.                              |
| **planner**          | Multi-story orchestration with dependency ordering and integration PR.                                    |
| **technical-writer** | Autonomous documentation maintenance. **Owns docs structure and content**, including `docs/runbooks/`.    |
| **housekeeping**     | Lint, type, and test-wiring fixes. Does **not** organize documentation.                                   |
| **github-ops**       | GitHub consistency — issues, PRs, branches, labels, milestones, merge authority.                          |
| **ux-engineer**      | UX prototyping, DESIGN.md ownership, mockup generation.                                                   |
| **qa-engineer**      | Testing standard, test authoring, coverage/gap reporting.                                                 |
| **researcher**       | Bounded codebase investigation producing structured research artifacts.                                   |
| **verifier**         | Compliance test-plan design and post-implementation fidelity audit.                                       |
| **infra-engineer**   | Approval-gated, reversible, recorded infrastructure changes across AWS, fly.io, Supabase, and Cloudflare. |

Platform coverage: `.github/agents/` and `.kiro/agents/` carry all eleven. `.claude/agents/` carries eight — `planner`, `product-engineer`, and `infra-engineer` run as `.claude/commands/` (they need main-thread human-approval gates: per-step for `infra-engineer`, per-phase for the two orchestrators).

## Skills

### Activity Skills

| Skill                                    | Purpose                                                                                     | Consumer         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------- |
| activity-init                            | Establish product context and technical guidelines                                          | product-engineer |
| activity-refine                          | Issue refinement or full PRD creation                                                       | product-engineer |
| activity-grill                           | One-question-at-a-time, depth-first interview to a confirmed shared-understanding exit gate | product-engineer |
| activity-codebase-research               | Bounded codebase investigation with structured artifact                                     | researcher       |
| activity-generate-spec                   | PRD to technical specification                                                              | product-engineer |
| activity-generate-stories                | Spec to user stories with coverage validation                                               | product-engineer |
| activity-publish-github                  | Publish stories as GitHub Issues                                                            | product-engineer |
| activity-e2e-test-design                 | E2E scenario generation from spec/stories                                                   | verifier         |
| activity-contract-test-design            | Contract and schema compatibility test strategy                                             | verifier         |
| activity-edge-case-refinement            | Systematic edge-case discovery                                                              | verifier         |
| activity-random-test-tactics             | Randomized/fuzz/property test generation                                                    | verifier         |
| activity-test-standards                  | Establish/maintain TESTING.md, detect harness defects                                       | qa-engineer      |
| activity-test-implementation             | Author Layer 1-2 tests with security-negative category                                      | qa-engineer      |
| activity-integration-test-implementation | Layer 2.5 tests against real databases                                                      | qa-engineer      |
| activity-e2e-test-implementation         | Playwright E2E from verifier scenario tables                                                | qa-engineer      |
| activity-coverage-gap-analysis           | Coverage measurement or structural gap analysis                                             | qa-engineer      |
| activity-drift-reconciliation            | Route drift findings to task expansion or spec write-back                                   | product-engineer |
| activity-refactor-review                 | Recurring refactoring review: find, score, prioritize                                       | product-engineer |

### Operational Skills

| Skill          | Purpose                                                                                                                                                                | Consumer                    |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| git-ops        | Branch management, rebase, merge, conflict resolution                                                                                                                  | developer, planner          |
| aws-ops        | AWS CLI command sets, tiers, cost, backup/revert, log table                                                                                                            | infra-engineer              |
| fly-ops        | flyctl command sets, tiers, cost, backup/revert, log table                                                                                                             | infra-engineer              |
| supabase-ops   | Supabase CLI command sets, `db diff` flow, drift rule, backup/revert, log table                                                                                        | infra-engineer              |
| deploy-ops     | Deploy script contract, environment mapping, tag policy, deploy-target framing, and GitHub Actions workflow scaffolding (`templates/scripts/`, `templates/workflows/`) | infra-engineer              |
| ux-scaffold    | Mockup project creation (html-lite, react-full)                                                                                                                        | ux-engineer                 |
| ux-theme-gen   | Generate theme artifacts from DESIGN.md                                                                                                                                | ux-engineer, developer      |
| memo-cli-usage | Read/write decisions to shared knowledge base                                                                                                                          | technical-writer, developer |
| repo-knowledge | Create and refresh the field guide (`docs/field-guide/`) and install the dependency-graph workflow (`graph.yml`)                                                       | technical-writer            |
| parallel-lanes | Run the workflow across parallel Claude Code sessions with a permanent crew, shared state and locks (Claude Code only; configured by `.claude/parallel-lanes.json`)    | coordinator and workers     |

## Instructions

| Instruction             | Scope                      | Purpose                                            |
| ----------------------- | -------------------------- | -------------------------------------------------- |
| plan                    | `workstream/**`            | Convert stories/issues into task lists             |
| implement               | `workstream/**/tasks-*.md` | Execute task list with branching and PR discipline |
| nextjs-pages-components | `**/app/**/*.tsx`          | Next.js + React conventions                        |
| git-guard-notice        | Always (Kiro)              | Git invariants reminder                            |

`nextjs-pages-components` has a Claude gap: there is no automatic Claude delivery mechanism (no glob-scoped auto-load, no nested-`CLAUDE.md` scaffolding) — Claude Code consumers must manually copy the conventions into their app's nested `CLAUDE.md`. See `CLAUDE.md`'s "Domain-Specific Conventions" section.

## Hooks

Kiro (`.kiro/hooks/`) and Claude Code (`.claude/hooks/`, wired via `.claude/settings.json`) both ship these two `PreToolUse` hooks; Copilot has no hook system, so its enforcement is prompt-level only.

| Hook         | Matcher (Claude Code)                                                                                                                                                                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| git-guard    | `Bash`, plus (issue #178) the mutating GitHub MCP tool surface — `mcp__github__merge_pull_request`, `enable_pr_auto_merge`, `push_files`, `create_or_update_file`, `delete_file`, `create_branch` | Blocks pushes/merges/writes into the default branch (resolved dynamically, not hardcoded to `main`) — including `gh pr merge` with its base resolved via `gh pr view` (not a `--base` text check), `gh pr merge --admin` (blocked outright), `gh pr merge --auto` when the resolved base is the default branch, the raw-git escape of merging a story/issue branch into an integration branch, and the equivalent MCP-tool-call forms of all of the above (base/branch resolved from structured `tool_input` fields, not a command string) — plus non-Conventional commits, inline `gh --body`, and human-only tags |
| branch-guard | `Edit\|Write\|NotebookEdit`                                                                                                                                                                       | Blocks write operations on default branch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Hook enforcement is best-effort and fails open on unexpected errors, with one exception: if `git-guard` cannot verify a `gh pr merge`'s (or a `gh api` merge's, or its MCP equivalent's) base branch — the `gh pr view` lookup fails (`gh` missing, unauthenticated, or a network error), or an MCP merge/auto-merge call omits enough `tool_input` to identify the PR at all — it fails **closed** and blocks the call, since an unverified base could be the default branch.

The Claude Code `git-guard` judges pushes, merges and tags only by commands that run: it ignores quoted-heredoc text and `printf`/`echo`/`cat` text when it can show that text is never executed, and `--body-file <path>` remains the recommended way to pass an issue or PR body.

**Hooks are advisory, not the gate.** Every hook in this table is a best-effort, local, pattern-matching check over a command string or a structured tool-input shape — not a real parser, and not a completeness guarantee against every future command form or tool surface (a new MCP server, a future first-party tool) that could reopen the same class of gap. **GitHub branch protection on the default branch — require a PR, require ≥1 approving review, require passing status checks, disable force-push and branch deletion — is the actual, server-side, unbypassable-by-any-tool-surface control.** Hooks narrow the window and catch the common cases; they do not replace branch protection. Configure it per the README "Configure branch protection" step and `activity-init`'s Repository Setup section.

**The merge gate and `git-guard`.** `dev-tasks merge-gate evaluate <pr>`, `init` and `after-run` are allowed: a session may ask the gate, and the gate's CLI calls `gh` itself through `execFile`, which no hook sees. `git-guard` keeps every merge block listed above and also blocks a session's raw API merge into the default branch: `gh api` with `PUT` (`-X PUT`, `-XPUT`, `-iX PUT`, `--method PUT`, `--method=PUT`) on `repos/<o>/<r>/pulls/<n>/merge`, its base resolved through `gh pr view` and failing closed like `gh pr merge`, and `gh api graphql` with the `mergePullRequest` or `enablePullRequestAutoMerge` mutation, which always fails closed because a node id cannot be resolved to a base. A raw merge into a non-default base stays allowed, and merge-endpoint text that never runs (a quoted heredoc body, an `echo`) is not a call. The raw API block reads the command text the way the `gh pr merge` check does, so text that names a merge, such as a commit message or a `grep` pattern, is judged like a call and blocked when the named pull request targets the default branch. Text that names a GraphQL merge mutation (`mergePullRequest` or `enablePullRequestAutoMerge` with `gh api graphql`) is always blocked, whatever the base, because a GraphQL merge names no pull request whose base can be read. A second, coarser check reads the text that runs, with quotes and backslashes removed: like the first check, it does not read a quoted heredoc body or `echo` or `printf` text that never runs. It blocks the command too when that text names `gh`, `api`, any spelling of a PUT method and a `pulls/<n>/merge` endpoint anywhere, judging each endpoint (a number built by `$(…)`, `$((…))`, a backtick or `$N` fails closed), or `gh api graphql` with a merge mutation; it catches forms the call-by-call reading misses, such as a here-string script (`bash <<<gh\ api…`), an endpoint inside a substitution, or a merge written as an argument list in another language, and it blocks some text that only mentions a merge, including a PUT on one call beside a merge endpoint named by another call in the same command (`gh api -X PUT …/update-branch && gh api …/pulls/12/merge`): run those as separate commands. No later method word overrides a PUT in this check, so a GET written after a PUT on a merge endpoint (`gh api -X PUT …/merge -X GET`) is blocked when the pull request targets the default branch. It does not see a query read from a file (`-F query=@file`, `--input file`), an endpoint or method whose text is not in the command (a variable set by an earlier command, `$(cat file)`, `printf 'repos/%s/…'`, arguments `xargs` reads from a file), escaped or encoded text (`$'\x20'`, JSON `\u`), a path such as `pulls/13/../12/merge`, a `gh pr merge` split by a redirection (`gh <<<'' pr merge 12`), a `gh alias` defined earlier, or a merge hidden in a `gh` or `git` alias, or in a git include or config file, that the same command writes and then runs (`cat > a.yml <<'EOF' … gh alias import a.yml && gh pm`); branch protection is the control. The Kiro hook does not carry this block yet (#369); Copilot has no hooks.

## General Agent Guidelines

All agents **MUST**:

- Create feature branches — never commit to default branch
- Use Conventional Commits (`feat`, `fix`, `chore`, `docs`, etc.)
- Create PRs for review. No session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door. A session may ask the gate; it never merges, and it never changes the gate's rules or mode.
- Follow standards from `tech.md`
- Reference GitHub Issues in branch names and commits
- Prefer `pnpm` over `npm`; use canonical scripts: `lint`, `format:check`, `typecheck`, `test`, `audit`, `validate`
- Enforce quality gates before completion
- Use `git-ops` for complex branch operations
- Run `qa-engineer` at completion gate (record `coverage_gate: PASS | FAIL | SKIPPED(<reason>)`)
- Run `verifier` audit (mandatory, non-skippable) before PR is ready; drift findings route to `product-engineer`
- Follow test-first design: write tests before implementation code
- If `memo-cli` is available: read/write entries per role, naming `--bank <id>` literally on every command (never `--bank $MEMO_BANK`), and report every write as `written(<id>)`, `failed(<reason>)`, or `skipped(<reason>)` — never drop a failure silently
- Keep `docs/roadmap.md` current: `product-engineer` reads it at session start and adds a row per PRD phase/wave; `planner` reads it in Phase 0 and updates the delivered rows in the consolidated PR; `verifier` reports a mismatch with merged work as an advisory finding
- **Foundation documents: resolve the new name, fall back to the old one.** The canonical names are `docs/product.md` and `docs/tech.md`. A repository installed before the rename still carries `docs/product-context.md` and `docs/technical-guidelines.md`, and `dev-tasks update` never renames a consumer-owned file on its own. So when **reading** a foundation document, resolve the new name first and fall back to the old one only when the new name is absent; when **writing**, always write the new name. Propose `dev-tasks migrate docs` on encountering an old name. This applies to every agent and skill that reads these documents, for one release cycle (FR-45)
- Deliver a runbook in the **same PR** as any new or materially changed script under `templates/scripts/`, workflow under `templates/workflows/` or `.github/workflows/`, or `infra-engineer` change kind (FR-49a). Updating an existing runbook satisfies this
- Route a docs-structure failure in `validate` to `technical-writer`, never to `housekeeping` (FR-51): `technical-writer` owns documentation structure and content
- Treat a blocked guard as a decision, not an obstacle: when a hook blocks a tool call, surface the block verbatim, stop that line of work, and **MUST NOT** attempt an alternative command, tool surface, or sequence that achieves the same effect the block just prevented. Using a legitimate alternate mechanism for an unrelated, non-triggering purpose (e.g. `Read` instead of `grep`, `Write` instead of a shell heredoc) is not a route-around and remains allowed

---

For workflow chains: [`docs/workflow-chains.md`](docs/workflow-chains.md). For architecture and invariants: [`docs/system-overview.md`](docs/system-overview.md). Full docs index: [`docs/README.md`](docs/README.md).
