/**
 * PRD-level QA rollup for merge gate release 1 (#370): one scenario per path
 * across stories, through the real binary and the fake `gh`
 * (`test/fixtures/merge-gate/fake-gh/gh`) on a purpose-built `PATH`.
 *
 * The story tests each start from a hand-written comment (for example
 * `gateMerged()` in `after-run-cli.test.ts`). These scenarios instead carry
 * what one command actually posted into the next command's GitHub answers, so
 * a change to the comment one story writes that the next story cannot read
 * fails here. The fake `gh` stays a replay of argv to answer (RV-3): the
 * carrying is done by the test, between runs, and no gate logic lives in it.
 *
 * - Fleet path: request, evaluate (shadow), shadow comment, then that comment
 *   is scored by the next evaluate once the owner merged at the same commit
 *   (S-002, S-003, S-004, S-005; PRD AC-9, FR-23 to FR-25).
 * - On path: evaluate merges, after-run on a red run reads that merged answer
 *   and sets the hold, the next request is refused for the hold
 *   (S-004, S-006; PRD AC-4, AC-13, FR-21).
 * - Fallback path: the user-token command waits before the silence, acts
 *   after it with a "local fallback" comment, and a late fleet run then reads
 *   that answer and does nothing (S-003, S-004; PRD AC-14, FR-29, FR-32).
 *
 * Real GitHub is never called (MN-1, MN-2 are manual).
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
import { parseGateComment } from "#core/merge-gate/comment.js";
import {
  argv,
  baseRules,
  buildAfterRunScenario,
  buildScenario,
  type Call,
  type Comment,
  FLEET,
  HEAD,
  holdIssue,
  minutesAgo,
  ok,
  pages,
  PR,
  recorded,
  REPO,
  request,
  RUN_URL,
  type Scenario,
} from "../unit/merge-gate/helpers/gh-scenario.js";

vi.setConfig({ testTimeout: 180_000 });

const ROOT = resolve(import.meta.dirname, "../..");
const TSX_CLI = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");
const BIN = resolve(ROOT, "bin/dev-tasks.ts");
const FAKE_GH = resolve(ROOT, "test/fixtures/merge-gate/fake-gh/gh");
/** The merge commit `merge-200.json` answers with. */
const MERGED_AT_SHA = (recorded("merge-200") as { sha: string }).sha;
/** The login `user.json` answers with: the fallback's own account. */
const FALLBACK_USER = (recorded("user") as { login: string }).login;

let tmp: string;
let cwd: string;
let pathDir: string;
let ghLog: string;
let allCalls: Call[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-e2e-"));
  cwd = join(tmp, "repo");
  pathDir = join(tmp, "bin");
  ghLog = join(tmp, "gh.log");
  mkdirSync(cwd);
  mkdirSync(pathDir);
  copyFileSync(FAKE_GH, join(pathDir, "gh"));
  symlinkSync(process.execPath, join(pathDir, "node"));
  allCalls = [];
});

/** Across every run of a scenario: never a squash, rebase, admin override, revert or `gh pr merge`. */
afterEach(() => {
  for (const c of allCalls) {
    const line = c.argv.join(" ");
    expect(c.argv[0] === "api" || line === argv.repoView, line).toBe(true);
    expect(line).not.toMatch(/squash|rebase|admin|revert|\bpr merge\b/);
    expect(line).not.toMatch(/(^| )(-f|-F|--field|--raw-field) body=|--body/);
    expect(line).not.toMatch(/labels\/merge-hold|-X DELETE repos\/[^ ]+\/issues/);
  }
  rmSync(tmp, { recursive: true, force: true });
});

interface Result {
  stdout: string;
  stderr: string;
  exitCode: number;
  calls: Call[];
  posts: { pr: number; body: string }[];
  line: Record<string, unknown> | null;
}

function run(scenario: Scenario, args: string[]): Result {
  const file = join(tmp, "scenario.json");
  writeFileSync(file, JSON.stringify(scenario));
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
    },
  });
  if (r.error !== undefined) throw r.error;
  const calls = existsSync(ghLog)
    ? readFileSync(ghLog, "utf-8")
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => JSON.parse(l) as Call)
    : [];
  allCalls.push(...calls);
  const posts = calls
    .filter((c) => c.argv.includes("POST") && c.argv.includes("--input"))
    .map((c) => ({
      pr: Number(/issues\/(\d+)\/comments/.exec(c.argv.join(" "))![1]),
      body: (JSON.parse(c.input!) as { body: string }).body,
    }));
  let line: Record<string, unknown> | null = null;
  const first = r.stdout.split("\n")[0] ?? "";
  if (first.startsWith("{")) line = JSON.parse(first) as Record<string, unknown>;
  return { stdout: r.stdout, stderr: r.stderr, exitCode: r.status ?? -1, calls, posts, line };
}

