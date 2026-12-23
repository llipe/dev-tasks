/**
 * S-007 (#378) AC "Fixes carried from the S-006 review" (#377): D-76, D-77,
 * D-78 and D-79. In process through `replayRunner`, never real GitHub.
 *
 * - D-76: after a merge the answer post is retried only after a network
 *   error or a 5xx, never after a 4xx; before each retry the comments are
 *   re-read, and a trusted `merged` answer to the same request already there
 *   ends the retries as posted.
 * - D-77: only a GitHub read error makes the score `unavailable`; any other
 *   exception is the normal `error` answer.
 * - D-78: `after-run` strips a trailing `#fragment` from the run URL before
 *   checking it, in the argument parser and in the module; anything else
 *   unsafe is still refused.
 * - D-79: `after-run` on an App token with `fleet_app: null` prints the
 *   reason and exits 1, with no writes.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, parseMergeGateArgs } from "../../../bin/parse-args.js";
import { runAfterRun, type AfterRunResult } from "#core/merge-gate/after-run.js";
import { parseGateComment } from "#core/merge-gate/comment.js";
import { runEvaluate, type EvaluateResult } from "#core/merge-gate/evaluate.js";
import type { GhRunner } from "#core/migrate-projects/gh.js";
import {
  argv,
  baseRules,
  buildAfterRunScenario,
  buildScenario,
  type Call,
  callsMatching,
  type Comment,
  fail,
  FLEET,
  GATE_PR,
  GATE_PR_HEAD,
  gateMerged,
  HEAD,
  MERGE_SHA,
  minutesAgo,
  ok,
  pages,
  recorded,
  replayRunner,
  REPO,
  request,
  RUN_URL,
  type Scenario,
} from "./helpers/gh-scenario.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-s006-fixes-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface EvalRun extends EvaluateResult {
  log: Call[];
  sleeps: number[];
  stderr: string[];
  posts: string[];
}

async function evaluate(s: Scenario, wrap?: (r: GhRunner) => GhRunner): Promise<EvalRun> {
  const log: Call[] = [];
  const sleeps: number[] = [];
  const stderr: string[] = [];
  const replay = replayRunner(s, log);
  const result = await runEvaluate({
    runner: wrap === undefined ? replay : wrap(replay),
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
    tmpDir: tmp,
    log: (line) => stderr.push(line),
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map(
    (c) => (JSON.parse(c.input!) as { body: string }).body,
  );
  return { ...result, log, sleeps, stderr, posts };
}

const REQUEST_ID = 9001;
const scenario = () => buildScenario({ comments: [request(minutesAgo(NOW, 1))] });
const commentReads = (r: EvalRun) => callsMatching(r.log, /issues\/12\/comments\?per_page/);

/** A `merged` answer on PR 12, as the gate writes it. */
const mergedAnswer = (
  over: Partial<Comment> = {},
  requestId = REQUEST_ID,
  outcome = "merged",
): Comment => ({
  id: 9100,
  user: { login: `${FLEET}[bot]` },
  body: `<!-- merge-gate:v1 request=${requestId} door=documentation sha=${HEAD} outcome=${outcome} path=fleet -->\n**Merge gate: merged**\n`,
  created_at: minutesAgo(NOW, 0),
  ...over,
});

/** Comments as read: first read, the re-read before the merge, then each retry's re-read. */
function commentsSequence(s: Scenario, afterMergeReads: Comment[][]): void {
  const req = request(minutesAgo(NOW, 1));
  s.responses[argv.comments()] = [
    pages([req]),
    pages([req]),
    ...afterMergeReads.map((c) => pages([req, ...c])),
  ];
}

const throwingOn =
  (pattern: RegExp, message = "socket hang up") =>
  (inner: GhRunner): GhRunner =>
  async (args) => {
    if (pattern.test(args.join(" "))) {
      await inner(args);
      throw new Error(message);
    }
    return inner(args);
  };

