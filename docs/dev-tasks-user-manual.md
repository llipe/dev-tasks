# `dev-tasks` User Manual — How It Works

This document explains the `dev-tasks` CLI: the bootstrap and distribution binary shipped in the `@llipe.com/dev-tasks` npm package.

`dev-tasks` manages the lifecycle of agent toolkit files in consumer repositories — installing, updating, pinning, and reconciling them across platform profiles.

---

## Overview

```bash
dev-tasks install    # Install agent files into the target repository
dev-tasks update     # Reconcile installed files (respects pin)
dev-tasks status     # Show installed vs. pinned vs. latest versions
dev-tasks pin        # Pin to a specific version
dev-tasks unpin      # Remove the version pin
dev-tasks doctor     # Check environment prerequisites
dev-tasks migrate    # Migrate from legacy shell-script installation
```

All commands accept `--json` for machine-readable output.

---

## Concepts

### Platform Profiles

Agent toolkit files are organized by AI platform:

| Profile   | Directories Managed                                                               |
| --------- | --------------------------------------------------------------------------------- |
| `copilot` | `.github/agents/`, `.github/skills/`, `.github/instructions/`, `.github/prompts/` |
| `claude`  | `.claude/agents/`, `.claude/skills/`, `.claude/commands/`, `.claude/hooks/`       |
| `kiro`    | `.kiro/agents/`, `.kiro/skills/`, `.kiro/steering/`, `.kiro/hooks/`               |
| `both`    | `copilot` + `claude`                                                              |
| `all`     | `copilot` + `claude` + `kiro` (default)                                           |

### Root Files

Some managed files belong to no platform. They are installed at the repository root on **every** profile, exactly once per run regardless of how many platforms the profile resolves to, and recorded in the manifest under the `root` profile tag rather than a platform tag.

| File         | Purpose                                                                  |
| ------------ | ------------------------------------------------------------------------ |
| `TESTING.md` | Canonical testing contract, shipped unfilled; consumer-owned once filled |

`TESTING.md` is listed in `consumer_owned_paths`, so `dev-tasks update` never overwrites a version you have filled in.

### Install-If-Absent Files

Some managed files must survive customization more strictly than a `consumer_owned_paths` entry provides: `dev-tasks update` never overwrites a `consumer_owned_paths` file, but a plain re-run of `dev-tasks install` still would, since `install` writes root files and managed-directory files unconditionally. Install-if-absent files are written only when the target path does not already exist — by either `install` or `update` — and, once present, are never touched again by either command.

| File                                 | Purpose                                                                                                                                          | Delivered under                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `.claude/settings.json`              | Wires the shipped Claude hook scripts (`.claude/hooks/*.sh`) into Claude Code's `PreToolUse` lifecycle; carries your `permissions.allow` entries | `--profile claude` / `both` / `all` |
| `CLAUDE.md`                          | Project memory for Claude Code; root-level context loaded on first use. Consumer-owned once filled in.                                           | `--profile claude` / `both` / `all` |
| `AGENTS.md`                          | Canonical registry of agents, skills, and instructions; loaded by all platforms as a shared reference. Consumer-owned once customized.           | `--profile claude` / `both` / `all` |
| `docs/runbooks/README.md`            | Index of operational procedures; lists all runbooks and their metadata (trigger, owner, verification, rollback steps).                           | Every profile (platform-agnostic)   |
| `docs/runbooks/runbook-template.md`  | Template for authoring new runbooks with the required five-heading structure (preconditions, steps, verification, rollback, escalation).         | Every profile (platform-agnostic)   |
| `docs/domain/ubiquitous-language.md` | Canonical domain vocabulary by bounded context, shipped unfilled; yours to fill and never overwritten                                            | Every profile (platform-agnostic)   |

Unlike root files and managed-directory files, install-if-absent files are **not** recorded in `.dev-tasks/manifest.json` — see [ADR-006](adr/ADR-006-claude-settings-ownership.md) for the rationale. `dev-tasks doctor` separately checks that every installed `.claude/hooks/*.sh` script is wired into `.claude/settings.json` and warns by script name if not.

### Manifest

Every installation writes `.dev-tasks/manifest.json` — the source of truth for what's installed:

