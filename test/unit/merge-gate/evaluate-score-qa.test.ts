/**
 * S-005 (#376), qa-engineer completion gate: `evaluate` end to end against
 * the replayed `gh` double only (never real GitHub). Score reads the
 * existing suite does not name (permission of scanned note authors, failed
 * runs on merge commits, read errors after the scan) and one D-70 edge: a
 * merge call with no answer whose re-read fails.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEvaluate, type EvaluateResult } from "#core/merge-gate/evaluate.js";
import { readRecentComments } from "#core/merge-gate/github.js";
import { parseGateComment } from "#core/merge-gate/comment.js";
import type { GhRunner } from "#core/migrate-projects/gh.js";
import {
  argv,
  baseRules,
  buildScenario,
  type Call,
  callsMatching,
  fail,
  FLEET,
  minutesAgo,
  ok,
  pages,
  recorded,
  replayRunner,
  REPO,
  request,
  type ScanComment,
  type ScenarioOptions,
} from "./helpers/gh-scenario.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const DAY = 24 * 60 * 60_000;
const H = 60 * 60_000;
const iso = (t: number) => new Date(t).toISOString();
const headOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "a");
const mergeOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "e");

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-score-qa-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface Run extends EvaluateResult {
  log: Call[];
  posts: string[];
}

async function run(o: ScenarioOptions, wrap?: (r: GhRunner) => GhRunner): Promise<Run> {
  const s = buildScenario({ comments: [request(minutesAgo(NOW, 1))], ...o });
  return runScenario(s, wrap);
}

async function runScenario(
  s: ReturnType<typeof buildScenario>,
  wrap?: (r: GhRunner) => GhRunner,
): Promise<Run> {
  const log: Call[] = [];
  const replay = replayRunner(s, log);
  const result = await runEvaluate({
    runner: wrap === undefined ? replay : wrap(replay),
    pr: 12,
    repo: REPO,
    cli: "9.9.9",
    now: () => new Date(NOW),
    retry: { sleep: async () => {}, delayMs: 0 },
    tmpDir: tmp,
    log: () => {},
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map((c) => JSON.parse(c.input!).body);
  return { ...result, log, posts };
}

function verdictOn(n: number, at: number): ScanComment {
  const id = 70_000 + n;
  return {
    id,
    issue: n,
    user: { login: `${FLEET}[bot]` },
    body:
      `<!-- merge-gate:v1 request=${id - 1} door=documentation sha=${headOf(n)} ` +
      `outcome=would-merge path=fleet -->\n**Merge gate: would merge**\n`,
    created_at: iso(at),
    updated_at: iso(at),
  };
}

function note(n: number, kind: "miss" | "unrelated", login: string, at: number): ScanComment {
  return {
    id: 71_000 + n,
    issue: n,
    user: { login },
    body: `/merge ${kind} a reason`,
    created_at: iso(at),
    updated_at: iso(at),
  };
}

function pullOf(n: number, fate: "merged" | "open", at = 0) {
  const p = recorded("pull-merged");
  p.number = n;
  p.head.sha = headOf(n);
  if (fate === "merged") {
    Object.assign(p, { merged_at: iso(at), closed_at: iso(at), merge_commit_sha: mergeOf(n) });
  } else {
    Object.assign(p, { state: "open", merged: false, merged_at: null, closed_at: null });
  }
  return p;
}

const shadowRules = () => ({
  ...baseRules(),
  doors: {
    ...(baseRules().doors as object),
    documentation: { mode: "shadow", include: ["docs/**"] },
  },
});

/** #3 and #4 merged clean at their commit, #4 after #3. */
const twoClean = (): ScenarioOptions => ({
  rules: shadowRules(),
  scan: [verdictOn(3, NOW - 6 * DAY), verdictOn(4, NOW - 4 * DAY)],
  pulls: {
    3: pullOf(3, "merged", NOW - 6 * DAY + H),
    4: pullOf(4, "merged", NOW - 4 * DAY + H),
  },
  mergeRuns: { [mergeOf(3)]: [], [mergeOf(4)]: [] },
});