describe("D-76: which post failures are retried after a merge", () => {
  it.each([400, 403, 404, 422])(
    "a %i is not retried: one post, no sleep, exit 1, the line still merged",
    async (status) => {
      const s = scenario();
      s.responses[argv.post()] = fail(status, { message: "Unprocessable" });
      const r = await evaluate(s);
      expect(r.exitCode).toBe(1);
      expect(r.line).toMatchObject({ outcome: "merged", door: "documentation", sha: HEAD });
      expect(r.line?.detail).toContain("the comment was not posted");
      expect(r.posts.length).toBe(1);
      expect(r.sleeps).toEqual([]);
      expect(commentReads(r).length).toBe(2);
    },
  );

  it.each([500, 502, 503])("a %i is retried, up to three times", async (status) => {
    const s = scenario();
    s.responses[argv.post()] = fail(status);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(4);
    expect(r.sleeps).toEqual([5000, 5000, 5000]);
  });

  it("a network error (no HTTP status) is retried", async () => {
    const s = scenario();
    s.responses[argv.post()] = {
      stdout: "",
      stderr: "error connecting to api.github.com\n",
      exitCode: 1,
    };
    const r = await evaluate(s);
    expect(r.posts.length).toBe(4);
    expect(r.line).toMatchObject({ outcome: "merged" });
  });

  it("a runner that throws on the post (no answer) is retried", async () => {
    const r = await evaluate(scenario(), throwingOn(/-X POST/));
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(4);
  });

  it("a 5xx then a 4xx stops at the 4xx", async () => {
    const s = scenario();
    s.responses[argv.post()] = [fail(502), fail(422), fail(502)];
    const r = await evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.posts.length).toBe(2);
    expect(r.sleeps).toEqual([5000]);
  });
});

describe("D-76: each retry first re-reads the comments", () => {
  it("every retry re-reads the comments before posting again", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(502);
    const r = await evaluate(s);
    expect(commentReads(r).length).toBe(2 + 3);
    // The order: a failed post, then a re-read, then the next post.
    const keys = r.log
      .map((c) => c.argv.join(" "))
      .filter((k) => /-X POST|issues\/12\/comments\?per_page/.test(k));
    expect(keys.slice(2).map((k) => (k.includes("-X POST") ? "post" : "read"))).toEqual([
      "post",
      "read",
      "post",
      "read",
      "post",
      "read",
      "post",
    ]);
  });

  it("a trusted merged answer to the same request already there ends the retries as posted: exit 0", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(502);
    commentsSequence(s, [[mergedAnswer()]]);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged", door: "documentation", sha: HEAD });
    expect(r.line?.detail).not.toContain("not posted");
    expect(r.posts.length).toBe(1);
    expect(commentReads(r).length).toBe(3);
    expect(r.stderr.join("\n")).toMatch(/already there|already posted/);
  });

  it("found on the second re-read: two posts, exit 0", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(503);
    commentsSequence(s, [[], [mergedAnswer()]]);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(2);
  });

  it.each<[string, Comment]>([
    ["a merged answer to another request", mergedAnswer({}, 7777)],
    ["a would-merge answer to the same request", mergedAnswer({}, REQUEST_ID, "would-merge")],
    [
      "a forged merged answer from an untrusted account",
      mergedAnswer({ user: { login: "stranger" } }),
    ],
    ["a merged answer from another App", mergedAnswer({ user: { login: "evil-app[bot]" } })],
  ])("%s does not end the retries", async (_name, comment) => {
    const s = scenario();
    s.responses[argv.post()] = fail(502);
    commentsSequence(s, [[comment], [comment], [comment]]);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.posts.length).toBe(4);
  });

  it("a re-read that fails does not stop the retries", async () => {
    const s = scenario();
    s.responses[argv.post()] = [fail(502), fail(502), ok(recorded("comment-created"))];
    const req = request(minutesAgo(NOW, 1));
    s.responses[argv.comments()] = [pages([req]), pages([req]), fail(500), fail(500)];
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(3);
  });
});