```json
{
  "version": "0.7.0",
  "pinned": "0.7.0",
  "installed_at": "2026-08-07T10:00:00.000Z",
  "files": [
    {
      "path": ".github/agents/developer.agent.md",
      "profile": "copilot",
      "sha256": "abc123...",
      "origin_sha256": "abc123..."
    }
  ],
  "extraction": {}
}
```

Key fields per file entry:

- `sha256` — current hash of the file as installed
- `origin_sha256` — hash as originally shipped (used for conflict detection during updates)
- `profile` — which platform this file belongs to

`update` adds a `local_patches` list when it keeps a conflict, and removes it when none is left:

```json
"local_patches": [
  {
    "path": ".claude/hooks/git-guard.sh",
    "profile": "claude",
    "upstream_sha256": "def456...",
    "version": "0.19.0",
    "recorded_at": "2026-12-26T10:00:00.000Z"
  }
]
```

Each record holds the package hash and version the conflict was last reported against. A file entry's `origin_sha256` does not move while a conflict is kept, so this record is what lets a later `update` say that upstream changed the file again.

### Manifest Merging

Installing a single profile does **not** erase entries from other profiles. For example:

```bash
dev-tasks install --profile copilot   # Installs copilot files
dev-tasks install --profile kiro      # Adds kiro files; copilot entries preserved
```

When you install a profile, only entries for that profile are replaced in the manifest. Entries from other profiles remain untouched.

### Version Pinning

A pin locks the project to a specific version of the toolkit. The pin is stored in `.dev-tasks/version` (a plain text file containing the version string).

When pinned:

- `dev-tasks update` fetches the pinned version from the npm registry and reconciles against it — even if the locally installed package is newer
- `dev-tasks status` compares the installed version against the pin (not against the latest)

When unpinned:

- `dev-tasks update` reconciles against the locally installed package version
- `dev-tasks status` compares against the latest available version

---

## Commands

### `dev-tasks install`

Copies agent toolkit files from the package source into the target repository and writes/updates the manifest.

```bash
dev-tasks install                          # Install all platforms (default)
dev-tasks install --profile copilot        # Only .github/ files
dev-tasks install --profile claude         # Only .claude/ files
dev-tasks install --profile kiro           # Only .kiro/ files
dev-tasks install --profile both           # .github/ + .claude/
dev-tasks install --profile all            # All three platforms
dev-tasks install --pin 0.5.0             # Install and pin to 0.5.0
dev-tasks install --json                   # Machine-readable output
```

#### What it does

