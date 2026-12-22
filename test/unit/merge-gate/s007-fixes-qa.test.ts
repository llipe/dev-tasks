/**
 * QA gap tests for the S-006 review fixes carried in S-007 (#377, #378):
 * D-76, D-77, D-78 and D-79. They add to `s006-review-fixes.test.ts` only
 * where the qa-engineer gap analysis found a path no test reached. In
 * process through `replayRunner`, never real GitHub.
 *
 * - D-76: the re-read before a retry reads the permission of a login it has
 *   not seen yet, and trusts a writer's `merged` answer only when that read
 *   says write; a `merged` answer at another head sha never ends the retries;
 *   a failed permission read never stops them; `gh` missing is not retried.
 * - D-77: `gh` missing, or a plain exception, while reading the score is the
 *   `error` answer, never `Score: unavailable`.
 * - D-78: the argument parser and the module strip the same fragments and
 *   refuse the same URLs (the regex is written twice); a fragment never
 *   carries comment-closing text into the hold comment.
 * - D-79: the refusal comes after the rules-file checks, and reads nothing
 *   past the rules file.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, parseMergeGateArgs } from "../../../bin/parse-args.js";
import {
  runAfterRun,
  stripRunUrlFragment,
  validRunUrl,
  type AfterRunResult,
} from "#core/merge-gate/after-run.js";
import { runEvaluate, type EvaluateResult } from "#core/merge-gate/evaluate.js";
import { GhNotFoundError, type GhRunner } from "#core/migrate-projects/gh.js";
import { GitHubError } from "#core/merge-gate/github.js";
import {
  argv,
  baseRules,
  buildAfterRunScenario,
  buildScenario,
  type Call,
  callsMatching,
  type Comment,
  fail,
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
const REQUEST_ID = 9001;
const OTHER_SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-s007-qa-"));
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

/** A writer's `merged` answer (path=fallback) by a login the first read did not see. */
const writerMerged = (login: string, sha = HEAD): Comment => ({
  id: 9200,
  user: { login },
  body: `<!-- merge-gate:v1 request=${REQUEST_ID} door=documentation sha=${sha} outcome=merged path=fallback -->\n**Merge gate: merged**\n`,
  created_at: minutesAgo(NOW, 0),
});

/** A fleet `merged` answer to the request, at `sha`. */
const fleetMerged = (sha: string): Comment => ({
  id: 9100,
  user: { login: "dev-tasks-fleet[bot]" },
  body: `<!-- merge-gate:v1 request=${REQUEST_ID} door=documentation sha=${sha} outcome=merged path=fleet -->\n**Merge gate: merged**\n`,
  created_at: minutesAgo(NOW, 0),
});

/** A scenario whose `merged` post fails with 502, and whose re-reads show `afterMerge`. */
function retryScenario(afterMerge: Comment[][], permissions?: Record<string, string>): Scenario {
  const s = buildScenario({
    comments: [request(minutesAgo(NOW, 1))],
    permissions: permissions ?? { coordinator: "write", owner: "admin" },
  });
  s.responses[argv.post()] = fail(502);
  const req = request(minutesAgo(NOW, 1));
  s.responses[argv.comments()] = [
    pages([req]),
    pages([req]),
    ...afterMerge.map((c) => pages([req, ...c])),
  ];
  return s;
}

const permissionReads = (r: EvalRun, login: string) =>
  callsMatching(r.log, new RegExp(`collaborators/${login}/permission`));

describe("D-76 (QA): the re-read before a retry checks a new login's permission", () => {
  it("a writer not seen before posted the merged answer: its permission is read, the retries end, exit 0", async () => {
    const s = retryScenario([[writerMerged("maintainer")]], {
      coordinator: "write",
      owner: "admin",
      maintainer: "write",
    });
    const r = await evaluate(s);
    expect(permissionReads(r, "maintainer").length).toBe(1);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged", sha: HEAD });
    expect(r.posts.length).toBe(1);
  });

  it.each([
    ["read", "read"],
    ["triage", "triage"],
  ])(
    "a login with %s permission is not trusted: the retries go on (security-negative)",
    async (_n, perm) => {
      const s = retryScenario(
        [[writerMerged("stranger")], [writerMerged("stranger")], [writerMerged("stranger")]],
        { coordinator: "write", owner: "admin", stranger: perm },
      );
      const r = await evaluate(s);
      expect(r.exitCode).toBe(1);
      expect(r.posts.length).toBe(4);
      // Read once, then remembered: not re-read on every retry.
      expect(permissionReads(r, "stranger").length).toBe(1);
    },
  );

  it("a login whose permission read 404s is not trusted (security-negative)", async () => {
    // `buildScenario` answers 404 for a login not listed in `permissions`.
    const s = retryScenario([[writerMerged("ghostwriter")], [], []]);
    s.responses[argv.permission("ghostwriter")] = fail(404);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.posts.length).toBe(4);
  });

  it("a permission read that fails with 500 on the re-read does not stop the retries", async () => {
    const s = retryScenario([[writerMerged("maintainer")], [], []]);
    s.responses[argv.permission("maintainer")] = fail(500);
    s.responses[argv.post()] = [fail(502), fail(502), ok(recorded("comment-created"))];
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(3);
    expect(r.stderr.join("\n")).toMatch(/could not be re-read before the retry/);
  });

  it("a trusted merged answer at another head sha does not end the retries", async () => {
    const stale = fleetMerged(OTHER_SHA);
    const s = retryScenario([[stale], [stale], [stale]]);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(1);
    expect(r.posts.length).toBe(4);
  });

  it("the sha in the found answer is compared without regard to case", async () => {
    const s = retryScenario([[fleetMerged(HEAD.toUpperCase())]]);
    const r = await evaluate(s);
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(1);
  });
});