describe("D-77: only a GitHub read error makes the score unavailable", () => {
  const shadow = () => {
    const rules = baseRules() as { doors: Record<string, { mode: string }> };
    rules.doors.documentation.mode = "shadow";
    return buildScenario({ rules, comments: [request(minutesAgo(NOW, 1))] });
  };

  it("a GitHub error (HTTP 502) on the scan: the verdict stands, the score unavailable", async () => {
    const s = shadow();
    s.prefixes![argv.scanPrefix()] = fail(502);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge" });
    expect(r.posts[0]).toMatch(/^Score: unavailable \(/m);
  });

  it("a GitHub answer of the wrong shape is a read error: unavailable", async () => {
    const s = shadow();
    s.prefixes![argv.scanPrefix()] = ok({ not: "a list" });
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge" });
    expect(r.posts[0]).toMatch(/^Score: unavailable \(/m);
  });

  it("any other exception while reading the score is the normal error answer", async () => {
    const r = await evaluate(shadow(), throwingOn(/issues\/comments\?since=/, "boom: a bug"));
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", door: "documentation" });
    expect(r.line?.detail).toContain("boom: a bug");
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "error" } });
    expect(r.posts[0]).not.toContain("Score: unavailable");
  });
});

interface AfterRun extends AfterRunResult {
  log: Call[];
  posts: string[];
}

async function afterRun(s: Scenario, runUrl = RUN_URL): Promise<AfterRun> {
  const log: Call[] = [];
  const result = await runAfterRun({
    runner: replayRunner(s, log),
    sha: MERGE_SHA,
    runUrl,
    repo: REPO,
    tmpDir: tmp,
    log: () => {},
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map(
    (c) => (JSON.parse(c.input!) as { body: string }).body,
  );
  return { ...result, log, posts };
}

const writes = (log: Call[]) => log.filter((c) => c.argv.includes("-X"));

describe("D-78: after-run strips a trailing #fragment from the run URL", () => {
  const parse = (url: string) =>
    parseMergeGateArgs(parseArgs(["merge-gate", "after-run", MERGE_SHA, "--run-url", url]));

  it.each([`${RUN_URL}#summary-123`, `${RUN_URL}/job/99#step:4:12`, `${RUN_URL}#`])(
    "the parser accepts %j and keeps the URL without its fragment",
    (url) => {
      const parsed = parse(url);
      expect(parsed).toMatchObject({ ok: true, verb: "after-run" });
      expect((parsed as { runUrl: string }).runUrl).toBe(url.slice(0, url.indexOf("#")));
    },
  );

  it.each([
    `${RUN_URL}#a b`,
    `${RUN_URL}#x\n<!-- merge-gate:v1 -->`,
    `${RUN_URL}#a#b`,
    `${RUN_URL} x#frag`,
    `${RUN_URL}#@owner`,
    `${RUN_URL}#<b>`,
    `http://github.com/x/y/actions/runs/1#frag`,
    "#frag",
  ])("the parser still refuses %j", (url) => {
    expect(parse(url)).toMatchObject({ ok: false });
  });

  it("the module strips the fragment too: the hold is set and the comment links the URL without it", async () => {
    const r = await afterRun(buildAfterRunScenario(), `${RUN_URL}#step:4:12`);
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).toContain(`<${RUN_URL}>`);
    expect(r.posts[0]).not.toContain("#step");
    expect(r.message).not.toContain("#step");
  });

  it("the module still refuses an unsafe URL before any call", async () => {
    const r = await afterRun(buildAfterRunScenario(), `${RUN_URL}#a b`);
    expect(r.exitCode).toBe(1);
    expect(r.log).toEqual([]);
  });
});

describe("D-79: after-run on an App token with fleet_app null refuses", () => {
  const fallbackMerged = gateMerged(
    { user: { login: "coordinator" } },
    `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
  );

  it("App token, fleet_app null: the reason, exit 1, no writes", async () => {
    const r = await afterRun(
      buildAfterRunScenario({
        token: "app",
        rules: { ...baseRules(), fleet_app: null },
        comments: { [GATE_PR]: [fallbackMerged] },
      }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.message).toMatch(/fleet_app/);
    expect(writes(r.log)).toEqual([]);
    expect(callsMatching(r.log, /commits\/.*\/pulls/)).toEqual([]);
  });

  it("a user token with fleet_app null still sets the hold for a writer's fallback merge", async () => {
    const r = await afterRun(
      buildAfterRunScenario({
        token: "user",
        rules: { ...baseRules(), fleet_app: null },
        comments: { [GATE_PR]: [fallbackMerged] },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
  });

  it("an App token with fleet_app named is unchanged", async () => {
    const r = await afterRun(buildAfterRunScenario({ token: "app" }));
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
  });
});
