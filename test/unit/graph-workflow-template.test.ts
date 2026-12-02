/**
 * Contract checks for the dependency-graph refresh workflow template
 * (S-217, issue #365): `templates/workflows/graph.yml` and the default
 * `templates/repo-knowledge/graphifyignore`.
 *
 * Test-plan cases (L1): TC-217-01 … TC-217-08, TC-217-22, TC-217-24,
 * TC-217-25, TC-217-27, plus the RF-08 guard (build only from the default
 * branch, close a stale graph PR). The behaviour of the steps themselves
 * is exercised by test/integration/graph-workflow.test.ts, which runs them
 * against test/fixtures/graph-repo/.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const ROOT = resolve(import.meta.dirname, "../..");
const WORKFLOW = "templates/workflows/graph.yml";
const IGNORE_TEMPLATE = "templates/repo-knowledge/graphifyignore";

const PR_BRANCH = "chore/graph-refresh";
const PR_TITLE = "chore(graph): refresh dependency graph";

/** The D-18 default ignore patterns, in order. */
const D18_PATTERNS = [
  "**/tests/**",
  "**/test/**",
  "**/__tests__/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.spec.ts",
  "**/test_*.py",
  "**/fixtures/**",
];

interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface Job {
  env?: Record<string, unknown>;
  steps?: Step[];
  permissions?: unknown;
}

type Doc = Record<string, unknown> & {
  jobs?: Record<string, Job>;
  permissions?: Record<string, unknown>;
  concurrency?: unknown;
  env?: Record<string, unknown>;
};

function read(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf-8");
}

function load(): Doc {
  return parseYaml(read(WORKFLOW)) as Doc;
}

/** YAML 1.1 readers turn a bare `on:` into `true`; accept either key. */
function triggers(doc: Doc): Record<string, unknown> {
  return ((doc.on ?? doc.true) as Record<string, unknown> | undefined) ?? {};
}

function steps(doc: Doc): Step[] {
  const jobs = Object.values(doc.jobs ?? {});
  expect(jobs.length, "graph.yml should define a single job").toBe(1);
  return jobs[0].steps ?? [];
}

function job(doc: Doc): Job {
  return Object.values(doc.jobs ?? {})[0];
}

function stepById(doc: Doc, id: string): Step {
  const step = steps(doc).find((s) => s.id === id);
  expect(step, `graph.yml has no step with id '${id}'`).toBeDefined();
  return step!;
}

function runBlocks(doc: Doc): string[] {
  return steps(doc)
    .map((s) => s.run)
    .filter((r): r is string => typeof r === "string");
}