const evaluate = (s: Scenario, n = PR) =>
  run(s, ["merge-gate", "evaluate", String(n), "--repo", REPO]);
const keys = (r: Result) => r.calls.map((c) => c.argv.join(" "));
const has = (r: Result, pattern: RegExp) => keys(r).filter((k) => pattern.test(k));

/**
 * The same table for another pull request number: every `pulls/12` and
 * `issues/12/` key moved to `n`, and the pull request's own number set.
 * A key rename only; no answer is computed.
 */
function forPull(s: Scenario, n: number): Scenario {
  const move = (k: string) =>
    k
      .replace(new RegExp(`/pulls/${PR}(?=/|$| )`), `/pulls/${n}`)
      .replace(new RegExp(`/issues/${PR}/`), `/issues/${n}/`);
  const responses: Scenario["responses"] = {};
  for (const [k, v] of Object.entries(s.responses)) responses[move(k)] = v;
  const pull = recorded("pull");
  pull.number = n;
  pull.changed_files = 1;
  responses[argv.pull(REPO, n)] = ok(pull);
  return { ...s, responses };
}

/** Pull request #12 as GitHub reads it once merged at its head by `MERGED_AT_SHA`. */
function mergedPull12(mergedAt: string): Record<string, unknown> {
  const p = recorded("pull");
  return {
    ...p,
    state: "closed",
    merged: true,
    mergeable: null,
    merged_at: mergedAt,
    closed_at: mergedAt,
    merge_commit_sha: MERGED_AT_SHA,
  };
}

/** A comment the gate posted, as the comments API would then return it. */
const asComment = (body: string, login: string, at: string, id: number): Comment => ({
  id,
  user: { login },
  body,
  created_at: at,
  updated_at: at,
});

