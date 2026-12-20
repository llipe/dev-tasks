# Research: merge-gate codebase surface

## Changelog

| Version | Date       | Summary                                                                 | Author     |
| ------- | ---------- | ----------------------------------------------------------------------- | ---------- |
| 1.0     | 2026-12-19 | Initial bounded investigation for `docs/requirements/prd-merge-gate.md` (8 questions, S1-S8). | researcher |

## Provenance

- Repository: `/home/user/dev-tasks` (package `@llipe.com/dev-tasks`, single package). Second repository read-only: `/home/user/dev-tasks-agent-fleet` (monorepo: `panel`, `agents/*`).
- Base branch: `claude/parallel-lanes-decision-automation-g9gl19` (the checked-out branch; no other base recorded).
- Commit SHA (dev-tasks): `3027692b27babbf49e16059f9d66716107acebeb`.
- Commit SHA (fleet, read-only): `187ed88a953b05bfcee3904893169354a5535329`.
- Invoking agent: none recorded. Delegated from a coordinator session on the user's instruction.
- Research question: eight questions, listed under "Questions" in the Slice findings. Summarised, not verbatim: (1) CLI subcommand structure; (2) git-guard copies and merge detection; (3) every statement of the no-merge-to-main rule; (4) config precedent; (5) parallel-lanes merge/ready/watch statements; (6) runbook format and check; (7) fleet `/review` routing and verdict comment; (8) shared-package options.
- Date: 2026-12-19 (ISO 8601). Path: the user named `workstream/research-merge-gate.md`; the contract's `research-<slug>-<date>.md` form was not used.
- Staleness: consumers MUST re-run this research if HEAD of either repository has advanced past the SHAs above.

## Answer first

- **CLI.** One entry, `bin/dev-tasks.ts`: a `COMMANDS` array (line 45), a `switch` (line 167), and a help text (lines 93-128). `migrate projects` is the model for a `gh`-backed command. Its only door to GitHub is `createGhRunner()` in `core/migrate-projects/gh.ts:57-90`, a `execFile("gh", args)` argv call with no shell. Exit codes come from `core/exit-codes.ts`. Tests spawn the real binary against a fake `gh` on `PATH`.
- **git-guard.** Three copies, none generated from another. `.claude/hooks/git-guard.sh` (817 lines) is the full version: Bash rules plus MCP rule 5, default-branch resolution, `--admin` and `--auto` handling. `.kiro/hooks/scripts/git-guard.sh` (202 lines) is a hand-ported subset with `main` hard-coded, no MCP rule, no `--admin` or `--auto` check. The fleet's installed copy is an older 644-line version. There is no allow-exception or override mechanism: the hook reads no environment variable that changes a decision.
- **Rule wording.** The "no self-merge / only the user merges" rule appears in roughly 60 lines across `CLAUDE.md`, `AGENTS.md`, their `.template` twins, `.claude/`, `.github/`, `.kiro/`, `docs/`, and the hooks. `templates/` and `README.md` do not state it. Parity tests assert fragments of it (section 3), not the `CLAUDE.md` sentence itself.
- **Config.** `.claude/parallel-lanes.json` is not shipped, not in the manifest, and not read by any code in `core/`; the skill's instructions tell the agent to read it. Its defaults file `config.defaults.json` ships as an ordinary managed file under `.claude/skills/` and is overwritten on `update` unless the consumer edits it. Consumer ownership is decided by `consumer_owned_paths` in `bundle-manifest.json` plus an install-if-absent list in `core/distribution/profiles.ts`.
- **Runbooks.** Enforced by `core/checks/docs-structure.ts` under `lint`: filename pattern, five required frontmatter keys, `related` paths must exist, index links. Staleness (90 days) is advisory. `templates/runbooks/` holds the install-if-absent scaffold, which the check skips by name.
- **Fleet `/review`.** Not a workflow. A GitHub webhook `issue_comment` rule on the panel's public endpoint (`panel/app/api/webhooks/[token]/route.ts`) starts the code-review AgentCore runtime. The write-access check is a rule condition, `comment.author_association in OWNER, MEMBER, COLLABORATOR` (runbook, not code). The verdict comment is posted with a GitHub App installation token. Its header is `## Code review: **clear|blocking** · \`<sha7>\``, preceded by the marker `<!-- code-review-agent:v1 run=<uuid> sha=<40|64 hex> -->`.
- **Shared code.** No code, schema or package is imported from `llipe/dev-tasks` into the fleet. The fleet has an installed-file record (`.dev-tasks/manifest.json`, version 0.16.4) and copies of the hooks. The fleet is Python (agents) plus TypeScript/Next.js (`panel`).
- **Package.** `@llipe.com/dev-tasks` has no `exports` field, so its `dist/` files are reachable by deep path. Its `#core/*` import map is internal to the package. It declares a public npm `publishConfig`. Registry state was not checked (no network lookup was made).

