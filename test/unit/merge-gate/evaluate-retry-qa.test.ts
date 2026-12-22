/**
 * S-006 (#377) QA gap tests for the S-005 review fixes carried in S-006:
 * D-74 (the `merged` comment retried, then exit 1 with the line still
 * `merged`), the re-read retry after a merge call with no answer, and D-73's
 * miss dating. In process through `replayRunner` (never real GitHub).
 *
 * Gaps closed here, beyond `evaluate.test.ts`, `evaluate-qa.test.ts` and
 * `evaluate-score-qa.test.ts`:
 * - the retry boundary: a post that succeeds on the fourth and last attempt
 *   is `merged`, exit 0; the fifth attempt never happens;
 * - answers other than `merged` (`not-merged: hold`, `error`) are tried
 *   exactly once with no sleep;
 * - a retry delay that itself fails after a merge still exits 1 with the
 *   line `merged` (the outer D-74 path, previously unexecuted);
 * - the re-read retries use the after-merge delay when one is given, stop at
 *   the first successful read, and do not apply when the merge call was
 *   answered (a 409 rejection);
 * - a miss with several reasons is dated by the earliest even when the
 *   earliest reason is found last (D-73, §8.7).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AFTER_MERGE_RETRIES,
  runEvaluate,
  type EvaluateResult,
} from "#core/merge-gate/evaluate.js";
import { computeScore, type ScannedComment } from "#core/merge-gate/score.js";
import type { GhRunner } from "#core/migrate-projects/gh.js";
import {
  argv,
  buildScenario,
  type Call,
  callsMatching,
  fail,
  FLEET,
  HEAD,
  minutesAgo,
  ok,
  recorded,
  replayRunner,
  REPO,
  request,
  type Scenario,
  type ScenarioOptions,
} from "./helpers/gh-scenario.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-evaluate-retry-qa-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface Run extends EvaluateResult {
  log: Call[];
  sleeps: number[];
  afterMergeSleeps: number[];
}

async function run(
  scenario: Scenario,
  opts: {
    wrap?: (r: GhRunner) => GhRunner;
    afterMerge?: { delayMs: number; sleep?: (ms: number) => Promise<void> };
  } = {},
): Promise<Run> {
  const log: Call[] = [];
  const sleeps: number[] = [];
  const afterMergeSleeps: number[] = [];
  const replay = replayRunner(scenario, log);
  const result = await runEvaluate({
    runner: opts.wrap === undefined ? replay : opts.wrap(replay),
    pr: 12,
    repo: REPO,
    cli: "9.9.9",
    now: () => new Date(NOW),
    retry: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      delayMs: 5000,
    },
    afterMerge:
      opts.afterMerge === undefined
        ? undefined
        : {
            delayMs: opts.afterMerge.delayMs,
            sleep:
              opts.afterMerge.sleep ??
              (async (ms) => {
                afterMergeSleeps.push(ms);
              }),
          },
    tmpDir: tmp,
    log: () => {},
  });
  return { ...result, log, sleeps, afterMergeSleeps };
}

const scenario = (o: ScenarioOptions = {}) =>
  buildScenario({ comments: [request(minutesAgo(NOW, 1))], ...o });

/** The merge call throws after reaching the runner: no answer (D-70). */
const noAnswerOnMerge =
  (inner: GhRunner): GhRunner =>
  async (args) => {
    if (/pulls\/12\/merge/.test(args.join(" "))) {
      await inner(args);
      throw new Error("socket hang up");
    }
    return inner(args);
  };

const mergedAtHead = () => ({
  ...recorded("pull"),
  state: "closed",
  merged: true,
  mergeable: null,
});
const posts = (r: Run) => callsMatching(r.log, /-X POST .*\/comments/);
const pullReads = (r: Run) => callsMatching(r.log, /^api repos\/[^ ]+\/pulls\/12$/);

