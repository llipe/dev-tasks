---
name: runbook-operate-merge-gate
trigger: A repository adopts the merge gate, a door moves between off, shadow and on, a gate merge set a merge hold, or the fleet did not answer a /merge request.
owner: github-ops
last_verified: 2026-12-22
related:
  [
    "core/merge-gate/init.ts",
    "core/merge-gate/rules.ts",
    "core/merge-gate/evaluate.ts",
    "core/merge-gate/after-run.ts",
    ".claude/skills/parallel-lanes/references/coordinator.md",
  ]
---

# Operate the merge gate

The merge gate may merge a pull request into the default branch through a
door the owner has set to `on`, when that pull request meets every
condition of that door. This runbook takes a repository from no gate to a
door in `shadow`, from `shadow` to `on` and back, and covers clearing a
merge hold and running the local fallback. It is the wrong tool for
changing what a door checks: the conditions are code in dev-tasks, not
settings.

Blast radius: a door set to `on` merges into the default branch without
the owner's review. A door in `shadow` merges nothing. Every change in
this runbook is undone by one pull request that sets a mode back to `off`
(§ Rollback).

How far this has been verified: the 2026-12-22 walk used a fake `gh`
only, from step 1 to the first shadow verdict through the local fallback
(`wait`, then `would-merge`). Nothing touched real GitHub or the fleet,
and the first-consumer checks in § Steps, "Before any door is on", are not
recorded yet.

## Preconditions

- A dev-tasks release that has `dev-tasks merge-gate`:
  `pnpm exec dev-tasks --help 2>&1 | grep -q 'merge-gate init'` exits `0`;
  on a release without the command it exits `1`. Note the version
  `pnpm exec dev-tasks --version` prints.
- `gh` authenticated as a user with write permission on the repository
  (`gh auth status`). Requests, owner notes and fallback runs need a user
  token; see § Limits.
- The fleet's `/merge` agent, from `llipe/dev-tasks-agent-fleet`, built
  against the same dev-tasks version, with its GitHub App installed on
  the repository. Without the fleet only the local fallback answers, and
  only for the documentation door.
- For the standard door: the fleet's reviewer App installed on the
  repository. The standard door needs its `clear` verdict at the head
  commit.
- Recommended, not required: branch protection on the default branch
  (`runbook-configure-branch-protection.md`). Hooks are advisory; branch
  protection is the real control.
- Unsafe right now: setting any door to `on` before the checks in
  § Steps, "Before any door is on", are recorded as passed.

### Limits

Read these before the first door leaves `off`.

- **Requests and fallback runs need a user token.** An App account
  (`[bot]`) never counts as having write permission for a `/merge`
  request, an owner note or a fallback answer. Only the fleet uses an App
  token (specification §7).
- **Never run `evaluate` with a workflow's `GITHUB_TOKEN`.** It is an App
  installation token, so `evaluate` takes the fleet path and answers as
  `github-actions[bot]`, an account the gate never trusts: its comments
  count as no answer (D-71).
- **A file name can create a cross-reference.** Details in a gate comment
  are escaped against mentions and short references, but a file name that
  contains a full GitHub issue URL can still link the gate comment to that
  issue (D-72).
- **When posting the answer fails, trust the JSON line.** After a merge
  the gate retries its comment up to three times. If the post still
  fails, the run exits `1` and its JSON line still says `merged`. That
  line is the outcome. Report a merged pull request that carries no gate
  comment to the owner (D-74).
- **The fleet passes the run's own URL to `after-run`.** That is
  `workflow_run.html_url`. A trailing `#fragment` is stripped; any other
  unsafe URL exits `2` before any call (D-78).
- **Single identity.** Where every session acts through the owner's
  account, the gate cannot tell who posted a request, an owner note or a
  fallback answer. A forged comment cannot make an unqualified pull
  request merge, because the conditions are read from GitHub state, but
  it can distort the shadow score or keep the fallback from acting
  (D-16). The rule that an author never asks for its own merge lives in
  the skills, not in the gate.
