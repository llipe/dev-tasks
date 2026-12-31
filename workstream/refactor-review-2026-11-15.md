# Refactoring Review — 2026-11-15

## Changelog

| Version | Date       | Summary                                               | Author                 |
| ------- | ---------- | ----------------------------------------------------- | ---------------------- |
| 1.0     | 2026-11-15 | First run: baseline, discovery, assessment, ranking   | refactor-review (Claude) |
| 1.1     | 2026-11-15 | Step 4 decisions recorded                             | refactor-review (Claude) |

## Baseline

| Item               | Value                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------- |
| Repository         | `dev-tasks`                                                                                   |
| Branch             | `issue/347-refactor-review-skill`                                                             |
| Commit SHA         | `b4f23b9311d9cd78ff10aa390f5b680d7df0bed8`                                                    |
| Mode / scope       | `full`, whole repository, dimensions R1 to R8                                                 |
| Session model      | Claude Fable 5 (above the suggested Reasoning tier)                                           |
| Delegated tiers    | Small (Haiku): R1, R4, R5 discovery. Standard (Sonnet): R2, R3, R6, R7, R8 discovery          |
| `typecheck`        | Pass                                                                                          |
| `lint`             | Pass                                                                                          |
| `test`             | **Fail (exit 1)**: 3,361 of 3,361 tests pass in 94 files; one unhandled error ends the run    |
| Previous run       | None. First run; `docs/refactoring-register.md` did not exist                                 |
| Upcoming change    | `docs/roadmap.md`: shared-understanding Phases 4 to 6, evidence-driven loop; issues #340, #347 |

The unhandled error is `[vitest-worker]: Timeout calling "onTaskUpdate"`. It appeared in both full runs made today. The suite ran for 529.55 s.

**Decision on the red gate:** the user explicitly asked to continue with analysis only. Step 5 (Convert) is blocked until `test` exits green.

## Summary

Nine items are open and ranked; four more are deferred by rule (Friction 1). There is no previous run, so every item is `New`.

| Rank | ID     | Dim | Title                                                    | Score |
| ---- | ------ | --- | -------------------------------------------------------- | ----- |
| 1    | RF-001 | R8  | Test suite exits red and runs serially for nine minutes  | 3.0   |
| 2    | RF-002 | R1  | Root registry documents and their template twins         | 2.0   |
| 3    | RF-003 | R1  | Platform skill copies maintained by hand                 | 1.8   |
| 4    | RF-004 | R3  | Managed-path list written in three places                | 1.5   |
| 5    | RF-005 | R2  | Test helpers redefined in each test file                 | 1.3   |
| 6    | RF-006 | R8  | Deploy ref-rule test depends on the checkout's HEAD      | 1.0   |
| 7    | RF-007 | R2  | `git-guard` logic repeated across Claude and Kiro hooks  | 0.8   |
| 8    | RF-008 | R8  | Parity tests pin whole sentences of prompt prose         | 0.8   |
| 9    | RF-009 | R4  | `main` in `bin/dev-tasks.ts` holds every command inline  | 0.5   |

Trend: 13 `New`, 0 `Persisting`, 0 `Changed`, 0 `Resolved`.

## Findings by dimension

Each dimension lists what its sweep observed. Items assessed further carry an `RF` ID; the rest are in Dropped candidates.

### R1 Change friction

Window: six months, 510 non-merge commits, 82 of them mechanical (release, format).

- `planner` copies: 40 commits touched a copy; 25 touched all three, 15 only some. `github-ops`: 33, 24, 9. `developer`: 34, 19, 15. (RF-003)
- Adding the `researcher` agent (`e72be6e`) touched 30 files; retiring `black-box-tester` (`2a3c19f`) touched 29. (RF-003)
- `AGENTS.md`, `AGENTS.md.template`, `CLAUDE.md`, `CLAUDE.md.template`, `README.md`: 66 commits touched the family; `AGENTS.md` with its template in 19. (RF-002)
- `implement` skill, instruction, and steering copies: 16 touches each, 11 to 13 shared commits. (RF-003)
- 35 of 132 prompt-touching commits also touched a `*parity*.test.ts` file. (RF-008)
- Phase commits `a9f7eef` (267 files) and `03b9078` (107 files), and release/format co-change: dropped.

### R2 Duplication and abstraction