describe("D-76 (QA): gh missing on the merged post is not retried", () => {
  it("GhNotFoundError on the post: one post, no sleep, no re-read, exit 1, the line still merged", async () => {
    const s = buildScenario({ comments: [request(minutesAgo(NOW, 1))] });
    const r = await evaluate(s, (inner) => async (args) => {
      if (args.join(" ").includes("-X POST")) {
        await inner(args);
        throw new GhNotFoundError();
      }
      return inner(args);
    });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged", sha: HEAD });
    expect(r.posts.length).toBe(1);
    expect(r.sleeps).toEqual([]);
    expect(callsMatching(r.log, /issues\/12\/comments\?per_page/).length).toBe(2);
  });
});

describe("D-77 (QA): only a GitHubError makes the score unavailable", () => {
  const shadow = () => {
    const rules = baseRules() as { doors: Record<string, { mode: string }> };
    rules.doors.documentation.mode = "shadow";
    return buildScenario({ rules, comments: [request(minutesAgo(NOW, 1))] });
  };
  const throwOnScan =
    (make: () => unknown) =>
    (inner: GhRunner): GhRunner =>
    async (args) => {
      if (/issues\/comments\?since=/.test(args.join(" "))) throw make();
      return inner(args);
    };

  it.each<[string, () => unknown]>([
    ["GhNotFoundError", () => new GhNotFoundError()],
    ["a TypeError", () => new TypeError("x is undefined")],
  ])("%s on the scan is the error answer, not Score: unavailable", async (_n, make) => {
    const r = await evaluate(shadow(), throwOnScan(make));
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", door: "documentation" });
    expect(r.posts.every((p) => !p.includes("Score: unavailable"))).toBe(true);
  });

  it("a non-Error value thrown while scoring is still one error line, exit 1 (D-54)", async () => {
    const r = await evaluate(
      shadow(),
      throwOnScan(() => "plain string"),
    );
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(r.posts.every((p) => !p.includes("Score: unavailable"))).toBe(true);
  });

  // QA finding E-1 (low), fixed: a thrown non-Error value was reported as
  // "GitHub error: undefined". The detail now keeps the value, and only a
  // GitHubError is labelled "GitHub error".
  it("a non-Error value thrown while scoring is named in the detail", async () => {
    const r = await evaluate(
      shadow(),
      throwOnScan(() => "plain string"),
    );
    expect(r.line?.detail).toContain("plain string");
    expect(r.line?.detail).not.toContain("undefined");
    expect(r.line?.detail).toMatch(/^internal error: /);
  });

  it("a TypeError thrown while scoring is an internal error, not a GitHub error", async () => {
    const r = await evaluate(
      shadow(),
      throwOnScan(() => new TypeError("x is undefined")),
    );
    expect(r.exitCode).toBe(1);
    expect(r.line?.detail).toBe("internal error: x is undefined");
  });

  it("a GitHubError outside the score read keeps the 'GitHub error' label", async () => {
    const r = await evaluate(
      buildScenario({ comments: [request(minutesAgo(NOW, 1))] }),
      (inner) => async (args) => {
        if (/pulls\/12\/files/.test(args.join(" "))) {
          throw new GitHubError("the changed files", 500, "server exploded");
        }
        return inner(args);
      },
    );
    expect(r.exitCode).toBe(1);
    expect(r.line?.outcome).toBe("error");
    expect(r.line?.detail).toMatch(/^GitHub error: /);
  });
});

