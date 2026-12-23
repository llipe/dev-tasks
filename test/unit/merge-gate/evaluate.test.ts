/**
 * S-004 (#375): `evaluate` in process, against the recorded answers through
 * an injected `GhRunner`, with an injected clock and retry delay (D-54).
 * The spawned binary is `evaluate-cli.test.ts`; this file holds what needs
 * the injected delay (S-004 AC-8, MC-20) and the finer call-log assertions.
 * Every result about tokens and permissions is verified against a double
 * only; real GitHub is MN-1.
 *
 * S-005 (#376): "shadow score" (S-005 AC-5 to AC-7 end to end, MU-60) and
 * "fixes from the S-004 review" (D-54, D-70, D-71, the default-branch
 * guard, the gate's own text left unescaped; S-005 AC-8).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEvaluate, type EvaluateResult } from "#core/merge-gate/evaluate.js";
import { parseGateComment } from "#core/merge-gate/comment.js";
import { GhNotFoundError, type GhRunner } from "#core/migrate-projects/gh.js";
import {
  argv,
  baseRules,
  buildScenario,
  type Call,
  callsMatching,
  fail,
  FLEET,
  HEAD,
  HEAD_REF,
  minutesAgo,
  ok,
  pages,
  recorded,
  replayRunner,
  REPO,
  request,
  type ScanComment,
  type Scenario,
  type ScenarioOptions,
} from "./helpers/gh-scenario.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-evaluate-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface Run extends EvaluateResult {
  log: Call[];
  stderr: string[];
  sleeps: number[];
  posts: string[];
}

async function run(
  scenario: Scenario,
  opts: { repo?: string | undefined; now?: number; wrap?: (r: GhRunner) => GhRunner } = {},
): Promise<Run> {
  const log: Call[] = [];
  const stderr: string[] = [];
  const sleeps: number[] = [];
  const replay = replayRunner(scenario, log);
  const result = await runEvaluate({
    runner: opts.wrap === undefined ? replay : opts.wrap(replay),
    pr: 12,
    repo: "repo" in opts ? opts.repo : REPO,
    cli: "9.9.9",
    now: () => new Date(opts.now ?? NOW),
    retry: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      delayMs: 5000,
    },
    tmpDir: tmp,
    log: (line) => stderr.push(line),
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map((c) => JSON.parse(c.input!).body);
  return { ...result, log, stderr, sleeps, posts };
}

/** A fleet-path scenario with a fresh request from a writer. */
const scenario = (o: ScenarioOptions = {}) =>
  buildScenario({ comments: [request(minutesAgo(NOW, 1))], ...o });

const KEYS = ["marker", "cli", "outcome", "door", "sha", "path", "condition", "detail"];