- `function read(relPath)` defined in 20 test files; `ROOT`/`REPO_ROOT` assigned in 55 places; `stripFrontmatter` in 8 files; a four-function section-helper set in 3 files; `walk` in 5. `test/` has no shared helper module. (RF-005)
- Of 25 skills present in all three trees, 9 are byte-identical and 16 differ. Verified on `activity-grill`: the `.github` copy is the `.claude` copy without its 5-line frontmatter. (RF-003)
- `.claude/hooks/git-guard.sh` (817 lines) and `.kiro/hooks/scripts/git-guard.sh` (202 lines) share `push_tokens` and `push_targets_ref` byte for byte and `segments_matching` but for one line; neither sources a shared file. (RF-007)
- `core/distribution` has three recursive file collectors with the same signature (`install.ts:44`, `update.ts:438`, `migrate.ts:130`): dropped.

### R3 Boundaries and coupling

- The managed-path list is written in `core/distribution/profiles.ts:23-55`, `scripts/build-bundle.sh:15-45`, and `bundle-manifest.json:10-138`. `docs/system-overview.md:103` states that no check compares them and that the manifest lists two paths that do not exist. (RF-004)
- `test/unit/dependency-direction.test.ts:28-48` only forbids `core/` importing `adapters/`, a directory that no longer exists. The real cross-area edges (`checks` to `distribution`, `migrate-projects` to `checks`) are unchecked. (RF-012)
- No import cycles; no import from `core/` to `bin/`.
- Barrels (`core/distribution/index.ts`, `core/migrate-projects/index.ts`) and `core/checks/run.ts` as its own entry point: dropped.

### R4 Complexity hotspots

`eslint.config.js` configures no complexity, length, nesting, or parameter rule.

- `bin/dev-tasks.ts` `main` (130-467): 338 lines, nesting 5, 55 branch points; 17 commits, the highest churn in `core/` and `bin/`. (RF-009)
- `core/migrate-projects/plan.ts` `planMigration` (207-789): 583 lines, 153 branch points; 3 commits. `apply.ts` `runRow`: 222 lines; `planfile.ts` `parseMigrationPlan`: 173 lines. (RF-010)
- `core/distribution/update.ts` `runReconciliation` (190-433): 244 lines; 8 commits: dropped.
- `bin/parse-args.ts` `parseArgs`: 84 lines, nesting 10: dropped.

### R5 Speculative and dead code

- `installSkills` (`core/distribution/install.ts:201`) is `@deprecated` and has no caller. Eight further value exports in `core/` have no reference outside their own file. Four bundle tarballs are tracked under `dist/` although `.gitignore` ignores it. (RF-011)
- `--verbose` is parsed (`bin/parse-args.ts:98-100`) and advertised (`bin/dev-tasks.ts:124`) but its value is never read: dropped as a behavior matter.
- Legacy manifest `skills` field and the bare `migrate` path are kept for old installs on purpose: dropped.

### R6 Consistency

- Three check modules declare the same finding shape separately, with the path field named `path` in two and `file` in one (`docs-structure.ts:36`, `decision-log-format.ts:40`, `glossary.ts:69`). (RF-013)
- Tests name the Copilot tree `COPILOT_*` in some files and `GITHUB_*` in others, and derive the repository root in four ways. (Evidence for RF-005)
- Exit status from constants, a literal `1`, and a returned field; five failure-reporting shapes; `gh` behind a runner but `git` through `execSync`: dropped.

### R7 Data and state

Candidates were found, and none was assessed: no change could be named that any of them makes harder. All are in Dropped candidates.

### R8 Safety net

- Full suite: 529.55 s with `fileParallelism: false`. `vitest.config.ts:14-17` justifies that with tests that write `skills/` in the repository root and a suite of about 8 s. The sweep found no test writing to the root. (RF-001)
- `test/unit/migrate-projects/cli.test.ts` takes 72.6 s alone. Its comments (126-128) describe an earlier fix for the same `onTaskUpdate` starvation in that file; synchronous spawns remain at lines 450 and 472 and in eleven other test files. The cause of today's error is not confirmed. (RF-001)
- `test/integration/install-parity.test.ts` failed 1 of 33 when run alone (5 s test timeout under a 10 s child timeout). (Evidence for RF-001)
- `test/unit/infra-script-contract.test.ts:213-218` runs `deploy.sh` against the real checkout and fails when HEAD is an annotated release tag. (RF-006)
- `projects-tracking-parity.test.ts` holds 381 text assertions in 2,551 lines, some comparing whole sentences. (RF-008)
- The Kiro `git-guard` hook is exercised by one test file; the Claude hook by about six. (Evidence for RF-007)
- Coverage is not gated; `bin/**` reads 0% because tests spawn the CLI; `fetch-package.ts` and `branch-guard.sh` have no test: dropped.