/** Shell lines of every run block, comments dropped. */
function shellLines(doc: Doc): string[] {
  return runBlocks(doc)
    .flatMap((r) => r.split("\n"))
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

/** The text a run block writes between `<<'GRAPHIFYIGNORE'` and its terminator. */
function embeddedIgnore(doc: Doc): string | undefined {
  for (const run of runBlocks(doc)) {
    const match = run.match(
      /<<-?\s*'GRAPHIFYIGNORE'[^\n]*\n([\s\S]*?)\n\s*GRAPHIFYIGNORE\s*(\n|$)/,
    );
    if (match) return match[1];
  }
  return undefined;
}

describe("graph.yml — files present and parseable", () => {
  it("ships the workflow template and the ignore template", () => {
    expect(existsSync(resolve(ROOT, WORKFLOW)), `missing ${WORKFLOW}`).toBe(true);
    expect(existsSync(resolve(ROOT, IGNORE_TEMPLATE)), `missing ${IGNORE_TEMPLATE}`).toBe(true);
  });

  it("parses as a YAML mapping with a single job", () => {
    const doc = load();
    expect(doc).toBeTypeOf("object");
    expect(steps(doc).length).toBeGreaterThan(0);
  });
});

describe("graph.yml — TC-217-01/02 pinned install and code-only commands (FR-28)", () => {
  it("installs graphifyy[sql]==0.9.120 with pipx, and nothing unpinned", () => {
    const lines = shellLines(load());
    const installs = lines.filter((l) => /graphifyy/.test(l));
    expect(installs.length, "exactly one line installs graphifyy").toBe(1);
    expect(installs[0]).toMatch(/^pipx install\b/);
    expect(installs[0]).toContain('"graphifyy[sql]==0.9.120"');
    for (const line of lines) {
      expect(line, "no other pip/pipx install").not.toMatch(
        /\b(pip|pip3|pipx)\s+install\b(?!.*"graphifyy\[sql\]==0\.9\.120")/,
      );
    }
  });

  it("pins the Python version the install runs on (D-31)", () => {
    const setup = steps(load()).find((s) => s.uses?.startsWith("actions/setup-python@"));
    expect(setup, "graph.yml must set up a pinned Python").toBeDefined();
    expect(String(setup!.with?.["python-version"])).toMatch(/^3\.1[1-4]$/);
  });

  it("runs extract --code-only --no-viz, then cluster-only --no-viz", () => {
    const extract = stepById(load(), "extract").run ?? "";
    const cluster = stepById(load(), "cluster").run ?? "";
    expect(extract).toMatch(/graphify extract \. --code-only --no-viz/);
    expect(cluster).toMatch(/graphify cluster-only \. --no-viz/);
    const ids = steps(load()).map((s) => s.id);
    expect(ids.indexOf("extract")).toBeLessThan(ids.indexOf("cluster"));
  });

  it("sets GRAPHIFY_BACKEND=none and GRAPHIFY_QUERY_LOG_DISABLE=1 for every step", () => {
    const env = job(load()).env ?? {};
    expect(env.GRAPHIFY_BACKEND).toBe("none");
    expect(String(env.GRAPHIFY_QUERY_LOG_DISABLE)).toBe("1");
  });

  it("starts each extraction from a clean output folder (D-31)", () => {
    const extract = stepById(load(), "extract").run ?? "";
    expect(extract.indexOf("rm -rf graphify-out")).toBeGreaterThan(-1);
    expect(extract.indexOf("rm -rf graphify-out")).toBeLessThan(
      extract.indexOf("graphify extract"),
    );
  });
});

describe("graph.yml — TC-217-03 no LLM and no secret (D-09)", () => {
  it("names no secret other than the workflow token", () => {
    const raw = read(WORKFLOW);
    const secrets = [...raw.matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]);
    for (const name of secrets) expect(name).toBe("GITHUB_TOKEN");
  });

  it("names no LLM provider variable and no backend other than none", () => {
    const raw = read(WORKFLOW);
    expect(raw).not.toMatch(/\b(ANTHROPIC|OPENAI|AWS|BEDROCK|GEMINI|GOOGLE)_[A-Z_]+/);
    expect(raw).not.toMatch(/bedrock/i);
    for (const m of raw.matchAll(/--backend[ =](\S+)/g)) expect(m[1]).toBe("none");
  });

  it("keeps every ${{ }} expression out of run blocks (no script injection)", () => {
    for (const run of runBlocks(load())) expect(run).not.toContain("${{");
  });
});

describe("graph.yml — TC-217-04/05/25 outputs, change check, commit", () => {
  it("copies only graph.json and GRAPH_REPORT.md into docs/graph/", () => {
    const copy = stepById(load(), "copy").run ?? "";
    expect(copy).toMatch(/cp\s+graphify-out\/graph\.json\s+docs\/graph\/graph\.json/);
    expect(copy).toMatch(/cp\s+graphify-out\/GRAPH_REPORT\.md\s+docs\/graph\/GRAPH_REPORT\.md/);
    const copies = [...copy.matchAll(/\bcp\b[^\n]*/g)];
    expect(copies.length, "only the two outputs are copied").toBe(2);
  });

  it("decides on graph.json only, after git add --intent-to-add", () => {
    const check = stepById(load(), "check").run ?? "";
    const ita = check.search(/git add (--intent-to-add|-N) -- docs\/graph\/graph\.json/);
    const diff = check.search(/git diff --quiet HEAD -- docs\/graph\/graph\.json/);
    expect(ita, "check step must intent-to-add graph.json").toBeGreaterThan(-1);
    expect(diff, "check step must diff graph.json against HEAD").toBeGreaterThan(ita);
    expect(check).not.toMatch(/GRAPH_REPORT/);
    expect(check).not.toMatch(/graphifyignore/);
  });

  it("ignores only graphify's top-level built_at_commit provenance in the comparison", () => {
    const check = stepById(load(), "check").run ?? "";
    const dels = [...check.matchAll(/del\(([^)]*)\)/g)].map((m) => m[1]);
    expect(dels.length).toBeGreaterThan(0);
    for (const field of dels) expect(field).toBe(".built_at_commit");
  });

  it("commits graph.json, GRAPH_REPORT.md and .graphifyignore together, nothing else", () => {
    const commit = stepById(load(), "commit").run ?? "";
    expect(commit).not.toMatch(/git add\s+(-A|--all|\.)(\s|$)/);
    expect(commit).not.toMatch(/graphify-out/);
    const adds = commit
      .split("\n")
      .filter((l) => /^\s*git add\b/.test(l))
      .join(" ");
    expect(adds).toContain("docs/graph/graph.json");
    expect(adds).toContain("docs/graph/GRAPH_REPORT.md");
    expect(adds).toContain(".graphifyignore");
    expect(commit).toMatch(/git commit\b[^\n]*-m\s+"chore\(graph\): refresh dependency graph"/);
  });
});