describe("the merge (S-004 AC-4, AC-7, AC-11; §8.5, D-14, D-58)", () => {
  it("documentation on, all hold: merge at the head sha, delete the branch, one merged comment", async () => {
    const r = await run(scenario());
    expect(r.exitCode).toBe(0);
    expect(Object.keys(r.line!)).toEqual(KEYS);
    expect(r.line).toEqual({
      marker: "merge-gate:v1",
      cli: "9.9.9",
      outcome: "merged",
      door: "documentation",
      sha: HEAD,
      path: "fleet",
      condition: null,
      detail: expect.stringContaining("every condition holds"),
    });
    const merges = callsMatching(r.log, /pulls\/12\/merge/);
    expect(merges.map((c) => c.argv)).toEqual([
      [
        "api",
        "-X",
        "PUT",
        `repos/${REPO}/pulls/12/merge`,
        "-f",
        "merge_method=merge",
        "-f",
        `sha=${HEAD}`,
      ],
    ]);
    expect(callsMatching(r.log, /-X DELETE/).map((c) => c.argv.join(" "))).toEqual([
      argv.deleteRef(),
    ]);
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toEqual({
      known: true,
      version: 1,
      marker: { request: 9001, door: "documentation", sha: HEAD, outcome: "merged", path: "fleet" },
    });
    for (const c of ["files", "state", "checks", "review", "hold", "request"]) {
      expect(r.posts[0]).toMatch(new RegExp(`\\| ${c} \\| pass`));
    }
  });

  it("the comments are re-read immediately before the merge call", async () => {
    const r = await run(scenario());
    const keys = r.log.map((c) => c.argv.join(" "));
    const merge = keys.indexOf(argv.merge());
    expect(keys.slice(0, merge).filter((k) => k === argv.comments()).length).toBe(2);
    expect(keys[merge - 1]).toBe(argv.comments());
  });

  it("another trusted answer that appears before the merge ends with nothing, no merge (D-58)", async () => {
    const s = scenario();
    const answer = {
      id: 9100,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet -->\n**Merge gate: merged**`,
      created_at: minutesAgo(NOW, 0),
    };
    s.responses[argv.comments()] = [
      pages([request(minutesAgo(NOW, 1))]),
      pages([request(minutesAgo(NOW, 1)), answer]),
    ];
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "nothing", detail: expect.stringContaining("9100") });
    expect(callsMatching(r.log, /merge -f/)).toEqual([]);
    expect(r.posts).toEqual([]);
  });

  it("the fallback acting after a fleet error merges: the error read first is not a new answer", async () => {
    const fleetError = {
      id: 9100,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v1 request=9001 door=none sha=${HEAD} outcome=error path=fleet -->`,
      created_at: minutesAgo(NOW, 1),
    };
    const r = await run(
      buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 2)), fleetError] }),
    );
    expect(r.line).toMatchObject({ outcome: "merged", path: "fallback" });
    expect(r.posts[0].split("\n")[1]).toContain("local fallback: fleet error");
  });

  it("an untrusted answer that appears before the merge does not stop it", async () => {
    const s = scenario();
    const forged = {
      id: 9100,
      user: { login: "github-actions[bot]" },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet -->`,
      created_at: minutesAgo(NOW, 0),
    };
    s.responses[argv.comments()] = [
      pages([request(minutesAgo(NOW, 1))]),
      pages([request(minutesAgo(NOW, 1)), forged]),
    ];
    expect((await run(s)).line?.outcome).toBe("merged");
  });

  it("a writer who first appears in the re-read has their permission read", async () => {
    const s = scenario({ permissions: { coordinator: "write", lead: "maintain" } });
    const answer = {
      id: 9100,
      user: { login: "lead" },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=error path=fallback -->`,
      created_at: minutesAgo(NOW, 0),
    };
    s.responses[argv.comments()] = [
      pages([request(minutesAgo(NOW, 1))]),
      pages([request(minutesAgo(NOW, 1)), answer]),
    ];
    const r = await run(s);
    expect(r.line?.outcome).toBe("nothing");
    expect(callsMatching(r.log, /collaborators\/lead\/permission/).length).toBe(1);
  });

  it.each([
    ["405", fail(405, recorded("merge-405")), "Pull Request is not mergeable"],
    ["409 (head moved)", fail(409, recorded("merge-409")), "Head branch was modified"],
    [
      "403 (App without contents: write)",
      fail(403, { message: "Resource not accessible by integration" }),
      "Resource not accessible",
    ],
  ])(
    "a rejected merge (%s) is not-merged: state with GitHub's message, no delete",
    async (_n, answer, message) => {
      const r = await run(scenario({ merge: answer }));
      expect(r.exitCode).toBe(0);
      expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
      expect(r.line?.detail).toContain(message);
      expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
      expect(r.posts.length).toBe(1);
      expect(r.posts[0].split("\n")[1]).toContain("**Merge gate: not merged: state**");
      expect(r.posts[0]).toContain(message);
    },
  );

  it("a merge answered 'already merged' ends with nothing and no comment (D-58)", async () => {
    const s = scenario({ merge: fail(405, { message: "Pull Request is not mergeable" }) });
    s.responses[argv.pull()] = [
      ok(recorded("pull")),
      ok({ ...recorded("pull"), state: "closed", merged: true, mergeable: null }),
    ];
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({
      outcome: "nothing",
      detail: expect.stringMatching(/already merged/),
    });
    expect(r.posts).toEqual([]);
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("a failed branch delete is reported in the comment; the outcome stays merged", async () => {
    const r = await run(scenario({ deleteRef: fail(422, recorded("ref-delete-422")) }));
    expect(r.exitCode).toBe(0);
    expect(r.line?.outcome).toBe("merged");
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "merged" } });
    expect(r.posts[0]).toContain("the head branch was not deleted");
    expect(r.posts[0]).toContain("Reference does not exist");
  });

  it("a head branch in a fork is not deleted (S-004 AC-15)", async () => {
    const pull = recorded("pull");
    pull.head.repo = { full_name: "someone/riel" };
    const r = await run(scenario({ pull }));
    expect(r.line?.outcome).toBe("merged");
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("a head branch whose fork was deleted is not deleted either", async () => {
    const pull = recorded("pull");
    pull.head.repo = null;
    const r = await run(scenario({ pull }));
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("a branch name with a # is encoded in the delete call", async () => {
    const pull = recorded("pull");
    pull.head.ref = "docs/x#1";
    const s = scenario({ pull });
    s.responses[`api -X DELETE repos/${REPO}/git/refs/heads/docs/x%231`] = ok(null);
    const r = await run(s);
    expect(callsMatching(r.log, /-X DELETE/).map((c) => c.argv[3])).toEqual([
      `repos/${REPO}/git/refs/heads/docs/x%231`,
    ]);
  });
});

describe("mergeable re-read (S-004 AC-8, MC-20; D-54)", () => {
  const withMergeable = (...values: (boolean | null)[]) =>
    values.map((m) => ok({ ...recorded("pull"), mergeable: m }));

  it("null on four reads: three re-reads at the given delay, then state fails", async () => {
    const s = scenario();
    s.responses[argv.pull()] = withMergeable(null, null, null, null, true);
    const r = await run(s);
    expect(r.sleeps).toEqual([5000, 5000, 5000]);
    expect(callsMatching(r.log, new RegExp(`^${argv.pull()}$`)).length).toBe(4);
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(r.posts[0]).toContain("mergeability unknown");
    expect(callsMatching(r.log, /merge -f/)).toEqual([]);
  });

  it("null then true proceeds to the merge", async () => {
    const s = scenario();
    s.responses[argv.pull()] = withMergeable(null, true);
    const r = await run(s);
    expect(r.sleeps).toEqual([5000]);
    expect(r.line?.outcome).toBe("merged");
  });

  it("no re-read for a request that never reaches the door", async () => {
    const s = buildScenario({ comments: [] });
    s.responses[argv.pull()] = withMergeable(null);
    const r = await run(s);
    expect(r.line?.outcome).toBe("nothing");
    expect(r.sleeps).toEqual([]);
  });
});

describe("path from the credential (S-004 AC-1; D-36)", () => {
  it("a user token is the fallback path, which acts only after fleet silence", async () => {
    const r = await run(buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 31))] }));
    expect(r.line).toMatchObject({ outcome: "merged", path: "fallback" });
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { path: "fallback" } });
    expect(r.posts[0].split("\n")[1]).toContain("local fallback: fleet silent 31 minutes");
  });

  it("the fallback before silence waits and posts nothing", async () => {
    const r = await run(buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 10))] }));
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({
      outcome: "wait",
      path: "fallback",
      detail: expect.stringContaining("20 minutes"),
    });
    expect(r.posts).toEqual([]);
    expect(callsMatching(r.log, /files|check-runs|status|issues\/7|protection/)).toEqual([]);
  });

  it("neither token: exit 11, no JSON line, nothing posted", async () => {
    const r = await run(scenario({ token: "none" }));
    expect(r.exitCode).toBe(11);
    expect(r.line).toBeNull();
    expect(r.log.map((c) => c.argv.join(" "))).toEqual([argv.installation, argv.user]);
    expect(r.stderr.join("\n")).toMatch(/authenticat/);
  });

  it("gh missing: exit 11, no JSON line", async () => {
    const r = await runEvaluate({
      runner: async () => {
        throw new GhNotFoundError();
      },
      pr: 12,
      repo: REPO,
      cli: "9.9.9",
      now: () => new Date(NOW),
      retry: { sleep: async () => {}, delayMs: 1 },
      tmpDir: tmp,
      log: () => {},
    });
    expect(r).toEqual({ exitCode: 11, line: null });
  });
});

