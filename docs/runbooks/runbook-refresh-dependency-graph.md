---
name: runbook-refresh-dependency-graph
trigger: The "Refresh dependency graph" workflow failed, opened a graph PR that needs CI before merging, or the graph needs a new graphify version, a different ignore list, or a size fix; in dev-tasks, the "Graph template" check failed.
owner: technical-writer
last_verified: 2026-12-02
related:
  [
    "templates/workflows/graph.yml",
    "templates/repo-knowledge/graphifyignore",
    "templates/repo-knowledge/runbook-refresh-dependency-graph.md",
    ".github/workflows/graph-template.yml",
  ]
---

# Refresh the dependency graph

`.github/workflows/graph.yml` regenerates `docs/graph/graph.json` and
`docs/graph/GRAPH_REPORT.md` with graphify in code-only mode — no LLM, no
secret — and proposes them in one pull request titled
`chore(graph): refresh dependency graph` from the branch `chore/graph-refresh`.
It runs weekly, on manual dispatch, and on every push to the default branch
that touches something other than `docs/**` or Markdown.

Blast radius: the workflow writes only to `chore/graph-refresh`, a branch it
owns and force-pushes, and to the one graph PR. It never pushes to the default
branch and never merges. A bad run costs a red check or an unwanted PR, both
reversible by closing them.

In dev-tasks this file documents the template `templates/workflows/graph.yml`
and its fixture check `.github/workflows/graph-template.yml`. The
`repo-knowledge` skill's "Install the graph workflow" procedure installs the
workflow as `.github/workflows/graph.yml` in a consumer repository, together
with `templates/repo-knowledge/runbook-refresh-dependency-graph.md` under this
same name. Everything up to "Maintaining the template in dev-tasks" is that
consumer runbook word for word (`test/unit/graph-runbook.test.ts` keeps the
two in step), so paths below are as a consumer repository sees them.

## Preconditions

- **Actions may open pull requests.** In Settings → Actions → General →
  Workflow permissions, "Allow GitHub Actions to create and approve pull
  requests" is on. Without it the PR step fails with `GitHub Actions is not
permitted to create or approve pull requests`. In an organisation the
  setting must also be allowed at organisation level.
- **Workflow token can write.** The workflow requests `contents: write` and
  `pull-requests: write` in its own `permissions` block, which takes
  precedence over the repository's default workflow permissions. The checkout
  does not keep the token (`persist-credentials: false`), and only the steps
  that call `gh` or push receive it; graphify's install and extraction never
  see it.
- **`graphify-out/` is ignored.** `.gitignore` lists `graphify-out/`, so a
  local graphify run never ends up in a commit.
- **The default branch is named in the trigger.** `on.push.branches` in
  `graph.yml` lists the default branch (`main` in the template).
- For local reproduction: Python 3.12 and `pipx`, or any Python from 3.11.5 up
  to (not including) 3.15 in a virtual environment.

## Steps

### How a run decides

1. **Default branch only.** The graph is built only from the default branch.
   A manual dispatch on any other branch logs the notice "Graph not built" and
   does nothing, because the PR branch is always rebuilt on the default
   branch and a graph from another branch would not match it.
2. **Install and extract.** `pipx install "graphifyy[sql]==0.9.120"`, then
   `graphify extract . --code-only --no-viz` and
   `graphify cluster-only . --no-viz`, with `GRAPHIFY_BACKEND=none` and
   `GRAPHIFY_QUERY_LOG_DISABLE=1`. `.graphifyignore` is written first, from
   the dev-tasks default, only when the repository has none.
3. **Copy.** `graphify-out/graph.json` and `graphify-out/GRAPH_REPORT.md` are
   copied to `docs/graph/`. Nothing else from `graphify-out/` is committed.
4. **Decide on `graph.json` only.** The run compares the new `graph.json`
   with the one on the default branch. A first run, with no `docs/graph/` yet,
   counts as a change. `GRAPH_REPORT.md` carries a generation date and a new
   `.graphifyignore` changes nothing by itself, so neither opens a PR alone.
   graphify writes the commit it was built from into `graph.json` as the
   top-level field `built_at_commit`; that field differs on every commit, so
   the comparison leaves it out. The file is committed exactly as graphify
   wrote it.
5. **On a change:** if `chore/graph-refresh` already carries this
   `graph.json` (again ignoring `built_at_commit`) — a graph PR that has not
   been merged yet — nothing is pushed, so a run with no code change adds no
   commit to an open PR. Otherwise the branch is reset to the commit the graph
   was built from, one commit with `docs/graph/graph.json`,
   `docs/graph/GRAPH_REPORT.md` and `.graphifyignore` is added, and the branch
   is force-pushed. If a graph PR is already open from that branch it now
   shows the new commit; otherwise one is opened. There is never a second PR.
6. **With no change:** nothing is pushed. If an older graph PR is still open,
   the run closes the open graph PR with a comment, because the default
   branch already carries the same graph.
7. **No code at all:** graphify writes no `graph.json` when there is nothing
   to extract. The run logs the notice "No graph" and ends green with no PR.

Runs share the concurrency group `graph-refresh` with
`cancel-in-progress: false`: a running run is never cancelled, and at most one
more run waits behind it. When a third run is queued, GitHub cancels the run
that was waiting and keeps the newer one, which builds from the newer commit.
Either way only one run works at a time, so two runs cannot race into two
pushes or two PRs.

### Run it now

```bash
gh workflow run graph.yml --ref <default-branch>
gh run watch "$(gh run list --workflow graph.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