describe("graph.yml — TC-217-06/27 branch, push and PR (FR-29, BR-4)", () => {
  it("rebuilds chore/graph-refresh from the built default-branch commit", () => {
    const commit = stepById(load(), "commit").run ?? "";
    expect(commit).toMatch(/git checkout -B chore\/graph-refresh HEAD\b/);
  });

  it("pushes only the chore/graph-refresh refspec, and force only there", () => {
    const pushes = shellLines(load()).filter((l) => /\bgit push\b/.test(l));
    expect(pushes.length, "graph.yml must push the PR branch").toBeGreaterThan(0);
    for (const push of pushes) {
      expect(push).toMatch(/\bgit push (--force|--force-with-lease) origin chore\/graph-refresh$/);
      expect(push).not.toMatch(/\bmain\b|\bHEAD\b|DEFAULT_BRANCH|default_branch/);
    }
  });

  it("never merges and never pushes to the default branch", () => {
    const raw = read(WORKFLOW);
    expect(raw).not.toMatch(/gh pr merge/);
    expect(raw).not.toMatch(/git push[^\n]*\$\{?DEFAULT_BRANCH/);
  });

  it("creates a PR only when none is open from chore/graph-refresh", () => {
    const pr = stepById(load(), "pr").run ?? "";
    expect(pr).toMatch(/gh pr list --head chore\/graph-refresh --state open/);
    const create = pr.match(/gh pr create[^\n]*/);
    expect(create, "pr step must create a PR").not.toBeNull();
    expect(create![0]).toContain(`--title "${PR_TITLE}"`);
    expect(create![0]).toContain(`--head ${PR_BRANCH}`);
    expect(create![0]).toContain('--base "$DEFAULT_BRANCH"');
    expect(create![0]).toContain("--body-file");
    expect(pr.indexOf("gh pr list")).toBeLessThan(pr.indexOf("gh pr create"));
  });

  it("runs commit and PR only when graph.json changed", () => {
    const doc = load();
    for (const id of ["commit", "pr"]) {
      expect(stepById(doc, id).if).toMatch(/steps\.check\.outputs\.changed == 'true'/);
    }
  });
});

describe("graph.yml — RF-08 default branch only; stale PR closed", () => {
  it("guards every graph step on the run being on the default branch", () => {
    const doc = load();
    const guard = stepById(doc, "guard").run ?? "";
    expect(guard).toMatch(/GITHUB_REF_NAME/);
    expect(guard).toMatch(/::notice/);
    const ids = steps(doc).map((s) => s.id);
    expect(ids.indexOf("guard"), "guard runs before the install").toBeLessThan(
      ids.indexOf("install"),
    );
    for (const step of steps(doc)) {
      if (step.id === "guard" || step.uses?.startsWith("actions/checkout@")) continue;
      expect(step.if, `step '${step.id ?? step.name}' is not guarded`).toMatch(
        /steps\.(guard|extract|check)\.outputs\./,
      );
    }
  });

  it("closes an open graph PR when graph.json matches the default branch again", () => {
    const stale = stepById(load(), "stale");
    expect(stale.if).toMatch(/steps\.check\.outputs\.changed == 'false'/);
    expect(stale.run).toMatch(/gh pr list --head chore\/graph-refresh --state open/);
    expect(stale.run).toMatch(/gh pr close\b/);
  });
});

describe("graph.yml — DF-04 no graph produced", () => {
  it("logs a notice and continues with exit 0 when graphify writes no graph.json", () => {
    const extract = stepById(load(), "extract").run ?? "";
    expect(extract).toMatch(/::notice/);
    expect(extract).toMatch(/graph=false/);
    const doc = load();
    for (const id of ["cluster", "copy", "check"]) {
      expect(stepById(doc, id).if).toMatch(/steps\.extract\.outputs\.graph == 'true'/);
    }
  });
});

describe("graph.yml — TC-217-07 triggers (FR-30)", () => {
  it("runs weekly on one fixed day, on dispatch, and on push to the default branch", () => {
    const on = triggers(load());
    const schedule = on.schedule as Array<{ cron: string }>;
    expect(schedule).toHaveLength(1);
    const fields = schedule[0].cron.trim().split(/\s+/);
    expect(fields).toHaveLength(5);
    expect(fields[2], "day-of-month must be *").toBe("*");
    expect(fields[3], "month must be *").toBe("*");
    expect(fields[4], "one fixed day of the week").toMatch(/^[0-6]$/);
    expect(Object.keys(on)).toContain("workflow_dispatch");
    const push = on.push as { branches?: string[]; "paths-ignore"?: string[] };
    expect(push.branches).toEqual(["main"]);
    expect(push["paths-ignore"]).toEqual(["docs/**", "**/*.md"]);
    expect(Object.keys(on).sort()).toEqual(["push", "schedule", "workflow_dispatch"]);
  });
});

describe("graph.yml — TC-217-08 permissions and concurrency", () => {
  it("asks for exactly contents: write and pull-requests: write", () => {
    const doc = load();
    expect(doc.permissions).toEqual({ contents: "write", "pull-requests": "write" });
    expect(job(doc).permissions, "no job-level permission override").toBeUndefined();
  });

  it("serialises runs in the graph-refresh group without cancelling", () => {
    expect(load().concurrency).toEqual({ group: "graph-refresh", "cancel-in-progress": false });
  });

  it("pins every action to a version", () => {
    for (const step of steps(load())) {
      if (!step.uses) continue;
      expect(step.uses, `action ${step.uses} is not pinned`).toMatch(/@(v\d[\w.-]*|[0-9a-f]{40})$/);
    }
  });
});

describe("graphifyignore — TC-217-24 default patterns and D-20 write-if-absent", () => {
  it("contains exactly the D-18 patterns", () => {
    const patterns = read(IGNORE_TEMPLATE)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));
    expect(patterns).toEqual(D18_PATTERNS);
  });

  it("graph.yml embeds the template byte-for-byte and writes it only when absent", () => {
    const doc = load();
    const ignore = stepById(doc, "ignore").run ?? "";
    expect(ignore).toMatch(/if \[ ! -e \.graphifyignore \]/);
    expect(embeddedIgnore(doc), "graph.yml carries no GRAPHIFYIGNORE heredoc").toBeDefined();
    expect(`${embeddedIgnore(doc)}\n`).toBe(read(IGNORE_TEMPLATE));
  });
});

