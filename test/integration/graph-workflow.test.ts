/**
 * Runs the script steps of `templates/workflows/graph.yml` against the
 * fixture repository `test/fixtures/graph-repo/` (S-217, issue #365).
 *
 * The workflow's `run:` blocks are executed in order, with `if:` conditions
 * evaluated from the step outputs they write to `$GITHUB_OUTPUT`, exactly as
 * a runner would. What the runner provides is simulated:
 *
 * - `actions/checkout` → a clone of a local bare `origin` whose `main` holds
 *   the fixture; pushes land in that bare repository, so the test can assert
 *   what the default branch and `chore/graph-refresh` hold afterwards.
 * - `actions/setup-python` and the `pipx install` step → skipped; `graphify`
 *   comes from `PATH`.
 * - `gh` → a stub that records its arguments and answers `gh pr list` from
 *   `GH_STUB_OPEN_PR`.
 *
 * Two suites:
 *
 * 1. **Decision logic** with a stub `graphify` whose `graph.json` is a pure
 *    function of the code files and whose `GRAPH_REPORT.md` changes on every
 *    run (the generation-date churn the change check must ignore). Always
 *    runs.
 * 2. **Real graphify** (`graphifyy[sql]==0.9.120`). Runs when `graphify` on
 *    `PATH` reports that version; skipped otherwise, unless
 *    `GRAPH_FIXTURE_REQUIRE_GRAPHIFY=1` — set by the `graph-template` CI job,
 *    where a missing graphify is a failure, not a skip.
 *
 * Test-plan cases: TC-217-09 … TC-217-15, TC-217-26, TC-217-27 (branch
 * rebuild), TC-217-29, and the RF-08 resolution.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const ROOT = resolve(import.meta.dirname, "../..");
const WORKFLOW = resolve(ROOT, "templates/workflows/graph.yml");
const IGNORE_TEMPLATE = resolve(ROOT, "templates/repo-knowledge/graphifyignore");
const FIXTURE = resolve(ROOT, "test/fixtures/graph-repo");
const PIN = "0.9.120";

interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  shell?: string;
  env?: Record<string, unknown>;
}

interface Defaults {
  run?: { shell?: string };
}

interface Workflow {
  defaults?: Defaults;
  jobs: Record<string, { env?: Record<string, unknown>; defaults?: Defaults; steps: Step[] }>;
}

/** Values the runner would substitute for the `${{ }}` contexts graph.yml uses. */
const CONTEXT_VALUES: Record<string, string> = {
  "github.event.repository.default_branch": "main",
  "github.token": "stub-token",
};

/**
 * The command GitHub runs a `run:` block with on Linux, from the step's
 * `shell`, else the job's then the workflow's `defaults.run.shell`. With no
 * shell set at all GitHub uses `bash -e {0}` — no pipefail — and the harness
 * must too, or a lost exit code in a pipe goes unnoticed (S-217 audit D-2).
 */
function githubShell(shell: string | undefined): string[] {
  switch (shell) {
    case undefined:
      return ["bash", "-e"];
    case "bash":
      return ["bash", "--noprofile", "--norc", "-eo", "pipefail"];
    case "sh":
      return ["sh", "-e"];
    default:
      if (!shell.includes("{0}")) throw new Error(`unsupported shell: ${shell}`);
      return shell.replace("{0}", "").trim().split(/\s+/);
  }
}

// ---------------------------------------------------------------------------
// Stubs
// ---------------------------------------------------------------------------

const GH_STUB = `#!/usr/bin/env bash
# Records every call; answers 'gh pr list' from GH_STUB_OPEN_PR.
printf '%s\\n' "$*" >> "$GH_STUB_LOG"
printf '%s\\n' "\${GH_TOKEN:+set}" >> "$GH_STUB_LOG.token"
case "$1 $2" in
  "pr list") [ -n "\${GH_STUB_OPEN_PR:-}" ] && printf '%s\\n' "$GH_STUB_OPEN_PR"; exit 0 ;;
  "pr create") echo "https://github.com/owner/fixture/pull/99"; exit 0 ;;
  *) exit 0 ;;
esac
`;

/**
 * A stand-in for graphify: graph.json depends only on the code files plus,
 * like graphify 0.9.120, a top-level `built_at_commit` with the checkout's
 * HEAD (so every new commit differs by that field); GRAPH_REPORT.md carries a
 * nanosecond stamp (so it differs on every run). Mirrors real graphify on an
 * empty corpus: no graph.json and exit 1.
 */