- **Kiro and Copilot guards.** The Claude Code `git-guard` blocks a
  session's merge into the default branch, including a raw API merge
  (`gh api` with `PUT` on `pulls/<n>/merge`, or the GraphQL merge
  mutations). The Kiro hook does not block the raw API merge yet (#369).
  Copilot has no hooks; its rules are prompt-level only.
- **The guard's other documented limits.** `git-guard` reads command text;
  it does not see an endpoint built at run time, a query read from a
  file, or a merge hidden in an alias. `AGENTS.md` § Hooks lists them.
  Other API writes to the default branch are not blocked (#383), and the
  Conventional Commit check reads the last `-m` of a commit, not the
  first (#384).
- **No server-side protection is required.** The gate merges with a merge
  commit at the evaluated head commit and works without branch
  protection. When it cannot read protection it adds a notice line to its
  comment. Branch protection is still recommended as the control no
  session can route around.
- **The gate does not read lanes locks** (D-93). In a `parallel-lanes`
  repository, a `/merge` posted before the `production-infra` lock was
  taken is not held by that lock and can still be answered, and merged,
  during the lock. For a production window, the owner sets the merge hold
  (§ Steps 11) and clears it after. danny reports a red `main` after a gate merge with no
  hold to the owner and does not set the hold.
- **The score looks back 90 days.** The shadow score reads gate comments
  created in the last 90 days (UTC). An older verdict never counts. The
  bar needs 14 days, so 90 is ample, but a door that saw no requests for
  months starts again near zero.

## Steps

Every change to `.dev-tasks/merge-gate.json` goes through a pull request
that the owner merges. The gate reads the file from the default branch
only, and a pull request that changes the file never has a door (the
built-in floor keeps `.dev-tasks/` outside every door). No session edits
the file or changes a door's mode.

### 1. Write the rules file (reversible)

On a feature branch, from the repository root:

```bash
pnpm exec dev-tasks merge-gate init
```

Expected output:

```text
Wrote .dev-tasks/merge-gate.json with every door off.

Remaining setup:
  1. Create the merge-hold issue and pin it. While it is missing, every door is held.
  2. Create the label `merge-hold`. The label on the open issue holds every gate merge; removing it releases the hold.
  3. Put the issue number in `merge_hold_issue`, and the fleet's and the reviewer's GitHub App slugs in `fleet_app` and `reviewer_app`.
  4. Add the fleet rules that run `dev-tasks merge-gate` for a `/merge` comment and for a failed default-branch run.
  5. Open a pull request with .dev-tasks/merge-gate.json; the gate reads the file from the default branch only, and never passes a change to it.
```

When the file exists, `init` prints
`.dev-tasks/merge-gate.json already exists; nothing changed.`, and names
the file's first error on stderr if it is invalid. It never overwrites.

### 2. Add your own one-way paths to `always_outside`

No deploy-script pattern ships by default, because layouts differ (D-64).
Add a pattern for every path whose change cannot be taken back by a
revert: deploy and release scripts, infrastructure definitions, platform
configuration, data scripts. For example:

```json
"always_outside": [
  "docs/runbooks/**",
  "docs/adr/**",
  "docs/tech.md",
  "docs/product.md",
  "DESIGN.md",
  "TESTING.md",
  "infra/**",
  "**/migrations/**",
  "scripts/deploy*.sh",
  "scripts/release*.sh",
  "fly.toml",
  "supabase/**"
]
```

Patterns are repository-relative. `*` matches within one path segment;
`**` matches zero or more whole segments. `always_outside` ignores case.
A pattern is invalid when it is empty, starts or ends with `/`, contains a
backslash, or has an empty, `.` or `..` segment. `CLAUDE.md`, `AGENTS.md`,
`.claude`, `.github`, `.kiro` and `.dev-tasks` are always outside, at any
depth, whatever the file says.

### 3. Create the merge-hold issue and the `merge-hold` label

```bash
gh label create merge-hold --description "Holds every merge-gate merge while on the open hold issue" --color B60205
printf 'Gate merges are held while this issue is open and carries the merge-hold label.\nRemove the label to release the hold; closing this issue releases it too. Keep it open and pinned: the gate reopens it on the next hold.\n' > /tmp/merge-hold.md
gh issue create --title "Merge hold" --body-file /tmp/merge-hold.md
gh issue pin <issue number>
```

Create the issue without the label: an open issue without the label is no
hold, and neither is a closed issue. Note its number. While
`merge_hold_issue` is `null`, or the issue cannot be read, every door is
held (fail closed), so never delete it. Pass bodies with
`--body-file`; `git-guard` blocks an inline `--body`.

### 4. Set `merge_hold_issue`, `fleet_app` and `reviewer_app`

`fleet_app` and `reviewer_app` are GitHub App slugs, without `[bot]`. The
slug is the App's account login less `[bot]`, for example from a comment
it has posted:

```bash
gh api "repos/<owner>/<repo>/issues/<n>/comments" --jq '.[].user.login' | sort -u
```

`code-review-agent[bot]` means the slug `code-review-agent`. Then:

```json
"merge_hold_issue": 7,
"fleet_app": "<fleet app slug>",
"reviewer_app": "<reviewer app slug>"
```

With `fleet_app: null` the fleet answers every request with a `rules`
refusal (`not-merged`, door `none`), and the fallback refuses too: it exits
`0` with outcome `nothing` and condition `rules`, and posts nothing. With
`reviewer_app: null` no review verdict is trusted, so the standard door's
`review` condition never passes.

### 5. Open the pull request

Open a pull request with `.dev-tasks/merge-gate.json`, with every door
still `off`. The owner reviews and merges it. Then, on an up-to-date
checkout of the default branch:

```bash
pnpm exec dev-tasks merge-gate init
```

Expected: `.dev-tasks/merge-gate.json already exists; nothing changed.` and
nothing on stderr. A line starting
`merge-gate init: the existing file is invalid:` names the first error;
fix it by another pull request.

### 6. Add the fleet rules

The fleet's rules are configured in the fleet, not here. In
`llipe/dev-tasks-agent-fleet`, `docs/runbooks/webhook-rules.md` explains
how a delivery is matched, and `docs/runbooks/code-review-deployment.md`
§ 4 is the worked `/review` rule to copy for `/merge`. The fleet's
documentation has no `workflow_run` rule yet
(llipe/dev-tasks-agent-fleet#578). The gate needs two rules
(specification §9):

- `issue_comment` whose body starts with `/merge ` in any letter case,
  from an `OWNER`, `MEMBER` or `COLLABORATOR`: run
  `npx @llipe.com/dev-tasks@<pinned version> merge-gate evaluate <pr> --repo <owner>/<repo>`.
- `workflow_run` completed with conclusion `failure`, `timed_out` or
  `startup_failure` on the default branch: run
  `npx @llipe.com/dev-tasks@<pinned version> merge-gate after-run <head sha> --run-url <workflow_run.html_url> --repo <owner>/<repo>`.
  A `cancelled` run is left out: it is usually a newer push superseding
  it (D-94). The score's miss rule (D-73) is unchanged.

The job exports the fleet App's installation token as `GH_TOKEN`. If the
job fails before the CLI can post, the fleet posts an `error` comment in
the gate's marked form, so the fallback can tell a broken fleet from a
silent one. Pin the CLI version; the `cli` field of every JSON line shows
which version answered.

**Receive `workflow_run` on a fleet endpoint of its own** (D-92). Put the
`after-run` rule on a second fleet endpoint with only `workflow_run` in its
event allowlist and "Ignore events from the fleet's bot" off; keep the
`/merge` rule where the guard stays on. Why: the fleet App makes a gate
merge, so a run started by that merge is sent as the fleet's bot. The
default guard drops it, and `after-run` never sets the merge hold. Why it
is safe: `after-run` only adds a label, reopens the hold issue if it
was closed, and posts a comment, once per merge, so nothing loops. Once the fleet exempts
`workflow_run` from the bot guard (llipe/dev-tasks-agent-fleet#578), the
separate endpoint is no longer needed. The second endpoint has its own
signing secret and its own GitHub webhook registration, sending only
"Workflow runs" (fleet `webhook-deployment.md`, steps 3 and 4). "Before any door is on", check 5,
confirms the rule works.

### 7. Set a door to `shadow`

Open a pull request that sets the mode, for example both doors:

```json
"doors": {
  "documentation": { "mode": "shadow", "include": ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"] },
  "standard": { "mode": "shadow" }
}
```

The owner merges it. From the next request on, the gate answers with a
verdict and merges nothing. The owner keeps merging as before.

To ask the gate about a pull request, post `/merge <head sha>` on it, with
a user token, the full head commit and nothing else on the line:

```bash
printf '/merge %s\n' "$(gh api repos/<owner>/<repo>/pulls/<pr> --jq .head.sha)" > /tmp/merge-request.md
gh pr comment <pr> --body-file /tmp/merge-request.md
```

A request covers that commit only. After a push, ask again.

Check `fleet_app` on the first answer. The first gate comment the fleet
posts must come from `<fleet_app>[bot]`:

```bash
gh api "repos/<owner>/<repo>/issues/<pr>/comments" \
  --jq '.[] | select(.body | startswith("<!-- merge-gate:v1")) | .user.login'
```

If the login is not `<fleet_app>[bot]`, the gate does not trust the
fleet's answers: after `fleet_silence_minutes` a fallback can act and a
second answer appears. Fix `fleet_app` by pull request. Record the result
in "Before any door is on", check 4.

### 8. Read verdicts and the score

Every answer is one comment whose first line is a hidden marker:

```text
<!-- merge-gate:v1 request=<comment id> door=<documentation|standard|none> sha=<head> outcome=<outcome> path=<fleet|fallback> -->
**Merge gate: <outcome in words>** · <door> door · `<sha7>` · <fleet | local fallback: reason>

<detail: the first failed condition and why, or "every condition holds at <sha7>">
```

then a table of the conditions `files`, `state`, `checks`, `review`,
`hold` and `request`, each with its result.

| Outcome           | Meaning                                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `would-merge`     | Shadow: every condition holds; with the door `on` it would have merged.                                                                             |
| `would-not-merge` | Shadow: the named condition failed.                                                                                                                 |
| `merged`          | On: the gate merged at the head commit and deleted the head branch; a fork's branch is kept.                                                        |
| `not-merged`      | On: the named condition failed, or GitHub refused the merge (`state`). A `rules` refusal is `not-merged` with door `none`, whatever the door modes. |
| `no-door`         | No door covers the pull request; the comment names the first file or why.                                                                           |
| `error`           | The gate or the fleet job failed; the fallback may act.                                                                                             |

A door set to `off` produces no comment. In release 1 a standard door set
to `on` is still evaluated as `shadow`, and the comment says so.

Each shadow verdict ends with its door's score. The first verdicts read:

```text
Score, documentation door: 0 clean. Bar: 30 clean over 14 days. not met.
```

and once merges have counted:

```text
Score, documentation door: 12 clean since 2027-01-04. Bar: 30 clean over 14 days. not met.
```

- A `would-merge` verdict is **clean** when its pull request merged at
  that commit and is not a miss.
- It is a **miss** when the pull request closed unmerged, merged at
  another commit, carries `/merge miss`, or has a check run on its merge
  commit (a deploy included) that concluded other than `success`,
  `neutral` or `skipped`, with no `/merge unrelated`.
- The score counts clean verdicts merged after the newest miss became
  known, so a miss resets it to zero.
- The bar is met at 30 clean, the first at least 14 days old. Meeting it
  changes nothing; the owner decides.
- `Score: unavailable (<reason>)` means GitHub could not be read for the
  score. The verdict stands, and it never counts toward the bar.

To list a door's verdicts across the repository:

```bash
gh api --paginate "repos/<owner>/<repo>/issues/comments?since=<YYYY-MM-DD>T00:00:00Z&per_page=100" \
  --jq '.[] | select(.body | startswith("<!-- merge-gate:v1")) | [.created_at, .html_url, (.body | split("\n")[0])] | @tsv'
```

### 9. Owner notes: `/merge miss` and `/merge unrelated`

Only the owner posts these, with a user token, on the pull request the
verdict was about. The reason is required; a note without one is ignored.

- `/merge miss <reason>`: the gate said `would-merge`, but the merge
  should not have happened, although nothing failed. It counts as a miss
  and resets the score.
- `/merge unrelated <reason>`: a check run failed on the merge commit for
  a reason that has nothing to do with this pull request. It keeps that
  failure from counting as a miss.

```bash
printf '/merge miss %s\n' "<reason>" > /tmp/merge-note.md
gh pr comment <pr> --body-file /tmp/merge-note.md
```

### Before any door is on

Run these on the first consumer during shadow, before any door is set to
`on`, and record each result here. A failed check blocks the first `on`
and goes back to the owner.

1. **Path detection.** `GET /installation/repositories` must separate the
   two token kinds (specification §7, D-36). With the fleet's App
   installation token: `GH_TOKEN=<app token> gh api 'installation/repositories?per_page=1'`
   succeeds. With a user token: the same call fails, and `gh api user`
   succeeds. This is also the deferred check 4.23 of the plan: the
   real-token path check, with a real App token and a real user token.
   A fleet answer marked `path=fleet` and a fallback answer marked
   `path=fallback` on real pull requests confirm it end to end.
2. **An App-token merge starts the consumer's workflows** (PRD FR-19). In
   a test repository with a door `on`, let the fleet merge one pull
   request, then list the runs for the merge commit:
   `gh api "repos/<owner>/<test repo>/actions/runs?head_sha=<merge sha>" --jq '.workflow_runs[].name'`.
   Expected: the same default-branch workflows an owner's merge starts.
3. **No workflow runs `evaluate` with `GITHUB_TOKEN`** (D-71): search the
   consumer's `.github/workflows/` for `merge-gate`; expected: no match.
4. **`fleet_app` matches the fleet's comment author** (D-51): § Steps 7.
5. **A red run after a gate merge sets the hold** (D-92). In the test
   repository of check 2, after a gate merge, let a default-branch run on
   the merge commit fail. Expected: the `merge-hold` label appears on the
   hold issue and the hold comment, starting `<!-- merge-gate-hold:v1`, is
   posted on the merged pull request:
   `gh api repos/<owner>/<test repo>/issues/<hold issue> --jq '[.labels[].name]'`.
   If neither appears, the fleet dropped the run: read the `workflow_run`
   endpoint's delivery log (§ Steps 6). Clear the hold afterwards (§ Steps 11).

| Check                                   | Date | By  | Evidence (links, output) | Result |
| --------------------------------------- | ---- | --- | ------------------------ | ------ |
| 1. Path detection, App token            |      |     |                          |        |
| 1. Path detection, user token (4.23)    |      |     |                          |        |
| 2. App-token merge starts workflows     |      |     |                          |        |
| 3. No `GITHUB_TOKEN` run of `evaluate`  |      |     |                          |        |
| 4. `fleet_app` matches the author       |      |     |                          |        |
| 5. Red run after a gate merge sets hold |      |     |                          |        |

### 10. Switch a door on, or off

To switch a door on: the checks above are recorded as passed, and the
owner has read the door's score. Open a pull request that sets its mode
to `"on"`; the owner merges it. From then on a request through that door
that meets every condition is merged by the gate with a merge commit at
the head commit, and the head branch is deleted when it is in the same
repository; a fork's branch is kept.

To switch a door off, or back to shadow: a pull request that sets the
mode to `"off"` or `"shadow"`. It takes effect at the next evaluation
after it merges, because the gate reads the file from the default branch
each time.

### 11. Clear a merge hold

The fleet runs `after-run` after a red default-branch run. When the commit
was a gate merge, it adds the `merge-hold` label to the hold issue,
reopens the issue if it was closed, and comments once on the merged pull
request with the run's link. From then on every request fails `hold`. The
comment names the first failing condition, in the order files, state,
checks, review, hold, request, so a request is answered `not-merged: hold`
(or `would-not-merge: hold`) only when every condition before `hold`
passes. The gate never clears a hold and never reverts.

1. Open the run from the hold comment and find why it failed.
2. Fix or revert by an ordinary pull request that the owner merges, or
   decide that the failure is unrelated (then post `/merge unrelated` on
   the gate's pull request).
3. Clear the hold by removing the label, and keep the issue open and pinned.

```bash
gh issue edit <hold issue> --remove-label merge-hold
```

Closing the issue also clears the hold (specification §5.5), and the gate
reopens it on the next hold, so closing is not wrong; removing the label
keeps the pinned issue where everyone finds it.

The owner or the coordinator may also set a hold by hand the same way,
with `--add-label merge-hold`. In parallel lanes the coordinator, danny,
does not: the owner sets it (D-93).

### 12. Run the local fallback

The fallback is the same command the fleet runs, run by a session with a
user token. It acts only through the documentation door, and only when
the fleet is silent or broken:

- the newest request has had no trusted answer for `fleet_silence_minutes`
  (30 by default); or
- the fleet's answer is a `v1` `error` answer marked `path=fleet`.

It never acts after any other answer, so it never acts after a refusal.

```bash
pnpm exec dev-tasks merge-gate evaluate <pr> --repo <owner>/<repo>
```

It prints exactly one JSON line on stdout:

```text
{"marker":"merge-gate:v1","cli":"<version>","outcome":"would-merge","door":"documentation","sha":"<head>","path":"fallback","condition":null,"detail":"every condition holds at <sha7>"}
```

The condition results and other notes go to stderr.

| Outcome   | What to do                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wait`    | The fleet is not silent yet; `detail` gives the minutes left. Run it again later.                                                                                                                                   |
| `nothing` | Nothing to answer: no gate, a door `off`, already answered, not a docs door, no request from an account with write permission, or a `rules` refusal (condition `rules`), which the fallback prints and never posts. |
| any other | The fallback posted its answer, marked `local fallback`, as the fleet would.                                                                                                                                        |

Exit codes: `0` answered or nothing to do; `1` an error of its own, where
the JSON line still states the outcome; `2` invalid usage; `11` `gh` is
missing or no token works. Run it once per request. Never run it with
`GITHUB_TOKEN` (§ Limits).

### 13. Parallel-lanes repositories

In a repository run with `parallel-lanes`, the coordinator, danny, asks
the gate; workers never do. danny asks when `.dev-tasks/merge-gate.json`
exists on `main`, unless it parses and every door in it is `off`, so an
invalid file is still asked and its `rules` refusal reaches the owner. danny
neither posts `/merge` nor runs the fallback while the `production-infra`
lock is held or `main` is red; the fallback waits until both clear and
never runs after a refusal (D-88). danny does not ask about danny's own
pull requests (D-90), and reports a merge without a gate comment only for
a pull request danny asked about (D-91). The rules are in
`.claude/skills/parallel-lanes/references/lifecycle.md` § L5 and
`references/coordinator.md` § The merge gate.

## Verification

- The rules file is valid on the default branch: on an up-to-date checkout,
  `pnpm exec dev-tasks merge-gate init` prints
  `.dev-tasks/merge-gate.json already exists; nothing changed.` and nothing
  on stderr.
- A door is in `shadow`: a `/merge <head sha>` request on a pull request
  gets one comment starting `<!-- merge-gate:v1` with outcome
  `would-merge`, `would-not-merge` or `no-door`. A `would-merge` or
  `would-not-merge` comment ends with the score line; a `no-door` comment
  has no score line. Its author is `<fleet_app>[bot]`, or a user with
  write permission for `path=fallback`.
- A door is `on`: a gate merge has a `merged` comment and a merge commit
  whose parent is the evaluated head commit.
- A hold is clear: `gh api repos/<owner>/<repo>/issues/<hold issue> --jq '[.state, [.labels[].name]]'`
  shows `"open"` without `merge-hold`.

## Rollback

- **A door:** one pull request setting its mode to `"off"` (or back to
  `"shadow"`). It applies from the next evaluation after it merges.
- **The whole gate:** set every door to `"off"`, or delete
  `.dev-tasks/merge-gate.json` by pull request (no file is no gate), and
  disable the fleet's two rules.
- **A gate merge cannot be taken back by the gate.** Revert it with an
  ordinary pull request that the owner merges. The gate never reverts.
- The hold issue and the label can stay; an open issue without the label
  holds nothing.

## Escalation

The owner decides every mode change and every hold that is not cleared
after diagnosis. When the gate misbehaves, collect:

- the JSON line (`cli` gives the version that answered), and stderr, which
  lists each condition's result;
- the gate comment, or its absence, with the request's comment link;
- the rules file on the default branch;
- for the fleet path, the fleet's run record in the fleet panel.

Gate behaviour goes to `llipe/dev-tasks` as an issue. Fleet routing, the
App, or a fleet job that never answered goes to
`llipe/dev-tasks-agent-fleet`. A merged pull request with no gate comment
goes to the owner at once, when the gate was asked about it: a `/merge`
request was posted on it, or a JSON line said `merged` (D-74, D-91). An
owner merge of a pull request nobody asked about is not reported.