describe("merge gate release 1, PRD-level scenarios (#370)", () => {
  it("fleet path: request, evaluate in shadow, shadow comment, then that comment is scored clean", () => {
    const t = Date.now();
    const rules = baseRules();
    (rules.doors as { documentation: { mode: string } }).documentation.mode = "shadow";
    const req = request(minutesAgo(t, 2));

    // 1. The fleet answers the coordinator's request on #12: would merge, nothing merged.
    const first = evaluate(buildScenario({ rules, comments: [req] }));
    expect(first.exitCode, first.stderr).toBe(0);
    expect(first.line).toMatchObject({
      outcome: "would-merge",
      door: "documentation",
      path: "fleet",
      sha: HEAD,
    });
    expect(has(first, /pulls\/12\/merge|-X DELETE/)).toEqual([]);
    expect(first.posts.length).toBe(1);
    expect(first.posts[0].pr).toBe(12);
    const verdict = first.posts[0].body;
    expect(parseGateComment(verdict)).toMatchObject({
      known: true,
      marker: { outcome: "would-merge", door: "documentation", sha: HEAD, path: "fleet" },
    });
    expect(verdict).toContain("Score, documentation door: 0 clean");

    // 2. The owner merges #12 at the same commit. A request on #13 is answered,
    //    and the score now reads the verdict the fleet posted in step 1.
    const verdictAt = minutesAgo(t, 1);
    const second = forPull(
      buildScenario({
        rules,
        comments: [{ ...req, id: 9301 }],
        scan: [{ ...asComment(verdict, `${FLEET}[bot]`, verdictAt, 9200), issue: 12 }],
        mergeRuns: { [MERGED_AT_SHA]: [] },
      }),
      13,
    );
    second.responses[argv.pull(REPO, 12)] = ok(mergedPull12(new Date(t).toISOString()));
    const r = evaluate(second, 13);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(has(r, /pulls\/12$/).length).toBe(1);
    expect(has(r, /-X PUT|-X DELETE/)).toEqual([]);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0].pr).toBe(13);
    expect(r.posts[0].body).toContain(
      `Score, documentation door: 1 clean since ${new Date(t).toISOString().slice(0, 10)}.`,
    );
    expect(r.posts[0].body).toMatch(/not met/);
  });

  it("on path: evaluate merges, after-run on a red run sets the hold, the next request is refused for the hold", () => {
    const t = Date.now();
    const req = request(minutesAgo(t, 2));

    // 1. The fleet merges #12 through the documentation door.
    const merged = evaluate(buildScenario({ comments: [req] }));
    expect(merged.exitCode, merged.stderr).toBe(0);
    expect(merged.line).toMatchObject({ outcome: "merged", door: "documentation", sha: HEAD });
    expect(has(merged, /^api -X PUT repos\/llipe\/riel\/pulls\/12\/merge /)).toEqual([
      argv.merge(),
    ]);
    expect(merged.posts.length).toBe(1);
    const answer = merged.posts[0].body;
    expect(parseGateComment(answer)).toMatchObject({
      marker: { outcome: "merged", sha: HEAD, path: "fleet", request: req.id },
    });

    // 2. The default-branch run on the merge commit fails. after-run reads the
    //    merged answer the fleet posted in step 1 and sets the hold.
    const pull12 = mergedPull12(minutesAgo(t, 1));
    const ar = buildAfterRunScenario({
      pulls: [pull12],
      comments: { 12: [req, asComment(answer, `${FLEET}[bot]`, minutesAgo(t, 1), 9100)] },
      hold: { state: "closed", labels: ["pinned"] },
    });
    // The helper keys the commit lookup by its own merge commit; this run
    // names the commit step 1's merge call answered with.
    ar.responses[argv.commitPulls(MERGED_AT_SHA)] = pages([pull12]);
    const held = run(ar, [
      "merge-gate",
      "after-run",
      MERGED_AT_SHA,
      "--run-url",
      RUN_URL,
      "--repo",
      REPO,
    ]);
    expect(held.exitCode, held.stderr).toBe(0);
    expect(has(held, /labels/)).toEqual([argv.holdLabel()]);
    expect(has(held, /-X PATCH/)).toEqual([argv.reopen()]);
    expect(held.posts.map((p) => p.pr)).toEqual([12]);
    expect(held.posts[0].body).toContain(RUN_URL);
    expect(has(held, /-X PUT|-X DELETE|revert/)).toEqual([]);

    // 3. The next request, on #13, reads the hold issue as step 2 left it.
    const labelled = has(held, /labels\[\]=merge-hold/).length === 1;
    const next = forPull(buildScenario({ comments: [{ ...req, id: 9401 }] }), 13);
    next.responses[argv.hold()] = holdIssue(
      "open",
      labelled ? ["pinned", "merge-hold"] : ["pinned"],
    );
    const refused = evaluate(next, 13);
    expect(refused.exitCode, refused.stderr).toBe(0);
    expect(refused.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(has(refused, /\/merge /)).toEqual([]);
    expect(refused.posts.length).toBe(1);
    expect(refused.posts[0].pr).toBe(13);
    expect(parseGateComment(refused.posts[0].body)).toMatchObject({
      marker: { outcome: "not-merged" },
    });
  });

  it("fallback path: waits before the silence, acts after it as local fallback, and a late fleet run does nothing", () => {
    const t = Date.now();

    // 1. Ten minutes after an unanswered request, the user-token command waits.
    const early = evaluate(
      buildScenario({ token: "user", comments: [request(minutesAgo(t, 10))] }),
    );
    expect(early.exitCode, early.stderr).toBe(0);
    expect(early.line).toMatchObject({ outcome: "wait", path: "fallback" });
    expect(String(early.line?.detail)).toMatch(/2[01] minutes remaining/);
    expect(early.posts).toEqual([]);
    expect(has(early, /-X PUT/)).toEqual([]);

    // 2. After thirty-one minutes of silence it evaluates, merges and posts once.
    const req = request(minutesAgo(t, 31));
    const late = evaluate(buildScenario({ token: "user", comments: [req] }));
    expect(late.exitCode, late.stderr).toBe(0);
    expect(late.line).toMatchObject({ outcome: "merged", path: "fallback", door: "documentation" });
    expect(has(late, /pulls\/12\/merge/)).toEqual([argv.merge()]);
    expect(late.posts.length).toBe(1);
    const answer = late.posts[0].body;
    expect(parseGateComment(answer)).toMatchObject({
      marker: { outcome: "merged", path: "fallback", request: req.id, sha: HEAD },
    });
    expect(answer).toContain("local fallback:");

    // 3. The fleet wakes up late. It reads the fallback's answer, posted by the
    //    fallback's own (writer) account, and neither merges nor posts again.
    const fleet = buildScenario({
      comments: [req, asComment(answer, FALLBACK_USER, minutesAgo(t, 0), 9150)],
      permissions: { coordinator: "write", owner: "admin", [FALLBACK_USER]: "admin" },
    });
    const quiet = evaluate(fleet);
    expect(quiet.exitCode, quiet.stderr).toBe(0);
    expect(quiet.line).toMatchObject({ outcome: "nothing", path: "fleet" });
    expect(quiet.posts).toEqual([]);
    expect(has(quiet, /-X PUT|-X DELETE/)).toEqual([]);
  });
});
