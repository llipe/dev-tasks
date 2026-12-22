/**
 * S-004 (#375) at Layer 2: the real binary runs `dev-tasks merge-gate
 * evaluate` against the fake `gh` (`test/fixtures/merge-gate/fake-gh/gh`),
 * placed alone with a `node` symlink on a purpose-built `PATH` (TESTING,
 * PATH assumptions). Comment times are set relative to the real clock: the
 * CLI reads no clock from the environment (D-54). Every result about tokens
 * and permissions is verified against a double only; real GitHub is MN-1.
 *
 * Acceptance criteria of S-004 to named scenarios (MC ids of the test plan):
 * - AC-1 path from the credential: "MC-9 fleet", "MC-9 fallback", "MC-9 neither", "MC-29", "MC-10"
 * - AC-2 rules from the default branch: "MC-11"
 * - AC-3 no rules file: "MC-12"
 * - AC-4 merge: "MC-14"
 * - AC-5 shadow: "MC-16"
 * - AC-6 rules-file pull request: "MC-17"
 * - AC-7 rejected merge, failed delete: "MC-18", "MC-19"
 * - AC-8 mergeable re-read: in process, `evaluate.test.ts` "mergeable re-read" (D-54)
 * - AC-9 error comment, every page: "MC-21", "MC-22"
 * - AC-10 permission endpoint: "MC-34"
 * - AC-11 race re-read, already merged: "race", "already merged"
 * - AC-12 --repo default: "MC-43"
 * - AC-13 no environment variable: "MC-10"
 * - AC-14 one JSON line: every scenario (`oneLine`), "MC-23"
 * - AC-15 fork branch kept: "MC-24"
 *
 * S-005 (#376) end to end: "MC-44, E2E-2" (the score over earlier verdicts
 * on three pull requests, the scan's `since`), "MC-45" (own door only),
 * "D-54 spawned" (a `gh` that cannot run still prints one JSON line), and
 * "D-74 spawned" (a post that keeps failing after a merge: exit 1, still `merged`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseGateComment } from "#core/merge-gate/comment.js";
import {
  argv,
  baseRules,
  buildScenario,
  type Call,
  fail,
  FLEET,
  HEAD,
  minutesAgo,
  ok,
  pages,
  recorded,
  REPO,
  request,
  type ScanComment,
  type Scenario,
  type ScenarioOptions,
} from "./helpers/gh-scenario.js";

vi.setConfig({ testTimeout: 120_000 });

const ROOT = resolve(import.meta.dirname, "../../..");
const TSX_CLI = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");
const BIN = resolve(ROOT, "bin/dev-tasks.ts");
const FAKE_GH = resolve(ROOT, "test/fixtures/merge-gate/fake-gh/gh");
const VERSION = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf-8")) as { version: string }
).version;
const KEYS = ["marker", "cli", "outcome", "door", "sha", "path", "condition", "detail"];

let tmp: string;
let cwd: string;
let pathDir: string;
let ghLog: string;
let calls: Call[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-evaluate-cli-"));
  cwd = join(tmp, "repo");
  pathDir = join(tmp, "bin");
  ghLog = join(tmp, "gh.log");
  mkdirSync(cwd);
  mkdirSync(pathDir);
  copyFileSync(FAKE_GH, join(pathDir, "gh"));
  symlinkSync(process.execPath, join(pathDir, "node"));
  calls = [];
});

/** MC-15, MC-25, MC-30: what no scenario may ever call. */
afterEach(() => {
  for (const c of calls) {
    const line = c.argv.join(" ");
    expect(c.argv[0] === "api" || line === argv.repoView, line).toBe(true);
    expect(line).not.toMatch(/squash|rebase|admin|\bpr merge\b/);
    expect(line).not.toMatch(/(^| )(-f|-F|--field|--raw-field) body=|--body/);
    expect(line).not.toMatch(
      /-X (PATCH|PUT) .*contents|labels|-X PATCH|pulls\?state=|\.diff|\.patch/,
    );
    expect(line).not.toMatch(/-X POST repos\/[^ ]+\/pulls( |$)/);
    if (/contents\//.test(line)) expect(line).toBe(argv.rules());
    if (/-X POST/.test(line)) expect(c.argv).toContain("--input");
  }
  rmSync(tmp, { recursive: true, force: true });
});

interface Result {
  stdout: string;
  stderr: string;
  exitCode: number;
  calls: Call[];
  posts: string[];
}

function run(scenario: Scenario | null, args: string[], env: Record<string, string> = {}): Result {
  const file = join(tmp, "scenario.json");
  if (scenario !== null) writeFileSync(file, JSON.stringify(scenario));
  rmSync(ghLog, { force: true });
  const r = spawnSync(process.execPath, [TSX_CLI, BIN, ...args], {
    cwd,
    encoding: "utf-8",
    timeout: 60_000,
    env: {
      HOME: process.env.HOME ?? tmp,
      PATH: pathDir,
      TSX_TSCONFIG_PATH: resolve(ROOT, "tsconfig.json"),
      FAKE_GH_SCENARIO: file,
      FAKE_GH_LOG: ghLog,
      ...env,
    },
  });
  if (r.error !== undefined) throw r.error;
  calls = existsSync(ghLog)
    ? readFileSync(ghLog, "utf-8")
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => JSON.parse(l) as Call)
    : [];
  const posts = calls
    .filter((c) => c.argv.includes("-X") && c.argv.includes("POST"))
    .map((c) => (JSON.parse(c.input!) as { body: string }).body);
  return { stdout: r.stdout, stderr: r.stderr, exitCode: r.status ?? -1, calls, posts };
}