## Relevance-ranked file map

Single-package repository for dev-tasks (no prefix). Fleet entries carry `panel` or `agents/code-review`. Map holds 30 files; see Not investigated for the cap note.

1. `.claude/hooks/git-guard.sh:137-151` — default-branch resolution (`symbolic-ref` → `gh repo view` → `main`).
2. `.claude/hooks/git-guard.sh:153-222` — MCP rule 5 dispatch on `tool_name` (merge, auto-merge, push_files, create_or_update_file, delete_file, create_branch).
3. `.claude/hooks/git-guard.sh:696-760` — `gh pr merge`: base via `gh pr view` (fail-closed), `--admin` (705-707), default-branch base (746-749), `--auto` (751-755).
4. `.kiro/hooks/scripts/git-guard.sh:141-170` — Kiro rule 1: `main` hard-coded; `gh pr merge` without `--base` blocked (161-168).
5. `.claude/settings.json:5-28` — PreToolUse matchers: `Bash` (6), six MCP names (15), `Edit|Write|NotebookEdit` (24).
6. `templates/claude/settings.json` — install-if-absent copy of the same matchers.
7. `.kiro/hooks/git-guard.json` — Kiro hook wiring (`execute_bash|shell|runCommand`).
8. `bundle-manifest.json:55-57, 145-160` — `.claude/skills` managed (recursive); `consumer_owned_paths`.
9. `core/distribution/profiles.ts:117-136` — `INSTALL_IF_ABSENT_FILES` registry.
10. `core/distribution/install-if-absent.ts:1-22, 45-75` — write-once semantics; never manifest-tracked.
11. `core/distribution/update.ts:79-90, 208-230` — `isConsumerOwned` prefix rule; skip before hash reconciliation.
12. `bin/dev-tasks.ts:45, 93-128, 148-167, 381-400` — `COMMANDS`, help, unknown-flag refusal, switch, `migrate docs`; `migrate projects` branch follows at ~466.
13. `bin/parse-args.ts:39, 136-190` — value flags, `validateGlobalArgs`, `migrate projects` allow-lists.
14. `core/migrate-projects/gh.ts:23, 49-90` — `GhRunner` type, `killRunningGh`, `createGhRunner` (`execFile("gh", args)`).
15. `core/exit-codes.ts:1-40` — `ExitCode` values (0, 1, 2, 11, 14).
16. `core/checks/docs-structure.ts:59-77` — index list, runbook filename regex, required keys, 90-day staleness.
17. `core/checks/run.ts:22-26` — runs `checkDocsStructure` under `lint` (`package.json:49`).
18. `templates/runbooks/runbook-template.md` — scaffold with placeholders; skipped by name (`docs-structure.ts:71`).
19. `.claude/skills/parallel-lanes/SKILL.md:12, 65, 71, 77` — config read; PR-ready row; merge-to-main row; lifecycle line ("danny watches `main`").
20. `.claude/skills/parallel-lanes/references/lifecycle.md:46-52, 78-84` — L5 (ready, owner merges) and L6 (close, HEADS-UP).
21. `.claude/skills/parallel-lanes/references/coordinator.md:43-51, 99-101, 133, 149-150` — owner's brief, Waiting on the owner, watch `main`, `gh pr ready --undo`.
22. `.claude/skills/parallel-lanes/references/worker.md:12` — DONE with draft PR; danny marks ready.
23. `.claude/skills/parallel-lanes/config.defaults.json` — lane defaults; managed, overwritten on update.
24. `CLAUDE.md:17` — canonical "never self-merge" rule (`CLAUDE.md.template:17` identical).
25. `AGENTS.md:113` — rule copy (`AGENTS.md.template:113` identical).
26. `test/unit/git-guard-mcp.test.ts` — rule 5 cases (Claude hook).
27. `test/unit/git-guard-chained-commands.test.ts:26, 114-130` — runs merge and PR cases against both hooks.
28. `test/unit/parallel-lanes-field-lessons.test.ts:8-42` — asserts lane merge, ready and owner wording.
29. `panel/app/api/webhooks/[token]/route.ts:120` — fleet POST handler for inbound webhooks.
30. `agents/code-review/app/codeReview/render.py:215, 447-452, 876` — fleet verdict header and marker.