describe("rules (S-004 AC-2, AC-3, AC-6; §5.1, §8.1)", () => {
  it("no rules file: nothing, no comment, exit 0, and the pull request is not read", async () => {
    for (const token of ["app", "user"] as const) {
      const r = await run(scenario({ token, rules: null }));
      expect(r.exitCode).toBe(0);
      expect(r.line).toEqual({
        marker: "merge-gate:v1",
        cli: "9.9.9",
        outcome: "nothing",
        door: null,
        sha: null,
        path: token === "app" ? "fleet" : "fallback",
        condition: null,
        detail: expect.stringContaining("no rules file"),
      });
      expect(r.posts).toEqual([]);
      expect(callsMatching(r.log, /pulls\/12/)).toEqual([]);
    }
  });

  it("the rules are read from the default branch only, never the head", async () => {
    const s = scenario();
    s.responses[argv.repo()] = ok({ ...recorded("repo"), default_branch: "trunk" });
    s.responses[argv.rules(REPO, "trunk")] = s.responses[argv.rules()];
    const pull = recorded("pull");
    pull.base.ref = "trunk";
    s.responses[argv.pull()] = ok(pull);
    s.responses[argv.protection("trunk")] = ok(recorded("protection"));
    const r = await run(s);
    expect(r.line?.outcome).toBe("merged");
    const contents = callsMatching(r.log, /contents\//).map((c) => c.argv.join(" "));
    expect(contents).toEqual([argv.rules(REPO, "trunk")]);
  });

  it("a pull request that changes the rules file to on gets no-door, no merge (PRD AC-8)", async () => {
    const r = await run(scenario({ files: [".dev-tasks/merge-gate.json", "docs/a.md"] }));
    expect(r.line).toMatchObject({ outcome: "no-door", door: "none", condition: "files" });
    expect(r.line?.detail).toContain(".dev-tasks/merge-gate.json");
    expect(callsMatching(r.log, /merge -f/)).toEqual([]);
    expect(r.posts.length).toBe(1);
  });

  it("an invalid rules file is refused once on the fleet path, door none, exit 0", async () => {
    const r = await run(scenario({ rules: "{ not json" }));
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({
      outcome: "not-merged",
      door: "none",
      condition: "rules",
      sha: HEAD,
    });
    expect(parseGateComment(r.posts[0])).toMatchObject({
      marker: { door: "none", outcome: "not-merged" },
    });
    expect(callsMatching(r.log, /files|check-runs|merge -f/)).toEqual([]);
  });

  it("an invalid rules file on the fallback path is printed, not posted", async () => {
    const r = await run(
      buildScenario({
        token: "user",
        rules: "{ not json",
        comments: [request(minutesAgo(NOW, 40))],
      }),
    );
    expect(r.line).toMatchObject({ outcome: "nothing", condition: "rules", path: "fallback" });
    expect(r.posts).toEqual([]);
  });

  it("fleet_app null on the fallback path is a rules refusal, printed (D-66)", async () => {
    const r = await run(
      buildScenario({
        token: "user",
        rules: { ...baseRules(), fleet_app: null },
        comments: [request(minutesAgo(NOW, 40))],
      }),
    );
    expect(r.line).toMatchObject({
      outcome: "nothing",
      condition: "rules",
      detail: expect.stringContaining("fleet_app"),
    });
    expect(r.posts).toEqual([]);
  });

  it("rules contents 500 is an error, exit 1, never no gate; no request identified, no comment", async () => {
    const r = await run(scenario({ rules: fail(500) }));
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", condition: null });
    expect(r.line?.detail).toContain("rules file");
    expect(r.posts).toEqual([]);
  });

  it("a rules file that is a directory is a rules refusal on the fleet path", async () => {
    const r = await run(scenario({ rules: ok(recorded("contents-dir")) }));
    expect(r.line).toMatchObject({
      outcome: "not-merged",
      condition: "rules",
      detail: expect.stringContaining("directory"),
    });
  });
});

describe("shadow (S-004 AC-5; PRD AC-9)", () => {
  const shadow = {
    ...baseRules(),
    doors: {
      ...(baseRules().doors as object),
      documentation: { mode: "shadow", include: ["docs/**"] },
    },
  };

  it("would-merge: one comment, no merge call, no delete", async () => {
    const r = await run(scenario({ rules: shadow }));
    expect(r.line).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(r.posts.length).toBe(1);
    expect(callsMatching(r.log, /pulls\/12\/merge|-X DELETE/)).toEqual([]);
  });

  it("would-not-merge: one comment naming the condition, no merge call", async () => {
    const r = await run(
      scenario({
        rules: shadow,
        checkRunPages: [[{ name: "test", status: "completed", conclusion: "failure" }]],
      }),
    );
    expect(r.line).toMatchObject({ outcome: "would-not-merge", condition: "checks" });
    expect(r.posts.length).toBe(1);
    expect(callsMatching(r.log, /pulls\/12\/merge|-X DELETE/)).toEqual([]);
  });

  it("the comments are not re-read for a shadow verdict", async () => {
    const r = await run(scenario({ rules: shadow }));
    expect(r.log.filter((c) => c.argv.join(" ") === argv.comments()).length).toBe(1);
  });
});

describe("errors (S-004 AC-9; D-50, §13)", () => {
  it.each([
    ["check runs 500", argv.checkRuns(), fail(500)],
    [
      "statuses 502 on page 2",
      argv.status(),
      {
        stdout: '{"state":"success","statuses":[]}',
        stderr: "gh: Server Error (HTTP 502)\n",
        exitCode: 1,
      },
    ],
    ["files 502", argv.files(), fail(502)],
  ])(
    "%s after the request was identified: an error comment, exit 1, no merge",
    async (_n, key, answer) => {
      const s = scenario();
      s.responses[key] = answer;
      const r = await run(s);
      expect(r.exitCode).toBe(1);
      expect(r.line).toMatchObject({ outcome: "error", path: "fleet", sha: HEAD });
      expect(r.posts.length).toBe(1);
      expect(parseGateComment(r.posts[0])).toMatchObject({
        marker: { outcome: "error", path: "fleet", request: 9001 },
      });
      expect(callsMatching(r.log, /merge -f/)).toEqual([]);
    },
  );

  it("an error on the fallback path carries the fallback reason", async () => {
    const s = buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 31))] });
    s.responses[argv.checkRuns()] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(parseGateComment(r.posts[0])).toMatchObject({
      marker: { outcome: "error", path: "fallback" },
    });
    expect(r.posts[0].split("\n")[1]).toContain("local fallback: fleet silent 31 minutes");
  });

  it("comments 500 before a request is identified: exit 1, no comment", async () => {
    const s = scenario();
    s.responses[argv.comments()] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(r.posts).toEqual([]);
  });

  it("the re-read before the merge failing is an error comment, no merge", async () => {
    const s = scenario();
    s.responses[argv.comments()] = [pages([request(minutesAgo(NOW, 1))]), fail(500)];
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", door: "documentation" });
    expect(callsMatching(r.log, /merge -f/)).toEqual([]);
    expect(parseGateComment(r.posts[0])).toMatchObject({
      marker: { outcome: "error", door: "documentation" },
    });
  });

  it("D-74: a comment post that keeps failing after a merge is retried three times, then exit 1 with the line still merged", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({
      outcome: "merged",
      detail: expect.stringContaining("the comment was not posted"),
    });
    expect(callsMatching(r.log, /-X POST/).length).toBe(4);
    expect(r.sleeps).toEqual([5000, 5000, 5000]);
    expect(callsMatching(r.log, /pulls\/12\/merge/).length).toBe(1);
    expect(r.stderr.join("\n")).toMatch(/could not be posted/);
  });

  it("D-74: a comment post that fails twice after a merge, then succeeds, is merged, exit 0", async () => {
    const s = scenario();
    s.responses[argv.post()] = [fail(502), fail(502), ok(recorded("comment-created"))];
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.line?.detail).not.toContain("not posted");
    expect(callsMatching(r.log, /-X POST/).length).toBe(3);
    expect(r.sleeps).toEqual([5000, 5000]);
  });

  it("D-74: the post retries use the after-merge delay when one is given", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(500);
    const delays: number[] = [];
    const log: Call[] = [];
    const r = await runEvaluate({
      runner: replayRunner(s, log),
      pr: 12,
      repo: REPO,
      cli: "9.9.9",
      now: () => new Date(NOW),
      retry: { sleep: async () => {}, delayMs: 5000 },
      afterMerge: {
        sleep: async (ms) => {
          delays.push(ms);
        },
        delayMs: 7,
      },
      tmpDir: tmp,
      log: () => {},
    });
    expect(r.exitCode).toBe(1);
    expect(delays).toEqual([7, 7, 7]);
  });

  it("a failed comment post for a verdict exits 1 and posts nothing else", async () => {
    const s = scenario({
      rules: {
        ...baseRules(),
        doors: {
          ...(baseRules().doors as object),
          documentation: { mode: "shadow", include: ["docs/**"] },
        },
      },
    });
    s.responses[argv.post()] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "would-merge" });
    expect(callsMatching(r.log, /-X POST/).length).toBe(1);
  });

  it("the body file is removed after posting", async () => {
    await run(scenario());
    expect(readdirSync(tmp)).toEqual([]);
  });
});

