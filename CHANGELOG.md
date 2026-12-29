# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.19.0] - 2026-12-27

### Upgrading

- Run `dev-tasks update` on a clean working tree and read its report; [`runbook-update-dev-tasks.md`](https://github.com/llipe/dev-tasks/blob/main/docs/runbooks/runbook-update-dev-tasks.md) explains every line. From this release, `update` no longer overwrites a file you already have at a path the package ships for the first time (#361). Releases up to 0.18.0 did, so if you are still on one, use the 0.19.0 CLI for this update.
- A conflict on `.claude/hooks/git-guard.sh` or on a `parallel-lanes` file that says "Upstream changed this file" means your copy lacks this release's raw API merge block or merge-gate rules. Resolve it before you set any merge-gate door to `shadow` or `on`.
- The merge gate is off by default: no rules file means no gate, and `dev-tasks merge-gate init` writes every door `off`. The first-consumer checks in `docs/runbooks/runbook-operate-merge-gate.md` must pass before any door is set to `on`.

### Added

- feat(skills): add the `repo-knowledge` skill on all three platforms, owned by `technical-writer`: the field-guide contract for `docs/field-guide/` (required `index.html`, self-contained pages, no `fetch`/XHR, no reference outside the folder), procedures to create and refresh a field guide (full or targeted) with mandatory pre-PR verification, and a procedure to install the dependency-graph workflow, each ending in a draft PR (#364, #365)
- feat(templates): ship the field-guide starter kit in `templates/repo-knowledge/` (`field-guide-README.md` with the section-to-source map and stamp, `field-guide-update-prompt.md` with the 12-section default) (#364)
- feat(graph): add `templates/workflows/graph.yml`, which refreshes `docs/graph/` with graphify `0.9.120` in code-only mode and proposes every change as a pull request, plus the default `templates/repo-knowledge/graphifyignore` that excludes tests and fixtures (#365)
- docs(runbooks): add `runbook-refresh-dependency-graph.md`, with a consumer copy in `templates/repo-knowledge/` installed by the skill (#365)
- feat(merge-gate): merge gate release 1. The merge gate may merge a pull request into the default branch through a door the owner has set to `on`, when that pull request meets every condition of that door; every door ships `off`, and a door in `shadow` gives verdicts with a score and merges nothing. The release is the `merge-gate` command (`init`, `evaluate`, `after-run`), the reworded merge rule, the `git-guard` raw API merge block, the `parallel-lanes` changes, and the runbook `docs/runbooks/runbook-operate-merge-gate.md`, which takes a repository from no gate to a door in `shadow`, from `shadow` to `on` and back, clears a merge hold, runs the local fallback, states the limits, and records the checks to run on the first consumer before any door is `on`: path detection, an App-token merge starts workflows, and a red run after a gate merge sets the hold. The runbook has the owner receive `workflow_run` on a fleet endpoint of its own, with only that event allowed and the fleet's bot guard off, because a run started by a gate merge is sent as the fleet's bot and the default guard would drop it (D-92, llipe/dev-tasks-agent-fleet#578). It states that the gate does not read lanes locks: a `/merge` posted before the `production-infra` lock can still merge during it, so for a production window the owner sets the merge hold, and danny reports a red `main` after a gate merge with no hold to the owner and does not set the hold (D-93). The `merge-gate` and `parallel-lanes` entries below (#372 to #379) and the merge-gate rows under Fixed and Changed detail each part (#380)
- feat(merge-gate): add `dev-tasks merge-gate init`, which writes the merge gate's rules file `.dev-tasks/merge-gate.json` with every door `off` and prints the remaining setup steps, never overwriting an existing file; the rules parser names the first error in key order and never falls back to defaults, the pattern matcher reads `*` as one segment and `**` as zero or more segments, and a built-in floor keeps `CLAUDE.md`, `AGENTS.md`, `.claude`, `.github`, `.kiro` and `.dev-tasks` outside every door at any depth and in any case. The file is consumer-owned, so `dev-tasks update` never changes it (#372)
- feat(merge-gate): add the merge gate's decision layer, pure functions over a pull-request snapshot that read no clock and make no call: door selection (no door for zero changed files, 3,000 or more, a file list that does not match `changed_files`, or any file the floor or `always_outside` keeps out, naming the first; a rename's both paths checked), the six conditions `files`, `state`, `checks` (every page of check runs and statuses), `review` (the newest trusted reviewer verdict at the head commit; the standard door needs `clear`), `hold` and `request`, and `decide`, which keeps a door set to `off` silent, evaluates a standard door set to `on` as `shadow`, lists every condition's result and names the first failure. A table-driven fixture set under `test/fixtures/merge-gate/cases/` pins the decisions (#373)
- feat(merge-gate): add the steps before the door and the gate comment, still pure and with no GitHub call: the request is the newest comment whose first line starts with `/merge` from an account with write permission (an App account never counts), a well-formed request is `/merge <7 to 64 hex>` and nothing else, and `/merge miss <reason>` and `/merge unrelated <reason>` are owner notes; the gate comment carries a hidden `<!-- merge-gate:v1 request=… door=… sha=… outcome=… path=… -->` marker on its first line and escapes every detail onto one line, a `path=fleet` answer is trusted only from the named fleet App and a `path=fallback` answer only from a writer, and any marker version counts as an answer. `decideGate` runs the whole sequence: no rules file is no gate, an invalid file (or `fleet_app: null` on the fleet path) is refused once on the fleet path and only printed on the fallback, an answered request is nothing to do, and the fallback waits until the request is `fleet_silence_minutes` old (minutes remaining rounded up), acts after a fleet `error`, never after any other answer, and only through the documentation door (#374)
- feat(merge-gate): add `dev-tasks merge-gate evaluate <pr> [--repo <owner/name>]`, which answers the newest `/merge <sha>` request with one marked comment and, through a door set to `on` with every condition holding, merges with a merge commit at the evaluated head sha and deletes the head branch when it is in the same repository. The path comes from the `gh` credential, never from a flag or an environment variable: an App installation token is the fleet path, a user token the local fallback, neither exits `11`. It reads the rules file from the default branch only, every page of files, comments, latest check runs and the combined commit status (an error on any page is an `error` answer, never "no checks"), write access from the collaborator permission endpoint, the merge-hold issue (unreadable is a hold) and the protection notice (`403` and `404`); it re-reads `mergeable: null` up to three times, re-reads the comments just before the merge and stops if another trusted answer appeared, reports a rejected merge as `not-merged: state` with GitHub's message and "already merged" as `nothing`. Every run that exits `0` or `1` prints exactly one JSON line with `marker`, `cli`, `outcome`, `door`, `sha`, `path`, `condition` and `detail`; a GitHub error after the request is identified posts an `error` comment and exits `1` (#375)
- feat(merge-gate): every shadow verdict carries its door's score, `Score, <door> door: <n> clean since <date>. Bar: 30 clean over 14 days. met|not met.` (or `0 clean` with no date). It is derived on each run and stored nowhere: trusted `would-merge` verdicts for the door from the repository's comments created in the last 90 days (UTC), one per pull request and commit, each a miss when its pull request closed unmerged, merged at another commit, carries `/merge miss`, or has a failed check run on its merge commit (a deploy included) with no `/merge unrelated`; the score counts the clean merges after the newest miss became known, and the bar is 30 of them with the first at least 14 times 24 hours old. Meeting the bar changes nothing (#376)
- feat(merge-gate): add `dev-tasks merge-gate after-run <sha> --run-url <url> [--repo <owner/name>]`, which the fleet runs after a failed default-branch run: when the commit is the merge commit of a pull request carrying a trusted `merged` gate answer, it adds the `merge-hold` label to the hold issue, reopens the issue if closed, and comments once on the merged pull request with the run link; the comment starts with `<!-- merge-gate-hold:v1 sha=<sha> -->`, so a second run adds no second comment. Any other commit prints "not a gate merge" and changes nothing (exit `0`); `merge_hold_issue: null` or a hold issue that is not found exits `1` with the reason; a missing `--run-url`, a commit that is not 40 or 64 hexadecimal characters, or a run URL that is not a plain `https` URL exits `2` before any call. It never removes the label, never closes the issue and never reverts (#377)
- feat(merge-gate): the Claude Code `git-guard` blocks a session's raw API merge into the default branch: `gh api` with `PUT` (`-X PUT`, `-XPUT`, `--method PUT`, `--method=PUT`) on `repos/<o>/<r>/pulls/<n>/merge`, with or without a leading `/`, its base resolved through `gh pr view` and failing closed like `gh pr merge`, and `gh api graphql` with the `mergePullRequest` or `enablePullRequestAutoMerge` mutation. A raw merge into a non-default base stays allowed, merge-endpoint text that never runs is not a call, `dev-tasks merge-gate evaluate`, `init` and `after-run` are not blocked, and every existing merge block stays (#378)
- feat(parallel-lanes): danny asks the merge gate and reports it. When `.dev-tasks/merge-gate.json` exists on `main`, unless it parses and every door in it is `off` (an invalid file is asked, so the gate's `rules` refusal reaches the owner), danny posts `/merge <head sha>` right after marking a pull request ready, with a user token, never an App token, and the evidence line gains `gate: <outcome>`; the owner's brief gains a "Merged without you" section after "Waiting on you", one line per gate merge since the last brief and omitted when empty, while a refused or no-door pull request stays under "Waiting on you" with the gate's reason. danny runs `dev-tasks merge-gate evaluate <pr>` once after 30 minutes without an answer, or at once after an `error` answer from the fleet, and never after a refusal; neither the request nor that fallback runs while the `production-infra` lock is held or `main` is red. danny does not ask about danny's own pull requests, and reports a merge without a gate comment only for a pull request danny asked about. danny reports every merge hold and fallback merge, and clears a hold only after diagnosing the red run or on the owner's word. Only the owner posts `/merge miss` and `/merge unrelated`; a worker never posts `/merge` on its own pull request and never runs the gate. `SKILL.md` § 5 gives merge to `main` to the owner, or the merge gate through a door set to `on`; the log gains a `GATE` kind. Without a rules file the lifecycle reads as before (#379)

### Fixed

- fix(release): `scripts/release.sh` uses the hand-written `## [Unreleased]` section. When the first `## [Unreleased]` has entries it renames it to `## [X.Y.Z] - <date>` and puts an empty one above it, instead of generating a second entry above it from commit titles. When `package.json` and `CHANGELOG.md` already carry the new version it changes no file, makes no commit and tags `HEAD`. It stops before writing anything on a mixed state, and when local `main` is not the commit `origin/main` points at. First tests for the script, run in a temporary repository. `templates/repo-knowledge/field-guide-README.md` is formatted (table spacing only): the script's format pre-flight checks it and the `format:check` gate does not, so the release stopped there (#391)
- fix(git-guard): the Claude Code hook no longer takes minutes on a long command under bash 3.2, the stock macOS bash. Since the raw API merge block read the command's text (#378), one pattern substitution ran over the text of nearly every command (not one led by `echo`, `printf` or `cat`): 7 s at 5 KB, 48 s at 10 KB and more than 6 minutes at 20 KB, where the 0.18.0 hook took 0.1 s. The hook now removes those characters with `tr`; no verdict changes (#389)
- fix(update): `dev-tasks update` no longer overwrites a file the consumer already has at a path the package ships for the first time. An identical file is adopted into the manifest with nothing written; a different one is kept and reported as a conflict (exit `14`, `"untracked": true` in `--json`), and with `--force` it is backed up before it is overwritten. Earlier releases wrote the package's file over it with no conflict and no backup (#361)
- fix(update): every conflict says whether upstream changed the file ("Upstream changed this file since the version you installed") or the edit is local only, and a kept conflict is recorded in the manifest's new `local_patches` list. When the package file of a recorded conflict changes again, the next update reports it once, with the old and new package hashes and versions (`patchedUpstreamChanged` in `--json`). A conflict on a file whose installed version is not recorded (an auto-migrated or legacy manifest) says so and claims nothing about upstream. `install` keeps the records of profiles it does not reinstall. New runbook `docs/runbooks/runbook-update-dev-tasks.md` (#361)
- fix(update): `update --force` no longer overwrites a file whose backup could not be written; the file is kept and reported as a conflict with the reason (`backupError` in `--json`). Before, the failed copy was ignored and the only copy of the file was replaced (#361)
- fix(update): when a tracked file already equals the package's file but the manifest holds an older origin hash (the consumer took upstream's version by hand, or upstream adopted their patch), `update` moves the origin forward, so the next upstream change is an update and not a false conflict (#361)
- fix(git-guard): the raw API merge block also reads the inner script of `bash -c`, `sh -c`, `zsh -c` and `eval` (and wrappers such as `sudo` or `env -S`) as its own command line, failing closed on a script it cannot parse; treats any `gh api` endpoint ending in `graphql` (including full URLs) as GraphQL; reads short-flag groups such as `-iX PUT`; matches an endpoint with a `#fragment`; finds the mutation names after shell quote removal; and scopes the GraphQL check to its own `gh api` segment unless the query can come from a pipe, heredoc, file, variable or substitution. `AGENTS.md` and the README name the forms it cannot see (#378)
- fix(merge-gate): an `evaluate` error that is not a GitHub error reads `internal error: <message>` instead of `GitHub error: undefined` (#378)
- fix(git-guard): the raw API merge block now reads segment text the way the `gh pr merge` check does, in one `awk` pass instead of a tokenizer and a wrapper re-scan. It blocks again `x=$(gh api -X PUT …/merge)`, backtick, `export R=$(…)` and `<(…)` forms; also blocks a pipe into a shell, `python3 -c`, `perl -e` and `node -e` strings, a multi-line wrapper script whose first line is `echo`, `printf` or `cat`, doubled slashes and upper-case paths; fails closed when the owner, repo or number is shell-expanded (`pulls/$N/merge`); and judges each `gh api` call in a wrapper script on its own. Like the `gh pr merge` check, text that names a REST merge (a commit message, a `grep` pattern, under `env`, `timeout` or `sudo` too) is blocked when the named pull request targets the default branch; text that names a GraphQL merge mutation with `gh api graphql` is always blocked, whatever the base, because a GraphQL merge names no pull request whose base can be read. A chain of 200 wrapped `gh api` calls now takes about 0.1 s instead of about 10 s. `AGENTS.md` and the README name the real limits (#378)
- fix(git-guard): the raw API merge block cuts a command into pieces only at separators and `gh` command words outside quotes, so a quoted field value placed before the method or endpoint (`gh api …/merge -f commit_title="feat(x): y" -X PUT`) no longer hides the merge, and reads a `\n`, `\t`, `\r` or bare `\` escape as a word boundary, so `printf '…/pulls/12/merge\n' | sh` is blocked. The documented limits now also name a merge written as an argument list in another language and `./` or `/./` path segments (#378)
- fix(git-guard): last guard pass for S-007 (D-85). The raw API merge block decodes a double-quoted wrapper script before reading it, so an escaped quote inside it (`bash -c "gh api -X PUT \"…/merge\""`, `eval`, `ssh host "…"`, nested `bash -c`) no longer hides the merge, a regression from the previous pass; drops a redirection outside quotes and its target, so `…/merge>/dev/null`, `…/merge</dev/null` and `-X PUT>/dev/null …/merge` are blocked; and reads a balanced unquoted `$(…)`, `(…)` or backtick substitution as one word of its call, so `gh api -X PUT -f sha=$(git rev-parse HEAD) …/merge` is blocked again (b0585c7 blocked it) while `x=$(gh api …)` stays blocked, and a pull request number built by a `$(…)` substitution (`pulls/$(echo 12)/merge`) fails closed (a backtick-built number did not, until the D-86 backstop below). Past eight nested wrapper levels a script is read flat instead of skipped. A regression corpus, `test/unit/git-guard-merge-gate-corpus.test.ts`, pins every probed form any hook version blocked (#378)
- fix(git-guard): a text backstop beside the raw API merge parser (D-86). It reads the same executed view (the text that runs) with quotes and backslashes removed, and blocks when the text holds a `gh` word, `api`, any PUT method and a `pulls/<n>/merge` endpoint anywhere, each endpoint judged on its own (a literal number resolved through `gh pr view`, a number built by `$(…)`, `$((…))`, a backtick or `$N` failing closed, a non-default base allowed), or `gh`, `api`, `graphql` and a merge mutation, which always fails closed except for the D-81 case of a read-only query beside `git log --grep=mergePullRequest`. A command is blocked when either check finds a merge. It blocks again every form a parser pass had reopened (an empty here-string word before the endpoint, method, `api` or `gh`; an endpoint held whole in `$(…)` or backticks; a here-string script such as `bash <<<gh\ api…`; a PUT followed by a field value that holds `-X GET`) and also sees a backtick PR number, a method from a substitution or behind a redirection, `$'PUT'`, `./` and `/./` path segments, an endpoint assigned to a variable or fed to `xargs` on the same line, and a merge written as an argument list in another language. The corpus gains these rows and names every recorded exception; `AGENTS.md`, its template and the README list what the guard still does not see (#378)
- fix(git-guard): the D-86 text backstop has no later-method override (D-87). Any PUT method spelling plus a `pulls/<n>/merge` endpoint in the text that runs counts as a merge, so a method word that gh reads as another flag's value (`-f -X=1`, `-H -X:1`, `-p -X -p GET`) or that is a wrapper shell's argument (`bash -s <<<gh\ api\ -X\ PUT\ …/merge -- -X`, which earlier hooks blocked) no longer hides the merge. A real GET written after a PUT on a merge endpoint (`gh api -X PUT …/merge -X GET`) is now blocked when the pull request targets the default branch; with a non-default base it stays allowed. The parser's own last-method-wins rule is unchanged. `AGENTS.md`, its template and the README describe the check as reading the text that runs, and list a merge hidden in a `gh` or `git` alias or git config file that the same command writes and then runs as a limit (#378)
- fix(merge-gate): a pattern with an empty segment, such as `docs//x`, is invalid instead of silently matching nothing (#374)
- fix(merge-gate): door selection counts distinct file names, so a duplicated entry in the files list gives no door, and the detail names the mismatch instead of "no changed files" (#374)
- fix(merge-gate): a comment by the reviewer App marked for the head commit whose header is not recognised now counts as the newest verdict and fails `review` on every door, instead of being ignored (#374)
- fix(merge-gate): `/merge` and the owner-note words `miss` and `unrelated` are matched without regard to case (#375)
- fix(merge-gate): on the fallback path `fleet_app: null` is a `rules` refusal, printed and never posted; the fleet recognises its earlier rules refusal for a request from any `[bot]` account, so an unreadable rules file is refused once (#375)
- fix(merge-gate): a `v1` gate marker is read with its fields in any order and its sha in any case; the gate still writes the canonical form (#375)
- fix(merge-gate): details in a gate comment can no longer create a mention or a cross-reference (`@name`, `owner/repo#N`, `#N`, `GH-N`) and carry no bidirectional or other control characters (#375)
- fix(merge-gate): a merge reported as `not-merged` must name `state` and GitHub's message, and no other answer can have its condition or detail overridden (#375)
- fix(merge-gate): a merge call that gets no answer (a network failure or a `5xx`) is followed by a re-read, and a pull request merged at the commit the gate sent is reported `merged`, with its comment and branch delete; GitHub's "already merged" stays `nothing` (#375)
- fix(merge-gate): once a merge has succeeded, a failed branch delete or protection read is reported on stderr and the run stays `merged` with exit `0`, instead of posting an `error` answer on a merged pull request. A failed comment post is not covered here: it is retried, and if it still fails the run exits `1` with `merged` (D-74, see the #376 entry) (#375)
- fix(merge-gate): any unexpected failure in `merge-gate evaluate` still prints the one JSON line with outcome `error` and exits `1`, instead of only `Fatal error:` with nothing on stdout (#375)
- fix(merge-gate): the head-branch delete after a merge refuses the repository's default branch (#375)
- fix(merge-gate): the gate's own text in a comment, such as the hold issue's `#N`, is no longer escaped, so it stays a link; text from the pull request still is (#375)
- fix(merge-gate): a check run on a shadow verdict's merge commit is a miss when it concluded anything but `success`, `neutral` or `skipped` (not only `failure`), and every run is read (`filter=all`), so a failure later re-run green still counts; `/merge unrelated` still excuses it (#376)
- fix(merge-gate): a GitHub error while reading the shadow score no longer turns the verdict into an `error` answer: the verdict is posted with `Score: unavailable (<reason>)`, which never counts toward the bar (#376)
- fix(merge-gate): after a merge, the `merged` comment is retried up to three times; if it still cannot be posted the run exits `1` with the JSON line still saying `merged`. After a merge call with no answer, a failing re-read is retried up to three times before the run answers `error` (#376)
- fix(merge-gate): after a merge, the `merged` comment is retried only after a network error or a `5xx`, never after a `4xx`; before each retry the comments are re-read, and a trusted `merged` answer to the same request already there ends the retries as posted (#377)
- fix(merge-gate): only a GitHub read error makes the shadow score `unavailable`; any other exception while reading it is the normal `error` answer, so a bug stays visible (#377)
- fix(merge-gate): `merge-gate after-run` strips a trailing `#fragment` from `--run-url` before checking it, in the argument parser and in the command; a URL still unsafe exits `2` before any call (#377)
- fix(merge-gate): `merge-gate after-run` on an App token with `fleet_app: null` prints the reason and exits `1` with nothing written, the rule `evaluate` already applies (#377)

### Changed

- docs(merge-gate): the merge rule reads "No session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door. A session may ask the gate; it never merges, and it never changes the gate's rules or mode." in `CLAUDE.md`, `AGENTS.md`, their templates, `docs/tech.md`, `docs/system-overview.md`, `docs/workflow-chains.md` and `docs/product.md`; the Kiro `git-guard-notice` keeps its push rule and gains it; the github-ops chore-PR line on three platforms names the merge gate; `AGENTS.md` § Hooks and the README describe the gate and the raw API block (#378)
- docs(github-ops): rule 7 and the merge authority table's default-branch row name the merge gate on three platforms: only the user may approve and merge, or the merge gate may merge through a door the user has set to `on` (D-84); the parity test pins those two lines and no longer pins the old sentence (#378)
- docs(skills): update `parallel-lanes` with lessons from six weeks of real use on a five-session crew: a merge request carries an evidence line read at the head commit, the coordinator marks pull requests ready and withdraws a red one, solo decisions need a cited source and are corrected in the open, the coordinator hands out shared numbers, locks get a hard stop and a `start` message, docs-only close-outs ride the roadmap PR, the log has one UTC format, and the owner's pronouns come from config. Who may merge to `main` is unchanged
- docs(skills): `activity-refine` gains a validation gate on all three platforms: a drafted or revised PRD or issue refinement needs the user's explicit approval for that version before any downstream activity, glossary append or handoff starts; `product-engineer` Phase 1 names it
- docs(skills): add a review loop to `parallel-lanes`: a `blocking` verdict returns the pull request to draft, every other finding ends as fixed, not a defect or a follow-up issue in the PR body, findings posted after merge become follow-ups, and a repeated finding is raised as a rule. It works with any reviewer
- feat(agents): `infra-engineer` lets one approval cover several read-only checks on all three platforms; every step that modifies or destroys, and every check that writes, costs money or can disturb a running system, keeps one approval per step. the `rollback.sh` that `infra-engineer` writes for each change (`infra/changes/<id>/rollback.sh`, not the `templates/scripts/rollback.sh` deploy script, which is unchanged) gains `--only N` and states that `--from N` is cumulative (ADR-005 amendment, PRD v1.4)
- docs(agents): `technical-writer` owns field-guide creation and refresh and installing the graph workflow on all three platforms; `AGENTS.md`, `CLAUDE.md`, their templates and the README skills table list `repo-knowledge` (#366)
- docs(merge-gate): the fleet's `workflow_run` rule calls `merge-gate after-run` for run conclusions `failure`, `timed_out` and `startup_failure`, not `cancelled`, which is usually a newer push superseding the run. `after-run` does not read the conclusion, and the score's miss rule is unchanged. Spec §9, the operating runbook and the fleet brief say so (D-94, #370)

### Security

- fix(deps): raise `cross-spawn` (through `execa`) to 7.1.2 with a pnpm override, clearing one critical and two high advisories; `pnpm run audit` passes again (#370)

## [0.18.0] - 2026-11-17

### Added

- feat(skills): ship refactoring review on all platforms with setup instructions (#347)
- feat(skills): add fixed code smell measurement to refactoring review (#347)
- feat(skills): map refactoring review steps to opus, sonnet and haiku (#347)
- feat(skills): define model tiers per refactoring review step (#347)
- feat(skills): add refactoring review skill and command draft (#347)
- feat(skills): adopt the parallel-lanes skill from riel (#345)

### Changed

- Merge pull request #351 from llipe/issue/350-unblock-git-guard-test-worker
- test(hooks): run git-guard executed-view cases without blocking the worker (#350)
- Merge pull request #349 from llipe/chore/refactor-register-decisions
- docs: record refactoring review decisions for RF-001 to RF-009
- Merge pull request #348 from llipe/issue/347-refactor-review-skill
- chore: merge main into issue/347-refactor-review-skill
- docs: add the first refactoring register from the trial review (#347)
- Merge pull request #346 from llipe/issue/345-lessons-recall-parallel-lanes
- docs(skills): apply audit fixes to lesson and recall guidance (#345)
- docs(memo): teach lesson writes and a workable recall budget (#345)

## [0.17.2] - 2026-11-06

### Fixed

- fix: accept ISSUE decision log phase

### Changed

- Merge pull request #343 from jay23606/pr-go/342-bug-decision-log-lint-rejects-issue-mode

## [0.17.1] - 2026-11-03

### Fixed

- fix(hooks): treat an escaped redirect character as literal in git-guard
- fix(hooks): judge git-guard pushes by executed commands, not heredoc text
- fix(release): attach the bundle to an existing release; record 0.17.0 (#337)

### Changed

- Merge pull request #344 from llipe/chore/pre-release-format
- chore: apply prettier to docs and archived planner state
- Merge pull request #341 from llipe/issue/339-git-guard-heredoc-push
- test(hooks): isolate each executed-view trigger and document the runbook
- test(hooks): pin git-guard executed-view cases for #339
- Merge pull request #336 from llipe/chore/projects-tracking-phase-3-closeout
- Merge pull request #338 from llipe/chore/337-release-bundle-existing-release
- chore(roadmap): close out projects-tracking-phase-3

## [0.17.0] - 2026-10-27

### Added

- feat(cli): `dev-tasks migrate projects --plan` writes a reviewable, read-only projects-tracking migration plan (#320)
- feat(cli): `dev-tasks migrate projects --apply` runs an approved migration plan's batches 1 to 6, records each write's state in the plan file and resumes from it; it never runs the Project batch, deletes nothing and refuses an unapproved, edited, locked or stale plan with exit `14` (#322)

### Changed

- fix(cli): `migrate projects --plan` exits `2` with a pointer to product-engineer's roadmap conversion when `docs/roadmap.md` has no canonical table, instead of writing a plan with a roadmap note (#321)
- fix(cli): every command now exits `2` on an unknown flag, naming it, and on a value flag given without a value (`--profile`, `--pin`, `--repo`, `--out`, `--plan-file`, including an empty `--flag=`), instead of silently ignoring it; `dev-tasks migrate --plan`/`--apply` without the `projects` sub-verb exits `2` with a hint and never runs the legacy migration. A value that starts with `-` is given as `--flag=value` (#320)

## [0.16.4] - 2026-10-06

### Changed

- chore: validation update pre release
- chore(lock): reformat pnpm-lock.yaml with prettier

## [0.16.3] - 2026-10-06

### Added

- feat: quality-gate hardening — PR validate CI, coverage baseline, format scope, decision-log row validation (#245, #246, #247, #248) (#265)

### Changed

- chore: prettier update
- refactor(merge-policy): default issue/story PR merges to merge commit (#267)

## [0.16.2] - 2026-10-02

### Fixed

- fix(git-guard): read each command's arguments from its own segment (#257)
- fix(memo): make memo writes succeed and add docs/roadmap.md (#255)

## [Unreleased]

### Changed

- refactor(merge-policy): the default merge strategy for issue and story PRs is now a merge commit (`gh pr merge <n> --merge --delete-branch`) instead of squash, so the per-task Conventional Commits survive to `main`; squash and rebase merges require an explicit user request on a specific PR. Updated in `git-ops`, `github-ops`, and `planner` on all three platforms, and in the `git-guard` hook guidance (#266)

### Added

- feat(roadmap): `docs/roadmap.md` overview of PRD phases and waves, owned by `product-engineer`, updated by `planner` in the consolidated PR, and checked by a `verifier` roadmap-mismatch finding (#254)
- feat(memo): `product-engineer` writes confirmed grilling decisions to `kb`; `planner` verifies per-story memo fields and writes one run-outcome entry (#253)
- feat(ci): `validate.yml` runs `pnpm run validate` on every pull request, with runbook `docs/runbooks/runbook-diagnose-pr-validate.md` (#248)
- feat(test): `@vitest/coverage-v8` and `pnpm run test:coverage`; coverage baseline recorded (not enforced) in `TESTING.md`; coverage stays out of `validate` (#247)

### Fixed

- fix(git-guard): read each command's arguments from its own segment of a chained command, so a feature push followed by `gh pr create --base main` or a commit message mentioning tags no longer blocks, and every push, merge, and tag command in a chain is checked instead of only the last one (#256)
- fix(memo): name memo banks literally instead of `--bank $MEMO_BANK`, which is empty in a fresh shell and made every write fail; use `--manual` for `technical-writer` `kb` entries without provenance; record every write result in the closeout payload and gate merges on its presence (#253)
- fix(checks): decision-log rows whose cell count differs from the header now fail with `cell-count-mismatch` instead of being parsed with shifted columns (#245)
- fix(deps): `brace-expansion` pnpm overrides bounded to their own major (patched floors unchanged) (#247)

### Changed

- chore(format): `format` and `format:check` cover `.claude/`, `.github/`, and `.kiro/` (#246)

## [0.16.1] - 2026-09-23

### Fixed

- fix: infra script contract test wiring and shellcheck warning (#252)

## [0.16.0] - 2026-09-23

### Added

- feat: ubiquitous language — glossary delivery, structural validation, and vocabulary lifecycle (Phase 3) (#251)
- feat(memo): adopt memo-cli 1.3.0 banks, recall, and episodic writes (#240)
- feat: deliver grilling, decision log, and refine/spec/plan integration (Phase 2) (#228)

### Fixed

- fix: prettier pass

### Changed

- docs(workstream): Phase 3 specification, stories, and implementation plan (#235)
- docs(workstream): shared-understanding Phase 2 specification, stories, and implementation plan (#220)
- chore(workstream): archive completed phase 0, 1, and supporting work artifacts (#212)

## [0.15.0] - 2026-09-20

### Added

- feat: docs foundation and repository shape (Phase 1) (#211)

### Changed

- chore: pre-release prettier formatting

## [0.14.0] - 2026-09-20

### Added

- feat!: retire the dt binary and multi-repo context layer (Phase 0) (#200)

### Fixed

- fix(gitignore): stop ignoring /docs behind a rotting allowlist (#209)

### Changed

- chore: prettier run
- docs(workstream): Phase 1 specification, stories, and implementation plan (#210)
- docs: add shared-understanding PRD and simplicity contract (#194)

## [Unreleased]

### Added

- **`dev-tasks migrate docs`** — proposes the foundation-document rename to a consumer repository and applies it under `--force`, backing the originals up first. Report-only by default; exits `14` when a rename is skipped because its target already exists. `--json` on every path. Note the deliberate asymmetry with the bare `dev-tasks migrate`, which applies immediately (`shared-understanding#D-52`).
- **`dev-tasks doctor`** gains two checks: `foundation-doc-names` (fails when a repository still carries the pre-rename names and names the command that fixes it) and `package-map` (warns, never fails, when `docs/tech.md`'s package map and the workspace disagree).
- **`docs/runbooks/`** — ten runbooks covering install, branch protection, the foundation-doc migration, npm release, deploy, rollback, hook troubleshooting, local Supabase, simplicity tooling, and the `dt` retirement. `install` scaffolds the directory, its index, and a template into a consumer repository with install-if-absent semantics.
- **`core/checks/`** with the docs-structure check, chained into `lint`. Fails on a broken docs index, a malformed runbook, or a dangling `related` path; reports a `last_verified` over 90 days without failing.
- **Repository-shape detection** (`core/distribution/workspace.ts`) — single-package or monorepo from six signals, with the package map recorded in `docs/tech.md`.

### Changed

- **Foundation documents renamed:** `docs/product-context.md` → `docs/product.md`, `docs/technical-guidelines.md` → `docs/tech.md`. Content is byte-identical. Agents resolve the new name first and fall back to the old one for one release cycle, so a repository installed before the rename keeps working; `dev-tasks update` never renames a consumer-owned file on its own.
- `INSTALL_IF_ABSENT_FILES` accepts a platform-agnostic entry, so a file belonging to the repository rather than to one platform is delivered once per run.
- `researcher`, `plan`, `implement`, and `activity-test-standards` are package-aware: findings, tasks, and commit scopes name their package in a monorepo, and reachability is verified per package. Optional — never blank — in a single-package repository.
- `verifier` reports a runbook-coverage finding when a PR performs a repeatable procedure and leaves no runbook. Advisory; never blocks PR readiness.
- Documentation ownership is explicit: `technical-writer` owns docs structure and content, `housekeeping` does not, and a docs-structure failure in `validate` routes to `technical-writer`.
- `activity-init`'s "Mode A — Mono-Repo" renamed to "Mode A — Documented Repository", freeing the term for repository shape (`shared-understanding#D-44`).

### Removed

- **`dt` binary and the entire multi-repo context layer** (ADR-007). Restore path: tag `v0.13.0`, commit `0a6f35e`.
  - `dt init`
  - `dt extract detect`, `dt extract all`, `dt extract component`, `dt extract openapi`, `dt extract asyncapi`, `dt extract schema`
  - `dt catalog build`, `dt catalog validate`, `dt catalog query`, `dt catalog scaffold`
  - `dt scope`, `dt scope gate`
  - `dt verify contract-diff`, `dt verify impact`, `dt verify drift`
  - `dt ctx fetch`, `dt ctx assemble`
- `docs/dt-user-manual.md`, `docs/data-model.md`, `docs/artifact-formats.md`, `docs/requirements/prd-multi-repo-context.md`.
- The `architecture-change` task type and Cross-Repo Partitioning (RF-63) rules from `AGENTS.md` and `AGENTS.md.template`.
- The `activity-contract-validation` skill (all three platform trees).

### Changed

- `core/exit-codes.ts` collapsed to a 5-code contract (`Success`, `GeneralError`, `InvalidUsage`, `DependencyError`, `ReconciliationConflict`); all deprecated aliases removed.
- `bin/parse-args.ts` moved from `adapters/cli/parse-args.ts`; dead flags `metaRepo`, `strategy`, `interactive`, `dbUrl` dropped.
- ADR-001 and ADR-002 marked Superseded by ADR-007.

## [0.13.0] - 2026-09-17

### Added

- feat(claude): deliver runtime parity and enforcement (v0.13) (#193)

### Changed

- chore: format
- Merge pull request #168 from llipe:claude/tasks-implementation-review-txyjhu
- docs(workstream): add planner merge-path, MCP bypass, and guard-routing fixes
- docs(workstream): add Claude runtime parity and enforcement task list
- Merge pull request #167 from llipe:issue/141-pr-teach-team-mvp
- docs(pr-kt): refine issue #141 as MVP and add compliance test plan
- Merge pull request #166 from llipe:chore/reconcile-infra-engineer-tasklist
- docs(infra): reconcile task-list checkboxes with merged v0.12.0 state

## [0.12.0] - 2026-09-14

### Added

- feat(infra): wire housekeeping, planner, product-engineer, and github-ops to infra-engineer (#163)
- feat(infra): route platform writes from developer and implement to infra-engineer (#163)
- feat(infra): register deploy-ops + workflow templates and wire planner deploy handoff (#162)
- feat(infra): register templates/scripts+workflows as managed, workflows consumer-owned (#162)
- feat(infra): add GitHub Actions deploy/rollback workflow templates (#162)
- feat(infra): add deploy-ops skill across three trees (#161)
- feat(infra): add deploy-ops script templates (deploy, verify, rollback, status, release) (#161)
- feat: enforce consumer-owned directory-prefix protection on update (#159)
- feat(infra): add git-guard tag rule 4 and exact-semver workflow filters (#160)
- feat(infra): add redaction pattern set and security-negative test (#158)
- feat(infra): add supabase-ops skill and supabase log research (#157)
- feat(infra): add fly-ops skill (#156)
- feat(infra): add aws-ops skill and infra skill parity test (#155)
- feat(infra): add agent contract and branch hygiene (#153 #154)

### Fixed

- fix(testing): align TESTING.md layer-boundary wording with issue-130 taxonomy contract
- fix(infra): add non-interactive guard to deploy.sh prod to match release.sh (#161)
- fix(deps): tighten fast-uri override to >=4.1.3 to clear high advisories
- fix(infra): align parity assertions and branch tables (#153 #154)
- fix: Update tools for orchestration agent

### Changed

- chore: md format fix
- test(fixtures): update catalog index timestamps and generator version
- Merge pull request #165 from llipe:fix/testing-md-taxonomy-phrasing
- Merge pull request #164 from llipe:issue/153-branch-convention-hygiene
- docs(testing): fill in QA testing standard with auto-detected configuration
- docs(infra): add Infrastructure Change chain and infra-engineer reverse-direction routing (#163)
- test(infra): add S-010 caller-wiring and reverse-direction parity block (#163)
- docs(infra): mark S-009 checklist done (9.1-9.6, 9.5b, 9.8); 9.7 manual not-run (#162)
- style(infra): apply prettier formatting to S-009 test files (#162)
- test(infra): assert release.sh suggests bump from Conventional Commits (#161)
- docs: mark S-008 subtasks complete in task plan (#161)
- style(infra): apply prettier to deploy-ops contract test (#161)
- test(infra): add ref-rule and dirty-tree edge cases for deploy.sh (#161)
- test(infra): add deploy-ops script contract test and stub fixtures (#161)
- docs: register infra-engineer and add ADR-005 (#159)
- docs: sync S-007 checklist parent state with issue #160 (#160)
- docs(infra): add tag policy to github-ops, git-ops, and technical-guidelines (#160)
- docs: mark S-007 code subtasks 7.1-7.3 complete (#160)
- Merge pull request #152 from llipe/claude/charming-edison-0lvhip
- docs: correct the claim that quality-gate CI workflows exist
- docs: add S-010 caller wiring story and Task 10 to infra-engineer plan
- docs: add infra-engineer spec, user stories, and task list
- docs: infra-engineer PRD v1.3 with trunk-based environment mapping
- docs: infra-engineer PRD v1.2 with step-gated execution and pipeline ownership
- docs: simplify infra-engineer PRD to three phases and one skill each
- Merge pull request #151 from llipe:issue/143-infra-prd
- docs: add infra-engineer PRD absorbing #143 #144 #145 #150
- Update README with installation instructions

## [0.11.0] - 2026-08-25

### Added

- feat(agent): add researcher agent and activity-codebase-research skill
- feat(test): add integration, E2E, and contract validation skills (#130)

### Fixed

- fix: trim AGENTS.md from 2678 to 1218 words

### Changed

- chore: prettier
- chore: archive workstream
- Merge pull request #147 from llipe:issue/139-research-agent
- docs: fix drift found by technical-writer pass
- Merge pull request #146 from llipe:issue/142-clean-agents-md
- test(fixtures): update catalog fixture timestamps and generator version
- Merge pull request #138 from llipe/issue/130-integration-testing-playwright-e2e
- test: add parity and content tests for issue #130 skills

## [Unreleased]

### Added

- feat(agent): add `researcher` agent and `activity-codebase-research` skill (#139)
  - Ten-agent roster (Copilot/Kiro), eight Claude subagents
  - Eight-slice taxonomy, 250-line/30-file budget caps
  - Conditional pre-refine (Issue Mode) and pre-spec (Feature Mode) research step
  - Developer troubleshooting and planner pre-orchestration paths
  - ADR-004: pre-spec codebase research step

## [0.10.0] - 2026-08-19

### Added

- feat(ux): add ux-scaffold, ux-theme-gen skills; rewrite ux-engineer agent

### Fixed

- fix(design): distribute DESIGN.md and convert it to a placeholder contract

### Changed

- chore: format update
- Merge pull request #137 from llipe/issue/136-ux-engineer-overhaul
- chore: remove webapp-mockup skill entirely
- docs: add DESIGN.md to system-overview and update workflow-chains with lite mode
- chore!: raise minimum Node.js to >= 24

## [Unreleased]

### Changed

- **BREAKING:** raise the minimum supported Node.js version to `>= 24` (was `>= 20`).
  Node 24 is an LTS line supported through April 2028; Node 20 is past end-of-life,
  so the previous floor claimed support for an unsupported runtime. Consumers on
  Node 20 or 22 must upgrade. Affects `engines.node`, the `dev-tasks doctor` check
  (`MIN_NODE_MAJOR`), the shipped CI templates (`templates/meta-repo/catalog-rebuild.yml`,
  `templates/bitbucket-pipelines.yml`), and the documented prerequisites.
- Pin `@types/node` to `24.13.3`, matching the minimum supported runtime rather than
  the latest release, so Node 26-only APIs cannot be referenced against a Node 24 floor.

## [0.9.2] - 2026-08-18

### Fixed

- fix(dist): auto-migrate on update when manifest is missing

### Changed

- Merge pull request #135 from llipe:issue/fix-update-no-manifest-detection
- test(fixtures): update catalog fixture timestamps and generator version

## [0.9.1] - 2026-08-18

### Fixed

- fix(dist): discover new package files during update

### Changed

- Merge pull request #134 from llipe:issue/fix-update-discover-new-files

## [0.9.0] - 2026-08-18

### Added

- feat(qa): wire TESTING.md distribution and update all registries
- feat(qa): wire qa-engineer into developer, planner, implement, verifier
- feat(qa): add three testing skills mirrored across platforms
- feat(qa): add TESTING.md contract and qa-engineer agent
- feat(extract): wire schema extraction through ladder (declared → observed)
- feat(extract): add pg as optional peer dep, update Known Limitations
- feat(extract): add AsyncAPI declared rung for on-disk spec detection
- feat(extract): add OpenAPI ladder orchestrator (declared → observed → inferred)
- feat(extract): remove in-CLI LLM, extend report with provenance and handoff
- feat(extract): add workspace discovery and ladder runner
- feat(extract): implement route2 spike — boot + introspect for Express

### Fixed

- fix: format
- fix(qa): address Major audit findings D-1 and D-2
- fix(workflow): open draft PR after first commit, not before

### Changed

- Merge pull request #129 from llipe:issue/123-qa-agent-and-testing-standard
- docs(qa): sync registries, guidelines, and ADR-003 for the coverage gate
- test(qa): add fixture projects reproducing the home-ledger defects
- test(dist): add failing root-file distribution assertions for TESTING.md
- test(qa): add failing testing-standard assertions and rule-19 guard
- test(qa): add failing qa-engineer parity and prompt-cap assertions
- Merge pull request #128 from llipe/docs/current-state-sync-post-125
- chore(workstream): reorganize docs into archive directory
- docs: sync documentation with current dt implementation state
- Merge pull request #125 from llipe:claude/dev-tasks-codebase-analysis-oxda22
- chore: resolve merge conflict with main in catalog index.yaml
- docs(workstream): fix manual test plan — scripts must run from project root
- docs(workstream): fix manual test plan — scripts must run from project root
- docs(workstream): rewrite manual test plan with proper tsx file approach
- docs(workstream): fix manual test plan for tsx top-level await limitation
- chore: fix lint and format issues, update task checklist
- chore(workstream): link task list to issue #127 and PR #125
- Merge pull request #126 from llipe:issue/docs-current-state-sync
- docs: reorganize and document system architecture and agent framework
- chore(workstream): add task list for extraction ladder inversion plan

## [0.8.0] - 2026-08-11

### Fixed

- fix(hooks): update git-guard matcher and add branch-guard for write tools (issue #110, task 5.0)
- fix(agent): add branch/PR to per-turn output contract (issue #110, task 4.0)
- fix(agent): harden branch creation gate across all platforms (issue #110, task 3.0)
- fix(agent): add subagent tool to developer agent (issue #110, task 1.0)
- fix: remove unsupported permissions field from agent frontmatter

### Changed

- chore: format corrections
- chore: doc archiving
- Merge pull request #120 from llipe:issue/110-developer-branch-creation
- chore(workstream): mark all tasks complete for issue #110
- docs(steering): document fileMatchPattern glob behavior for zero-depth (issue #110, task 2.0)
- chore(workstream): activate task list for issue #110
- chore: docs housekeeping
- Merge pull request #119 from llipe:issue/103-kiro-agent-format
- chore: update catalog fixture timestamps and generator version
- docs: note permissions field is unsupported in current Kiro runtime
- chore: adapt .kiro/agents to official Kiro custom agent format

## [0.7.4] - 2026-08-07

### Changed

- chore: format check
- docs: clarify dt stability status and add binary stability column
- chore: reformat pnpm-lock.yaml for consistency

## [0.7.3] - 2026-08-07

### Fixed

- fix(cache): use mtime instead of atime for LRU eviction

## [0.7.2] - 2026-08-07

### Changed

- style: reformat code for consistency

## [0.7.1] - 2026-08-07

### Added

- feat(distribution): add version pinning and unpin command with registry fetch

### Changed

- docs: fix markdown table alignment in dev-tasks and dt user manuals

## [0.7.0] - 2026-08-06

### Added

- feat: implement dt verify impact and dt verify drift
- feat(verify): mark S-024 contract-diff story complete
- feat(verify): implement dt verify contract-diff (OpenAPI + AsyncAPI breaking-change detection)
- feat(agents): add cross-repo partitioning with contract-as-interface (RF-63)
- feat(agents): add architecture-change task type with meta-repo write authority
- feat(init-skill): rewrite with mono/multi/greenfield mode detection
- feat: implement full dt init --task orchestration pipeline (S-020)
- feat(scope): add graph closure expansion, gate rules G1-G7, and partition proposal
- feat(scope): implement LLM scoping step with schema validation and repair retry
- feat: implement dt init --components (S-017)
- feat(ctx): implement dt ctx assemble — layered budgeted deterministic bundle
- feat(ctx): implement sparse-clone fetch with SHA-keyed cache and LRU GC
- feat: implement meta-repo scaffold and CI rebuild templates
- feat(catalog): implement catalog query and routing commands (S-013) Implements dt catalog resolve, get, deps, consumers, flow, closure, and coverage subcommands with full --json support. - core/catalog/resolve.ts: text normalization (lowercase, de-accent, light es/en stemming, stopword removal) and weighted lexical scorer (exact id 100, alias 80, flow alias 75, domain 60, alias-token 40, name/desc 25) - core/catalog/queries.ts: graph reads (get, deps with depth/direction, consumers, flow, closure with include-consumers/max cap) - core/catalog/coverage.ts: extraction quality aggregation per component - adapters/cli/catalog-query.ts: CLI handler for all query subcommands - FlowEntry model extended with optional aliases field - Flow fixture files updated with aliases for routing tests Refs #46
- feat(catalog): implement dt catalog validate with V01-V19 checks Implements referential integrity and structural validation checks per spec §6.2. Errors (V01-V11, V14-V15, V19) abort with exit 4; warnings (V12-V13, V16-V18) do not. Under --strict, V12 cycle warnings become errors. Supports allowed_cycles config. Closes #45
- feat(catalog): support component.yaml in addition to component.json Build now looks for component.json first, then falls back to component.yaml. This matches the spec's mention of component.yaml while preserving backward compat with JSON format.
  - **Correction (2026-08-14):** this fallback was reverted within the same release (`7bebc79` reverting `f697265`) and was never shipped. The released behavior of 0.7.0 is `component.json` only; a repo carrying only `component.yaml` is reported in `index.errors[]`. See [`docs/adr/ADR-001-component-json-manifest-format.md`](docs/adr/ADR-001-component-json-manifest-format.md).
- feat(catalog): implement dt catalog build — aggregate manifests and generate index Implements Story S-011 (#43): - Define CatalogIndex types in core/catalog/index-model.ts - Implement registry parsing, manifest fetching, and mirroring - Build inverted consumer index from provides/consumes - Tally extraction quality from provenance fields - Aggregate domains and flows from manifests and catalog/flows/ - Generate deterministic catalog/index.yaml (sorted keys, stable order) - Implement idempotent write (skip when nothing changed) - Handle single repo failure: record in errors[], exit 3 - Detect duplicate component IDs across repos - Wire dt catalog build --registry <path> [--concurrency] [--json] CLI - Add 20-component fixture registry with diverse scenarios - Add yaml@2.7.1 dependency for YAML serialization Closes #43
- feat(catalog): add JSON Schemas and dt validate-component Adds component.schema.json, flow.schema.json, and scope-output.schema.json (JSON Schema draft 2020-12) plus a local validate-component module using ajv's Ajv2020 class. Wires dt validate-component <path> with human and --json output, exit 0/4. No network access required. Refs #42

### Fixed

- fix(deps): resolve audit vulnerabilities in brace-expansion and fast-uri
- fix(deps): upgrade yaml to 2.8.3 to resolve GHSA-48c2-rrv3-qjmp

### Changed

- docs: fix markdown table alignment in skill documentation
- test: add integration tests for dt verify contract-diff
- docs: mark S-025 story (dt verify impact and drift) complete
- Merge pull request #117 from llipe:issue/61-dt-verify-impact-drift
- Merge pull request #116 from llipe:issue/60-dt-verify-contract-diff
- doc: prd for knowledge transfer
- Merge pull request #115 from llipe:issue/57-cross-repo-partitioning
- Merge pull request #114 from llipe:issue/59-architecture-change-task-type
- Merge pull request #113 from llipe:issue/56-init-skill-mode-detection
- docs: update workflow-chains and AGENTS.md for init mode detection
- Merge pull request #112 from llipe:issue/54-full-dt-init-orchestration
- docs: update dt user manual with --task pipeline documentation (S-020)
- chore: start issue #54 — full dt init orchestration (S-020)
- Merge pull request #111 from llipe:issue/55-scope-gate-closure
- docs: add dt scope gate documentation to user manual
- Merge pull request #109 from llipe:issue/52-llm-scoping-step
- docs: add dt scope command and calibration records to user manual
- Merge pull request #107 from llipe:issue/51-dt-init-components
- docs: add dt init --components to user manual
- Merge pull request #106 from llipe:issue/49-ctx-assemble
- docs: add dt ctx assemble section to user manual
- Merge pull request #105 from llipe:issue/48-ctx-fetch-sparse-cache
- docs: add dt ctx fetch and dt ctx gc to user manual
- test(fixtures): add mixed-format registry fixture for catalog tests
- docs: add dt catalog scaffold and CI rebuild to user manual
- Merge pull request #104 from llipe:issue/47-meta-repo-scaffold-ci-rebuild
- test: add edge-case tests for catalog scaffold
- Merge pull request #99 from llipe:story/S-013-catalog-query-routing
- Merge pull request #98 from llipe:issue/45-catalog-validate
- test(catalog): add edge-case tests for V12 cycles and V13/V16 warnings
- test(fixtures): add comprehensive component catalog test fixtures
- Merge pull request #97 from llipe:story/S-011-catalog-build
- docs: add artifact format and authorship reference
- revert(catalog): drop component.yaml fallback, standardize on component.json
- Merge pull request #96 from llipe:issue/42-json-schemas-validate-component
- docs: document dt validate-component in README
- chore(workstream): archive completed npm install distribution task

## [0.6.7] - 2026-07-31

### Changed

- docs(readme): simplify installation and setup instructions

## [0.6.6] - 2026-07-30

### Fixed

- fix(cli): support --flag=value syntax for all value-bearing flags The parser only matched exact '--profile' followed by a separate argument. Passing '--profile=kiro' was treated as an unknown flag and the profile defaulted to 'both'. Now all value flags (--profile, --pin, --meta-repo, --db-url, --strategy) correctly handle both '--flag value' and '--flag=value' syntax.

### Changed

- Merge pull request #95 from llipe:fix/91-profile-equals-syntax

## [0.6.5] - 2026-07-30

### Added

- feat(distribution): profile-aware install to native platform paths Closes #91 - Add core/distribution/profiles.ts with profile-to-paths mapping - Rewrite install.ts to copy files to native platform paths (.github/, .claude/, .kiro/) instead of .dev-tasks/skills/ - Generalize manifest.ts from skills[] to files[] with profile field - Update update.ts to reconcile files at native paths - Add --profile flag (copilot|claude|kiro|both|all, default: both) - Update package.json files array to include platform directories - Remove deprecated top-level skills/ directory - Maintain backward compat: readManifest migrates legacy format BREAKING CHANGE: manifest.json now uses files[] instead of skills[]. The readManifest function handles migration from legacy format transparently.
- feat(extract): migrate component manifest from YAML to JSON format

### Fixed

- fix: format fix

### Changed

- Merge pull request #94 from llipe:issue/91-npm-install-distribution
- docs(workstream): mark issue #91 npm install distribution complete

## [0.6.4] - 2026-07-30

### Changed

- chore(package): add repository field to package.json

## [0.6.3] - 2026-07-30

### Changed

- ci(npm-publish): upgrade Node.js to 24 and ensure npm supports OIDC

## [0.6.2] - 2026-07-30

### Changed

- ci(npm-publish): migrate to OIDC trusted publishers and update Node.js
- docs(readme): align markdown table formatting for consistency
- ci: enhance release workflow and npm publishing
- ci(npm-publish): add provenance attestation and version verification
- chore(package): update package name and bump version to 0.6.1

## [0.6.1] - 2026-07-30

### Changed

- test(bootstrap-commands): use dynamic package version in integration tests
- chore(package): bump version to 0.6.0

## [0.6.0] - 2026-07-30

### Added

- feat: dt extract component with provenance and idempotency (#40)
- feat: dt extract asyncapi Kafka topic inventory and payloads (#41)
- feat: dt extract openapi routes 1 and 3 (#39)
- feat: dt extract schema (#38)
- feat: dt extract detect and pluggable extractor interface (#37)
- feat: migration shim from dev-tasks.sh (#36)
- feat: hash-based reconciliation engine and dev-tasks update (#34)
- feat: dev-tasks bootstrap - install, status, pin, doctor (#35)
- feat: package scaffold with two binaries and layered core (#33)

### Changed

- docs: standardize markdown formatting across documentation and instructions
- chore(.npmrc): clarify npm authentication configuration
- ci: add npm publishing workflow and package configuration
- Merge pull request #74 from llipe:integration/mrc-phase1-extraction
- docs: add dt CLI and architecture documentation
- Merge pull request #68 from llipe:integration/mrc-phase0-1-scaffold
- chore: project setup - greenfield @llipe/dev-tasks scaffold
- docs: add PRD for multi-repo context feature
- chore: enforce --body-file requirement for gh issue/pr operations

## [Unreleased]

### Added

- feat: `dt extract component [--interactive] [--force]` — derives `component.json` from detection/extraction with \_provenance, field hashes, and interactive prompts for non-derivable fields
- feat: `dt extract all [--interactive] [--force]` — orchestrates full extraction pipeline and generates `extraction_report.json`
- feat: hash-based idempotent reconciliation for component.json (exit 13 on missing required fields, exit 14 on reconciliation conflicts)
- feat: migration shim from legacy `dev-tasks.sh` to `@llipe/dev-tasks` npm package
- feat: `dev-tasks migrate` command — generates manifest from legacy state with `modified: unknown` origin hashes
- feat: legacy detection logic (`core/distribution/migrate.ts`) — detects `.dev-tasks-version` or `.dev-tasks/` without `manifest.json`

### Changed

- **BREAKING:** `dev-tasks.sh` is replaced by a thin migration shim that detects legacy installs, installs `@llipe/dev-tasks`, and runs the migration. The legacy self-update mechanism (`install`, `update`, `self-update`, `check`, `list`, `version` commands) has been removed.
- **BREAKING:** Future updates are managed through npm/pnpm (`pnpm add -g @llipe/dev-tasks@latest`) and the `dev-tasks update` command with hash-based reconciliation.

### Migration

- After running the shim, all pre-existing skill files are tracked in `.dev-tasks/manifest.json` with `origin_sha256: "unknown"`.
- The first `dev-tasks update` will report conflicts for all migrated files (because the original hash is unknown). This is by design — review changes before accepting, or use `--force` to accept all.
- The `dev-tasks.sh` script can be safely removed from your repo after migration.

## [0.5.4] - 2026-07-21

### Changed

- docs: strengthen multi-line body formatting and add product/technical guidelines

## [0.5.3] - 2026-07-20

### Changed

- docs: add quick-start guide and improve README structure

## [0.5.2] - 2026-07-18

### Added

- feat: enforce test-first design as default with verifier design-mode recommendation - product-engineer: add Phase 6 (Verifier Design Recommendation) after Plan, update handoff message to suggest verifier Design Mode before developer, add test-first design default rule (#7), update activity chain tables - developer: add rule #19 (test-first design default approach), update execution flow to load test plans and write tests before implementation - planner: add Verifier Design Mode (Pre-Implementation) section, update developer handoff template with test-first directive and test plan reference - Update AGENTS.md, AGENTS.md.template, CLAUDE.md, CLAUDE.md.template with test-first design guideline bullet - Update Copilot prompts to reflect updated activity chains

### Changed

- chore: format
- chore: archive release automation issue artifacts

## [0.5.1] - 2026-07-17

### Changed

- docs: remove blank line in CHANGELOG.md
- docs(github-ops): add multi-line body formatting guidance for gh CLI

## [0.5.0] - 2026-07-17

### Added

- feat: add release automation script (scripts/release.sh) Implements a single-command release workflow that: - Validates pre-flight conditions (branch, clean tree, format) - Auto-generates CHANGELOG.md entries grouped by commit type - Fetches merged PR metadata via gh CLI (graceful fallback) - Suggests increment type based on commit analysis - Commits changelog, creates annotated tag, pushes to trigger CI Closes #31

### Changed

- chore: apply prettier formatting across agent skills and docs
- chore(workstream): archive token-optimization devtasks artifacts
- Merge pull request #32 from llipe:issue/31-release-automation
- docs: update README with release script usage