## Slice findings S1-S8

### Questions 1 — CLI (S1, S2, S4, S6)

- **Entry and registration.** `bin/dev-tasks.ts:45` declares `COMMANDS = ["install","update","status","pin","unpin","doctor","migrate"]`. Dispatch is a `switch (args.command)` at `:167`. `migrate` has sub-verbs: `docs` (`:381-400`, `runDocsMigration`) and `projects` (`:381` branch → `migrateProjects()` at `:466+`). Sub-verbs are routed on `args.positional[0]`. [dev-tasks]
- **Option parsing.** `bin/parse-args.ts:39` lists value flags (`--pin --profile --repo --out --plan-file`). `validateGlobalArgs` (`:136-148`) refuses unknown flags and valueless value-flags with exit 2 before any work, and rejects `migrate projects` flags on other commands. `migrate projects` has its own allow-list (`:176-186`). [dev-tasks]
- **Exit codes.** `core/exit-codes.ts` defines `Success 0`, `GeneralError 1`, `InvalidUsage 2`, `DependencyError 11`, `ReconciliationConflict 14`. `migrate projects --plan` uses 0/1/2/11/14 (doc comment above `migrateProjects()` in `bin/dev-tasks.ts`). [dev-tasks]
- **How `gh` is called.** Only through `GhRunner` (`core/migrate-projects/gh.ts`). `createGhRunner({cwd})` wraps `execFile("gh", [...args])`, returns `{stdout, stderr, exitCode}` without rejecting on non-zero, and throws `GhNotFoundError` only on `ENOENT`. Child processes are tracked for `killRunningGh()` (`:49-55`). [dev-tasks]
- **How tests fixture GitHub.** Two patterns: (a) a hand-written fake `gh` script at `test/fixtures/migrate-projects/fake-gh/gh`, placed alone on a purpose-built `PATH` by `test/unit/migrate-projects/cli.test.ts:78,122,141` (log file via `FAKE_GH_LOG`, scripted answers via `FAKE_GH_SCENARIO`); (b) an in-memory GitHub model, `test/unit/migrate-projects/helpers/fake-github.ts`, injected as a `GhRunner` function. Unhandled argv answers exit 1 so a new call cannot pass silently (header of `fake-github.ts`). Hook tests use `test/fixtures/git-guard/bin/gh` on `PATH`.
- **Where a new subcommand would live.** Entry: a new `case` in `bin/dev-tasks.ts` plus its `COMMANDS` entry and help text (`:45`, `:93-128`). Logic: a new directory under `core/` (the `migrate-projects/` pattern) with a runner injected through an interface. Flags: `bin/parse-args.ts` (`VALUE_FLAGS` or an allow-list like `:176-186`). Exit codes: reuse `core/exit-codes.ts`.
- **Tests and parity checks a new subcommand meets today.** `test/unit/cli-flags.test.ts` runs every command with an unknown flag in an empty temp dir and asserts exit 2 and an unchanged directory (`:1-12`, `:35`). `test/integration/binaries.test.ts:9` checks built binaries resolve and execute. `test/unit/dt-retirement-absence.test.ts` and `test/integration/migration-shim.test.ts` exist for the legacy path (not inspected in detail). `test/unit/migrate-projects/cli.test.ts` is the model for spawning the real binary with `tsx` and a fake `gh`. Note: `cli.test.ts` spawns through `tsx` and needs a long timeout (`:44`).

### Question 2 — git-guard (S1, S2, S4, S6, S7)

Copies and generation:

| Copy | Lines | Covers | Generated? |
| --- | --- | --- | --- |
| `.claude/hooks/git-guard.sh` | 817 | Bash rules 1-4 and MCP rule 5 | No generator found. Hand-kept. |
| `.kiro/hooks/scripts/git-guard.sh` | 202 | Rule 1 (push/merge to `main`), rule 2 (Conventional Commits), rule 3 (inline `--body`), `gh pr merge` base check | Header says "Best-effort port" (`:2`). Hand-kept. |
| Fleet `.claude/hooks/git-guard.sh` (`dev-tasks-agent-fleet`) | 644 | Older Claude copy with MCP rule and `--auto`/`--admin` checks | Installed from package at 0.16.4 (`.dev-tasks/manifest.json:307`). `diff` against the dev-tasks copy is non-empty. |
| `templates/` | — | No git-guard copy. `templates/claude/settings.json` only wires it. | — |

