/**
 * S-006 (#377) at Layer 2: the real binary runs `dev-tasks merge-gate
 * after-run` against the fake `gh` (`test/fixtures/merge-gate/fake-gh/gh`),
 * placed alone with a `node` symlink on a purpose-built `PATH`. Never real
 * GitHub.
 *
 * Test plan MC-46 to MC-54 and MC-6 (`--help`):
 * - AC-1 hold set: "MC-46"
 * - AC-2 not a gate merge: "MC-47", "MC-54"
 * - AC-3 no second comment: "MC-48"
 * - AC-4 the next evaluate answers hold: "MC-49, E2E-5"
 * - AC-5 no clearing or revert path: "MC-50" (every scenario, in `afterEach`)
 * - AC-6 null or missing hold issue: "MC-51", "MC-53"
 * - Edge: `--run-url` missing or a bad argument exits 2 with no call: "MC-52"
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  argv,
  baseRules,
  buildAfterRunScenario,
  buildScenario,
  type Call,
  fail,
  FLEET,
  GATE_PR,
  gateMerged,
  holdIssue,
  MERGE_SHA,
  minutesAgo,
  REPO,
  request,
  RUN_URL,
  type Scenario,
} from "./helpers/gh-scenario.js";

vi.setConfig({ testTimeout: 120_000 });

const ROOT = resolve(import.meta.dirname, "../../..");
const TSX_CLI = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");
const BIN = resolve(ROOT, "bin/dev-tasks.ts");
const FAKE_GH = resolve(ROOT, "test/fixtures/merge-gate/fake-gh/gh");

let tmp: string;
let cwd: string;
let pathDir: string;
let ghLog: string;
/** Every call of the test, across runs that share a log (MC-50). */
let allCalls: Call[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-after-run-cli-"));
  cwd = join(tmp, "repo");
  pathDir = join(tmp, "bin");
  ghLog = join(tmp, "gh.log");
  mkdirSync(cwd);
  mkdirSync(pathDir);
  copyFileSync(FAKE_GH, join(pathDir, "gh"));
  symlinkSync(process.execPath, join(pathDir, "node"));
  allCalls = [];
});

/**
 * MC-50 (S-006 AC-5; PRD AC-13 "no revert"): over every scenario, the only
 * writes are the label POST and the reopening PATCH on the hold issue and a
 * comment POST from a file. No label DELETE, no closing, no pull request,
 * no ref or commit, no merge.
 */
afterEach(() => {
  for (const c of allCalls) {
    const line = c.argv.join(" ");
    expect(c.argv[0] === "api" || line === argv.repoView, line).toBe(true);
    expect(line).not.toMatch(/-X DELETE/);
    expect(line).not.toMatch(/state=closed/);
    expect(line).not.toMatch(/-X POST repos\/[^ ]+\/pulls( |$)/);
    expect(line).not.toMatch(/\/git\/(refs|commits)|\/merges|\/merge( |$)|revert/);
    expect(line).not.toMatch(/(^| )(-f|-F|--field|--raw-field) body=|--body/);
    if (c.argv.includes("-X")) {
      const ok =
        line === argv.holdLabel() ||
        line === argv.reopen() ||
        (/^api -X POST repos\/[^ ]+\/issues\/\d+\/comments --input /.test(line) &&
          c.input !== null);
      expect(ok, line).toBe(true);
    }
  }
  rmSync(tmp, { recursive: true, force: true });
});

interface Result {
  stdout: string;
  stderr: string;
  exitCode: number;
  calls: Call[];
  posts: { pr: string; body: string }[];
}

function run(scenario: Scenario | null, args: string[], keepLog = false): Result {
  const file = join(tmp, "scenario.json");
  if (scenario !== null) writeFileSync(file, JSON.stringify(scenario));
  if (!keepLog) rmSync(ghLog, { force: true });
  const before = existsSync(ghLog) ? readFileSync(ghLog, "utf-8").split("\n").length - 1 : 0;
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
    },
  });
  if (r.error !== undefined) throw r.error;
  const calls = existsSync(ghLog)
    ? readFileSync(ghLog, "utf-8")
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => JSON.parse(l) as Call)
        .slice(before)
    : [];
  allCalls.push(...calls);
  const posts = calls
    .filter((c) => c.argv.includes("-X") && c.argv.includes("POST") && c.argv.includes("--input"))
    .map((c) => ({
      pr: /issues\/(\d+)\/comments/.exec(c.argv.join(" "))![1],
      body: (JSON.parse(c.input!) as { body: string }).body,
    }));
  return { stdout: r.stdout, stderr: r.stderr, exitCode: r.status ?? -1, calls, posts };
}