### Run CI on a graph PR

The graph PR is opened with the workflow's `GITHUB_TOKEN`. Events created
with `GITHUB_TOKEN` do not trigger other workflows, so CI does not start on
the graph PR by itself, and a required check stays "Expected — Waiting for
status to be reported". To run CI, do one of:

- Close and reopen the PR from the web UI or with
  `gh pr close <pr> && gh pr reopen <pr>`: the reopen is your event, not the
  token's, so `pull_request` workflows run.
- Push an empty commit as yourself:
  `git fetch origin chore/graph-refresh && git switch chore/graph-refresh && git commit --allow-empty -m "ci: run checks" && git push origin chore/graph-refresh`.
  A later graph run that finds a different graph rebuilds the branch and
  drops that commit, which is intended; a run that finds the same graph
  leaves it in place.

A graph PR that changes only `docs/graph/` does not trigger another graph run
when it merges (`paths-ignore`). The first one also adds `.graphifyignore`,
so its merge starts one more run; that run finds `graph.json` unchanged and
opens nothing.

### Edit `.graphifyignore`

`.graphifyignore` belongs to the repository after the first run; the
workflow never overwrites it. It uses `.gitignore` syntax. The default
excludes tests and fixtures (`**/tests/**`, `**/test/**`, `**/__tests__/**`,
`**/*.test.ts`, `**/*.test.tsx`, `**/*.spec.ts`, `**/test_*.py`,
`**/fixtures/**`), which roughly halves a typical graph; relations from tests
to code are not shown. To change what the graph covers, edit the file in a
normal PR. Once it merges, the next run rebuilds the graph and, if
`graph.json` changed, opens or updates the graph PR. To check the effect
first, run graphify locally (see "Reproduce a run locally") and compare node
counts.

### A graph over 15 MiB

A viewer may refuse a `graph.json` larger than 15 MiB (15,728,640 bytes), and
a large file makes every graph PR heavy. Check the size:

```bash
stat -c %s docs/graph/graph.json   # macOS: stat -f %z
```

To bring it down, exclude more from `.graphifyignore`, starting with
generated code, vendored code, migrations history, and large example or
benchmark folders. graphify output is committed unmodified, so the ignore
file is the only lever. Re-run locally until the size is under the limit,
then merge the ignore change and let the workflow regenerate the graph.

### Raise the pin

Raising the pin means changing the graphify version in `graph.yml`, which
installs `graphifyy[sql]==0.9.120` today.

1. On a feature branch, change `0.9.120` in the install line of
   `.github/workflows/graph.yml` to the new exact version (never a range).
2. Reproduce a run locally with the new version and check that
   `graph.json` still has `graph.schema_version == 1`. A viewer that reads the
   graph checks this field.
3. Check that the new version still prints "graph is empty" and writes no
   `graph.json` on a folder with no code, because the "No code at all" rule
   relies on that message.
4. Check that two clean runs on the same checkout give a byte-identical
   `graph.json` (delete `graphify-out/` between them). If they do not, every
   run will open or update the graph PR.
5. Open a PR. Expect the first graph run after the merge to open a graph PR
   even with no code change, because the version is recorded in `graph.json`.

### Reproduce a run locally

```bash
python3 -m venv /tmp/graphify-venv
/tmp/graphify-venv/bin/pip install "graphifyy[sql]==0.9.120"
rm -rf graphify-out
GRAPHIFY_BACKEND=none GRAPHIFY_QUERY_LOG_DISABLE=1 /tmp/graphify-venv/bin/graphify extract . --code-only --no-viz
GRAPHIFY_BACKEND=none GRAPHIFY_QUERY_LOG_DISABLE=1 /tmp/graphify-venv/bin/graphify cluster-only . --no-viz
jq '{schema: .graph.schema_version, version: .graph.graphify_version, nodes: (.nodes | length), links: (.links | length)}' graphify-out/graph.json
```