const evaluate = (scenario: Scenario, env: Record<string, string> = {}) =>
  run(scenario, ["merge-gate", "evaluate", "12", "--repo", REPO], env);

/** AC-14: exactly one line on stdout, a JSON object with exactly the eight keys. */
function oneLine(r: Result): Record<string, unknown> {
  expect(r.stdout.endsWith("\n"), r.stderr).toBe(true);
  const lines = r.stdout.slice(0, -1).split("\n");
  expect(lines.length, r.stdout).toBe(1);
  const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
  expect(Object.keys(parsed)).toEqual(KEYS);
  expect(parsed.marker).toBe("merge-gate:v1");
  expect(parsed.cli).toBe(VERSION);
  return parsed;
}

const keys = (r: Result) => r.calls.map((c) => c.argv.join(" "));
const has = (r: Result, pattern: RegExp) => keys(r).filter((k) => pattern.test(k));
const now = () => Date.now();
const scenario = (o: ScenarioOptions = {}) =>
  buildScenario({ comments: [request(minutesAgo(now(), 1))], ...o });

describe("dev-tasks merge-gate evaluate (S-004)", () => {
  it("MC-14, MC-23, E2E-1: documentation on, all hold: merge at the head sha, branch deleted, one merged comment", () => {
    const r = evaluate(scenario());
    expect(r.exitCode, r.stderr).toBe(0);
    expect(oneLine(r)).toEqual({
      marker: "merge-gate:v1",
      cli: VERSION,
      outcome: "merged",
      door: "documentation",
      sha: HEAD,
      path: "fleet",
      condition: null,
      detail: expect.any(String),
    });
    expect(has(r, /pulls\/12\/merge/)).toEqual([argv.merge()]);
    expect(has(r, /-X DELETE/)).toEqual([argv.deleteRef()]);
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toEqual({
      known: true,
      version: 1,
      marker: { request: 9001, door: "documentation", sha: HEAD, outcome: "merged", path: "fleet" },
    });
    expect(r.stderr).toMatch(/files: pass/);
  });

  it("MC-9 fallback: a user token is the fallback path", () => {
    const s = buildScenario({ token: "user", comments: [request(minutesAgo(now(), 31))] });
    const r = evaluate(s);
    expect(oneLine(r)).toMatchObject({ outcome: "merged", path: "fallback" });
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { path: "fallback" } });
    expect(keys(r).slice(0, 2)).toEqual([argv.installation, argv.user]);
  });

  it("MC-9 neither: both identity calls fail: exit 11, nothing on stdout, nothing posted", () => {
    const r = evaluate(scenario({ token: "none" }));
    expect(r.exitCode).toBe(11);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/not authenticated/);
    expect(keys(r)).toEqual([argv.installation, argv.user]);
  });

  it("MC-29: no gh on PATH: exit 11, nothing on stdout", () => {
    rmSync(join(pathDir, "gh"));
    const r = evaluate(scenario());
    expect(r.exitCode).toBe(11);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/gh is not installed/);
  });

  it.each([
    [["--path", "fleet"]],
    [["--fleet"]],
    [["--admin"]],
    [["--squash"]],
    [["--json"]],
    [["--force"]],
  ])("MC-10, MC-42: evaluate 12 %j exits 2 before any call", (extra) => {
    const r = run(scenario(), ["merge-gate", "evaluate", "12", ...extra]);
    expect(r.exitCode).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/Usage: dev-tasks merge-gate/);
    expect(r.calls).toEqual([]);
  });

  it.each([
    [["merge-gate", "evaluate"]],
    [["merge-gate", "evaluate", "abc"]],
    [["merge-gate", "evaluate", "0"]],
    [["merge-gate", "evaluate", "12", "13"]],
    [["merge-gate", "evaluate", "12", "--repo", "not a repo"]],
    [["merge-gate", "evaluate", "12", "--repo"]],
  ])("MC-42: %j exits 2 with an empty call log", (args) => {
    const r = run(scenario(), args);
    expect(r.exitCode).toBe(2);
    expect(r.calls).toEqual([]);
  });

  it("MC-10, AC-13: no environment variable selects the path, the clock or the delay", () => {
    const s = buildScenario({ token: "user", comments: [request(minutesAgo(now(), 10))] });
    const r = evaluate(s, {
      MERGE_GATE_PATH: "fleet",
      DEV_TASKS_PATH: "fleet",
      GITHUB_ACTIONS: "true",
      DEV_TASKS_NOW: "2099-01-01T00:00:00Z",
      MERGE_GATE_NOW: "2099-01-01T00:00:00Z",
      MERGE_GATE_RETRY_DELAY_MS: "0",
    });
    expect(oneLine(r)).toMatchObject({ outcome: "wait", path: "fallback" });
    expect(r.posts).toEqual([]);
  });

  it("MC-11, E2E-4: the rules are read from the default branch only", () => {
    const r = evaluate(scenario());
    expect(has(r, /contents\//)).toEqual([argv.rules()]);
    expect(keys(r).join("\n")).not.toContain("ref=docs/guide");
    expect(keys(r).join("\n")).not.toContain(`ref=${HEAD}`);
  });

  it.each(["app", "user"] as const)(
    "MC-12, E2E-3: no rules file (%s token): nothing, exit 0, no comment",
    (token) => {
      const r = evaluate(scenario({ token, rules: null }));
      expect(r.exitCode).toBe(0);
      expect(oneLine(r)).toMatchObject({ outcome: "nothing", sha: null, door: null });
      expect(r.posts).toEqual([]);
      expect(has(r, /-X/)).toEqual([]);
    },
  );

  it("MC-13: rules contents 500: exit 1, outcome error, never no gate", () => {
    const r = evaluate(scenario({ rules: fail(500) }));
    expect(r.exitCode).toBe(1);
    expect(oneLine(r)).toMatchObject({ outcome: "error" });
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it.each([
    ["would-merge", {}],
    [
      "would-not-merge",
      { checkRunPages: [[{ name: "test", status: "in_progress", conclusion: null }]] },
    ],
  ])("MC-16: documentation shadow, %s: one comment, no merge call", (outcome, extra) => {
    const rules = baseRules();
    (rules.doors as { documentation: { mode: string } }).documentation.mode = "shadow";
    const r = evaluate(scenario({ rules, ...extra }));
    expect(oneLine(r)).toMatchObject({ outcome });
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome } });
    expect(has(r, /pulls\/12\/merge|-X DELETE/)).toEqual([]);
  });

  it("MC-17, E2E-4: a pull request that changes the rules file gets no-door, no merge", () => {
    const r = evaluate(scenario({ files: [".dev-tasks/merge-gate.json", "docs/a.md"] }));
    expect(oneLine(r)).toMatchObject({ outcome: "no-door", condition: "files" });
    expect(r.posts[0]).toContain(".dev-tasks/merge-gate.json");
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it.each([
    ["405", fail(405, recorded("merge-405")), "Pull Request is not mergeable"],
    ["409", fail(409, recorded("merge-409")), "Head branch was modified"],
  ])(
    "MC-18: merge %s: not-merged: state with GitHub's message, no delete",
    (_n, merge, message) => {
      const r = evaluate(scenario({ merge }));
      expect(r.exitCode).toBe(0);
      expect(oneLine(r)).toMatchObject({ outcome: "not-merged", condition: "state" });
      expect(r.posts[0]).toContain(message);
      expect(has(r, /-X DELETE/)).toEqual([]);
    },
  );

  it("MC-19: the branch delete fails: reported in the comment, still merged", () => {
    const r = evaluate(scenario({ deleteRef: fail(422, recorded("ref-delete-422")) }));
    expect(r.exitCode).toBe(0);
    expect(oneLine(r)).toMatchObject({ outcome: "merged" });
    expect(r.posts[0]).toContain("Reference does not exist");
  });

  it("MC-21, E2E-11: check runs 500: an error comment, exit 1, no merge", () => {
    const s = scenario();
    s.responses[argv.checkRuns()] = fail(500);
    const r = evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(oneLine(r)).toMatchObject({ outcome: "error", path: "fleet" });
    expect(parseGateComment(r.posts[0])).toMatchObject({
      marker: { outcome: "error", path: "fleet" },
    });
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it("MC-22: files 502 after the request was identified: an error comment, exit 1", () => {
    const s = scenario();
    s.responses[argv.files()] = fail(502);
    const r = evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.posts.length).toBe(1);
  });

  it("MC-22: comments 500 before the request was identified: no comment, exit 1", () => {
    const s = scenario();
    s.responses[argv.comments()] = fail(500);
    const r = evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(oneLine(r)).toMatchObject({ outcome: "error" });
    expect(r.posts).toEqual([]);
  });

  it("MC-22 statuses: an error on page 2 of the combined status is an error, never no checks", () => {
    const s = scenario();
    s.responses[argv.status()] = {
      stdout: '{"state":"success","statuses":[]}',
      stderr: "gh: Server Error (HTTP 502)\n",
      exitCode: 1,
    };
    const r = evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it("MC-24: a head branch in a fork is not deleted", () => {
    const pull = recorded("pull");
    pull.head.repo = { full_name: "someone/riel" };
    const r = evaluate(scenario({ pull }));
    expect(oneLine(r)).toMatchObject({ outcome: "merged" });
    expect(has(r, /-X DELETE/)).toEqual([]);
  });

  it("MC-26: hold issue 404 fails hold", () => {
    const r = evaluate(scenario({ hold: fail(404) }));
    expect(oneLine(r)).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it.each([403, 404] as const)("MC-27: protection %d: the notice line", (code) => {
    const r = evaluate(scenario({ protection: code }));
    expect(r.posts[0]).toContain(
      "Note: no server-side protection found, or not readable with this credential.",
    );
  });

  it("MC-28: changed_files of 3,000 is no door, no merge", () => {
    const r = evaluate(scenario({ pull: { changed_files: 3000 } }));
    expect(oneLine(r)).toMatchObject({ outcome: "no-door" });
    expect(has(r, /-X PUT/)).toEqual([]);
  });

  it("MC-31: a token in the environment never reaches stdout, stderr or a comment", () => {
    const r = evaluate(scenario(), { GH_TOKEN: "ghs_SENTINEL_0123456789" });
    oneLine(r);
    expect(r.stdout + r.stderr + r.posts.join("")).not.toContain("SENTINEL");
  });

  it("MC-32: shell text in a request reaches no argument vector and runs nothing", () => {
    const bodies = ["/merge abc1234;touch x", "/merge $(touch x)", "/merge 4f9c2e7 --admin"];
    for (const body of bodies) {
      const r = evaluate(buildScenario({ comments: [request(minutesAgo(now(), 1), body)] }));
      expect(oneLine(r)).toMatchObject({ outcome: "not-merged", condition: "request" });
      expect(keys(r).join("\n")).not.toMatch(/touch|abc1234|--admin/);
      expect(existsSync(join(cwd, "x"))).toBe(false);
    }
  });

  it("MC-34: write access is read from the permission endpoint; a read-only author is ignored", () => {
    const r = evaluate(scenario({ permissions: { coordinator: "read" } }));
    expect(oneLine(r)).toMatchObject({ outcome: "nothing" });
    expect(has(r, /collaborators\/coordinator\/permission/).length).toBe(1);
    expect(r.posts).toEqual([]);
  });

  it("MC-38: the fallback before silence waits; posts nothing", () => {
    const r = evaluate(
      buildScenario({ token: "user", comments: [request(minutesAgo(now(), 10))] }),
    );
    expect(r.exitCode).toBe(0);
    expect(oneLine(r)).toMatchObject({
      outcome: "wait",
      detail: expect.stringMatching(/2[01] minutes remaining/),
    });
    expect(r.posts).toEqual([]);
  });

  it("MC-41: the fleet answers a request once", () => {
    const answered = {
      id: 9100,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet -->`,
      created_at: minutesAgo(now(), 0),
    };
    const r = evaluate(buildScenario({ comments: [request(minutesAgo(now(), 1)), answered] }));
    expect(oneLine(r)).toMatchObject({ outcome: "nothing" });
    expect(r.posts).toEqual([]);
  });

  it("race: another trusted answer between the read and the merge ends with nothing", () => {
    const s = scenario();
    const req = request(minutesAgo(now(), 1));
    const answer = {
      id: 9100,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet -->`,
      created_at: minutesAgo(now(), 0),
    };
    s.responses[argv.comments()] = [pages([req]), pages([req, answer])];
    const r = evaluate(s);
    expect(oneLine(r)).toMatchObject({ outcome: "nothing" });
    expect(has(r, /-X PUT/)).toEqual([]);
    expect(r.posts).toEqual([]);
  });

  it("already merged: a rejected merge of a merged pull request ends with nothing, no comment", () => {
    const s = scenario({ merge: fail(405, { message: "Pull Request is not mergeable" }) });
    s.responses[argv.pull()] = [
      ok(recorded("pull")),
      ok({ ...recorded("pull"), state: "closed", merged: true }),
    ];
    const r = evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(oneLine(r)).toMatchObject({ outcome: "nothing" });
    expect(r.posts).toEqual([]);
  });

  it("MC-43: without --repo the repository comes from gh repo view in the working directory", () => {
    const r = run(scenario(), ["merge-gate", "evaluate", "12"]);
    expect(oneLine(r)).toMatchObject({ outcome: "merged" });
    expect(keys(r)[1]).toBe(argv.repoView);
  });

  it("D-66: fleet_app null on the fallback path is printed, nothing posted", () => {
    const r = evaluate(
      buildScenario({
        token: "user",
        rules: { ...baseRules(), fleet_app: null },
        comments: [request(minutesAgo(now(), 40))],
      }),
    );
    expect(oneLine(r)).toMatchObject({ outcome: "nothing", condition: "rules" });
    expect(r.posts).toEqual([]);
  });

  it("MC-6: --help lists merge-gate evaluate and its --repo flag", () => {
    const r = run(null, ["--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toMatch(/merge-gate evaluate <pr> \[--repo <owner\/name>\]/);
  });

  it("the comment body file is gone after the run", () => {
    const own = join(tmp, "systmp");
    mkdirSync(own);
    // tsx's compile cache is linked in, or the spawn would recompile everything.
    const uid = process.getuid?.() ?? 0;
    const cache = join(tmpdir(), `tsx-${uid}`);
    mkdirSync(cache, { recursive: true });
    symlinkSync(cache, join(own, `tsx-${uid}`));
    const r = evaluate(scenario(), { TMPDIR: own });
    expect(oneLine(r)).toMatchObject({ outcome: "merged" });
    expect(readdirSync(own).filter((f) => f.startsWith("dev-tasks-merge-gate"))).toEqual([]);
  });
});

describe("dev-tasks merge-gate evaluate: shadow score (S-005)", () => {
  const DAY = 24 * 60 * 60_000;
  const iso = (t: number) => new Date(t).toISOString();
  const headOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "a");
  const mergeOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "e");
  const verdictOn = (n: number, at: number, door = "documentation"): ScanComment => ({
    id: 70_000 + n,
    issue: n,
    user: { login: `${FLEET}[bot]` },
    body: `<!-- merge-gate:v1 request=${69_000 + n} door=${door} sha=${headOf(n)} outcome=would-merge path=fleet -->\n**Merge gate: would merge**\n`,
    created_at: iso(at),
    updated_at: iso(at),
  });
  const pullOf = (n: number, mergedAt: number | null) => {
    const p = recorded("pull-merged");
    p.number = n;
    p.head.sha = headOf(n);
    if (mergedAt === null) {
      Object.assign(p, { state: "open", merged: false, merged_at: null, closed_at: null });
    } else {
      Object.assign(p, {
        merged_at: iso(mergedAt),
        closed_at: iso(mergedAt),
        merge_commit_sha: mergeOf(n),
      });
    }
    return p;
  };
  const shadow = {
    ...baseRules(),
    doors: {
      ...(baseRules().doors as object),
      documentation: { mode: "shadow", include: ["docs/**"] },
    },
  };

  it("MC-44, E2E-2: earlier verdicts on #3, #4 (merged at their commit) and #5 (open): 2 clean, no merge call", () => {
    const t = now();
    const start = Date.now();
    const r = evaluate(
      scenario({
        rules: shadow,
        scan: [verdictOn(3, t - 6 * DAY), verdictOn(4, t - 4 * DAY), verdictOn(5, t - 2 * DAY)],
        pulls: { 3: pullOf(3, t - 5 * DAY), 4: pullOf(4, t - 3 * DAY), 5: pullOf(5, null) },
        mergeRuns: { [mergeOf(3)]: [], [mergeOf(4)]: [] },
      }),
    );
    const end = Date.now();
    expect(r.exitCode, r.stderr).toBe(0);
    expect(oneLine(r)).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(has(r, /pulls\/12\/merge|-X DELETE/)).toEqual([]);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).toContain(
      `Score, documentation door: 2 clean since ${iso(t - 5 * DAY).slice(0, 10)}. Bar: 30 clean over 14 days. not met.`,
    );
    const scans = has(r, /issues\/comments\?since=/);
    expect(scans.length).toBe(1);
    const since = Date.parse(/since=([^&]+)&per_page=100$/.exec(scans[0])![1]);
    expect(since).toBeGreaterThanOrEqual(start - 90 * DAY);
    expect(since).toBeLessThanOrEqual(end - 90 * DAY);
    expect(scans[0]).toMatch(/since=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z&/);
  });

  it("MC-45: the shadow comment carries the score line for its own door only", () => {
    const t = now();
    const r = evaluate(
      scenario({
        rules: shadow,
        scan: [verdictOn(3, t - 6 * DAY, "standard"), verdictOn(4, t - 4 * DAY)],
        pulls: { 4: pullOf(4, t - 3 * DAY) },
        mergeRuns: { [mergeOf(4)]: [] },
      }),
    );
    expect(oneLine(r)).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(r.posts[0]).toContain("Score, documentation door: 1 clean since");
    expect(r.posts[0]).not.toContain("Score, standard door");
    expect(has(r, /pulls\/3$/)).toEqual([]);
  });
});

describe("dev-tasks merge-gate evaluate: fixes from the S-004 review (S-005)", () => {
  it("D-54 spawned: a gh that cannot run prints one JSON line, outcome error, exit 1, never 'Fatal error:'", () => {
    const s = scenario();
    rmSync(join(pathDir, "gh"));
    writeFileSync(join(pathDir, "gh"), "#!/bin/sh\nexit 0\n", { mode: 0o644 });
    const r = evaluate(s);
    expect(r.exitCode, r.stderr).toBe(1);
    expect(oneLine(r)).toMatchObject({ outcome: "error", path: null, sha: null });
    expect(r.stderr).not.toMatch(/Fatal error/);
  });

  it("D-74 spawned: a comment post that keeps failing after a merge is tried four times, exit 1, the line still merged", () => {
    const s = scenario();
    s.responses[argv.post()] = fail(502);
    const r = evaluate(s);
    expect(r.exitCode, r.stderr).toBe(1);
    expect(oneLine(r)).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(4);
  });
});