describe("bundle-manifest.json — TC-217-22", () => {
  const manifest = JSON.parse(read("bundle-manifest.json")) as {
    managed_paths: Array<{ path: string; pattern: string; recursive?: boolean }>;
  };

  function covered(relPath: string): boolean {
    return manifest.managed_paths.some((entry) => {
      if (!relPath.startsWith(`${entry.path}/`)) return false;
      const rest = relPath.slice(entry.path.length + 1);
      if (entry.pattern === "*") return entry.recursive === true || !rest.includes("/");
      return rest === entry.pattern;
    });
  }

  for (const relPath of [WORKFLOW, IGNORE_TEMPLATE]) {
    it(`ships ${relPath}`, () => {
      expect(covered(relPath), `${relPath} not covered by bundle-manifest.json`).toBe(true);
    });
  }

  it("describes the graph workflow and the ignore template in the manifest", () => {
    const describe = (path: string) =>
      (manifest.managed_paths.find((p) => p.path === path) as { description?: string })
        ?.description ?? "";
    expect(describe("templates/workflows")).toMatch(/graph/i);
    expect(describe("templates/repo-knowledge")).toMatch(/graphifyignore/);
  });
});

describe(".github/workflows/graph-template.yml — the fixture CI job (2.1, TC-217-23)", () => {
  const CI = ".github/workflows/graph-template.yml";
  const ci = () => parseYaml(read(CI)) as Doc;

  it("exists and is read-only", () => {
    expect(existsSync(resolve(ROOT, CI)), `missing ${CI}`).toBe(true);
    expect(ci().permissions).toEqual({ contents: "read" });
  });

  it("runs on pull requests that touch the template, the fixture or the test", () => {
    const pr = triggers(ci()).pull_request as { paths?: string[] };
    for (const path of [
      WORKFLOW,
      IGNORE_TEMPLATE,
      "test/fixtures/graph-repo/**",
      "test/integration/graph-workflow.test.ts",
      CI,
    ]) {
      expect(pr.paths, `pull_request.paths misses ${path}`).toContain(path);
    }
  });

  it("installs the same graphify pin and requires it in the fixture test", () => {
    const lines = shellLines(ci());
    expect(lines.some((l) => /^pipx install\b.*"graphifyy\[sql\]==0\.9\.120"/.test(l))).toBe(true);
    const run = steps(ci()).find((s) => s.run?.includes("test/integration/graph-workflow.test.ts"));
    expect(run, "no step runs the fixture test").toBeDefined();
    expect(String(run!.env?.GRAPH_FIXTURE_REQUIRE_GRAPHIFY)).toBe("1");
  });

  it("lints the template and itself with a pinned actionlint", () => {
    const lint = shellLines(ci()).find((l) => /actionlint/.test(l));
    expect(lint, "no actionlint step").toBeDefined();
    expect(lint).toMatch(/actionlint-py==\d+\.\d+\.\d+/);
    expect(lint).toContain(WORKFLOW);
    expect(lint).toContain(CI);
  });

  it("pins every action to a version", () => {
    for (const step of steps(ci())) {
      if (!step.uses) continue;
      expect(step.uses).toMatch(/@(v\d[\w.-]*|[0-9a-f]{40})$/);
    }
  });
});