### A failed run

Open the run and read the failed step:

```bash
gh run list --workflow graph.yml --limit 5
gh run view <run-id> --log-failed
```

- **Install graphify** fails: PyPI or the pinned version is unreachable, or
  the Python version is outside graphify's range. Re-run once; if it fails
  again, reproduce the install locally.
- **Extract the code graph** fails with `graphify failed`: graphify exited
  non-zero for a reason other than "no code". Reproduce locally with the
  same pin; a parse error usually names the file. Exclude the file in
  `.graphifyignore` if it cannot be parsed, or raise the pin if a newer
  version fixes it.
- **Commit on chore/graph-refresh and push** fails: the token cannot push.
  Check the workflow permissions and that no branch protection rule or
  ruleset covers `chore/graph-refresh`.
- **Open or update the graph PR** fails with "not permitted to create or
  approve pull requests": turn on the Actions PR setting in Preconditions.
  The branch was already pushed, so after fixing the setting re-run the
  failed job: `gh run rerun <run-id> --failed`.

### Maintaining the template in dev-tasks

- **The fixture check.** `.github/workflows/graph-template.yml` ("Graph
  template") runs on pull requests that touch the template, the default
  ignore file, `test/fixtures/graph-repo/` or the fixture test. It lints both
  workflows with a pinned `actionlint` (which runs `shellcheck` on every
  `run:` block on the hosted runner), installs the same graphify pin, and runs
  `test/integration/graph-workflow.test.ts` with
  `GRAPH_FIXTURE_REQUIRE_GRAPHIFY=1`, so a missing graphify fails instead of
  skipping. That test executes the template's `run:` blocks in order against
  a clone of the fixture with a local bare `origin` and a stub `gh`, and
  asserts the decisions above: first run opens one PR, an unchanged tree and
  a report-only or ignore-only difference open none, a code change rebuilds
  the branch on the default-branch head, a non-default ref builds nothing, an
  outdated open PR is closed, and two clean runs give a byte-identical
  `graph.json`.
- **Locally.** `pnpm run validate` runs the same test with a stub graphify
  (the real-graphify cases skip). To run the real cases:

  ```bash
  python3 -m venv /tmp/graphify-venv
  /tmp/graphify-venv/bin/pip install "graphifyy[sql]==0.9.120" actionlint-py==1.7.12.25
  PATH=/tmp/graphify-venv/bin:$PATH GRAPH_FIXTURE_REQUIRE_GRAPHIFY=1 \
    pnpm exec vitest run test/integration/graph-workflow.test.ts
  PATH=/tmp/graphify-venv/bin:$PATH actionlint templates/workflows/graph.yml .github/workflows/graph-template.yml
  ```

- **Raising the pin in the template** follows "Raise the pin" above, with
  three more places to change in the same PR: the install line in
  `.github/workflows/graph-template.yml`, `PIN` in
  `test/integration/graph-workflow.test.ts`, and the install assertions in
  `test/unit/graph-workflow-template.test.ts`.
- **The default ignore list** lives twice by design: in
  `templates/repo-knowledge/graphifyignore` and in the heredoc of the
  template's "Write .graphifyignore if absent" step (a consumer repository has
  no dev-tasks templates at run time). A unit test fails when they differ.

## Verification

```bash
gh run list --workflow graph.yml --limit 1
gh pr list --head chore/graph-refresh --state open
```

The last run is green. When the code changed since the last merged graph,
there is exactly one open PR from `chore/graph-refresh`, based on the default
branch, whose single commit touches only `docs/graph/graph.json`,
`docs/graph/GRAPH_REPORT.md` and, on the first run, `.graphifyignore`. When
nothing changed, there is no open graph PR. In both cases the default branch
has no commit from the workflow.

## Rollback

The workflow never writes to the default branch, so there is nothing to
revert there. To discard a graph PR, close it; the next run that finds a
change rebuilds `chore/graph-refresh` from scratch. To undo a merged graph,
revert the merge commit in a normal PR; the next run proposes the current
graph again. To stop the workflow, disable it with
`gh workflow disable graph.yml` (re-enable with `gh workflow enable graph.yml`),
or remove `.github/workflows/graph.yml` in a PR. A pin raise is undone by
reverting its PR.

## Escalation

When a run fails in a way that does not reproduce locally with the same pin
and Python version, collect the run URL, the output of
`gh run view <run-id> --log-failed`, the local reproduction output, and the
graphify version, and open an issue against the repository that installed the
workflow. For a graphify bug, report it upstream with the smallest input that
reproduces it.