const GRAPHIFY_STUB = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GRAPHIFY_STUB_LOG"
printf '%s\\n' "\${GH_TOKEN:+set}\${GITHUB_TOKEN:+set}" >> "$GRAPHIFY_STUB_LOG.token"
mkdir -p graphify-out
case "$1" in
  extract)
    files=$(find . -path ./.git -prune -o -path ./graphify-out -prune -o -path ./docs -prune -o \\
      -type f \\( -name '*.py' -o -name '*.sql' \\) -print | LC_ALL=C sort)
    if [ -z "$files" ]; then echo "graph is empty"; exit 1; fi
    {
      printf '{"graph":{"schema_version":1,"graphify_version":"stub"},"nodes":['
      sep=""
      for f in $files; do
        printf '%s{"source_file":"%s","hash":"%s"}' "$sep" "\${f#./}" "$(sha256sum "$f" | cut -c1-16)"
        sep=","
      done
      printf '],"built_at_commit":"%s"}\\n' "$(git rev-parse HEAD)"
    } > graphify-out/graph.json ;;
  cluster-only)
    [ -f graphify-out/graph.json ] || { echo "no graph found"; exit 1; }
    printf '# Graph Report (%s)\\n' "$(date +%s%N)" > graphify-out/GRAPH_REPORT.md ;;
  *) echo "unexpected graphify call: $*"; exit 2 ;;
esac
`;

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cmd: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  const result = spawnSync(cmd[0], cmd.slice(1), { cwd, env, encoding: "utf-8" });
  if (result.status !== 0) {
    throw new Error(
      `${cmd.join(" ")} failed (${result.status}):\n${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout.trim();
}

const GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
};

function git(cwd: string, ...args: string[]): string {
  return sh(["git", ...args], cwd, GIT_ENV);
}

interface Sandbox {
  dir: string;
  origin: string;
  seed: string;
}

/**
 * A bare `origin` whose `main` holds `files` (the fixture by default), and a
 * seed clone used to make "merged" changes on main between workflow runs.
 */
function sandbox(
  populate: (seed: string) => void = (seed) => cpSync(FIXTURE, seed, { recursive: true }),
): Sandbox {
  const dir = mkdtempSync(join(tmpdir(), "graph-workflow-"));
  scratch.push(dir);
  const origin = join(dir, "origin.git");
  const seed = join(dir, "seed");
  sh(["git", "init", "--bare", "-b", "main", origin], dir, GIT_ENV);
  mkdirSync(seed);
  git(seed, "init", "-b", "main");
  populate(seed);
  git(seed, "add", "-A");
  git(seed, "commit", "--allow-empty", "-m", "chore: seed fixture");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "origin", "main");
  return { dir, origin, seed };
}

/** Change `main` the way a merged PR would: commit in the seed clone and push. */
function onMain(box: Sandbox, change: (seed: string) => void, message: string): void {
  git(box.seed, "pull", "--ff-only", "origin", "main");
  change(box.seed);
  git(box.seed, "add", "-A");
  git(box.seed, "commit", "-m", message);
  git(box.seed, "push", "origin", "main");
}

/** Merge the graph PR: fast-forward main to chore/graph-refresh. */
function mergeGraphPr(box: Sandbox): void {
  git(box.seed, "pull", "--ff-only", "origin", "main");
  git(box.seed, "fetch", "origin", "chore/graph-refresh");
  git(box.seed, "merge", "--ff-only", "FETCH_HEAD");
  git(box.seed, "push", "origin", "main");
}