describe("evaluate: score inputs (qa-engineer, S-005 completion gate)", () => {
  it("a read-only collaborator's /merge miss in the scan: its permission is read and it changes nothing", async () => {
    const o = twoClean();
    o.scan!.push(note(4, "miss", "reader", NOW - DAY));
    o.permissions = { coordinator: "write", owner: "admin", reader: "read" };
    const r = await run(o);
    expect(r.line).toMatchObject({ outcome: "would-merge" });
    expect(callsMatching(r.log, /collaborators\/reader\/permission/).length).toBe(1);
    expect(r.posts[0]).toContain("Score, documentation door: 2 clean since");
  });

  it("a scanned /merge miss from an author with no access (404) changes nothing", async () => {
    const o = twoClean();
    o.scan!.push(note(4, "miss", "stranger", NOW - DAY));
    const r = await run(o);
    expect(callsMatching(r.log, /collaborators\/stranger\/permission/).length).toBe(1);
    expect(r.posts[0]).toContain("Score, documentation door: 2 clean since");
  });

  it("a writer's /merge miss found only in the scan resets the score", async () => {
    const o = twoClean();
    o.scan!.push(note(4, "miss", "coordinator", NOW - DAY));
    const r = await run(o);
    expect(r.posts[0]).toContain("Score, documentation door: 0 clean.");
  });

  it("a failed deploy run on a merge commit is a miss; every run is read with filter=all (D-73)", async () => {
    const o = twoClean();
    o.mergeRuns![mergeOf(4)] = [
      {
        name: "deploy / production",
        status: "completed",
        conclusion: "failure",
        completed_at: iso(NOW - 4 * DAY + 2 * H),
      },
    ];
    const r = await run(o);
    expect(callsMatching(r.log, /check-runs/).map((c) => c.argv.join(" "))).toEqual(
      expect.arrayContaining([argv.mergeRuns(mergeOf(3)), argv.mergeRuns(mergeOf(4))]),
    );
    expect(r.posts[0]).toContain("Score, documentation door: 0 clean.");
  });

  it("D-73: a deploy that failed, then was re-run green, is still a miss", async () => {
    const o = twoClean();
    o.mergeRuns![mergeOf(4)] = [
      { name: "deploy", status: "completed", conclusion: "success", completed_at: iso(NOW - DAY) },
      {
        name: "deploy",
        status: "completed",
        conclusion: "timed_out",
        completed_at: iso(NOW - 2 * DAY),
      },
    ];
    const r = await run(o);
    expect(r.posts[0]).toContain("Score, documentation door: 0 clean.");
  });

  it("a writer's /merge unrelated excuses that failed run", async () => {
    const o = twoClean();
    o.mergeRuns![mergeOf(4)] = [
      { name: "deploy", status: "completed", conclusion: "failure", completed_at: iso(NOW - DAY) },
    ];
    o.scan!.push(note(4, "unrelated", "owner", NOW - DAY + H));
    const r = await run(o);
    expect(r.posts[0]).toContain("Score, documentation door: 2 clean since");
  });

  it.each<[string, (o: ScenarioOptions) => void]>([
    [
      "an earlier verdict's pull request answers 500",
      (o) => {
        o.pulls![4] = fail(500);
      },
    ],
    [
      "a merge commit's check runs answer 502",
      (o) => {
        delete o.mergeRuns![mergeOf(4)];
      },
    ],
    [
      "a scanned author's permission answers 500",
      (o) => {
        o.scan!.push(note(4, "miss", "flaky", NOW - DAY));
      },
    ],
  ])(
    "D-75: %s: the verdict stands, the score is unavailable, never counted",
    async (name, arrange) => {
      const o = twoClean();
      arrange(o);
      const s = buildScenario({ comments: [request(minutesAgo(NOW, 1))], ...o });
      if (name.includes("check runs")) s.responses[argv.mergeRuns(mergeOf(4))] = fail(502);
      if (name.includes("permission")) s.responses[argv.permission("flaky")] = fail(500);
      const r = await runScenario(s);
      expect(r.exitCode).toBe(0);
      expect(r.line).toMatchObject({ outcome: "would-merge", door: "documentation" });
      expect(r.posts.length).toBe(1);
      expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "would-merge" } });
      expect(r.posts[0]).toMatch(/^Score: unavailable \(.+\)$/m);
      expect(r.posts[0]).not.toContain("Score,");
      expect(r.posts[0]).not.toContain("Bar:");
    },
  );
});

describe("evaluate: D-70 edge (qa-engineer, S-005 completion gate)", () => {
  it("a merge call with no answer whose re-read fails deletes no branch and exits 1 with one JSON line", async () => {
    const s = buildScenario({ comments: [request(minutesAgo(NOW, 1))] });
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(502)];
    const throwOnMerge =
      (inner: GhRunner): GhRunner =>
      async (args) => {
        if (/pulls\/12\/merge/.test(args.join(" "))) {
          await inner(args);
          throw new Error("socket hang up");
        }
        return inner(args);
      };
    const r = await runScenario(s, throwOnMerge);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
    expect(callsMatching(r.log, /pulls\/12\/merge/).length).toBe(1);
    // The re-read is retried up to three times before the error (S-006).
    expect(callsMatching(r.log, /pulls\/12$/).length).toBe(5);
  });
});

describe("the scan's shape (qa-engineer, S-005 completion gate)", () => {
  it.each(["id", "created_at"])(
    "a scanned comment without %s is an error, never silently dropped (a dropped /merge miss would inflate the score)",
    async (field) => {
      const since = new Date(NOW - 90 * DAY);
      const page = recorded("repo-comments-page");
      delete page[1][field];
      const runner = replayRunner(
        { responses: { [argv.scan(since.toISOString())]: pages(page) } },
        [],
      );
      await expect(readRecentComments(runner, REPO, since)).rejects.toThrow(
        /without id or created_at/,
      );
    },
  );
});
