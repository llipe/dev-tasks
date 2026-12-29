# dev-tasks

A set of agents, skills, and instructions for GitHub Copilot, Claude Code, Kiro, and other AI coding agents to run structured, PRD-driven development workflows. Inspired by [snarktank/ai-dev-tasks](https://github.com/snarktank/ai-dev-tasks).

---

## Getting Started

### 1. Install the package

Use npm to install the [dev-tasks package](https://www.npmjs.com/package/@llipe.com/dev-tasks/).

```bash
pnpm add -g @llipe.com/dev-tasks
```

This gives you one binary:

| Binary      | Stability  | Purpose                                                 |
| ----------- | ---------- | ------------------------------------------------------- |
| `dev-tasks` | **Stable** | Bootstrap: install agent files, update, status, migrate |

### 2. Install agent workflow files into your repo

```bash
cd your-project
dev-tasks install
```

This installs agent definitions, skills, instructions, and prompts into your project for the AI platforms you use. By default it installs for all platforms (`--profile all`).

**Choose your platform profile:**

```bash
dev-tasks install --profile copilot       # .github/ only
dev-tasks install --profile claude        # .claude/ only
dev-tasks install --profile kiro          # .kiro/ only
dev-tasks install --profile both          # copilot + claude only
```

**What each profile delivers, beyond the platform-specific agent/skill/command directories:**

| Profile        | Root context files delivered                                                                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `copilot`      | `DESIGN.md`, `TESTING.md` (install-if-absent for consumer-owned files not covered here — see below)                                                                                                                                                            |
| `claude`       | `DESIGN.md`, `TESTING.md`, plus `CLAUDE.md` and `AGENTS.md` — project memory Claude Code loads on every turn, and the shared agent/skill registry it imports. Delivered install-if-absent: written on a fresh install, never overwritten once you fill them in |
| `kiro`         | `DESIGN.md`, `TESTING.md` — Kiro's equivalent standing guidance ships as always-on steering (`.kiro/steering/git-guard-notice.md`) rather than a root file                                                                                                     |
| `both` / `all` | Union of the profiles above                                                                                                                                                                                                                                    |

`DESIGN.md` and `TESTING.md` install unconditionally on every run (they are canonical contract documents, not consumer-authored memory). `CLAUDE.md`, `AGENTS.md`, and `.claude/settings.json` use install-if-absent semantics instead: delivered once, then fully consumer-owned, so `install` and `update` never clobber content you've customized.

### 3. Configure branch protection (required, not optional)

The `git-guard`/`branch-guard` hooks (Claude Code) and their Kiro equivalents are **advisory, best-effort, local checks** — defense-in-depth, not the actual gate. They are text/JSON pattern matching over a tool call and can always be evaded by a sufficiently creative command or tool-input shape; Copilot has no hook system at all. The only control that is server-side and unbypassable by any tool surface (`gh` CLI, raw `git`, or an MCP server) is a **GitHub branch protection rule** on the repository's default branch. Configure it before relying on any agent to work in this repository:

- Require a pull request before merging
- Require at least 1 approving review
- Require status checks to pass before merging
- Disable force-pushes to the default branch
- Disable branch deletion for the default branch

```bash
gh api repos/<owner>/<repo>/branches/<default-branch>/protection \
  --method PUT \
  -f required_pull_request_reviews.required_approving_review_count=1 \
  -F required_status_checks='{"strict":true,"contexts":[]}' \
  -F enforce_admins=true \
  -F restrictions=null \
  -F allow_force_pushes=false \
  -F allow_deletions=false
```

Or configure it via **Settings → Branches → Branch protection rules** in the GitHub UI. Run this once per repository, immediately after installing dev-tasks.

### 4. Initialize your project context

Invoke the `product-engineer` agent in Init Mode (via `@product-engineer` or the `product-engineer-init` prompt). This creates:

- `docs/product.md` — what your product is and who it's for
- `docs/tech.md` — stack, conventions, and constraints

Run this once per project.

### 5. Build a feature

```text
a) Invoke @product-engineer with a feature description or GitHub issue number
   → creates PRD → spec → stories → task list

b) Invoke @developer with the task list path
   → implements, tests, and opens a PR
```

### 6. Keep files up to date

```bash
dev-tasks update            # reconcile with hash-based conflict detection
dev-tasks update --force    # accept all upstream changes
dev-tasks status            # compare installed vs latest version
```

---

## `dev-tasks` CLI Reference

- **CLI documentation:** [`docs/dev-tasks-user-manual.md`](docs/dev-tasks-user-manual.md) — install, update, pin/unpin, profiles, manifest merging, reconciliation
- **Architecture and artifacts:** [`docs/system-overview.md`](docs/system-overview.md)
- **Everything else:** [`docs/README.md`](docs/README.md)

### Global options

| Flag     | Description                  |
| -------- | ---------------------------- |
| `--json` | Machine-readable JSON output |
| `-v`     | Verbose diagnostics (stderr) |

### Exit codes

| Code | Meaning                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------- |
| 0    | Success                                                                                                                |
| 1    | Unexpected error, or a write that failed (`migrate projects --apply`)                                                  |
| 2    | Incorrect usage, no canonical `docs/roadmap.md` table, or an unparsable or foreign migration plan (`migrate projects`) |
| 11   | Dependency check failed (`doctor`), or `gh` missing or unauthenticated (`migrate projects`)                            |
| 14   | Reconciliation conflict (edited fields; an unapproved, edited, locked, changing or stale migration plan)               |

Full contract, including retirement history for codes no longer in use: [`core/exit-codes.ts`](core/exit-codes.ts).

---

## `dev-tasks` Command Reference

```bash
dev-tasks install [--pin <version>]   # Install skill files + write manifest
dev-tasks update [--force]            # Reconcile with hash-based conflict detection
dev-tasks status                      # Compare installed/pinned/latest versions
dev-tasks pin <version>               # Pin to a specific version
dev-tasks unpin                       # Remove the version pin
dev-tasks doctor                      # Check Node ≥24, git ≥2.37, cache writable
dev-tasks migrate                     # Migrate from legacy shell-script install
dev-tasks migrate docs [--force]      # Rename the foundation docs to their current names
dev-tasks migrate projects --plan     # Write a reviewable projects-tracking migration plan (read-only)
dev-tasks migrate projects --apply    # Apply an approved migration plan, recording every write
dev-tasks merge-gate init             # Write .dev-tasks/merge-gate.json with every door off (never overwrites)
dev-tasks merge-gate evaluate 12      # Answer the newest /merge request on PR #12 (fleet or local fallback, from the gh token)
dev-tasks merge-gate after-run <sha> --run-url <url>  # Set the merge hold after a red default-branch run (the fleet's workflow_run job)
```

### Version Pinning

Pin locks your project to a specific version. When pinned, `update` fetches the pinned version from the npm registry and reconciles against it — even if your locally installed package is newer:

```bash
dev-tasks pin 0.5.0    # Lock to 0.5.0
dev-tasks update       # Fetches 0.5.0 from registry and reconciles against it
dev-tasks unpin        # Remove the pin (update will use the local package version)
```

### Options (install / update)

| Option             | Applies to | Description                                                         |
| ------------------ | ---------- | ------------------------------------------------------------------- |
| `--profile <name>` | install    | `copilot` \| `claude` \| `kiro` \| `both` \| `all` (default: `all`) |
| `--pin <version>`  | install    | Pin to a specific release version                                   |
| `--force`          | update     | Back up conflicting files, then overwrite them                      |
| `--json`           | both       | Machine-readable output                                             |

`update` never overwrites a locally modified managed file without `--force`; it reports the conflict and exits `14`. The same holds for a file of yours at a path the package ships for the first time: an identical file is adopted into the manifest, a different one is a conflict. Each conflict says whether upstream changed the file, and kept conflicts are recorded in the manifest's `local_patches`. See [`runbook-update-dev-tasks.md`](docs/runbooks/runbook-update-dev-tasks.md).

### Foundation Document Migration

The two foundation documents were renamed:

| Before                         | After             |
| ------------------------------ | ----------------- |
| `docs/product-context.md`      | `docs/product.md` |
| `docs/technical-guidelines.md` | `docs/tech.md`    |

Nothing breaks if you do not migrate. Agents resolve the new name first and
fall back to the old one, so a repository installed before the rename keeps
working — they will just propose this command when they encounter an old name.
`dev-tasks doctor` reports the old names as a **warning**, not a failure, for
the same reason: it is telling you the migration is available, not that
anything is broken. Your exit code stays `0`.

`dev-tasks migrate docs` is **report-only**. It prints the pending renames and
the files of your own that still reference the old names, and changes nothing:

```bash
dev-tasks migrate docs           # Show what would change
dev-tasks migrate docs --force   # Perform the renames
```

`--force` renames the files with their content unchanged, after copying the
originals into `.dev-tasks/backup/<timestamp>/`. A rename whose target already
exists is skipped rather than overwritten — if you half-migrated by hand, your
file stays — and the command exits `14` so the skip is visible to a script.
Both forms accept `--json`.

Files you own are yours to update. The command reports which of them still
name the old documents; it does not edit them, and neither does
`dev-tasks update`.

### Projects-Tracking Migration Plan

`dev-tasks migrate projects --plan` reads an existing repository through `gh`
and writes a migration plan to `workstream/migration-projects.md`: the lists
that need your answer (stories it could not map to a wave, issues that need
a `type:`, `priority: critical` issues with no blocking link, planner state
files without a `Wave issue:` line, roadmap notes) and the write batches the
projects-tracking scope rules permit, from labels to the PRD status comment,
ending with the Project cleanup steps you run yourself. It is **read-only**:
nothing on GitHub changes, and the plan file holds issue numbers, titles and
label names, never issue bodies.

A story maps to its wave by its `**Story:**` body line, then by a `phase:`
label within the PRD named in its `[PRD-<name>]` title prefix; anything else
is listed for you, never guessed. Answer in the plan's Answer columns and run
`--plan` again: it reads your answers, rebuilds the batches and resets
`Approved: no`.

```bash
dev-tasks migrate projects --plan                        # Plan for the current repository
dev-tasks migrate projects --plan --out /tmp/plan.md     # Write the plan elsewhere
dev-tasks migrate projects --plan --json                 # Summary as JSON
```

It needs `gh` authenticated to github.com with the `repo` scope, checked
first (exit `11` with the `gh auth login` hint otherwise), and it must run
inside a clone of the repository: `--repo` may only confirm it (exit `2`
otherwise). It exits `2` when `docs/roadmap.md` has no canonical table:
run product-engineer's roadmap conversion first. It refuses with exit `14`
to overwrite a plan file that already records applied writes.

`dev-tasks migrate projects --apply [--plan-file <path>] [--json]` applies the
plan once you have reviewed it and set its header to exactly `Approved: yes`.
It runs batches 1 to 6 in order and records each write's state in the plan
file after its call (`done`, `done(#N)` for a created issue,
`failed(<reason>)`, `skipped(already applied)`, `skipped(depends on W-NNN)`),
so an interrupted or failed run is resumed by running it again: it never
repeats a `done` write, and it checks each write's target first, so a write
that landed without being recorded is found, not made twice. The target
check reads the repository as the run's start-of-run snapshot plus the run's
own writes; a status comment, a sub-issue parent and a blocking list are
read live just before their write. It exits `2` for a plan file that is
missing or unparsable (a plan with no `Approved:` header at all, such as a
lower-case `approved: yes`, is unparsable), for a repository other than the
plan's, or when `docs/roadmap.md` lost its canonical table. It refuses with
exit `14`, writing nothing, when the header is not exactly one
`Approved: yes` line, when a row was edited after the plan was generated
(`Plan digest:`), when another run holds `workstream/.migration-projects.lock`,
when the plan file changes while `--apply` is starting, or, before any write
is recorded, when the repository changed since the plan (regenerate it with
`--plan`). It exits `1` when any write failed or the run was interrupted
(`SIGINT`, `SIGTERM` and `SIGHUP` kill the `gh` call in flight, release the
lock and keep the states so far).

If the very first write lands but its state cannot be written back (a full
disk, a killed process), every row still reads `pending`, so the next
`--apply` sees a changed repository and exits `14`. Run `--plan` again,
approve the new plan, and run `--apply`: the new plan does not propose the
write that landed, so no write is repeated. It never runs batch 7, never makes a
Project call, never deletes a label or anything else, and never writes a
title or a Status: it prints batch 7's steps for you to run. Answers in the
review tables become writes only through a fresh `--plan`.

The whole procedure, from the roadmap check to the committed plan file and
rollback by hand, is
[`docs/runbooks/runbook-migrate-to-projects-tracking.md`](docs/runbooks/runbook-migrate-to-projects-tracking.md).
github-ops' migration mode walks you through it: it asks one question per
review item, writes your answers into the plan, runs `--apply` only after you
approve, and leaves the Project batch to you.

**Note the asymmetry with the bare `migrate` command.** `dev-tasks migrate`
(no sub-verb) migrates a legacy shell-script install and applies its change
immediately. `dev-tasks migrate docs` proposes by default. The difference is
deliberate: `migrate` shipped with that behavior, and quietly turning it into
a dry run would break anyone already scripting it.

---

## The Core Idea

This system brings structure and clarity to AI-assisted development by:

- Defining scope with Product Requirements Documents (PRDs)
- Breaking requirements into actionable, implementation-ready tasks
- Guiding the AI to tackle one task at a time with checkpoints for review
- Providing specialized **agents** that orchestrate the workflow end-to-end
- Enforcing documentation, branch discipline, and GitHub-as-source-of-truth

---

## Taxonomy: Agent vs Skill vs Instruction

| Concept         | Purpose                                                                                                                                    | Loaded When                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| **Agent**       | Autonomous role with decision-making, phases, and handoff discipline. Owns a workflow end-to-end.                                          | Invoked by name (`@agent`)             |
| **Skill**       | Reusable on-demand capability. Describes _procedures_ or _activities_ that any agent can invoke when needed. Not loaded unless referenced. | On demand (invoked by agent or prompt) |
| **Instruction** | Rule scoped via `applyTo`/`fileMatchPattern` frontmatter. Enforced automatically whenever the agent touches a matching file.               | Auto-applied on matching context       |

**Key distinctions:**

- Skills save context window space — they are loaded only when invoked, unlike instructions which load automatically for every matching file.
- Agent files define _who_ (identity, phases, handoff rules). Skill files define _how_ (procedures, templates, steps).
- Instructions are for cross-cutting rules that must never be forgotten (e.g., implementation discipline, planning format).

---

## Agents

Agents are autonomous personas that orchestrate skills and activities.

> **Available for:** Copilot (`.github/agents/`), Claude Code (`.claude/agents/`), Kiro (`.kiro/agents/`). Copilot and Kiro define all 11 agents below. On Claude Code, the two orchestrators (`planner`, `product-engineer`) and `infra-engineer` run in the main thread as `/commands` so they can pause for approval gates (per-phase for the orchestrators, per-step for `infra-engineer`); the other 8 are subagents.

### `product-engineer`

Preparation agent — owns the full pre-coding chain:

- **Init Mode**: `activity-init` → product.md + tech.md
- **Feature Mode**: `activity-refine` → `activity-generate-spec` → `activity-generate-stories` → `activity-publish-github` → `plan`
- **Issue Mode**: `activity-refine` → `plan`

Also owns drift reconciliation via `activity-drift-reconciliation`.

### `developer`

Execution agent — implements code from an existing task list. Runs `implement`, including a `qa-engineer` coverage gate and a mandatory `verifier` audit before every PR is marked ready. Uses `git-ops` for branch management.

### `planner`

Multi-story orchestration with checkpoint/resume:

| Phase | What Happens                                                      |
| ----- | ----------------------------------------------------------------- |
| 0     | Discover task source                                              |
| 0.5   | Resume detection                                                  |
| 1     | Parse stories and infer dependencies                              |
| 2     | Dependency graph — user approval required                         |
| 3     | Pre-flight — creates integration branch                           |
| 4     | Delegate to `developer` per story; merge and write checkpoint     |
| 5     | PRD-level rollup `verifier` audit, then consolidated PR to `main` |

### Other Agents

| Agent              | Purpose                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `ux-engineer`      | PRD/SPEC-to-screen visualization (lite/full), DESIGN.md ownership, gap analysis                 |
| `technical-writer` | Documentation maintenance                                                                       |
| `housekeeping`     | Lint, type, and test-wiring fixes                                                               |
| `github-ops`       | GitHub consistency — issues, PRs, branches, labels                                              |
| `verifier`         | Compliance test-plan design and fidelity auditing                                               |
| `qa-engineer`      | Testing standard, missing test harnesses, coverage and gap reporting                            |
| `researcher`       | Bounded codebase investigation producing structured research artifacts                          |
| `infra-engineer`   | Approval-gated, reversible, recorded infrastructure changes (AWS, fly.io, Supabase, Cloudflare) |

---

## Skills

On-demand capabilities loaded only when invoked.

| Skill                            | Purpose                                                                                                                  | Consumer                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `activity-init`                  | Product context and technical guidelines                                                                                 | `product-engineer`                                  |
| `activity-refine`                | Issue refinement or PRD creation                                                                                         | `product-engineer`                                  |
| `activity-generate-spec`         | PRD → technical specification                                                                                            | `product-engineer`                                  |
| `activity-generate-stories`      | Spec → user stories with coverage validation                                                                             | `product-engineer`                                  |
| `activity-publish-github`        | Stories → GitHub Issues                                                                                                  | `product-engineer`                                  |
| `activity-drift-reconciliation`  | Routes verifier drift findings into remediation                                                                          | `product-engineer`                                  |
| `activity-refactor-review`       | Recurring refactoring review: find, score, prioritize, hand off                                                          | `product-engineer`                                  |
| `git-ops`                        | Branch, rebase, merge, conflict resolution                                                                               | `developer`, `planner`                              |
| `aws-ops`                        | AWS CLI command sets, tiers, cost, backup/revert, logs                                                                   | `infra-engineer`                                    |
| `fly-ops`                        | flyctl command sets, tiers, cost, backup/revert, logs                                                                    | `infra-engineer`                                    |
| `supabase-ops`                   | Supabase CLI sets, `db diff` flow, drift rule, logs                                                                      | `infra-engineer`                                    |
| `deploy-ops`                     | Deploy script contract, env mapping, tag policy, and workflow scaffolding (`templates/scripts/`, `templates/workflows/`) | `infra-engineer`                                    |
| `ux-scaffold`                    | Template-aware mockup generation (lite/full)                                                                             | `ux-engineer`                                       |
| `ux-theme-gen`                   | DESIGN.md → theme artifacts (CSS vars, Tailwind v4, RN)                                                                  | `ux-engineer`, `developer`                          |
| `activity-e2e-test-design`       | E2E black-box test scenario generation                                                                                   | `verifier`                                          |
| `activity-contract-test-design`  | Consumer/provider contract testing                                                                                       | `verifier`                                          |
| `activity-edge-case-refinement`  | Systematic edge-case discovery                                                                                           | `verifier`                                          |
| `activity-random-test-tactics`   | Randomized, fuzz, and property-inspired tests                                                                            | `verifier`                                          |
| `activity-test-standards`        | Establish and maintain `/TESTING.md`                                                                                     | `qa-engineer`                                       |
| `activity-test-implementation`   | Author Layer 1-2 tests with enforced boundaries                                                                          | `qa-engineer`                                       |
| `activity-coverage-gap-analysis` | Coverage measurement and risk-ranked gaps                                                                                | `qa-engineer`                                       |
| `memo-cli-usage`                 | Shared architectural memory across sessions                                                                              | `product-engineer`, `developer`, `technical-writer` |
| `repo-knowledge`                 | Field guide (`docs/field-guide/`) creation and refresh; dependency-graph workflow (`graph.yml`)                          | `technical-writer`                                  |
| `parallel-lanes`                 | Run the workflow across parallel Claude Code sessions with a permanent crew (Claude Code only)                           | coordinator and workers                             |

---

## Instructions (Scoped)

Auto-applied whenever the agent touches a matching file. Claude Code has no scoped-instruction mechanism, so `plan` and `implement` ship there as skills.

| Instruction               | Scope                      | Purpose                                |
| ------------------------- | -------------------------- | -------------------------------------- |
| `plan`                    | `workstream/**`            | Convert stories/issues into task lists |
| `implement`               | `workstream/**/tasks-*.md` | Execute task list with approval gates  |
| `nextjs-pages-components` | `**/app/**/*.tsx`          | Next.js + React conventions            |
| `git-guard-notice`        | Always loaded (Kiro)       | Restates the three git invariants      |

Copilot reads `.github/instructions/*.instructions.md`, Kiro reads `.kiro/steering/*.md`, and Claude Code reads `.claude/skills/{plan,implement}/`.

### Hooks

Kiro (`.kiro/hooks/`) and Claude Code (`.claude/hooks/`, wired via `.claude/settings.json`) both ship two deterministic `PreToolUse` hooks; Copilot has no hook system. `git-guard` matches shell (`Bash`/terminal) commands and blocks pushes and merges into the default branch (resolved dynamically — `master`/`trunk` repos are protected identically to `main`), including `gh pr merge` with its base resolved via `gh pr view` (not a `--base` text check, which doesn't exist on that subcommand), `gh pr merge --admin` (blocked outright), `gh pr merge --auto` when the resolved base is the default branch, and the raw-git escape of merging a story/issue branch straight into an integration branch, plus non-Conventional commit messages, inline `gh --body`, and human-only tags. `branch-guard` matches file-write tools (`Edit`/`Write`/`NotebookEdit` on Claude Code) and blocks write operations while on the default branch. Both hooks fail open on unexpected errors — except `git-guard`'s PR-base lookup, which fails **closed** (blocks the merge) if `gh pr view` can't verify the base, since an unverified base could be the default branch. Human PR review is the actual gate.

**The merge gate and `git-guard`.** A session may run `dev-tasks merge-gate evaluate <pr>`, `init` and `after-run`; `git-guard` does not block them, because the gate's CLI calls `gh` itself and no hook sees those calls. Every merge block above stays, and `git-guard` also blocks a session's raw API merge into the default branch: `gh api` with `PUT` on `repos/<o>/<r>/pulls/<n>/merge` (base resolved through `gh pr view`, failing closed), and `gh api graphql` with the `mergePullRequest` or `enablePullRequestAutoMerge` mutation (always refused, since a node id cannot be resolved to a base). A session never merges; only the merge gate, through a door the user has set to `on`, merges besides the user. The raw API block reads the command text the way the `gh pr merge` check does, so text that names a merge, such as a commit message or a `grep` pattern, is judged like a call and blocked when the named pull request targets the default branch. Text that names a GraphQL merge mutation (`mergePullRequest` or `enablePullRequestAutoMerge` with `gh api graphql`) is always blocked, whatever the base, because a GraphQL merge names no pull request whose base can be read. A second, coarser check reads the text that runs, with quotes and backslashes removed: like the first check, it does not read a quoted heredoc body or `echo` or `printf` text that never runs. It blocks the command too when that text names `gh`, `api`, any spelling of a PUT method and a `pulls/<n>/merge` endpoint anywhere, judging each endpoint (a number built by `$(…)`, `$((…))`, a backtick or `$N` fails closed), or `gh api graphql` with a merge mutation; it catches forms the call-by-call reading misses, such as a here-string script (`bash <<<gh\ api…`), an endpoint inside a substitution, or a merge written as an argument list in another language, and it blocks some text that only mentions a merge, including a PUT on one call beside a merge endpoint named by another call in the same command (`gh api -X PUT …/update-branch && gh api …/pulls/12/merge`): run those as separate commands. No later method word overrides a PUT in this check, so a GET written after a PUT on a merge endpoint (`gh api -X PUT …/merge -X GET`) is blocked when the pull request targets the default branch. It does not see a query read from a file (`-F query=@file`, `--input file`), an endpoint or method whose text is not in the command (a variable set by an earlier command, `$(cat file)`, `printf 'repos/%s/…'`, arguments `xargs` reads from a file), escaped or encoded text (`$'\x20'`, JSON `\u`), a path such as `pulls/13/../12/merge`, a `gh pr merge` split by a redirection (`gh <<<'' pr merge 12`), a `gh alias` defined earlier, or a merge hidden in a `gh` or `git` alias, or in a git include or config file, that the same command writes and then runs (`cat > a.yml <<'EOF' … gh alias import a.yml && gh pm`); branch protection is the control. The Kiro hook does not carry the raw API block yet (#369).

---

## Prompts

> Copilot: `.github/prompts/*.prompt.md`. Claude Code: `.claude/commands/*.md`. Kiro: embedded in `.kiro/agents/*.md`.

| Prompt                     | Agent            | Purpose                               |
| -------------------------- | ---------------- | ------------------------------------- |
| `product-engineer-init`    | product-engineer | Initialize foundation documents       |
| `product-engineer-feature` | product-engineer | Design and plan a feature             |
| `product-engineer-issue`   | product-engineer | Refine and plan a GitHub Issue        |
| `developer-execute`        | developer        | Execute an existing task list         |
| `planner`                  | planner          | Orchestrate multi-story execution     |
| `planner-resume`           | planner          | Resume from checkpoint                |
| `ux-engineer`              | ux-engineer      | Generate UX mockups                   |
| `github-ops`               | github-ops       | GitHub consistency                    |
| `technical-writer`         | technical-writer | Documentation maintenance             |
| `housekeeping`             | housekeeping     | Lint, type, test fixes                |
| `qa-engineer`              | qa-engineer      | Testing standard and coverage gate    |
| `infra-engineer`           | infra-engineer   | Plan and apply infrastructure changes |
| `verifier-design`          | verifier         | Generate compliance test plan         |
| `verifier-audit`           | verifier         | Grey-box fidelity audit               |
| `refactor-review`          | product-engineer | Recurring refactoring review          |

---

## Workflow Chains

Match your situation to a chain, then invoke the first agent in it. Full diagrams, including the UX validation loop and project initialization, are in [`docs/workflow-chains.md`](docs/workflow-chains.md).

| Situation                   | Chain                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Full feature, PRD-driven    | `product-engineer` (refine → spec → stories → publish → plan) → `developer`                                                   |
| Single GitHub Issue         | `product-engineer` (refine → plan) → `developer`                                                                              |
| Several dependent stories   | `product-engineer` (… → plan) → `planner` → `developer` per story, sequential                                                 |
| Quick fix, task list exists | `developer`                                                                                                                   |
| Test-first design           | … → plan → `verifier` (design) → `developer` → `qa-engineer` → `verifier` (audit) → `product-engineer` (drift reconciliation) |
| UX validation before build  | `product-engineer` (refine → spec) → `ux-engineer` (lite) → `product-engineer` (stories) → `developer`                        |
| Quick screen sketches       | `ux-engineer` (lite mode, direct invocation with PRD/spec path)                                                               |
| New project                 | `product-engineer` (init mode)                                                                                                |

The `verifier` audit after implementation is mandatory and non-skippable before a PR is marked ready.

---

## File Organization

| Directory             | Contents                                                             |
| --------------------- | -------------------------------------------------------------------- |
| `/docs/`              | Documentation — see [`docs/README.md`](docs/README.md) for the index |
| `/docs/adr/`          | Architecture decision records                                        |
| `/docs/requirements/` | PRDs produced by the refine skill                                    |
| `/workstream/`        | Active feature work — specs, stories, task lists, fidelity reports   |
| `bin/`                | CLI entrypoint (`dev-tasks.ts`) and its argument parser              |
| `core/`               | Business logic — `distribution` (install/update/status/pin/doctor)   |
| `scripts/`            | Bundle build, release, and formatting scripts                        |
| `templates/`          | Claude settings, infra scaffold, deploy scripts, and CI workflows    |
| `test/`               | Unit and integration tests + fixtures                                |
| `.github/`            | Copilot agents, skills, instructions, prompts; CI workflows          |
| `.claude/`            | Claude Code agents, skills, commands, hooks                          |
| `.kiro/`              | Kiro agents, skills, steering, hooks                                 |

---

## memo-cli Integration (Optional)

When `memo-cli` is installed and configured, agents share context across sessions and repositories.

```bash
which memo && memo setup validate
```

If `memo` is installed but validation fails:

```bash
memo setup init --repo <repo-name> --org <org-name> --domain <domain>
```

---

## Known Limitations

- **Route 2 (boot + introspect) supports Express and Express 5 only** — Fastify, Hono, and NestJS support is planned but not yet implemented.
- **Observed DB rung requires PostgreSQL** — the `information_schema` reader works with `pg` only; MySQL/SQLite support is deferred.
- **Only Node/TS provider** — other language stacks require additional extraction providers.
- **Zod extraction handles basic `z.object` patterns only** — complex compositions are not fully supported.
- **Only kafkajs patterns supported** — other messaging clients are not detected; kafkajs inference is now low-confidence.
- **Monorepo detection is pnpm/npm workspaces only** — custom workspace layouts require manual configuration.

---

## Tips

- Use `step-gated` mode (default) to review each sub-task
- Use `pre-approved autonomous batch` mode when you trust the agent to run autonomously
- Use `planner-resume` when a multi-story orchestration is interrupted
- Run `housekeeping` after major feature branches to catch regressions
- Domain instructions are auto-applied based on `applyTo` patterns

---

## Contributing

### Prerequisites

- Node.js >= 24
- pnpm (via `corepack enable`)
- git >= 2.37

### Setup

```bash
git clone https://github.com/llipe/dev-tasks.git
cd dev-tasks
pnpm install
```

### Build

```bash
pnpm run build          # compile TypeScript to dist/
pnpm run typecheck      # type-check without emitting
```

### Test

```bash
pnpm run test           # all tests (vitest)
pnpm run test:unit      # unit tests only
pnpm run test:integration  # integration tests only
```

### Lint and Format

```bash
pnpm run lint           # ESLint (zero warnings)
pnpm run lint:fix       # auto-fix lint issues
pnpm run format:check   # Prettier check
pnpm run format         # Prettier write
```

### Full validation (CI equivalent)

```bash
pnpm run validate       # typecheck + lint + format:check + test
```

### Releasing a new version

Releases are automated via git tags. Use the release script:

```bash
git checkout main
git pull origin main
./scripts/release.sh patch   # or: minor / major
```

The script:

1. Validates pre-flight conditions (branch, clean tree, local `main` equal to `origin/main`, format check).
2. Turns the hand-written `## [Unreleased]` section of `CHANGELOG.md` into the new version's entry, with an empty `## [Unreleased]` above it. When that section is empty it generates an entry from commit history, and when a version pull request already set the version and the changelog it changes no file.
3. Updates `package.json` version, unless it already carries the new version.
4. Commits (`chore(release): v<version>`) when it changed a file, creates an annotated tag, and pushes.
5. The tag push triggers CI workflows:
   - `.github/workflows/release-bundle.yml` — builds the tarball and creates a GitHub Release
   - `.github/workflows/publish-npm.yml` — publishes to npm as `@llipe.com/dev-tasks`

After the workflows complete, verify:

```bash
npm view @llipe.com/dev-tasks version
```

### CI setup (npm Trusted Publishers)

The npm publish workflow uses OIDC — no npm token secret needed. Configure once on npmjs.com:

1. Go to npmjs.com → `@llipe.com/dev-tasks` → Settings → Trusted Publisher
2. Select GitHub Actions:
   - Organization/user: `llipe`
   - Repository: `dev-tasks`
   - Workflow: `publish-npm.yml`
   - Environment: `npm`
3. Create a GitHub environment named `npm` in the repo (Settings → Environments)

---

## Attribution

Original idea based on [snarktank/ai-dev-tasks](https://github.com/snarktank/ai-dev-tasks)