function remoteRef(box: Sandbox, ref: string): string | null {
  const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
    cwd: box.origin,
    env: GIT_ENV,
    encoding: "utf-8",
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

interface RunOptions {
  graphify: "stub" | "real";
  refName?: string;
  openPr?: string;
  /** Runs in the fresh checkout before the workflow steps (e.g. delete a file). */
  beforeSteps?: (work: string) => void;
}

interface RunResult {
  work: string;
  log: string;
  ran: string[];
  outputs: Record<string, Record<string, string>>;
  gh: string[];
  graphifyCalls: string[];
  /** Per call: "set" when GH_TOKEN was visible to the gh stub. */
  ghTokens: string[];
  /** Per call: non-empty when GH_TOKEN or GITHUB_TOKEN was visible to graphify. */
  graphifyTokens: string[];
}

/** Resolve one env value: a literal, a known context, or an earlier step's output. */
function resolveValue(value: string, outputs: RunResult["outputs"]): string {
  if (!value.includes("${{")) return value;
  const m = value.match(/^\$\{\{\s*([\w.-]+)\s*\}\}$/);
  if (!m) throw new Error(`unsupported expression: ${value}`);
  const step = m[1].match(/^steps\.([\w-]+)\.outputs\.([\w-]+)$/);
  if (step) return outputs[step[1]]?.[step[2]] ?? "";
  if (!(m[1] in CONTEXT_VALUES)) throw new Error(`no simulated value for ${m[1]}`);
  return CONTEXT_VALUES[m[1]];
}

function loadWorkflow(): {
  env: Record<string, string>;
  steps: Step[];
  shellFor: (step: Step) => string[];
} {
  const doc = parseYaml(readFileSync(WORKFLOW, "utf-8")) as Workflow;
  const job = Object.values(doc.jobs)[0];
  const env: Record<string, string> = {};
  for (const [key, raw] of Object.entries(job.env ?? {})) env[key] = resolveValue(String(raw), {});
  const shellFor = (step: Step) =>
    githubShell(step.shell ?? job.defaults?.run?.shell ?? doc.defaults?.run?.shell);
  return { env, steps: job.steps, shellFor };
}

/** Evaluate the `if:` forms graph.yml uses: `steps.<id>.outputs.<k> == '<v>'` joined by `&&`. */
function condition(expr: string | undefined, outputs: RunResult["outputs"]): boolean {
  if (!expr) return true;
  return expr
    .replace(/^\$\{\{\s*|\s*\}\}$/g, "")
    .split("&&")
    .every((clause) => {
      const m = clause.trim().match(/^steps\.([\w-]+)\.outputs\.([\w-]+)\s*==\s*'([^']*)'$/);
      if (!m) throw new Error(`unsupported if: expression: ${expr}`);
      return (outputs[m[1]]?.[m[2]] ?? "") === m[3];
    });
}

/** Step-level env, resolved the way the runner would. */
function stepEnv(step: Step, outputs: RunResult["outputs"]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, raw] of Object.entries(step.env ?? {}))
    env[key] = resolveValue(String(raw), outputs);
  return env;
}