## Assessments

Score = (Friction × Reach) / (Effort + Risk).

### RF-001 — Test suite exits red and runs serially for nine minutes (R8)

- **Reasoning:** The `test` gate cannot report success: every full run ends in an unhandled worker error, and Vitest itself warns that such an error can hide failures. The suite is forced serial for a reason the code no longer shows, and it takes about 65 times the duration its own config comment claims.
- **Friction:** Blocks Step 5 of this review. Every pull request runs `validate`, so every change waits about nine minutes and gets a red exit code locally.
- **Proposal:** Find which file's synchronous child processes starve the worker, give those tests the non-blocking runner `cli.test.ts` already has, then re-test `fileParallelism` and delete the stale comment. Reduces: unhandled errors (1 to 0) and wall-clock seconds.
- **Do nothing:** The gate stays red, and a real failure can pass unnoticed behind the known error.
- **Invariants:** The same 3,361 tests run and assert the same things; no product code changes.
- **Safety net:** The suite itself; compare test counts before and after.
- **Dependencies:** None. Everything else is safer after it.
- **Scores:** Friction 3 (blocks Convert; red on both runs today). Reach 3 (every change). Effort 2 (cause unconfirmed, diagnosis first). Risk 1 (tests only). **Score 3.0.**

### RF-002 — Root registry documents and their template twins (R1)

- **Reasoning:** `AGENTS.md` and `CLAUDE.md` each have a `.template` twin kept in step by hand. They have already drifted: `CLAUDE.md.template:82` lists `activity-contract-validation`, a skill that exists in no tree. `CLAUDE.md` differs from its template by only two lines, one of which is that drift.
- **Friction:** 66 commits touched this family in six months. #347 must register its skill in all four files, and so must each new skill in Phases 4 and 6.
- **Proposal:** Ship `CLAUDE.md` itself as the template and delete `CLAUDE.md.template`, once the install path is confirmed to allow it. `AGENTS.md` and its template differ by 54 lines for real reasons and stay separate. Reduces: hand-synced files (4 to 3).
- **Do nothing:** Each registry change is made four times, and consumers keep receiving a template that names a skill they do not get.
- **Invariants:** A fresh install writes a `CLAUDE.md` with the same content as today's template, minus the drift.
- **Safety net:** `test/integration/install-parity.test.ts`, `test/unit/distribution-install.test.ts`.
- **Dependencies:** None.
- **Scores:** Friction 3 (66 commits; verified drift). Reach 2. Effort 2 (install path must be read first). Risk 1 (covered by install tests). **Score 2.0.**

### RF-003 — Platform skill copies maintained by hand (R1)

- **Reasoning:** Each skill is three files edited by hand, although the copies are mechanically related: the Kiro copy equals the Claude copy in all but one skill, and the Copilot copy is the Claude copy without frontmatter. History shows the hand-sync fails: 15 of 40 `planner` commits updated only some copies.
- **Friction:** Phase 4 (`activity-simplicity-tooling`), Phase 6 (`activity-explain-change`), and #347 each add a skill to three trees (`prd-shared-understanding-refinement.md:107`). Adding one agent took 30 files.
- **Proposal:** For skills only, make `.claude/skills/` the source and derive the `.github` and `.kiro` copies with a small sync script. The copies stay committed, so distribution does not change; one test asserts they are current. Reduces: hand-edited skill files (75 to about 25).
- **Do nothing:** Every skill change is made three times and partial updates continue.
- **Invariants:** The committed content of every `.github` and `.kiro` skill file is byte-identical before and after the first sync.
- **Safety net:** Existing parity tests; a byte comparison in the first step.
- **Dependencies:** RF-001.
- **Scores:** Friction 3 (three named roadmap items). Reach 3. Effort 3 (several PRs; the one divergent skill needs a decision). Risk 2 (many files; covered by parity tests). **Score 1.8.**

### RF-004 — Managed-path list written in three places (R3)