const afterRun = (scenario: Scenario, extra: string[] = [], keepLog = false) =>
  run(
    scenario,
    ["merge-gate", "after-run", MERGE_SHA, "--run-url", RUN_URL, "--repo", REPO, ...extra],
    keepLog,
  );

const writes = (r: Result) => r.calls.filter((c) => c.argv.includes("-X"));

describe("dev-tasks merge-gate after-run (S-006)", () => {
  it("MC-46: a gate merge, hold issue closed: label POST, reopening PATCH, one comment on the merged PR with the run URL, exit 0", () => {
    const r = afterRun(buildAfterRunScenario({ hold: { state: "closed", labels: ["pinned"] } }));
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^hold set: merge-hold on #7 /);
    expect(r.stdout.split("\n").filter((l) => l !== "").length).toBe(1);
    const labels = r.calls.filter((c) => c.argv.join(" ") === argv.holdLabel());
    expect(labels.length).toBe(1);
    expect(r.calls.filter((c) => c.argv.join(" ") === argv.reopen()).length).toBe(1);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0].pr).toBe(String(GATE_PR));
    expect(r.posts[0].body.startsWith(`<!-- merge-gate-hold:v1 sha=${MERGE_SHA} -->\n`)).toBe(true);
    expect(r.posts[0].body).toContain(RUN_URL);
    expect(r.posts[0].body).toMatch(/[Gg]ate merges are held until the hold is cleared/);
    // Label, then reopen, then the comment.
    const order = writes(r).map((c) => c.argv.join(" "));
    expect(order.slice(0, 2)).toEqual([argv.holdLabel(), argv.reopen()]);
  });

  it("MC-47: a commit with no pull request: 'not a gate merge', zero writes, exit 0", () => {
    const r = afterRun(buildAfterRunScenario({ pulls: [] }));
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^not a gate merge/);
    expect(writes(r)).toEqual([]);
  });

  it("MC-47: a merged pull request with no trusted merged answer: 'not a gate merge', zero writes, exit 0", () => {
    const r = afterRun(
      buildAfterRunScenario({
        comments: {
          [GATE_PR]: [
            gateMerged(
              {},
              `request=8001 door=documentation sha=${"b".repeat(40)} outcome=would-merge path=fleet`,
            ),
          ],
        },
      }),
    );
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^not a gate merge/);
    expect(writes(r)).toEqual([]);
  });

  it("MC-48: run twice for the same commit, the second run adds no comment", () => {
    const first = afterRun(buildAfterRunScenario());
    expect(first.posts.length).toBe(1);
    const second = afterRun(
      buildAfterRunScenario({
        hold: { state: "open", labels: ["pinned", "merge-hold"] },
        comments: {
          [GATE_PR]: [
            gateMerged(),
            {
              id: 9500,
              user: { login: `${FLEET}[bot]` },
              body: first.posts[0].body,
              created_at: "2026-12-20T11:32:00Z",
            },
          ],
        },
      }),
    );
    expect(second.exitCode, second.stderr).toBe(0);
    expect(second.posts).toEqual([]);
    expect(second.stdout).toMatch(/already exists/);
  });

  it("MC-49, E2E-5: after the hold is set, evaluate on another pull request answers not-merged: hold, with no merge call", () => {
    const set = afterRun(
      buildAfterRunScenario({ hold: { state: "closed", labels: ["pinned"] } }),
      [],
      true,
    );
    expect(set.exitCode, set.stderr).toBe(0);
    const e = buildScenario({ comments: [request(minutesAgo(Date.now(), 1))] });
    e.responses[argv.hold()] = holdIssue("open", ["pinned", "merge-hold"]);
    const r = run(e, ["merge-gate", "evaluate", "12", "--repo", REPO], true);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toMatchObject({
      outcome: "not-merged",
      condition: "hold",
    });
    expect(r.calls.filter((c) => /pulls\/12\/merge/.test(c.argv.join(" ")))).toEqual([]);
  });

  it("MC-51: merge_hold_issue null: says no hold issue is configured, exit 1, no write", () => {
    const r = afterRun(
      buildAfterRunScenario({ rules: { ...baseRules(), merge_hold_issue: null } }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/no merge-hold issue is configured/);
    expect(r.stdout).toBe("");
    expect(writes(r)).toEqual([]);
  });

  it("MC-53: the hold issue answers 404: says it was not found, exit 1, no write", () => {
    const r = afterRun(buildAfterRunScenario({ hold: fail(404) }));
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toMatch(/hold issue #7 was not found/);
    expect(writes(r)).toEqual([]);
  });

  it("MC-54: a forged merged answer from an account without access is not a gate merge: zero writes", () => {
    const r = afterRun(
      buildAfterRunScenario({
        comments: { [GATE_PR]: [{ ...gateMerged(), user: { login: "stranger" } }] },
      }),
    );
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^not a gate merge/);
    expect(writes(r)).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["--run-url missing", ["merge-gate", "after-run", MERGE_SHA]],
    ["--run-url missing, sha xyz", ["merge-gate", "after-run", "xyz"]],
    ["sha xyz", ["merge-gate", "after-run", "xyz", "--run-url", RUN_URL]],
    ["sha too short", ["merge-gate", "after-run", MERGE_SHA.slice(0, 7), "--run-url", RUN_URL]],
    ["no sha", ["merge-gate", "after-run", "--run-url", RUN_URL]],
    ["--run-url with no value", ["merge-gate", "after-run", MERGE_SHA, "--run-url"]],
    ["--run-url not https", ["merge-gate", "after-run", MERGE_SHA, "--run-url", "http://x.y/z"]],
    [
      "--run-url with Markdown",
      ["merge-gate", "after-run", MERGE_SHA, "--run-url", "https://x.y/z)[a](https://evil"],
    ],
    [
      "--run-url with a newline",
      ["merge-gate", "after-run", MERGE_SHA, "--run-url", `${RUN_URL}\n<!-- merge-gate:v1 -->`],
    ],
    ["an extra argument", ["merge-gate", "after-run", MERGE_SHA, "x", "--run-url", RUN_URL]],
    ["an unknown flag", ["merge-gate", "after-run", MERGE_SHA, "--run-url", RUN_URL, "--bogus"]],
    ["--force", ["merge-gate", "after-run", MERGE_SHA, "--run-url", RUN_URL, "--force"]],
    ["--run-url on evaluate", ["merge-gate", "evaluate", "12", "--run-url", RUN_URL]],
    ["--run-url on init", ["merge-gate", "init", "--run-url", RUN_URL]],
  ])("MC-52: %s exits 2 before any call", (_name, args) => {
    const r = run(buildAfterRunScenario(), args);
    expect(r.exitCode, r.stdout + r.stderr).toBe(2);
    expect(r.calls).toEqual([]);
    expect(r.stderr).toMatch(/Usage: dev-tasks merge-gate/);
  });

  it("--run-url on another command exits 2 before any work", () => {
    const r = run(null, ["status", "--run-url", RUN_URL]);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain("--run-url");
  });

  it("neither token works: exit 11, nothing posted", () => {
    const r = afterRun(buildAfterRunScenario({ token: "none" }));
    expect(r.exitCode).toBe(11);
    expect(writes(r)).toEqual([]);
  });

  it("MC-6: --help lists after-run and its --run-url flag", () => {
    const r = run(null, ["--help"]);
    expect(r.exitCode).toBe(0);
    // The usage goes to stderr, as for every command.
    expect(r.stderr).toContain("merge-gate after-run <sha> --run-url <url>");
    expect(r.stderr).toMatch(
      /merge-gate init[\s\S]*merge-gate evaluate[\s\S]*merge-gate after-run/,
    );
  });
});