No file generates a copy from another. The parity mechanism is tests only: `test/integration/install-parity.test.ts:248` (enforcement surface per profile) and `test/unit/claude-hooks-wiring.test.ts` (hook scripts must be wired in `.claude/settings.json`). Kiro coverage of merge is partial: `test/unit/git-guard-chained-commands.test.ts:26,114-130` runs merge and PR-create cases against the Kiro script; `git-guard-merge.test.ts`, `git-guard-mcp.test.ts`, `git-guard-executed-view.test.ts` are Claude-only (`executed-view` header says so).

How `gh pr merge` is detected and blocked:

- Claude: per segment, `segments_matching "gh +pr +merge"` (`:696-760`). The PR argument is resolved from the number, `#n`, a branch name or URL (`:716-722`). Base comes from `gh pr view <arg> --json baseRefName` (`:725-736`). If the lookup fails or returns empty, it blocks (fail-closed, `:738-743`). Base equal to the resolved default branch → blocked (`:746-749`). `--auto` with default-branch base → blocked (`:751-755`). `--admin` → blocked outright (`:705-707`). With no PR argument, the lookup falls back to the current branch's PR (`:727-736`).
- Kiro: no `gh pr view`. Blocks when `--base`/`-B` is `main` (`:161-163`), and blocks any `gh pr merge` with no explicit `--base` (`:164-169`). No `--admin` or `--auto` check. Default branch hard-coded `main` (`:145`, `:152`).

MCP tools (Claude only, rule 5):

- Dispatch on the structured `tool_name` (`:153`). `mcp__github__merge_pull_request` and `mcp__github__enable_pr_auto_merge` (`:154-187`): PR number from `tool_input.pullNumber` (fail-closed if missing), owner and repo from `tool_input`, base via `gh pr view`, blocked when base is the default branch.
- `push_files`, `create_or_update_file`, `delete_file` (`:188-205`): blocked when `tool_input.branch` is the default branch, or absent (absent is treated as default).
- `create_branch` (`:206-222`): blocked when the new branch name is the default branch.
- Needs `jq`; if absent, rule 5 fails open (`:155`, `:190`, `:206`), as documented in the header (`:86-92`).

Default-branch resolution (Claude): `resolve_default_branch()` at `:137-151`: `git symbolic-ref refs/remotes/origin/HEAD`, then `gh repo view --json defaultBranchRef`, then literal `main`. Cached per invocation. Kiro hard-codes `main`.

Allow-exception mechanisms: none found. Searches for environment overrides in the Claude hook found only internal variables (`_`, `__`). The Kiro hook has no allow path. Hook-level exemption exists only for heredoc/echo text that is never executed (executed-view, `:30-58`), not for merges.

Tests covering the hook (file paths; counts are `it(` occurrences, approximate):

- `test/unit/git-guard-merge.test.ts` (~41, Claude): default-branch push/merge, `gh pr merge` base logic.
- `test/unit/git-guard-mcp.test.ts` (~30, Claude): rule 5 payloads.
- `test/unit/git-guard-chained-commands.test.ts` (~12, both hooks).
- `test/unit/git-guard-executed-view.test.ts` (~9, Claude).
- `test/unit/git-guard-tags.test.ts` (~4), `test/unit/git-guard-messages.test.ts` (~4, includes block-message regex `only the user may`, `:72`).
- `test/unit/blocked-guard-is-terminal.test.ts` (~6, planner error-handling row for a blocked merge, `:54-74`).

### Question 3 — Where the no-merge rule is stated (S2, S6, S8)

Canonical statements:

- `CLAUDE.md:17` — "never self-merge into `main`. PRs targeting `main` require **user** approval and the **user** merges them. No agent may merge into `main`." `CLAUDE.md.template:17` is identical.
- `AGENTS.md:113` — "never self-merge into `main`; PRs targeting `main` require user approval". `AGENTS.md.template:113` is identical.
- `README.md`: no statement of the rule. Line 404 describes the git-guard hook only.

Agent and command definitions:

- `.claude/commands/planner.md:549, 597, 657, 658`.
- `.github/agents/planner.agent.md:540, 588, 647, 648`.
- `.kiro/agents/planner.md:577, 625, 684, 685`.
- `.claude/agents/github-ops.md:337, 338, 543, 546, 558` (plus `:282` for infra draft PRs).
- `.github/agents/github-ops.agent.md:279, 334, 335, 540, 543, 555`.
- `.kiro/agents/github-ops.md:293, 348, 349, 554, 557, 569`.

Hooks (messages and header):

- `.claude/hooks/git-guard.sh:6, 183, 185, 201, 661, 672, 707, 748, 754`.
- `.kiro/hooks/scripts/git-guard.sh:6, 146, 153, 162, 168`.

Docs:

- `docs/tech.md:351`; `docs/system-overview.md:81, 98`; `docs/product.md:137` (wording: "merges to the default branch"); `docs/workflow-chains.md:199`; `docs/requirements/prd-infra-engineer.md:120`; `docs/requirements/prd-kiro-dev-support.md:38`.

Parallel-lanes:

- `.claude/skills/parallel-lanes/SKILL.md:71` (owner decides "merge to `main`"); `references/lifecycle.md:52` ("Nobody else merges."); `references/worker.md:12` ("danny marks it ready, not you"; "After the owner merges").

Not matched by the pattern search: `.claude/skills/git-ops/`, `.claude/agents/developer.md`, `templates/` (no statement found there).

Parity tests that assert wording:

- `test/unit/conventions-followups-parity.test.ts:489` — github-ops chore merge rule contains "only the user may merge them" across copies.
- `test/unit/projects-tracking-wave-3-parity.test.ts:1233-1240` — "Only the user merges it." and absence of merge verbs in migration modes.
- `test/unit/projects-tracking-parity.test.ts:1919` — table row needs "never merges".
- `test/unit/graph-workflow-template.test.ts:246` — "never merges and never pushes to the default branch".
- `test/unit/git-guard-messages.test.ts:72` — block messages must contain "only the user may" or "human-only".
- `test/unit/parallel-lanes-field-lessons.test.ts:28-30` — `Nobody else merges.` and the SKILL row regex.
- `test/unit/planner-merge-gate-parity.test.ts` — planner step 13 (`gh pr view` `state`/`mergedAt`), not the approval sentence.
- No test found that asserts the `CLAUDE.md` or `AGENTS.md` sentence itself (searched `self-merge`, `may merge`, `No agent may` in `test/`: no hits).

### Question 4 — Configuration precedent (S5, S6)