describe("graph.yml — S-217 audit rework", () => {
  it("D-2: run blocks use `shell: bash` (pipefail) so a pipe never hides graphify's exit code", () => {
    const doc = load() as Doc & { defaults?: { run?: { shell?: string } } };
    expect(doc.defaults?.run?.shell).toBe("bash");
    for (const step of steps(doc)) {
      expect((step as Step & { shell?: string }).shell, `step ${step.id} overrides the shell`).toBe(
        undefined,
      );
    }
  });

  it("D-9: checkout does not persist the token", () => {
    const checkout = steps(load()).find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("D-9: the token reaches only the guard, close, commit and PR steps", () => {
    const doc = load();
    expect(job(doc).env ?? {}).not.toHaveProperty("GH_TOKEN");
    expect(doc.env ?? {}).not.toHaveProperty("GH_TOKEN");
    expect(read(WORKFLOW)).not.toMatch(/GITHUB_TOKEN:/);
    const withToken = steps(doc)
      .filter((s) => s.env && "GH_TOKEN" in s.env)
      .map((s) => s.id)
      .sort();
    expect(withToken).toEqual(["commit", "guard", "pr", "stale"]);
    for (const id of ["install", "ignore", "extract", "cluster", "copy", "check"]) {
      expect(stepById(doc, id).run ?? "").not.toMatch(/GH_TOKEN|GITHUB_TOKEN|github\.token/);
    }
  });

  it("D-9: the push authenticates inside the commit step only, never through argv", () => {
    const commit = stepById(load(), "commit").run ?? "";
    expect(commit).toMatch(/GIT_CONFIG_KEY_0="http\.https:\/\/github\.com\/\.extraheader"/);
    expect(commit).not.toMatch(/git -c [^\n]*extraheader/);
    expect(commit).not.toMatch(/remote set-url/);
  });

  it("D-6: the commit step skips the force-push when chore/graph-refresh already carries this graph", () => {
    const commit = stepById(load(), "commit").run ?? "";
    expect(commit).toMatch(/git fetch[^\n]*origin chore\/graph-refresh/);
    expect(commit).toMatch(/del\(\.built_at_commit\)/);
    expect(commit).toMatch(/pushed=false/);
    expect(commit.indexOf("pushed=false")).toBeLessThan(commit.indexOf("git checkout -B"));
  });
});