describe("conditions read from GitHub (S-004 AC-10; D-40, D-51)", () => {
  it("write access is read from the permission endpoint for the request author", async () => {
    const r = await run(scenario({ permissions: { coordinator: "read" } }));
    expect(r.line).toMatchObject({
      outcome: "nothing",
      detail: expect.stringContaining("write permission"),
    });
    expect(callsMatching(r.log, /collaborators\/coordinator\/permission/).length).toBe(1);
    expect(r.posts).toEqual([]);
  });

  it("hold issue 404 fails hold (fail closed)", async () => {
    const r = await run(scenario({ hold: fail(404) }));
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
  });

  it("merge_hold_issue null fails hold and reads no issue", async () => {
    const r = await run(scenario({ rules: { ...baseRules(), merge_hold_issue: null } }));
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(callsMatching(r.log, /issues\/7$/)).toEqual([]);
  });

  it("a failed check run on page 2 fails checks", async () => {
    const run30 = Array.from({ length: 30 }, (_, i) => ({
      name: `c${i}`,
      status: "completed",
      conclusion: "success",
    }));
    const r = await run(
      scenario({
        checkRunPages: [run30, [{ name: "late", status: "completed", conclusion: "failure" }]],
      }),
    );
    expect(r.line).toMatchObject({
      outcome: "not-merged",
      condition: "checks",
      detail: expect.stringContaining("late"),
    });
  });

  it("changed_files of 3,000 is no door, no merge", async () => {
    const r = await run(scenario({ pull: { changed_files: 3000 } }));
    expect(r.line).toMatchObject({ outcome: "no-door" });
    expect(callsMatching(r.log, /merge -f/)).toEqual([]);
  });

  it.each([
    [404, true],
    [403, true],
    [200, false],
  ] as const)("protection %d: the notice is in the comment: %s", async (code, notice) => {
    const r = await run(scenario({ protection: code }));
    expect(r.posts[0].includes("no server-side protection found")).toBe(notice);
    expect(r.line?.outcome).toBe("merged");
  });

  it("the fleet answers a request once (idempotent)", async () => {
    const answered = {
      id: 9100,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet -->`,
      created_at: minutesAgo(NOW, 0),
    };
    const r = await run(buildScenario({ comments: [request(minutesAgo(NOW, 1)), answered] }));
    expect(r.line?.outcome).toBe("nothing");
    expect(r.posts).toEqual([]);
  });
});

describe("repository (S-004 AC-12; D-54)", () => {
  it("without --repo the repository comes from gh repo view", async () => {
    const r = await run(scenario(), { repo: undefined });
    expect(r.log[1].argv).toEqual(["repo", "view", "--json", "nameWithOwner"]);
    expect(r.line?.outcome).toBe("merged");
  });

  it("with --repo no gh repo view call is made and every endpoint uses it", async () => {
    const r = await run(scenario());
    expect(callsMatching(r.log, /^repo view/)).toEqual([]);
    for (const c of r.log.slice(1)) expect(c.argv.join(" ")).toContain(`repos/${REPO}`);
  });

  it("the head branch name is the one deleted", async () => {
    const r = await run(scenario());
    expect(callsMatching(r.log, /-X DELETE/)[0].argv[3]).toBe(
      `repos/${REPO}/git/refs/heads/${HEAD_REF}`,
    );
  });
});

describe("the user manual's evaluate section (S-004 AC-17)", () => {
  const manual = readFileSync(
    join(import.meta.dirname, "../../../docs/dev-tasks-user-manual.md"),
    "utf-8",
  );
  const section = manual.slice(
    manual.indexOf("### `dev-tasks merge-gate evaluate`"),
    manual.indexOf("\n### ", manual.indexOf("### `dev-tasks merge-gate evaluate`") + 5),
  );

  it("states that requests, owner notes and fallback runs use a user token, and the App token is the fleet's alone", () => {
    expect(section).toMatch(
      /A request \(`\/merge <sha>`\), an owner note .* and a fallback run use a \*\*user\*\* token/,
    );
    expect(section).toContain("An App token is the fleet's alone.");
  });
});

/** A runner that throws, like a killed or unreachable `gh`, for argv matching `pattern`. */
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

const DAY = 24 * 60 * 60_000;
const iso = (t: number) => new Date(t).toISOString();
/** A 40-hex head commit and merge commit for an earlier pull request `n`. */
const headOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "a");
const mergeOf = (n: number) => `${n}`.padStart(4, "0").padEnd(40, "e");

/** A trusted `would-merge` verdict on pull request `n`, as the scan returns it. */
function verdictOn(
  n: number,
  at: number,
  o: { door?: string; login?: string; path?: string; outcome?: string; id?: number } = {},
): ScanComment {
  const id = o.id ?? 70_000 + n;
  return {
    id,
    issue: n,
    user: { login: o.login ?? `${FLEET}[bot]` },
    body:
      `<!-- merge-gate:v1 request=${id - 1} door=${o.door ?? "documentation"} sha=${headOf(n)} ` +
      `outcome=${o.outcome ?? "would-merge"} path=${o.path ?? "fleet"} -->\n**Merge gate: would merge**\n`,
    created_at: iso(at),
    updated_at: iso(at),
  };
}

/** The pull-request answer for an earlier verdict's pull request. */
function pullOf(n: number, fate: "merged" | "open" | "closed", at = 0) {
  const p = recorded("pull-merged");
  p.number = n;
  p.head.sha = headOf(n);
  if (fate === "merged") {
    Object.assign(p, { merged_at: iso(at), closed_at: iso(at), merge_commit_sha: mergeOf(n) });
  } else if (fate === "open") {
    Object.assign(p, { state: "open", merged: false, merged_at: null, closed_at: null });
  } else {
    Object.assign(p, { merged: false, merged_at: null, closed_at: iso(at) });
  }
  return p;
}

const shadowRules = (door: "documentation" | "standard" = "documentation") => ({
  ...baseRules(),
  doors:
    door === "documentation"
      ? {
          ...(baseRules().doors as object),
          documentation: { mode: "shadow", include: ["docs/**"] },
        }
      : { documentation: { mode: "on", include: ["docs/**"] }, standard: { mode: "shadow" } },
});

describe("shadow score (S-005 AC-5 to AC-7; §8.6, §8.7, D-52)", () => {
  /** Earlier verdicts on #3 and #4 (merged at their commit) and #5 (open). */
  const earlier = (): ScenarioOptions => ({
    rules: shadowRules(),
    scan: [verdictOn(3, NOW - 6 * DAY), verdictOn(4, NOW - 4 * DAY), verdictOn(5, NOW - 2 * DAY)],
    pulls: {
      3: pullOf(3, "merged", NOW - 6 * DAY + 3_600_000),
      4: pullOf(4, "merged", NOW - 4 * DAY + 3_600_000),
      5: pullOf(5, "open"),
    },
    mergeRuns: { [mergeOf(3)]: [], [mergeOf(4)]: [] },
  });

  it("a would-merge carries the door's score: scan since now minus 90 days, each verdict's pull request read", async () => {
    const r = await run(scenario(earlier()));
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(callsMatching(r.log, /issues\/comments\?since=/).map((c) => c.argv.join(" "))).toEqual([
      argv.scan(iso(NOW - 90 * DAY)),
    ]);
    for (const n of [3, 4, 5])
      expect(callsMatching(r.log, new RegExp(`pulls/${n}$`)).length).toBe(1);
    expect(callsMatching(r.log, new RegExp(mergeOf(5)))).toEqual([]);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).toContain(
      `Score, documentation door: 2 clean since ${iso(NOW - 6 * DAY).slice(0, 10)}. Bar: 30 clean over 14 days. not met.`,
    );
    expect(r.stderr.join("\n")).toMatch(/score, documentation door: 2 clean/);
  });

  it("a would-not-merge carries the score line too", async () => {
    const r = await run(
      scenario({
        ...earlier(),
        checkRunPages: [[{ name: "test", status: "completed", conclusion: "failure" }]],
      }),
    );
    expect(r.line).toMatchObject({ outcome: "would-not-merge", condition: "checks" });
    expect(r.posts[0]).toContain("Score, documentation door: 2 clean since");
  });

  it("no earlier verdicts: 0 clean, no date", async () => {
    const r = await run(scenario({ rules: shadowRules() }));
    expect(r.posts[0]).toContain(
      "Score, documentation door: 0 clean. Bar: 30 clean over 14 days. not met.",
    );
  });

  it("MC-45: the score line is for the comment's own door only", async () => {
    const r = await run(
      scenario({
        rules: shadowRules("standard"),
        files: ["src/index.ts"],
        scan: [
          verdictOn(3, NOW - 6 * DAY, { door: "standard" }),
          verdictOn(4, NOW - 4 * DAY, { door: "documentation" }),
        ],
        pulls: { 3: pullOf(3, "merged", NOW - 5 * DAY) },
        mergeRuns: { [mergeOf(3)]: [] },
      }),
    );
    expect(r.line).toMatchObject({ door: "standard" });
    expect(r.posts[0]).toContain(
      `Score, standard door: 1 clean since ${iso(NOW - 5 * DAY).slice(0, 10)}.`,
    );
    expect(r.posts[0]).not.toContain("Score, documentation door");
    expect(callsMatching(r.log, /pulls\/4$/)).toEqual([]);
  });

  it("a forged verdict from github-actions[bot] or a read-only collaborator is not read", async () => {
    const r = await run(
      scenario({
        rules: shadowRules(),
        scan: [
          verdictOn(3, NOW - 6 * DAY, { login: "github-actions[bot]" }),
          verdictOn(4, NOW - 4 * DAY, { login: "reader", path: "fallback" }),
        ],
        permissions: { coordinator: "write", owner: "admin", reader: "read" },
      }),
    );
    expect(r.posts[0]).toContain("Score, documentation door: 0 clean.");
    expect(callsMatching(r.log, /pulls\/[34]$/)).toEqual([]);
    expect(callsMatching(r.log, /collaborators\/reader\/permission/).length).toBe(1);
  });

  it("an owner's /merge miss found in the scan resets the score", async () => {
    const s = earlier();
    s.scan!.push({
      id: 71_000,
      issue: 3,
      user: { login: "owner" },
      body: "/merge miss the guide linked a page that does not exist",
      created_at: iso(NOW - DAY),
    });
    const r = await run(scenario(s));
    expect(r.posts[0]).toContain("Score, documentation door: 0 clean.");
  });

  it("MU-60: 30 clean over 15 days meets the bar and changes nothing: no merge, no rules write", async () => {
    const scan: ScanComment[] = [];
    const pulls: Record<number, Record<string, unknown>> = {};
    const mergeRuns: Record<string, unknown[]> = {};
    for (let i = 0; i < 30; i++) {
      const n = 100 + i;
      const mergedAt = NOW - 15 * DAY + i * 6 * 3_600_000;
      scan.push(verdictOn(n, mergedAt - 3_600_000));
      pulls[n] = pullOf(n, "merged", mergedAt);
      mergeRuns[mergeOf(n)] = [];
    }
    const r = await run(scenario({ rules: shadowRules(), scan, pulls, mergeRuns }));
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge" });
    expect(r.posts[0]).toContain(
      `Score, documentation door: 30 clean since ${iso(NOW - 15 * DAY).slice(0, 10)}. Bar: 30 clean over 14 days. met.`,
    );
    expect(callsMatching(r.log, /pulls\/12\/merge|-X (DELETE|PUT|PATCH)|contents/)).toEqual(
      callsMatching(r.log, /contents/).filter((c) => c.argv.join(" ") === argv.rules()),
    );
  });

  it("a merged or not-merged answer reads no score", async () => {
    for (const s of [scenario(), scenario({ hold: fail(404) })]) {
      const r = await run(s);
      expect(callsMatching(r.log, /issues\/comments\?since=/)).toEqual([]);
      expect(r.posts[0]).not.toContain("Score,");
    }
  });

  it("D-75: an error reading the score keeps the verdict; the score line reads unavailable, never a score of 0", async () => {
    const s = scenario({ rules: shadowRules() });
    s.prefixes![argv.scanPrefix()] = fail(502);
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-merge", door: "documentation" });
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "would-merge" } });
    expect(r.posts[0]).toMatch(/^Score: unavailable \(.*HTTP 502.*\)$/m);
    expect(r.posts[0]).not.toContain("Score, documentation door");
    expect(r.posts[0]).not.toContain("Bar:");
    expect(r.stderr.join("\n")).toMatch(/score unavailable/);
  });

  it("D-75: an unavailable score on a would-not-merge verdict keeps its condition", async () => {
    const s = scenario({
      rules: shadowRules(),
      hold: { state: "open", labels: ["merge-hold"] },
    });
    s.prefixes![argv.scanPrefix()] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "would-not-merge", condition: "hold" });
    expect(r.posts[0]).toMatch(/^Score: unavailable \(/m);
  });
});

describe("fixes from the S-004 review (S-005 AC-8; D-54, D-70)", () => {
  const mergedAtHead = () => ({
    ...recorded("pull"),
    state: "closed",
    merged: true,
    mergeable: null,
  });

  it.each<[string, (s: Scenario) => GhRunner | undefined, (s: Scenario) => void]>([
    ["the runner throws", () => undefined, () => {}],
    [
      "gh exits 1 with no HTTP status",
      () => undefined,
      (s) => {
        s.responses[argv.merge()] = {
          stderr: 'Post "https://api.github.com/...": EOF\n',
          exitCode: 1,
        };
      },
    ],
    [
      "GitHub answers 502",
      () => undefined,
      (s) => {
        s.responses[argv.merge()] = fail(502);
      },
    ],
  ])(
    "D-70: a merge call with no answer (%s), then a re-read merged at the sha sent, is merged",
    async (name, _unused, arrange) => {
      const s = scenario();
      arrange(s);
      s.responses[argv.pull()] = [ok(recorded("pull")), ok(mergedAtHead())];
      const r = await run(s, {
        wrap: name === "the runner throws" ? throwingOn(/pulls\/12\/merge/) : undefined,
      });
      expect(r.exitCode).toBe(0);
      expect(r.line).toMatchObject({ outcome: "merged", condition: null });
      expect(callsMatching(r.log, /-X DELETE/).map((c) => c.argv.join(" "))).toEqual([
        argv.deleteRef(),
      ]);
      expect(r.posts.length).toBe(1);
      expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "merged" } });
    },
  );

  it("D-70: a merge call with no answer and a re-read that is not merged is not-merged: state", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/pulls\/12\/merge/) });
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(r.line?.detail).toContain("socket hang up");
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("D-70: a merge call with no answer, merged at another commit, is nothing", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [
      ok(recorded("pull")),
      ok({ ...mergedAtHead(), head: { ...recorded("pull").head, sha: "b".repeat(40) } }),
    ];
    const r = await run(s, { wrap: throwingOn(/pulls\/12\/merge/) });
    expect(r.line).toMatchObject({ outcome: "nothing" });
    expect(r.posts).toEqual([]);
  });

  it("D-70: GitHub's 'already merged' (405) stays nothing", async () => {
    const s = scenario({
      merge: fail(405, { message: "Pull Request is already merged" }),
    });
    s.responses[argv.pull()] = [ok(recorded("pull")), ok(mergedAtHead())];
    const r = await run(s);
    expect(r.line).toMatchObject({ outcome: "nothing" });
    expect(r.posts).toEqual([]);
  });

  it("D-70: a branch delete that throws after a merge is reported; the outcome stays merged, no error comment", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/-X DELETE/) });
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(1);
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "merged" } });
    expect(r.posts[0]).toContain("the head branch was not deleted: socket hang up");
    expect(r.stderr.join("\n")).toMatch(/head branch was not deleted/);
  });

  it("D-70: a protection read that throws after a merge is reported; the outcome stays merged", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/protection$/) });
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).not.toContain("no server-side protection");
    expect(r.stderr.join("\n")).toMatch(/protection read failed/);
  });

  it("D-74: a comment post that throws after a merge is retried, then exit 1; the outcome stays merged", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/-X POST/) });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(callsMatching(r.log, /-X POST/).length).toBe(4);
  });

  it("after a merge call with no answer, a failing re-read is retried up to three times: merged on the fourth read", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [
      ok(recorded("pull")),
      fail(502),
      fail(502),
      fail(502),
      ok(mergedAtHead()),
    ];
    const r = await run(s, { wrap: throwingOn(/pulls\/12\/merge/) });
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(callsMatching(r.log, /pulls\/12$/).length).toBe(5);
    expect(r.sleeps).toEqual([5000, 5000, 5000]);
    expect(parseGateComment(r.posts[0])).toMatchObject({ marker: { outcome: "merged" } });
  });

  it("after a merge call with no answer, a re-read that fails four times is an error", async () => {
    const s = scenario();
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(502)];
    const r = await run(s, { wrap: throwingOn(/pulls\/12\/merge/) });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error" });
    expect(callsMatching(r.log, /pulls\/12$/).length).toBe(5);
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("the default branch is never deleted, even as a pull request's head in the same repository", async () => {
    const pull = recorded("pull");
    pull.head.ref = "main";
    const r = await run(scenario({ pull }));
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
    expect(r.posts[0]).toContain("the head branch was not deleted");
    expect(r.posts[0]).toContain("default branch");
  });

  it("D-54: a runner that throws during path detection still prints one JSON line, outcome error, exit 1", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/installation/, "spawn gh EACCES") });
    expect(r.exitCode).toBe(1);
    expect(Object.keys(r.line!)).toEqual(KEYS);
    expect(r.line).toMatchObject({
      marker: "merge-gate:v1",
      outcome: "error",
      path: null,
      door: null,
      sha: null,
      detail: expect.stringContaining("spawn gh EACCES"),
    });
    expect(r.posts).toEqual([]);
  });

  it("D-54: a runner that throws before the request is identified: one JSON line, error, no comment", async () => {
    const r = await run(scenario(), { wrap: throwingOn(/contents/) });
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", path: "fleet" });
    expect(r.posts).toEqual([]);
  });

  it("D-54: a log sink that throws neither escapes nor changes the outcome", async () => {
    let calls = 0;
    const result = await runEvaluate({
      runner: replayRunner(scenario(), []),
      pr: 12,
      repo: REPO,
      cli: "9.9.9",
      now: () => new Date(NOW),
      retry: { sleep: async () => {}, delayMs: 0 },
      tmpDir: tmp,
      log: () => {
        calls++;
        throw new Error("stderr closed");
      },
    });
    expect(calls).toBeGreaterThan(0);
    expect(result.exitCode).toBe(0);
    expect(result.line).toMatchObject({ outcome: "merged" });
  });
});

describe("the gate's own text is not escaped (S-005 AC-8)", () => {
  it("the hold issue's #N stays a link in the detail and the table", async () => {
    const r = await run(scenario({ hold: { state: "open", labels: ["merge-hold"] } }));
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(r.posts[0]).toContain("hold: merge-hold issue #7 is open with the label merge-hold");
    expect(r.posts[0]).toContain("| hold | **fail**: merge-hold issue #7 is open");
    expect(r.posts[0]).not.toContain("#\u200b7");
  });

  it("untrusted text next to it is still escaped", async () => {
    const r = await run(
      scenario({
        hold: { state: "open", labels: ["merge-hold"] },
        checkRunPages: [[{ name: "see #12 @llipe", status: "completed", conclusion: "failure" }]],
      }),
    );
    expect(r.posts[0]).toContain("#\u200b12 @\u200bllipe");
    expect(r.posts[0]).toContain("issue #7 is open");
  });
});

describe("the user manual (S-005 AC-8; D-71)", () => {
  const manual = readFileSync(
    join(import.meta.dirname, "../../../docs/dev-tasks-user-manual.md"),
    "utf-8",
  );
  const table = manual.slice(manual.indexOf("## Exit Codes"), manual.indexOf("## File Layout"));
  const row = (code: number) => table.split("\n").find((l) => l.startsWith(`| ${code} `)) ?? "";

  it("the exit-code table covers merge-gate evaluate in rows 1, 2 and 11", () => {
    for (const code of [1, 2, 11]) expect(row(code), String(code)).toContain("merge-gate evaluate");
  });

  it("says never to run evaluate with a workflow's GITHUB_TOKEN", () => {
    const section = manual.slice(
      manual.indexOf("### `dev-tasks merge-gate evaluate`"),
      manual.indexOf("## Exit Codes"),
    );
    expect(section).toMatch(/[Nn]ever run `evaluate` with a workflow's `GITHUB_TOKEN`/);
  });
});