- **`.claude/parallel-lanes.json`**: not shipped (not in `bundle-manifest.json`, not in `core/distribution/profiles.ts`); no code in `core/`, `bin/` or `test/` reads it. The skill tells the agent to read it: `SKILL.md:12` ("Any key it omits falls back to `config.defaults.json`"). Consumer-authored.
- **`config.defaults.json`**: at `.claude/skills/parallel-lanes/config.defaults.json`. It is inside `.claude/skills` (`bundle-manifest.json:55`, recursive; `profiles.ts:32`), so `install` copies it and `update` reconciles it by hash like any managed file. Only `owner_pronouns` is asserted by test (`test/unit/parallel-lanes-field-lessons.test.ts:57-58`).
- **Shipped consumer-owned files**: `bundle-manifest.json:145-160` `consumer_owned_paths`: `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `TESTING.md`, `.kiro/settings/mcp.json`, `.kiro/specs`, `infra/`, three deploy/rollback workflows under `.github/workflows/`, `docs/runbooks/`, `docs/domain/ubiquitous-language.md`.
- **Install-if-absent**: `core/distribution/profiles.ts:117-136` lists `.claude/settings.json`, `CLAUDE.md`, `AGENTS.md` (claude profile), `docs/runbooks/README.md`, `docs/runbooks/runbook-template.md`, `docs/domain/ubiquitous-language.md` (root). `core/distribution/install-if-absent.ts:45-75` writes only when the target is absent; never recorded in the manifest (`:1-22`); ADR-006 cited.
- **Decision rule**: `update.ts:208-230` skips any path that `isConsumerOwned` (prefix rule `:79-90`; a trailing `/` protects a directory) before hash reconciliation, even under `--force`. Everything else is reconciled by `origin_sha256` vs local `sha256` in `.dev-tasks/manifest.json` (`bundle-manifest.json:159` names `.dev-tasks-version`; backups in `.dev-tasks-backup`; agent notes in `.dev-tasks-agents-update.md`).
- **Other consumer-owned config under `.dev-tasks/`**: only `.dev-tasks/manifest.json` (managed state, not consumer config). No other `.dev-tasks/` config file was found in either repository.

### Question 5 — parallel-lanes (S2, S4, S7)

Where the statements are:

- Marking PR ready: `SKILL.md:65` (danny, "Only when mergeable and green"); `references/lifecycle.md:50` ("danny marks it ready, not the worker"); `references/worker.md:12` (worker stops at draft); `references/coordinator.md:149` (`gh pr ready --undo` for a red ready PR).
- Owner merging: `SKILL.md:71` (merge to `main` is owner); `SKILL.md:77` (owner "reviews and merges"); `references/lifecycle.md:52` ("Owner gate: review and merge to `main`. Nobody else merges.").
- "Waiting on you" list: `references/coordinator.md:51` (brief line shape), `:99-101` (kept in `registry.md` under **Waiting on the owner**, sent in the brief); `references/shared-state.md:30` (table layout).
- Watching `main` after a merge: `references/coordinator.md:133` ("You watch every run (lane branches, `main`, deploys)"); `:150` ("After every merge to `main`, watch the run and the deploy"); `references/lifecycle.md:81-83` (L6 HEADS-UP to lanes after merge); `SKILL.md:77` ("danny watches `main` and the deploy").

Tests asserting them: `test/unit/parallel-lanes-field-lessons.test.ts` asserts the L5 evidence line, "danny marks it ready, not the worker" (`:13`), "Nobody else merges." (`:29`), the SKILL merge-owner row (`:30`), the review loop (`:16-25`), and `gh pr ready --undo` (`:42`). `test/unit/parallel-lanes-memory.test.ts` covers memory commands only. No test found for "Waiting on the owner", the brief's "Waiting on you" shape, or the post-merge watch sentence.

### Question 6 — Runbooks (S4, S6)

- Format (`templates/runbooks/runbook-template.md`, and the checked runbooks): YAML-style frontmatter between `---` fences with keys `name`, `trigger`, `owner`, `last_verified` (`YYYY-MM-DD`), `related` (array of repo paths). Body sections: procedure, Preconditions, Steps, Verification, Rollback, Escalation (the template's headings).
- Check: `core/checks/docs-structure.ts` — `INDEXES` (`:59`: `docs/README.md`, `docs/runbooks/README.md`); filename regex `^runbook-[a-z0-9]+(-[a-z0-9]+)+\.md$` (`:61`); `REQUIRED_KEYS` (`:73`); staleness at 90 days (`:77`, advisory only, per the header `:1-8`); `related` paths must resolve and link back (`:~265-285`, rule `runbook-related`). Failures: `runbook-filename`, `runbook-frontmatter`, `runbook-related`; advisory: `runbook-stale`.
- The scaffold is skipped by name (`TEMPLATE_FILENAME`, `:71`; the header `:64-70`).
- Runs under `lint` (`package.json:49` → `tsx core/checks/run.ts`); `core/checks/run.ts:22-26` calls `checkDocsStructure`.
- Tests: `test/unit/checks-docs-structure.test.ts`, `test/unit/runbook-set.test.ts` (a named workflow or script must be named by some runbook's `related`), `test/unit/runbook-coverage-parity.test.ts` (runbook-coverage finding; index links, `:204`), `test/unit/graph-runbook.test.ts`.
- `templates/runbooks/` relation: `README.md` and `runbook-template.md` are delivered install-if-absent into `docs/runbooks/` (`profiles.ts:121-130`).

### Question 7 — Fleet `/review` path (S2, S6, S7)

Repository: `/home/user/dev-tasks-agent-fleet`.

- **Routing.** No GitHub Actions workflow handles `/review` (`.github/workflows/` has `ci.yml` and `deploy-panel.yml` only). The path is GitHub → panel webhook endpoint → rule → AgentCore runtime. `panel/app/api/webhooks/[token]/route.ts:120` is the POST handler. Signature is HMAC-SHA256 over the raw body, `sha256=<hex>` (`panel/lib/auth/webhook-signature.ts:4-5, 35`). Bot-authored deliveries are skipped (`panel/lib/webhooks/dispatch.ts:66-68`). Dispatch and fire: `panel/lib/webhooks/fire.ts:31` (`fireResolvedRoute`).
- **Write-access check.** Not in code. It is a rule condition the operator sets: `docs/runbooks/code-review-deployment.md:260` — `comment.author_association in OWNER, MEMBER, COLLABORATOR` ("cost and abuse guard"). Also `:243-258` (rule fields) and `:324` (delivery `no_match`).
- **Identity that comments.** GitHub App installation token. `agents/code-review/app/codeReview/credentials.py:3` (installation-token minting), `:121` (`_get_installation`: row from Supabase `github_installations` with `app_id`, `installation_id`, `private_key_secret_arn`), `:194` (`mint_installation_token`). The App private key secret is `agent-fleet/prod/GITHUB_APP_PRIVATE_KEY` (runbook `:35, :384-389`). The comment POST is the only write in the allow-list: `agents/code-review/app/codeReview/github_client.py:157` (`POST /repos/{o}/{r}/issues/{n}/comments`). The fleet does not use `GITHUB_TOKEN` or a PAT for this path (none found).
- **Verdict comment format.** Constants: `validate.py:190-191` (`blocking`, `clear`). Header: `render.py:876` → `## Code review: **<verdict>** · \`<short sha 7>\``. Marker: `render.py:215` (`MARKER_PREFIX = "<!-- code-review-agent:v1 "`), `:447-452` → `<!-- code-review-agent:v1 run=<uuid lowercase> sha=<40 or 64 hex> -->`. The marker is the only `<!--` in the body (`render.py:60-62`). Outcome mapping: `pipeline.py:259-265`. The audit artifact title (not the comment) is `Code review #<n> @ <sha7>: <verdict>` (`pipeline.py:1441`).
- **Enabling an agent in a consumer repository.** Runbook `code-review-deployment.md` sections 1-4: deploy the AgentCore runtime; an `agents` row (`slug`, `enabled`, `runtime_arn`); a panel IAM permission to invoke the runtime; a webhook endpoint and a `/review` rule; the GitHub App installed on the repository. Runbook `:25-47` lists these items.
- **Shared code.** None from `llipe/dev-tasks`: no `package.json` dependency and no copied source in `panel/` or `agents/`. The only trace is `.dev-tasks/manifest.json` (installed package 0.16.4) and the copied hooks. Dev-tasks name appears only in comments and fixture text.