1. Resolves the profile to a list of platforms
2. For each platform, collects all files from the package's managed directories
3. Copies each file to the target repo at its native path
4. Copies root files (see [Root Files](#root-files)) once per run, regardless of profile
5. Delivers install-if-absent files (see [Install-If-Absent Files](#install-if-absent-files)) for each platform being installed, skipping any that already exist
6. Computes SHA-256 hash per file
7. Reads the existing manifest (if any) and merges:
   - Preserves entries from profiles **not** being installed
   - Replaces entries for the profiles being installed, plus the `root` tag
8. Writes the updated manifest to `.dev-tasks/manifest.json`

#### Flags

| Flag            | Description                                     |
| --------------- | ----------------------------------------------- |
| `--profile <p>` | Platform profile to install (default: `all`)    |
| `--pin <ver>`   | Also write this version to `.dev-tasks/version` |
| `--json`        | Output JSON result                              |

---

### `dev-tasks update`

Reconciles installed files against the package source using three-way hash comparison. Respects the version pin — if pinned to a different version than the local package, fetches the pinned version from npm.

```bash
dev-tasks update              # Reconcile against pinned or local version
dev-tasks update --force      # Backup conflicts and overwrite
dev-tasks update --json       # Machine-readable output
```

#### How reconciliation works

For each file in the manifest, three hashes are compared:

| Hash          | Source                        | Meaning                               |
| ------------- | ----------------------------- | ------------------------------------- |
| `localHash`   | File on disk in consumer repo | What's currently there                |
| `originHash`  | `origin_sha256` in manifest   | What was there at last install/update |
| `packageHash` | File in the package source    | What the target version ships         |

Decision tree:

| Condition                                                | Action        | Meaning                                               |
| -------------------------------------------------------- | ------------- | ----------------------------------------------------- |
| `localHash` is null                                      | **install**   | File was deleted locally — re-copy from package       |
| `localHash == packageHash`                               | **skip**      | Already up to date                                    |
| `localHash == originHash` AND `packageHash` differs      | **overwrite** | User hasn't edited; safe to update                    |
| `localHash != originHash` AND `localHash != packageHash` | **conflict**  | User edited AND package changed — cannot auto-resolve |

A conflict also covers a local edit of a file the package has not changed (`originHash == packageHash`). The report tells the two apart: "Local edit only" or "Upstream changed this file since the version you installed". When the manifest has no usable origin hash (auto-migrated or legacy installs record `unknown`), it says the installed version is not recorded.

On a **skip** where `originHash` differs from `packageHash`, `update` moves the manifest's origin to the package hash: the local file already is the package's file, and a stale origin would turn the next upstream change into a false conflict.

#### Files the package ships for the first time

A package file that is not in the manifest is new to this repository's install. `update` looks at the path before writing:

| Local file at that path       | Result                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------- |
| None                          | **install** — the file is copied and tracked                                      |
| Identical to the package file | **adopted** — tracked in the manifest, nothing written                            |
| Different                     | **conflict** — kept and reported (`"untracked": true` in `--json`), never tracked |

With `--force` a different file is backed up, overwritten and tracked, like any other conflict. A file whose backup cannot be written is never overwritten: it stays a conflict, with the reason (`backupError` in `--json`).

#### Kept conflicts

Every conflict that is kept is recorded in the manifest's `local_patches` (see [Manifest](#manifest)). When the package file of a recorded conflict changes, the next `update` prints it once under "Upstream changed N file(s) you patched", with the old and new package hashes and versions, and lists it in `patchedUpstreamChanged` in `--json`. A run that only keeps conflicts leaves the manifest's `version` and `installed_at` unchanged.

#### Pin-aware fetching

When a pin is set (`.dev-tasks/version` exists) and the pinned version differs from the locally installed package version:

1. `update` downloads the pinned version's tarball from npm (`npm pack @llipe.com/dev-tasks@<pin>`)
2. Extracts it to a temporary directory
3. Reconciles files against the fetched package source
4. Cleans up the temporary directory

This means you can **downgrade** to a previous version:

```bash
dev-tasks pin 0.5.0    # Lock to an older version
dev-tasks update       # Fetches 0.5.0 from npm, reconciles files to match
```

Or **upgrade to a specific version** without changing your global install:

```bash
dev-tasks pin 0.8.0    # Lock to a newer version
dev-tasks update       # Fetches 0.8.0 from npm, reconciles
```

When no pin is set (or pin matches the local package version), `update` reconciles against the local package — no network access required.

#### Conflict resolution

When conflicts are detected (user edited a file AND the package changed it):

- **Without `--force`:** reports conflicts and exits with a non-zero code. No files are modified.
- **With `--force`:** creates a timestamped backup directory, copies conflicting files there, then overwrites with the package version.

#### Flags

| Flag      | Description                                                         |
| --------- | ------------------------------------------------------------------- |
| `--force` | Backup conflicting files and overwrite                              |
| `--json`  | Output JSON result including `resolvedVersion` and `fetched` fields |

#### JSON output includes

```json
{
  "command": "update",
  "resolvedVersion": "0.5.0",
  "fetched": true,
  "updated": [...],
  "installed": [...],
  "conflicts": [...],
  "skipped": [...],
  "backupDir": "/path/to/backup"
}
```

---

### `dev-tasks status`

Reports the current installation state: installed version, pinned version, latest available version, and whether the installation is up to date.

```bash
dev-tasks status         # Human-readable output
dev-tasks status --json  # Machine-readable output
```

#### Up-to-date logic

- If pinned: `upToDate = (installed == pinned)`
- If not pinned: `upToDate = (installed == latest)`

---

### `dev-tasks pin`

Sets the version pin. Subsequent `update` calls will fetch and reconcile against this version.

```bash
dev-tasks pin 0.5.0         # Pin to version 0.5.0
dev-tasks pin 0.5.0 --json  # Machine-readable output
```

Writes the version string to `.dev-tasks/version`.

#### Typical workflow: downgrade

```bash
dev-tasks pin 0.5.0    # Set the target version
dev-tasks update       # Fetches 0.5.0 from registry, reconciles all files
```

#### Typical workflow: controlled upgrade

```bash
dev-tasks pin 0.8.0    # Set the target version
dev-tasks update       # Fetches 0.8.0 from registry, reconciles all files
```

---

### `dev-tasks unpin`

Removes the version pin. After unpinning, `update` reconciles against the locally installed package version (no network fetch).

```bash
dev-tasks unpin         # Remove the pin
dev-tasks unpin --json  # Machine-readable output
```

Deletes `.dev-tasks/version`. If no pin exists, reports "No version pin found" and exits successfully.

---

### `dev-tasks doctor`

Checks environment prerequisites and reports pass/fail for each:

```bash
dev-tasks doctor         # Human-readable output
dev-tasks doctor --json  # Machine-readable output
```

#### Checks performed

| Check                     | Requirement                                                                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js version           | >= 24                                                                                                                                                                                         |
| Git version               | >= 2.37                                                                                                                                                                                       |
| Cache directory           | `~/.dev-tasks/cache/` is writable                                                                                                                                                             |
| Version skew              | Installed version matches pinned version (if pinned)                                                                                                                                          |
| Claude hooks wiring       | Every `.claude/hooks/*.sh` script is referenced by a `PreToolUse` entry in `.claude/settings.json` (warns by script name otherwise; silent when there are no hooks or all are wired)          |
| Foundation document names | `docs/product.md` and `docs/tech.md` exist; warns when a repository installed before the rename still carries the pre-rename filenames instead, and suggests running `dev-tasks migrate docs` |
| Package map               | `docs/tech.md` package map matches the workspace (warns of drift when a package exists on disk with no row, or a row with no package found; never fails)                                      |
| Glossary presence         | `docs/domain/ubiquitous-language.md` exists (warns and proposes `dev-tasks update` when absent; never fails, and never reports on its contents)                                               |

---

### `dev-tasks migrate`

Migrates from the legacy `dev-tasks.sh` shell-script installation to the npm package format.

```bash
dev-tasks migrate         # Run migration
dev-tasks migrate --json  # Machine-readable output
```

Detects legacy `.dev-tasks/skills/` layout, maps files to native platform paths, and writes a fresh manifest.

#### `dev-tasks migrate projects --plan`

Reads the repository through `gh` and writes a reviewable projects-tracking migration plan. Read-only: nothing on GitHub changes.

```bash
dev-tasks migrate projects --plan [--repo <owner/repo>] [--out <path>] [--json]
```

- `--out` defaults to `workstream/migration-projects.md`. `--repo` defaults to the working tree's repository (`gh repo view`); a different value exits `2`, because the roadmap and planner state files are read from the working tree.
- `gh auth status --hostname github.com` runs first; when it fails, or `gh` is not installed, the command exits `11` with the `gh auth login` hint and reads nothing else.
- The plan file starts with `Format: 1`, `Generated:`, `Snapshot:` (SHA-256 of what was read), `Plan digest:` and `Approved: no`, then the review tables (unmapped issues, needs a type, needs a blocking link, state files, roadmap notes, information) and one table per batch. It holds issue numbers, titles and label names only, never issue bodies.
- `docs/roadmap.md` must hold the canonical table (`PRD | Phase/Wave | Scope (one line) | Status | Issues/PRs | What's missing`); without it the command exits `2` before reading any issue and points to product-engineer's roadmap conversion.
- Mapping (FR-18): a story maps to a wave by its `**Story:**` body line (the PRD by the roadmap's PRD link text, the wave by `-phase-<N>`, or the `All` row for a file without it), then by a `phase:` label matched exactly within the PRD named in its `[PRD-<name>]` title prefix. A rule maps only when it yields exactly one row. The milestone is not a rule. Anything else is listed under unmapped issues with the reason.
- Batches, in order, each row with an ID, Action, Target, Detail, `Depends on` and State: `1` labels (missing `level:` and `type:` labels created, type and `priority:` descriptions set, retired descriptions prefixed `Retired (D-91): `), `2` tracking issues (reused, or created with the exact title shown; none for a `Done` wave), `3` hierarchy links (never a relink), `4` `level:` and answered `type:` labels, `4b` blocking-link and priority answers, `5` retired labels removed from open issues, `6` the PRD status comment (created, or missing rows added), and `7` the Project cleanup steps you run yourself. A row already in effect is not proposed, so re-planning after an apply proposes no writes.
- Answers: fill the Answer columns (`<PRD key> <Phase/Wave>`, the roadmap row's PRD link text and its `Phase/Wave` cell such as `projects-tracking 3`, or `standalone`; a type; `#<issue it blocks>` or `lower priority to high`; `yes` on an Information question) and run `--plan` again. It reads the previous file's answers, rebuilds the batches and resets `Approved: no`; an invalid answer stays listed with the reason.
- It refuses with exit `14` to overwrite the file at `--out` when that file is a plan with any row that is not `pending`, or is not a migration plan at all; choose another `--out`.

#### `dev-tasks migrate projects --apply`

Runs an approved migration plan and records every write's result in the plan file, so a re-run resumes.

```bash
dev-tasks migrate projects --apply [--plan-file <path>] [--json]
```

- `--plan-file` defaults to `workstream/migration-projects.md`; the states are written back to that file only, after every call, through a temporary file and a rename.
- Gates, in this order, each writing nothing: a missing or unparsable plan file, or a row whose Detail does not match its Action, exits `2` (a plan with no `Approved:` header at all, such as a lower-case `approved: yes`, is unparsable); `gh` missing or unauthenticated exits `11`; then exit `14` when the header is not exactly one `Approved: yes` line, when `Plan digest:` no longer matches the rows (a row edited after the plan was generated), when another run holds `workstream/.migration-projects.lock`, when the plan file changes while `--apply` is starting, or, while every row is still `pending`, when the repository changed since the plan was generated ("regenerate the plan"). Reading the repository exits `2` when the working tree is another repository than the plan's or `docs/roadmap.md` lost its canonical table.
- Batches `1` to `6` run in order. Each row's State becomes `done` (`done(#N)` for a created issue), `failed(<first line of gh's error>)`, `skipped(already applied)` when its target is already in the desired state, or `skipped(depends on W-NNN)` when a row it depends on did not apply. A failed row does not stop rows that do not depend on it.
- A re-run executes `pending`, `failed` and `skipped(depends on …)` rows, never a `done` or `skipped(already applied)` one. Once any row is recorded, the snapshot hash is no longer compared; each write instead checks its own target just before it runs and records `failed(target changed)` when the target is in neither the state the plan expected nor the desired one. The check reads the start-of-run snapshot plus the run's own writes; a status comment, a sub-issue parent and a blocking list are read live just before their write. A created tracking issue whose state was lost is found again by its exact title, never created twice.
- Every write is built from the row's Action, Target and Detail only, each value as `--flag=value` and a label name after `--`. Issue and comment bodies go through `--body-file` (an edit through `--field=body=@<file>`) in a temporary directory, removed after each call. The PRD status comment is found by its marker: created when absent, otherwise edited in place by id with only the missing rows added.
- It never runs batch 7, never makes a Project call, never deletes a label, issue or comment, and never writes a title or a Status. The summary prints batch 7's steps for you to run with your own session; tick each by setting its State to `done`.
- Answers in the review tables never become writes here: run `--plan` again to turn them into rows, then approve the rebuilt plan. The summary counts the items still waiting for an answer.
- The end-to-end procedure, including the Project batch, committing the plan file and rollback by hand, is [`docs/runbooks/runbook-migrate-to-projects-tracking.md`](runbooks/runbook-migrate-to-projects-tracking.md); github-ops' Migration Mode runs it as a conversation and never runs `--apply` without your explicit approval.
- Recovery from a lost first write-back: if the first write lands but its state cannot be written back, every row still reads `pending`, so the next `--apply` exits `14` (the repository changed). Run `--plan` again, approve the new plan, then `--apply`: the write that landed is no longer proposed, so no write is repeated.
- It exits `0` when every write applied, and `1` when any write is `failed` or the run was interrupted, including by `SIGINT`, `SIGTERM` or `SIGHUP`, which kill the `gh` call in flight, release the lock and remove the body files first (the states so far are kept). `--json` prints `{ command, mode: "apply", repo, planFile, batches: [{ name, pending, done, failed, skipped }], review, exitCode }`.

---

### `dev-tasks merge-gate init`

Writes the merge gate's rules file, `.dev-tasks/merge-gate.json`, with every door `off`, and prints the remaining setup steps: create and pin the merge-hold issue, create the `merge-hold` label, put the issue number (and the fleet's and reviewer's GitHub App slugs) in the file, add the fleet rules, and open the pull request.

```bash
dev-tasks merge-gate init
```

- It never overwrites: when the file exists it changes nothing and says so, and an existing file that does not validate has its first error named on stderr.
- It makes no GitHub call and takes no flag; an unknown verb, any other flag, or a stray argument exits `2` before any work; `--help`, `-h` and `--version` exit `0`, as for every command.
- The file is serialised with two-space indentation and a final newline. Every key is required; the parser names the first error in key order (`version`, `doors`, `always_outside`, `fleet_silence_minutes`, `merge_hold_issue`, `fleet_app`, `reviewer_app`, then unknown keys) and never falls back to defaults.
- Patterns are repository-relative: `*` matches within one path segment, `**` matches zero or more whole segments, everything else is literal. A pattern is invalid when it is empty, starts or ends with `/`, contains a backslash, or has an empty (`docs//x`), `.` or `..` segment. A built-in floor keeps any `CLAUDE.md` or `AGENTS.md`, and anything under `.claude`, `.github`, `.kiro` or `.dev-tasks`, outside every door at any depth and in any case, whatever the file says.
- The file is consumer-owned (`consumer_owned_paths`): `dev-tasks update` never changes it.

### `dev-tasks merge-gate evaluate`

Answers the newest `/merge <sha>` request on a pull request with one marked comment, and merges the pull request when its door is `on` and every condition holds. The fleet runs it when a `/merge` comment arrives; a session runs the same command as the local fallback.

```bash
dev-tasks merge-gate evaluate <pr> [--repo <owner/name>]
```

- **Which token.** The path comes from the credential `gh` holds, never from a flag or an environment variable: a GitHub App installation token is the fleet path, a user token is the local fallback. A request (`/merge <sha>`), an owner note (`/merge miss <reason>`, `/merge unrelated <reason>`) and a fallback run use a **user** token: an App account (`[bot]`) never counts as having write permission for any of them. An App token is the fleet's alone. With neither token working, or `gh` missing, it exits `11` and posts nothing. Never run `evaluate` with a workflow's `GITHUB_TOKEN`: it is an App installation token, so it takes the fleet path and answers as `github-actions[bot]`, an account the gate never trusts, so its comments count as no answer.
- **What it reads.** The rules file from the default branch only, never the pull request's copy (no file: no gate, outcome `nothing`, exit `0`, no comment). The pull request, every page of its files, comments, latest check runs and combined commit statuses, the request author's permission from the collaborator permission endpoint, the merge-hold issue, and the default branch's protection (a `403` or `404` adds the line "no server-side protection found, or not readable with this credential"). `mergeable: null` is read again up to three times, five seconds apart.
- **What it writes.** One comment, whose first line is the hidden `<!-- merge-gate:v1 … -->` marker, with its body passed from a file. With the door `on` and every condition holding, it re-reads the comments and stops with `nothing` if another trusted answer appeared; otherwise it merges with a merge commit at the evaluated head commit (`merge_method=merge`, `sha=<head>`), then deletes the head branch when it lives in the same repository. A rejected merge is `not-merged: state` with GitHub's message; a merge answered "already merged" ends with `nothing` and no comment. A merge call that gets no answer (a network failure or a `5xx`) is followed by a re-read, retried up to three times if the read itself fails before the run answers `error`: if the pull request is merged at the commit the gate sent, the outcome is `merged`. Once a merge has succeeded, a failed branch delete or protection read is reported on stderr (a failed delete also in the comment) and the outcome stays `merged`, exit `0`. The `merged` comment is retried up to three times, only after a network error or a `5xx` (a `4xx` is GitHub's answer and is not retried); before each retry the comments are re-read, and a trusted `merged` answer to the same request already there counts as posted, so a post GitHub took but did not confirm is never doubled. If it still cannot be posted, the run exits `1` with the JSON line still saying `merged`, so the fleet job or the coordinator sees the failure: report a merged pull request that carries no gate comment. The default branch is never deleted. In `shadow` it posts a `would-merge` or `would-not-merge` verdict and never calls the merge endpoint. Each verdict carries its door's shadow score (below).
- **Shadow score.** Every `would-merge` and `would-not-merge` comment ends with `Score, <door> door: <n> clean since <YYYY-MM-DD>. Bar: 30 clean over 14 days. met|not met.` (or `0 clean` with no date), for its own door only. It is computed on each run and stored nowhere: the repository's comments created in the last 90 days (UTC) are scanned for trusted `would-merge` verdicts of that door, one per pull request and commit. A verdict is a **miss** when its pull request was closed unmerged, merged at another commit, carries an owner's `/merge miss <reason>`, or has a check run on its merge commit that concluded other than `success`, `neutral` or `skipped` (a deploy workflow included; every run is read, so a failure later re-run green still counts) with no `/merge unrelated <reason>`; it is **clean** when the pull request merged at the verdict's commit and is not a miss. The score counts the clean verdicts whose merge came after the newest miss became known, dated by the first such merge; a late `/merge miss` on an old verdict therefore resets it to zero. The bar is met at 30 clean with the first at least 14 times 24 hours old. Meeting it changes nothing: the owner switches a door to `on` by pull request. A GitHub read error while reading the score leaves the verdict standing: the line reads `Score: unavailable (<reason>)`, which never counts toward the bar and is never a score of 0. Any other exception is the normal `error` answer, so a bug stays visible.
- **Output.** Every run that exits `0` or `1` prints exactly one JSON line on stdout and nothing else there: `{"marker":"merge-gate:v1","cli":"<version>","outcome":…,"door":…,"sha":…,"path":"fleet"|"fallback","condition":…,"detail":…}`. `outcome` is one of `merged`, `not-merged`, `would-merge`, `would-not-merge`, `no-door`, `error`, `nothing` or `wait`. An unexpected failure still prints the line, with outcome `error`; `path` is `null` only when the failure came before the credential was read. The condition results and other human-readable lines go to stderr.
- **Exit codes.** `0` answered, nothing to do, waiting for the fleet, or no gate (a verdict whose score was unavailable included); `1` an error of its own, an unexpected one included (when the request was already identified, an `error` comment is posted first, so the fallback can act), or a merge whose comment could not be posted (a `4xx` at once, a network error or `5xx` after three retries; the JSON line still says `merged`); `2` invalid usage, before any call (any flag but `--repo`, a missing or non-numeric pull request number); `11` `gh` missing or not authenticated.
- `--repo` defaults to `gh repo view --json nameWithOwner` in the working directory.

### `dev-tasks merge-gate after-run`

Sets the merge hold after the default branch's run failed on a commit the gate merged. The fleet runs it for a failed `workflow_run` on the default branch; a coordinator can run it by hand with a user token.

```bash
dev-tasks merge-gate after-run <sha> --run-url <url> [--repo <owner/name>]
```

- **What it checks.** The pull requests GitHub lists for `<sha>` (`GET /repos/{o}/{r}/commits/{sha}/pulls`), keeping those merged with `<sha>` as their merge commit. The commit is a gate merge when one of them carries a trusted gate answer with outcome `merged` (from the fleet App for `path=fleet`, from an account with write permission for `path=fallback`). It does not check that the run failed: the caller runs it only for a failed run. No rules file on the default branch means no gate. A trailing `#fragment` on the run URL (a link to a job step or summary) is stripped before the URL is checked and is never written; pass the workflow run's own URL (`workflow_run.html_url`). On an App token (the fleet path) with `fleet_app: null` it refuses, as `evaluate` does: no fleet answer can be trusted, so its own hold comment could not be recognised on a second run.
- **What it writes.** For a gate merge: the label `merge-hold` on the hold issue (`merge_hold_issue`), the issue reopened if it was closed, and one comment on the merged pull request with the run link, starting with `<!-- merge-gate-hold:v1 sha=<sha> -->`. A pull request that already has that comment from a trusted author gets no second one, so running it twice is safe. With the label on the open issue, every later `evaluate` answers `not-merged: hold` (or `would-not-merge: hold`) until the owner or the coordinator removes the label or closes the issue. It never removes the label, never closes the issue and never reverts.
- **Output.** One summary line: `hold set: …` or `not a gate merge: …` on stdout for exit `0`; the reason on stderr otherwise. No JSON line.
- **Exit codes.** `0` the hold is set, or the commit is not a gate merge (nothing written); `1` an error: `merge_hold_issue` is `null`, the hold issue is not found, the rules file is invalid, `fleet_app` is `null` on an App token (nothing written), or a GitHub call failed; `2` invalid usage, before any call (`--run-url` missing, a commit that is not 40 or 64 hexadecimal characters, a run URL that is not a plain `https` URL once a trailing `#fragment` is stripped, any flag but `--repo` and `--run-url`); `11` `gh` missing or not authenticated.

---

## Exit Codes

Every code comes from [`core/exit-codes.ts`](../core/exit-codes.ts); no command adds its own.

| Code | Constant                 | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `Success`                | Command completed successfully                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 1    | `GeneralError`           | Unexpected error, a failed rename in `migrate docs`, a failed `gh` read in `migrate projects`, a `failed` write or an interrupted run in `migrate projects --apply`, or an error of `merge-gate evaluate` (a GitHub error, after which an `error` comment is posted when the request was identified, a `merged` comment that could not be posted after three retries, or any unexpected failure; the JSON line is still printed), or of `merge-gate after-run` (no hold issue configured, the hold issue not found, a GitHub error)                                              |
| 2    | `InvalidUsage`           | Invalid arguments or flags: an unknown flag, a value flag with no value, an unknown command, a `--repo` that is not the working tree's repository, no canonical `docs/roadmap.md` table (`migrate projects`), for `migrate projects --apply`, an unparsable plan file or a working tree that is not the plan's repository, or, for `merge-gate evaluate`, any flag but `--repo` or a missing or non-numeric pull request number, and for `merge-gate after-run`, a missing `--run-url`, a commit that is not hexadecimal or a run URL that is not plain `https`, before any call |
| 11   | `DependencyError`        | A `doctor` check failed, or `gh` is missing or unauthenticated (`migrate projects`, `merge-gate evaluate`, `merge-gate after-run`; for these two, neither an App installation token nor a user token works, and nothing is posted)                                                                                                                                                                                                                                                                                                                                               |
| 14   | `ReconciliationConflict` | `update` found conflicting edits (use `--force`), `migrate docs` skipped a rename, `migrate projects --plan` refused to overwrite the file at `--out` (an applied plan, or not a plan), or `migrate projects --apply` refused a plan that is not approved, was edited after it was generated, is locked by another run, changed while `--apply` was starting, or is stale                                                                                                                                                                                                        |

---

## File Layout

After installation, managed files live at their native platform paths:

```text
your-repo/
├── .dev-tasks/
│   ├── manifest.json    # Installation manifest (managed by dev-tasks)
│   ├── merge-gate.json  # Merge gate rules (optional, written by `dev-tasks merge-gate init`; consumer-owned)
│   └── version          # Pin file (optional, written by `dev-tasks pin`)
├── TESTING.md           # Root file — testing contract (consumer-owned once filled)
├── .github/             # Copilot platform files
│   ├── agents/
│   ├── skills/
│   ├── instructions/
│   └── prompts/
├── .claude/             # Claude Code platform files
│   ├── agents/
│   ├── skills/
│   ├── commands/
│   └── hooks/
└── .kiro/               # Kiro platform files
    ├── agents/
    ├── skills/
    ├── steering/
    └── hooks/
```

---

## Common Workflows

### Fresh install (all platforms)

```bash
pnpm add -g @llipe.com/dev-tasks
cd your-project
dev-tasks install
```

### Add a platform later

```bash
dev-tasks install --profile kiro   # Adds kiro without touching copilot/claude
```

### Pin and downgrade

```bash
dev-tasks pin 0.5.0
dev-tasks update        # Fetches 0.5.0, reconciles files to that version
```

### Upgrade to latest

```bash
dev-tasks unpin                              # Remove any existing pin
pnpm add -g @llipe.com/dev-tasks@latest      # Get the latest package
dev-tasks update                             # Reconcile against new version
```

### Controlled upgrade (without changing global install)

```bash
dev-tasks pin 0.8.0
dev-tasks update        # Fetches 0.8.0 from registry, reconciles
```

### Check status

```bash
dev-tasks status        # Shows installed, pinned, latest, and up-to-date state
```

### Resolve conflicts after update

```bash
dev-tasks update                    # Reports conflicts
# Review the conflicting files manually, or:
dev-tasks update --force            # Backup + overwrite all conflicts
```