describe("D-78 (QA): the parser and the module agree on every run URL", () => {
  const parse = (url: string) =>
    parseMergeGateArgs(parseArgs(["merge-gate", "after-run", MERGE_SHA, "--run-url", url]));

  const inputs = [
    RUN_URL,
    `${RUN_URL}#`,
    `${RUN_URL}#summary-1`,
    `${RUN_URL}?pr=12#step:4:12`,
    `${RUN_URL}#%3Cb%3E`,
    `${RUN_URL}#--`,
    `${RUN_URL}#-->`,
    `${RUN_URL}#a#b`,
    `${RUN_URL}##`,
    `${RUN_URL}#a b`,
    `${RUN_URL}#\n`,
    `${RUN_URL}#\u00e9`,
    `${RUN_URL}#)`,
    `${RUN_URL}#[x]`,
    `${RUN_URL}#*`,
    `https://github.com:443/o/r/actions/runs/1#x`,
    `https://github.com#x`,
    `https://#x`,
    `HTTPS://github.com/o/r#x`,
    `javascript:alert(1)//#x`,
    `https://github.com/o/r/actions/runs/1#x\u0000`,
  ];

  it.each(inputs)("%j: the parser's answer equals the module's", (url) => {
    const parsed = parse(url);
    const stripped = stripRunUrlFragment(url);
    const moduleOk = validRunUrl(stripped);
    expect(parsed.ok).toBe(moduleOk);
    if (parsed.ok) expect((parsed as { runUrl: string }).runUrl).toBe(stripped);
  });

  it.each([
    [`${RUN_URL}?pr=12#step:4:12`, `${RUN_URL}?pr=12`],
    [`${RUN_URL}#%3Cb%3E`, RUN_URL],
    [`${RUN_URL}#--`, RUN_URL],
    [`${RUN_URL}##`, `${RUN_URL}#`],
  ])("stripRunUrlFragment(%j) is %j", (url, want) => {
    expect(stripRunUrlFragment(url)).toBe(want);
  });

  it.each([`${RUN_URL}#-->`, `${RUN_URL}##`, `${RUN_URL}#[x]`, `${RUN_URL}#\u00e9`])(
    "%j is refused: no comment-closing or non-URL text reaches the hold comment",
    (url) => {
      expect(validRunUrl(stripRunUrlFragment(url))).toBe(false);
      expect(parse(url)).toMatchObject({ ok: false });
    },
  );

  it("a stripped fragment never reaches a call or the comment: the module, with a query kept", async () => {
    const log: Call[] = [];
    const r = await runAfterRun({
      runner: replayRunner(buildAfterRunScenario(), log),
      sha: MERGE_SHA,
      runUrl: `${RUN_URL}?pr=12#step:4:12`,
      repo: REPO,
      tmpDir: tmp,
      log: () => {},
    });
    expect(r.exitCode).toBe(0);
    const bodies = callsMatching(log, /-X POST .*\/comments/).map(
      (c) => (JSON.parse(c.input!) as { body: string }).body,
    );
    expect(bodies.length).toBe(1);
    expect(bodies[0]).toContain(`<${RUN_URL}?pr=12>`);
    expect(bodies[0]).not.toContain("#step");
    expect(log.some((c) => c.argv.join(" ").includes("#step"))).toBe(false);
  });
});

describe("D-79 (QA): the refusal's place in the order", () => {
  async function afterRun(s: Scenario): Promise<AfterRunResult & { log: Call[] }> {
    const log: Call[] = [];
    const r = await runAfterRun({
      runner: replayRunner(s, log),
      sha: MERGE_SHA,
      runUrl: RUN_URL,
      repo: REPO,
      tmpDir: tmp,
      log: () => {},
    });
    return { ...r, log };
  }
  const writes = (log: Call[]) => log.filter((c) => c.argv.includes("-X"));

  it("App token and no rules file: not a gate merge, exit 0, no writes (the no-gate answer wins)", async () => {
    const r = await afterRun(buildAfterRunScenario({ token: "app", rules: null }));
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("not-a-gate-merge");
    expect(writes(r.log)).toEqual([]);
  });

  it("App token and an invalid rules file with fleet_app null: the invalid-file error, not D-79", async () => {
    const r = await afterRun(
      buildAfterRunScenario({
        token: "app",
        rules: { ...baseRules(), fleet_app: null, doors: "not an object" },
      }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/invalid/);
    expect(writes(r.log)).toEqual([]);
  });

  it("App token, fleet_app null: no call after the rules file, no hold issue read, no comment read", async () => {
    const r = await afterRun(
      buildAfterRunScenario({ token: "app", rules: { ...baseRules(), fleet_app: null } }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/Nothing was written/);
    const last = r.log[r.log.length - 1].argv.join(" ");
    expect(last).toBe(argv.rules());
    expect(callsMatching(r.log, /issues\/7|comments|permission/)).toEqual([]);
    expect(r.pulls).toEqual([]);
  });
});