### Question 8 — Shared-logic facts (S2, S6)

- `/home/user/dev-tasks/package.json`: `name` (line 2) `@llipe.com/dev-tasks`; `version` 0.18.0 (line 3); `"type": "module"` (line 5); `imports` `"#core/*": "./dist/core/*"` (lines 6-8); `bin` `dev-tasks` → `dist/bin/dev-tasks.js` (lines 9-11); `files` (lines 12-37) includes `dist/bin/`, `dist/core/`, skill and agent trees, templates, root contract docs. `publishConfig` `access: public` and npm registry (lines ~38-41). `engines.node` `>=24` (lines 42-44). No `exports` and no `main` field.
- Consequence: another repository can run the `bin` and can deep-import `dist/core/...` by path, since there is no `exports` map to restrict it. `#core/*` resolves only inside the package. Whether the package is currently published was not checked.
- Fleet runtime: Python for `agents/*/app` (AgentCore Container; `pyproject.toml` under `agents/code-review/app/codeReview/`), TypeScript/Next.js for `panel/` (`panel/package.json` name `panel`), pnpm workspace at root (`pnpm-workspace.yaml`). Root `package.json` name `dev-tasks-agent-fleet`, private.

## Relationships

- `bin/dev-tasks.ts` → `core/distribution/*` (install, update, status, doctor, migrate), `core/migrate-projects/*` (gh-backed), `core/checks/*` (through `core/checks/run.ts`, called by `lint`).
- `core/migrate-projects/*` → `core/migrate-projects/gh.ts` (only GitHub door) → `gh` binary on `PATH`.
- `update.ts` ← `bundle-manifest.json` (`consumer_owned_paths`, `managed_paths`) and `.dev-tasks/manifest.json` (hashes).
- `profiles.ts` `INSTALL_IF_ABSENT_FILES` → `install-if-absent.ts`.
- Hook wiring: `.claude/settings.json` → `.claude/hooks/git-guard.sh` and `branch-guard.sh`; `templates/claude/settings.json` is the install-if-absent copy of the same matchers. Kiro: `.kiro/hooks/git-guard.json` → `.kiro/hooks/scripts/git-guard.sh`.
- Rule text in `CLAUDE.md`/`AGENTS.md` is mirrored by `*.template` files and by the per-platform agent files; tests check fragments only.
- Parallel-lanes skill: `SKILL.md` → `references/*.md` → `config.defaults.json` and (consumer) `.claude/parallel-lanes.json`.
- Fleet: GitHub webhook → `panel` route → `panel/lib/webhooks/*` → AgentCore runtime (`agents/code-review`) → GitHub App comment.
- Blast radius of changing the merge rule or hook: the three hook copies, `CLAUDE.md`/`AGENTS.md` and their templates, the planner/github-ops copies on three platforms, docs, and at least seven test files in section 3.