describe("D-74: the `merged` comment is tried exactly four times", () => {
  it("the constant is three retries, so four attempts in all", () => {
    expect(AFTER_MERGE_RETRIES).toBe(3);
  });

  it("three failures, then success on the fourth and last attempt: merged, exit 0, no fifth post", async () => {
    const s = scenario();
    s.responses[argv.post()] = [fail(502), fail(502), fail(502), ok(recorded("comment-created"))];
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged", condition: null });
    expect(r.line?.detail).not.toContain("not posted");
    expect(posts(r).length).toBe(4);
    expect(r.sleeps).toEqual([5000, 5000, 5000]);
  });

  it("four failures: exit 1, the line still merged with door and sha, never error, and one merge call", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(503);
    const r = await run(s, { afterMerge: { delayMs: 2000 } });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({
      marker: "merge-gate:v1",
      outcome: "merged",
      door: "documentation",
      sha: HEAD,
      condition: null,
    });
    expect(r.line?.detail).toMatch(/the comment was not posted: .*503/);
    expect(posts(r).length).toBe(4);
    expect(r.afterMergeSleeps).toEqual([2000, 2000, 2000]);
    expect(r.sleeps).toEqual([]);
    expect(callsMatching(r.log, /pulls\/12\/merge/).length).toBe(1);
    // The branch is still deleted once; nothing is undone.
    expect(callsMatching(r.log, /-X DELETE/).map((c) => c.argv.join(" "))).toEqual([
      argv.deleteRef(),
    ]);
  });

  it("a retry delay that fails after a merge: exit 1, the line still merged (never error)", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(500);
    const r = await run(s, {
      afterMerge: {
        delayMs: 1,
        sleep: async () => {
          throw new Error("timer gone");
        },
      },
    });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged", door: "documentation", sha: HEAD });
    expect(r.line?.detail).toMatch(/the comment was not posted: timer gone/);
    expect(posts(r).length).toBe(1);
  });

  it("not-merged: hold is posted once, with no retry and no sleep", async () => {
    const s = scenario({ hold: { state: "open", labels: ["merge-hold"] } });
    s.responses[argv.post()] = fail(500);
    const r = await run(s, { afterMerge: { delayMs: 2000 } });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(posts(r).length).toBe(1);
    expect(r.sleeps).toEqual([]);
    expect(r.afterMergeSleeps).toEqual([]);
    expect(callsMatching(r.log, /pulls\/12\/merge/)).toEqual([]);
  });

  it("an error answer is posted once, with no retry and no sleep", async () => {
    const s = scenario();
    s.responses[argv.checkRuns()] = fail(500);
    s.responses[argv.post()] = fail(500);
    const r = await run(s, { afterMerge: { delayMs: 2000 } });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(posts(r).length).toBe(1);
    expect(r.afterMergeSleeps).toEqual([]);
    expect(callsMatching(r.log, /pulls\/12\/merge/)).toEqual([]);
  });
});

describe("the re-read after a merge call with no answer (S-006, D-70)", () => {
  it("uses the after-merge delay when one is given, not the mergeable delay", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(502), fail(502), ok(mergedAtHead())];
    const r = await run(s, { wrap: noAnswerOnMerge, afterMerge: { delayMs: 2000 } });
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.afterMergeSleeps).toEqual([2000, 2000]);
    expect(r.sleeps).toEqual([]);
    // One judged read, then three re-reads: it stops at the first that succeeds.
    expect(pullReads(r).length).toBe(4);
  });

  it("four failed re-reads: error, exactly four re-reads and three delays, no branch delete", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(502)];
    const r = await run(s, { wrap: noAnswerOnMerge, afterMerge: { delayMs: 2000 } });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(pullReads(r).length).toBe(1 + 4);
    expect(r.afterMergeSleeps).toEqual([2000, 2000, 2000]);
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("a re-read that succeeds but is not merged ends the retries: not-merged: state", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(502), ok(recorded("pull"))];
    const r = await run(s, { wrap: noAnswerOnMerge, afterMerge: { delayMs: 2000 } });
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(pullReads(r).length).toBe(3);
    expect(r.afterMergeSleeps).toEqual([2000]);
  });

  it("no re-read retry when the merge call was answered (409): one read after it, no delay", async () => {
    const s = scenario({ merge: fail(409, recorded("merge-409")) });
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(500)];
    const r = await run(s, { afterMerge: { delayMs: 2000 } });
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(pullReads(r).length).toBe(2);
    expect(r.afterMergeSleeps).toEqual([]);
  });
});

describe("D-73: a miss with several reasons is dated by the earliest (§8.7)", () => {
  const H = 60 * 60_000;
  const iso = (t: number) => new Date(t).toISOString();
  const head = "1f0".padEnd(40, "c");
  const mergeCommit = "1e".padEnd(40, "d");
  const mergeAt = NOW - 5 * 24 * H;

  it("a failed run that completed before a later /merge miss note dates the miss", () => {
    const comments: ScannedComment[] = [
      {
        id: 100,
        issue: 1,
        user: { login: `${FLEET}[bot]` },
        body:
          `<!-- merge-gate:v1 request=50100 door=documentation sha=${head} outcome=would-merge path=fleet -->\n` +
          "**Merge gate: would merge** · documentation door\n",
        created_at: iso(mergeAt - H),
        updated_at: iso(mergeAt - H),
      },
      {
        id: 101,
        issue: 1,
        user: { login: "owner" },
        body: "/merge miss the guide broke the build",
        created_at: iso(mergeAt + 5 * H),
        updated_at: iso(mergeAt + 5 * H),
      },
    ];
    const score = computeScore({
      door: "documentation",
      now: new Date(NOW),
      comments,
      fleet_app: FLEET,
      permissions: { owner: "admin" },
      pulls: new Map([
        [
          1,
          {
            number: 1,
            state: "closed",
            merged: true,
            merged_at: iso(mergeAt),
            closed_at: iso(mergeAt),
            head_sha: head,
            merge_commit_sha: mergeCommit,
          },
        ],
      ]),
      merge_runs: new Map([
        [
          mergeCommit,
          [
            { name: "deploy", conclusion: "cancelled", completed_at: iso(mergeAt + 3 * H) },
            { name: "test", conclusion: "failure", completed_at: iso(mergeAt + H) },
          ],
        ],
      ]),
    });
    expect(score.verdicts[0]).toMatchObject({
      kind: "miss",
      at: iso(mergeAt + H),
      reason: "check test concluded failure on the merge commit",
    });
    expect(score.clean).toBe(0);
  });
});