function runWorkflow(box: Sandbox, options: RunOptions): RunResult {
  const { env: jobEnv, steps, shellFor } = loadWorkflow();
  const runDir = mkdtempSync(join(box.dir, "run-"));
  const work = join(runDir, "work");
  const bin = join(runDir, "bin");
  const runnerTemp = join(runDir, "runner-temp");
  mkdirSync(bin);
  mkdirSync(runnerTemp);
  sh(["git", "clone", "--quiet", "--branch", "main", box.origin, work], runDir, GIT_ENV);

  const ghLog = join(runDir, "gh.log");
  const graphifyLog = join(runDir, "graphify.log");
  for (const log of [ghLog, graphifyLog, `${ghLog}.token`, `${graphifyLog}.token`]) {
    writeFileSync(log, "");
  }
  writeFileSync(join(bin, "gh"), GH_STUB);
  chmodSync(join(bin, "gh"), 0o755);
  if (options.graphify === "stub") {
    writeFileSync(join(bin, "graphify"), GRAPHIFY_STUB);
    chmodSync(join(bin, "graphify"), 0o755);
  }
  options.beforeSteps?.(work);

  const result: RunResult = {
    work,
    log: "",
    ran: [],
    outputs: {},
    gh: [],
    graphifyCalls: [],
    ghTokens: [],
    graphifyTokens: [],
  };
  steps.forEach((step, index) => {
    const id = step.id ?? `step-${index}`;
    if (step.uses) return; // checkout / setup-python: simulated above
    if (!step.run) return;
    if (step.run.includes("pipx install")) return; // graphify comes from PATH
    if (!condition(step.if, result.outputs)) return;

    const outputFile = join(runDir, `output-${index}`);
    writeFileSync(outputFile, "");
    const env: NodeJS.ProcessEnv = {
      ...GIT_ENV,
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      GIT_AUTHOR_NAME: undefined,
      GIT_AUTHOR_EMAIL: undefined,
      GIT_COMMITTER_NAME: undefined,
      GIT_COMMITTER_EMAIL: undefined,
      ...jobEnv,
      ...stepEnv(step, result.outputs),
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      GITHUB_OUTPUT: outputFile,
      GITHUB_REF_NAME: options.refName ?? "main",
      GITHUB_REPOSITORY: "owner/fixture",
      GITHUB_SHA: git(work, "rev-parse", "HEAD"),
      RUNNER_TEMP: runnerTemp,
      GH_STUB_LOG: ghLog,
      GH_STUB_OPEN_PR: options.openPr ?? "",
      GRAPHIFY_STUB_LOG: graphifyLog,
    };
    const script = join(runDir, `step-${index}.sh`);
    writeFileSync(script, step.run);
    const [shellBin, ...shellArgs] = shellFor(step);
    const proc = spawnSync(shellBin, [...shellArgs, script], {
      cwd: work,
      env,
      encoding: "utf-8",
      timeout: 180_000,
    });
    result.log += `--- ${id}\n${proc.stdout}${proc.stderr}`;
    if (proc.status !== 0) {
      throw new Error(`step '${id}' exited ${proc.status}:\n${result.log}`);
    }
    result.ran.push(id);
    result.outputs[id] = Object.fromEntries(
      readFileSync(outputFile, "utf-8")
        .split("\n")
        .filter((l) => l.includes("="))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
  });
  result.gh = readFileSync(ghLog, "utf-8").split("\n").filter(Boolean);
  result.graphifyCalls = readFileSync(graphifyLog, "utf-8").split("\n").filter(Boolean);
  const lines = (path: string) => readFileSync(path, "utf-8").split("\n").slice(0, -1);
  result.ghTokens = lines(`${ghLog}.token`);
  result.graphifyTokens = lines(`${graphifyLog}.token`);
  return result;
}

function filesInCommit(box: Sandbox, ref: string): string[] {
  return sh(["git", "diff-tree", "--no-commit-id", "--name-only", "-r", ref], box.origin, GIT_ENV)
    .split("\n")
    .filter(Boolean)
    .sort();
}

function created(run: RunResult): string[] {
  return run.gh.filter((c) => c.startsWith("pr create"));
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// ---------------------------------------------------------------------------
// Suite 1: decision logic (stub graphify)
// ---------------------------------------------------------------------------

describe("graph.yml steps — decision logic (stub graphify)", () => {
  it("TC-217-12: a first run with no docs/graph/ commits the three files on chore/graph-refresh and opens one PR", () => {
    const box = sandbox();
    const mainBefore = remoteRef(box, "refs/heads/main");
    const run = runWorkflow(box, { graphify: "stub" });

    expect(run.outputs.check.changed).toBe("true");
    const branch = remoteRef(box, "refs/heads/chore/graph-refresh");
    expect(branch, "chore/graph-refresh was not pushed").not.toBeNull();
    expect(remoteRef(box, "refs/heads/main"), "main must not move").toBe(mainBefore);
    expect(remoteRef(box, "refs/heads/chore/graph-refresh^")).toBe(mainBefore);
    expect(filesInCommit(box, "refs/heads/chore/graph-refresh")).toEqual([
      ".graphifyignore",
      "docs/graph/GRAPH_REPORT.md",
      "docs/graph/graph.json",
    ]);
    expect(
      sh(
        ["git", "log", "-1", "--format=%s", "refs/heads/chore/graph-refresh"],
        box.origin,
        GIT_ENV,
      ),
    ).toBe("chore(graph): refresh dependency graph");

    const creates = created(run);
    expect(creates).toHaveLength(1);
    expect(creates[0]).toContain("--head chore/graph-refresh");
    expect(creates[0]).toContain("--base main");
    expect(creates[0]).toContain("--title chore(graph): refresh dependency graph");
  });

  it("TC-217-10/13: an unchanged codebase gives changed=false even though GRAPH_REPORT.md differs; no push, no PR", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    const branchBefore = remoteRef(box, "refs/heads/chore/graph-refresh");
    const mainBefore = remoteRef(box, "refs/heads/main");

    const run = runWorkflow(box, { graphify: "stub" });
    expect(run.outputs.check.changed).toBe("false");
    // The report did change in the workspace — and still opened nothing.
    expect(readFileSync(join(run.work, "docs/graph/GRAPH_REPORT.md"), "utf-8")).not.toBe(
      sh(["git", "show", "main:docs/graph/GRAPH_REPORT.md"], box.origin, GIT_ENV) + "\n",
    );
    expect(run.ran).not.toContain("commit");
    expect(run.ran).not.toContain("pr");
    expect(created(run)).toEqual([]);
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBe(branchBefore);
    expect(remoteRef(box, "refs/heads/main")).toBe(mainBefore);
  });

  it("TC-217-11/27: a code change rebuilds chore/graph-refresh from main HEAD (old history gone) and updates the open PR instead of opening a second", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    const staleBranch = remoteRef(box, "refs/heads/chore/graph-refresh");
    onMain(
      box,
      (seed) =>
        writeFileSync(
          join(seed, "src/inventory/pricing.py"),
          readFileSync(join(seed, "src/inventory/pricing.py"), "utf-8") +
            "\n\ndef discount(amount: int) -> int:\n    return amount // 10\n",
        ),
      "feat: add discount",
    );
    const mainHead = remoteRef(box, "refs/heads/main");

    const run = runWorkflow(box, { graphify: "stub", openPr: "7" });
    expect(run.outputs.check.changed).toBe("true");
    const branch = remoteRef(box, "refs/heads/chore/graph-refresh");
    expect(branch).not.toBe(staleBranch);
    expect(remoteRef(box, "refs/heads/chore/graph-refresh^")).toBe(mainHead);
    expect(remoteRef(box, "refs/heads/main")).toBe(mainHead);
    expect(created(run), "an open PR must be updated, not duplicated").toEqual([]);
    expect(
      run.gh.some((c) => c.startsWith("pr list --head chore/graph-refresh --state open")),
    ).toBe(true);
  });

  it("TC-217-10: a later commit with no code change differs only in built_at_commit → changed=false, no PR", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    onMain(box, (seed) => writeFileSync(join(seed, "NOTES.txt"), "not code\n"), "chore: add notes");

    const run = runWorkflow(box, { graphify: "stub" });
    const committed = JSON.parse(
      sh(["git", "show", "main:docs/graph/graph.json"], box.origin, GIT_ENV),
    ) as { built_at_commit: string };
    const fresh = JSON.parse(readFileSync(join(run.work, "docs/graph/graph.json"), "utf-8")) as {
      built_at_commit: string;
    };
    expect(fresh.built_at_commit, "the byte comparison alone would see a change").not.toBe(
      committed.built_at_commit,
    );
    expect(run.outputs.check.changed).toBe("false");
    expect(created(run)).toEqual([]);
  });

  it("TC-217-17: with the graph PR still open and no code change, chore/graph-refresh gets no new commit", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    const branchBefore = remoteRef(box, "refs/heads/chore/graph-refresh");
    expect(branchBefore).not.toBeNull();

    const run = runWorkflow(box, { graphify: "stub", openPr: "5" });
    // main still lacks the graph, so the main comparison says "changed"…
    expect(run.outputs.check.changed).toBe("true");
    // …but the open PR already carries this graph: no reset, no force-push.
    expect(run.outputs.commit.pushed).toBe("false");
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBe(branchBefore);
    expect(created(run)).toEqual([]);
  });

  it("TC-217-17: a closed-but-unmerged branch with the same graph is reused and a PR is opened again", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    const branchBefore = remoteRef(box, "refs/heads/chore/graph-refresh");
    const run = runWorkflow(box, { graphify: "stub" });
    expect(run.outputs.commit.pushed).toBe("false");
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBe(branchBefore);
    expect(created(run)).toHaveLength(1);
  });

  it("D-9: graphify never sees a token; every gh call does", () => {
    const box = sandbox();
    const run = runWorkflow(box, { graphify: "stub" });
    expect(run.graphifyCalls.length).toBeGreaterThan(0);
    expect(run.graphifyTokens.every((t) => t === "")).toBe(true);
    expect(run.ghTokens.length).toBeGreaterThan(0);
    expect(run.ghTokens.every((t) => t === "set")).toBe(true);
  });

  it("TC-217-26: a re-written .graphifyignore alone never opens a PR (DF-05)", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    onMain(box, (seed) => unlinkSync(join(seed, ".graphifyignore")), "chore: drop ignore file");

    const run = runWorkflow(box, { graphify: "stub" });
    expect(readFileSync(join(run.work, ".graphifyignore"), "utf-8")).toBe(
      readFileSync(IGNORE_TEMPLATE, "utf-8"),
    );
    expect(run.outputs.check.changed).toBe("false");
    expect(created(run)).toEqual([]);
  });

  it("TC-217-14b: an existing custom .graphifyignore is left byte-unchanged", () => {
    const custom = "# ours\nlegacy/**\n";
    const box = sandbox((seed) => {
      cpSync(FIXTURE, seed, { recursive: true });
      writeFileSync(join(seed, ".graphifyignore"), custom);
    });
    const run = runWorkflow(box, { graphify: "stub" });
    expect(readFileSync(join(run.work, ".graphifyignore"), "utf-8")).toBe(custom);
    expect(filesInCommit(box, "refs/heads/chore/graph-refresh")).toEqual([
      "docs/graph/GRAPH_REPORT.md",
      "docs/graph/graph.json",
    ]);
  });

  it("TC-217-15b: no code files → notice, exit 0, no commit, no push, no PR (DF-04)", () => {
    const box = sandbox((seed) => writeFileSync(join(seed, "README.md"), "# docs only\n"));
    const run = runWorkflow(box, { graphify: "stub" });
    expect(run.outputs.extract.graph).toBe("false");
    expect(run.log).toMatch(/::notice[^\n]*no graph\.json/i);
    expect(run.ran).not.toContain("check");
    expect(run.ran).not.toContain("commit");
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBeNull();
    expect(run.gh).toEqual([]);
  });

  it("RF-08: a dispatch on a non-default ref builds nothing and pushes nothing", () => {
    const box = sandbox();
    const run = runWorkflow(box, { graphify: "stub", refName: "feature/x" });
    expect(run.outputs.guard.run).toBe("false");
    expect(run.log).toMatch(/::notice[^\n]*default branch/i);
    expect(run.graphifyCalls).toEqual([]);
    expect(run.gh).toEqual([]);
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBeNull();
  });

  it("RF-08: when graph.json matches main again, an open stale graph PR is closed", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    const run = runWorkflow(box, { graphify: "stub", openPr: "12" });
    expect(run.outputs.check.changed).toBe("false");
    const closes = run.gh.filter((c) => c.startsWith("pr close"));
    expect(closes).toHaveLength(1);
    expect(closes[0]).toMatch(/^pr close 12\b/);
    expect(created(run)).toEqual([]);
  });

  it("RF-08: with no open graph PR and no change, nothing is closed", () => {
    const box = sandbox();
    runWorkflow(box, { graphify: "stub" });
    mergeGraphPr(box);
    const run = runWorkflow(box, { graphify: "stub" });
    expect(run.gh.filter((c) => c.startsWith("pr close"))).toEqual([]);
  });

  it("fails the run when graphify exits non-zero after writing a graph", () => {
    const box = sandbox();
    expect(() =>
      runWorkflow(box, {
        graphify: "stub",
        beforeSteps: (work) => {
          // A graphify that writes a graph and still fails must not be treated as "no code".
          const failing = `#!/usr/bin/env bash\nmkdir -p graphify-out\necho '{}' > graphify-out/graph.json\nexit 3\n`;
          const bin = join(work, "..", "bin", "graphify");
          writeFileSync(bin, failing);
          chmodSync(bin, 0o755);
        },
      }),
    ).toThrow(/step 'extract' exited/);
    expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Suite 2: real graphify
// ---------------------------------------------------------------------------

function realGraphifyAvailable(): boolean {
  const probe = spawnSync("graphify", ["--version"], { encoding: "utf-8" });
  return probe.status === 0 && probe.stdout.includes(PIN);
}

const REQUIRE = process.env.GRAPH_FIXTURE_REQUIRE_GRAPHIFY === "1";
const HAVE_GRAPHIFY = realGraphifyAvailable();

describe("graph.yml steps — real graphify is present when required", () => {
  it.runIf(REQUIRE)(`graphify ${PIN} is on PATH`, () => {
    expect(
      HAVE_GRAPHIFY,
      `GRAPH_FIXTURE_REQUIRE_GRAPHIFY=1 but graphify ${PIN} is not on PATH`,
    ).toBe(true);
  });
});

describe.skipIf(!HAVE_GRAPHIFY)(`graph.yml steps — real graphify ${PIN} on the fixture`, () => {
  interface GraphJson {
    graph: { schema_version: number; graphify_version: string };
    nodes: Array<{ source_file?: string; label?: string }>;
  }

  const readGraph = (work: string): GraphJson =>
    JSON.parse(readFileSync(join(work, "docs/graph/graph.json"), "utf-8")) as GraphJson;

  it(
    "TC-217-10: after the graph PR merges, a non-code commit gives changed=false (built_at_commit ignored)",
    { timeout: 180_000 },
    () => {
      const box = sandbox();
      runWorkflow(box, { graphify: "real" });
      mergeGraphPr(box);
      onMain(
        box,
        (seed) => writeFileSync(join(seed, "NOTES.txt"), "not code\n"),
        "chore: add notes",
      );
      const run = runWorkflow(box, { graphify: "real" });
      expect(run.outputs.check.changed).toBe("false");
      expect(created(run)).toEqual([]);
    },
  );

  it(
    "TC-217-09/14a/15a: writes docs/graph/graph.json (schema 1, pinned version) and GRAPH_REPORT.md; ignore patterns and SQL honoured",
    { timeout: 180_000 },
    () => {
      const box = sandbox();
      const run = runWorkflow(box, { graphify: "real" });
      const graph = readGraph(run.work);
      expect(graph.graph.schema_version).toBe(1);
      expect(graph.graph.graphify_version).toBe(PIN);
      expect(existsSync(join(run.work, "docs/graph/GRAPH_REPORT.md"))).toBe(true);

      const sources = [...new Set(graph.nodes.map((n) => n.source_file ?? ""))].filter(Boolean);
      expect(
        sources.some((s) => s.endsWith(".sql")),
        "no node from a .sql file ([sql] extra)",
      ).toBe(true);
      for (const source of sources) {
        expect(source, "a node comes from an ignored path").not.toMatch(
          /(^|\/)(tests?|__tests__|fixtures)\/|(^|\/)test_[^/]*\.py$|\.(test|spec)\.tsx?$/,
        );
      }
      expect(run.outputs.check.changed).toBe("true");
    },
  );

  it(
    "TC-217-29: two clean runs give a byte-identical graph.json (D-31)",
    { timeout: 180_000 },
    () => {
      const box = sandbox();
      const first = runWorkflow(box, { graphify: "real", refName: "main" });
      const second = runWorkflow(box, { graphify: "real", refName: "main" });
      const a = sha256(join(first.work, "docs/graph/graph.json"));
      const b = sha256(join(second.work, "docs/graph/graph.json"));
      console.log(`TC-217-29 graph.json sha256: run 1 ${a}, run 2 ${b}`);
      expect(a).toBe(b);
    },
  );

  it(
    "TC-217-10/11: no change → changed=false; an added function and import → changed=true with the new node",
    { timeout: 240_000 },
    () => {
      const box = sandbox();
      runWorkflow(box, { graphify: "real" });
      mergeGraphPr(box);

      const unchanged = runWorkflow(box, { graphify: "real" });
      expect(unchanged.outputs.check.changed).toBe("false");
      expect(created(unchanged)).toEqual([]);

      onMain(
        box,
        (seed) =>
          writeFileSync(
            join(seed, "src/inventory/report.py"),
            '"""Added by TC-217-11."""\n\nfrom src.inventory.orders import Order\n\n\ndef monthly_report(order: Order) -> str:\n    return f"{order.sku}: {order.amount()}"\n',
          ),
        "feat: add monthly report",
      );
      const changed = runWorkflow(box, { graphify: "real" });
      expect(changed.outputs.check.changed).toBe("true");
      const labels = readGraph(changed.work).nodes.map((n) => n.label ?? "");
      expect(labels.some((l) => l.includes("monthly_report"))).toBe(true);
    },
  );

  it(
    "TC-217-17: an open, unmerged graph PR gets no new commit on a run with no code change",
    { timeout: 180_000 },
    () => {
      const box = sandbox();
      runWorkflow(box, { graphify: "real" });
      const branchBefore = remoteRef(box, "refs/heads/chore/graph-refresh");
      const run = runWorkflow(box, { graphify: "real", openPr: "5" });
      expect(run.outputs.commit.pushed).toBe("false");
      expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBe(branchBefore);
      expect(created(run)).toEqual([]);
    },
  );

  it(
    "TC-217-15b: a repository with no code files → notice, exit 0, no PR",
    { timeout: 120_000 },
    () => {
      const box = sandbox((seed) => writeFileSync(join(seed, "README.md"), "# docs only\n"));
      const run = runWorkflow(box, { graphify: "real" });
      expect(run.outputs.extract.graph).toBe("false");
      expect(run.gh).toEqual([]);
      expect(remoteRef(box, "refs/heads/chore/graph-refresh")).toBeNull();
    },
  );
});