## Risks and gotchas

- **Fail-closed vs fail-open.** Claude `gh pr merge` fails closed if `gh pr view` fails (`git-guard.sh:738-743`); MCP rule 5 fails open if `jq` is missing (`:155`, `:190`, `:206`). A merge-gate change that moves base resolution would change this.
- **Kiro is weaker.** Kiro blocks by text (`--base main`), hard-codes `main`, has no `--admin`/`--auto` or MCP rule. A gate that relies on the Kiro hook would inherit these gaps.
- **Hook copies drift.** The fleet's copy (644 lines) and the dev-tasks copy (817 lines) already differ. No generator; parity is tests plus manual edits.
- **No exception channel.** Nothing in the hook reads an override, so any allow path for a gate would be a new code path in a hook that must stay fail-closed for `gh pr merge`.
- **Current-branch fallback.** `gh pr merge` with no PR argument resolves the current branch's PR (`git-guard.sh:727-736`); a gate must not depend on that.
- **Config is not validated in code.** `.claude/parallel-lanes.json` has no schema or loader in `core/`. Any gate config placed there would be read only by agents.
- **Overwrite rule.** Anything not in `consumer_owned_paths` is reconciled on `update`. A file placed under `.claude/skills/` (managed, recursive) is overwritten; one placed in `.claude/` outside managed paths is not.
- **Verdict is text.** The reviewer verdict lives in comment text (`## Code review: **clear|blocking**`) and a marker; no structured API field. Parsing it means matching a markdown header and an HTML comment.
- **Author check is operator config.** The write-access rule is a panel rule condition, not code in the repository; it is not in any file a test can see in dev-tasks.
- **Runbook staleness is advisory** (90 days): a runbook can be wrong and still pass `lint`.
- **Index drift.** Runbooks must be linked from `docs/runbooks/README.md` (`runbook-coverage-parity.test.ts:204`); a new runbook fails a test if unlinked.
- **Platform copies are required.** `AGENTS.md`/`CLAUDE.md` must match their `.template` twins by hand; no test asserts the sentence.

## External sources

None. This research did not use web sources.

## Not investigated

- The `runbook-troubleshoot-hooks`, `runbook-configure-branch-protection` bodies beyond their frontmatter (only referenced).
- `.claude/skills/git-ops/`, `.claude/agents/developer.md` for merge rules (pattern search found none; not read line by line).
- Full bodies of `parallel-lanes/references/lifecycle.md` § Deviations, `shared-state.md`, `prep.md`, `templates/*`.
- `core/distribution/update.ts` `--force` branch and `doctor.ts` wiring checks, beyond the consumer-owned skip.
- Fleet: `panel/lib/webhooks/receive.ts` and `fire.ts` internals, `panel` rule-matching code, `agents/code-review` pipeline beyond the verdict path, Supabase schema (`webhook_rules`, `agents`, `github_installations`) and migrations.
- Citation cap: the map holds 30 files, but slice findings also cite further files (`credentials.py`, `github_client.py`, `code-review-deployment.md`, `webhook-rules.md`, `git-guard-executed-view.test.ts`, `claude-hooks-wiring.test.ts`, `install-parity.test.ts`, `runbook-set.test.ts`, `.kiro/hooks/git-guard.json`). These are supporting references beyond the cap, not findings omitted.
- Whether `@llipe.com/dev-tasks` is currently published to npm (no registry query made).
- Line-level review of the 817-line hook's executed-view code (`:30-58`, `:380-420`) beyond the header.

## Confidence

**Medium-High** for the CLI, hook structure, rule-wording inventory, and config precedent: each claim cites a read line. **Medium** for test counts (approximate `it(` grep) and for the parity-test coverage list, which was checked by search, not by running the tests. **Medium** for fleet routing: webhook code and the runbook agree, but the rule-matching code was not read. **Low** for whether `@llipe.com/dev-tasks` is published (not checked). Nothing here is a verdict on the design.