- **Reasoning:** The set of directories the toolkit installs is declared in TypeScript, in a shell script, and in JSON, and each must be edited for any change. The project's own documentation records that nothing compares them and that the manifest already lists paths that do not exist.
- **Friction:** Phase 4 requires "`core/distribution` registry and `bundle-manifest.json` changes for two new consumer-owned files" (`prd-shared-understanding-refinement.md:107`). Four commits in the window changed these lists.
- **Proposal:** Make one of the three the source and have the other two read it, starting with `build-bundle.sh` reading `bundle-manifest.json`; remove the two stale entries. Reduces: places to edit (3 to 1).
- **Do nothing:** Phase 4 edits three lists by hand, and the npm and tarball installs can ship different file sets without any test failing.
- **Invariants:** The npm install and the tarball bundle contain the same files as today, minus the two paths that do not exist.
- **Safety net:** `test/unit/distribution-manifest.test.ts`, `test/integration/install-parity.test.ts`; none compares the tarball contents, so that comparison is the first step.
- **Dependencies:** None.
- **Scores:** Friction 3 (named roadmap requirement; recorded drift). Reach 2. Effort 2. Risk 2 (install path; partly covered). **Score 1.5.**

### RF-005 — Test helpers redefined in each test file (R2)

- **Reasoning:** Reading a repository file, finding the root, and stripping frontmatter are each re-declared per test file, far past the third use. The copies have already diverged in naming.
- **Friction:** Each new parity test in the window copied the helpers again (for example `skill-parity-grilling.test.ts`, #228); #347's parity test will too.
- **Proposal:** One `test/helpers` module with `ROOT`, `read`, `exists`, `stripFrontmatter`, and the section helpers; migrate files to it. Reduces: about 20 `read` definitions to 1, 8 `stripFrontmatter` to 1.
- **Do nothing:** Tests keep working; every new test file starts with 20 to 40 copied lines.
- **Invariants:** Same tests, same assertions, same results.
- **Safety net:** The tests themselves.
- **Dependencies:** RF-001.
- **Scores:** Friction 2 (slowed new parity tests in the window). Reach 2. Effort 2 (about 22 files). Risk 1. **Score 1.3.**

### RF-006 — Deploy ref-rule test depends on the checkout's HEAD (R8)

- **Reasoning:** One test passes or fails according to whether the developer's HEAD is a release tag, which has nothing to do with the code under test. The same file already builds disposable repositories for its other ref-rule cases.
- **Friction:** It produced a red run today at `v0.17.2`, and will on any checkout of a release commit.
- **Proposal:** Move the case into the disposable-repository block at line 418. Reduces: tests that depend on the environment (1 to 0).
- **Do nothing:** A false failure after each release; easy to mistake for a regression.
- **Invariants:** The rule under test is unchanged: `deploy.sh prod` refuses a ref that is not an annotated tag on `main`.
- **Safety net:** The test itself.
- **Dependencies:** None.
- **Scores:** Friction 2 (one red run in the window). Reach 1. Effort 1. Risk 1. **Score 1.0.**

### RF-007 — `git-guard` logic repeated across Claude and Kiro hooks (R2)

- **Reasoning:** Two shell hooks enforce the same rules with partly identical functions and no shared file, so a fix to one must be ported by hand to the other.
- **Friction:** #340 exists because the fix in #339 was not carried to the Kiro hook, which still blocks commands the Claude hook allows.
- **Proposal:** Move the rule functions into one sourced file used by both hooks, each keeping only its own input handling. Reduces: copies of each rule (2 to 1).
- **Do nothing:** Each guard fix needs a follow-up issue for the other platform, and the two hooks keep behaving differently.
- **Invariants:** Every command each hook blocks or allows today is still blocked or allowed.
- **Safety net:** About six test files for the Claude hook; one for the Kiro hook. Running the existing cases against both hooks is the first step, as #340 already asks.
- **Dependencies:** RF-001; Kiro hook tests.
- **Scores:** Friction 2 (#340). Reach 2. Effort 2. Risk 3 (a security guard; Kiro side thinly tested). **Score 0.8.**

### RF-008 — Parity tests pin whole sentences of prompt prose (R8)

- **Reasoning:** Many assertions compare full sentences across three platform files, so a rewording that keeps the meaning fails tests in several places. Most of that checking exists only because the three copies are separate.
- **Friction:** 35 of 132 prompt-touching commits also had to edit a parity test.
- **Proposal:** After RF-003, replace three-way text comparisons for skills with the single "copies are current" check. Reduces: text assertions on skill files.
- **Do nothing:** Prompt edits keep requiring matching test edits; the largest test file keeps growing past 2,500 lines.
- **Invariants:** Every requirement a parity test protects today is still protected by some test.
- **Safety net:** None beyond the tests being changed; each removal must name the check that replaces it.
- **Dependencies:** RF-003.
- **Scores:** Friction 2. Reach 2. Effort 3. Risk 2. **Score 0.8.**

### RF-009 — `main` in `bin/dev-tasks.ts` holds every command inline (R4)

- **Reasoning:** One 338-line function parses, validates, runs, formats, and exits for every command, in the file that changes most often.
- **Friction:** 17 commits in six months; Phase 6 adds a `dev-tasks trace render` command to it.
- **Proposal:** One handler function per command and a dispatch in `main`, with no new abstraction beyond functions. Reduces: branch points in `main` (55) and its nesting (5).
- **Do nothing:** Each new command adds another inline case; the function grows.
- **Invariants:** Identical output, exit codes, and flags for every command.
- **Safety net:** Integration tests that spawn the CLI (`test/integration/*`); no in-process test of `main`.
- **Dependencies:** RF-001.
- **Scores:** Friction 2. Reach 1. Effort 2. Risk 2. **Score 0.5.**

### Deferred by rule (Friction 1)

| ID     | Dim | Title                                                        | Why friction is 1                                                             | Factors (F, R, E, K) | Score |
| ------ | --- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------- | ----- |
| RF-010 | R4  | Very long functions in `core/migrate-projects`               | Migration is delivered; 3 commits in the window; #333 not yet shown to be slowed | 1, 1, 3, 2           | 0.2   |
| RF-011 | R5  | Dead exports, deprecated `installSkills`, tracked `dist/` tarballs | No change is made harder; removal is tidy-up                              | 1, 2, 1, 1           | 1.0   |
| RF-012 | R3  | Dependency-direction test guards a directory that is gone    | No change named; Phase 4 tooling may replace the test                         | 1, 2, 1, 1           | 1.0   |
| RF-013 | R6  | Check finding type declared three times                      | No change named yet; re-check when Phase 4 or 5 specifies new checks          | 1, 1, 1, 1           | 0.5   |

## Dropped candidates

| Candidate                                                              | Reason                                                                                   |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `--verbose` parsed but never read                                      | Changing a public flag is behavior, not refactoring; belongs in a bug issue              |
| No complexity rules in `eslint.config.js`                              | Already roadmap Phase 4 (`activity-simplicity-tooling`); a feature                       |
| Coverage not gated; untested `fetch-package.ts`, `branch-guard.sh`     | Test gaps belong to `qa-engineer` coverage analysis                                      |
| R7: scattered `JSON.parse` sites, loose manifest typing, `gh` JSON parsing, plan re-parse, two module-scope state holders | No change could be named that they make harder |
| R6: exit-status styles, failure-reporting shapes, `gh` versus `git` invocation, parity test file naming | No named friction                                           |
| R3: barrels, `core/checks/run.ts` as an entry point                    | No named friction                                                                        |
| R2: three file collectors in `core/distribution`                       | Exactly three copies and no change named that touches them                               |
| R4: `runReconciliation`, `parseArgs`                                   | No named friction beyond length                                                          |
| R5: legacy manifest field, bare `migrate` path                         | Kept on purpose for old installs                                                         |
| R1: phase mega-commits, release and format co-change                   | One-off or mechanical                                                                    |

## Decisions

Decided by the user on 2026-11-15.

| ID               | Decision | Reason                                                   |
| ---------------- | -------- | -------------------------------------------------------- |
| RF-001           | Selected | —                                                        |
| RF-002           | Selected | —                                                        |
| RF-003 to RF-009 | Deferred | "Defer the rest"; no further reason given by the user    |

Deferred items are re-checked on the next `full` run.

## Refactoring briefs

None yet for RF-001 and RF-002. Step 5 is blocked by the red `test` gate; the user has not lifted the block. Both items are Effort 2, so both route to `/product-engineer` Feature Mode once converted.

## Not investigated

- The cause of the `onTaskUpdate` error. It is not confirmed; the sweep's attribution to `cli.test.ts` rests on comments that describe an earlier fix.
- Per-file test timings beyond three files.
- Agents, commands, prompts, and steering files across platforms: only skills were compared byte for byte.
- The one skill whose Kiro copy differs (`activity-contract-test-design`).
- What `dev-tasks install` does with `CLAUDE.md.template`; RF-002's proposal depends on it.
- Shell complexity in the hooks and `templates/scripts/`.
- `templates/`, `scripts/`, and `dev-tasks.sh` contents.
- Sweep findings were spot-checked, not all re-verified. Verified: skill divergence, template drift, the three path lists, `--verbose`, `installSkills`, the dependency test, lint config, the HEAD-dependent test, #340.
