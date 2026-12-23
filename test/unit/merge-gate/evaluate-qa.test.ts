/**
 * S-004 (#375) completion-gate gaps, written by qa-engineer: the merge
 * call's rejected and odd answers, the protection read's other failures, the
 * error comment that cannot be posted, the path when the installation
 * endpoint fails for a reason other than "not an installation", a head that
 * moves during the `mergeable` re-read, and the permission endpoint's 404
 * and 500 for the request author. In process, against the recorded answers
 * through an injected `GhRunner` (real GitHub is MN-1).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEvaluate, type EvaluateResult } from "#core/merge-gate/evaluate.js";
import {
  argv,
  buildScenario,
  type Call,
  callsMatching,
  fail,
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
const KEYS = ["marker", "cli", "outcome", "door", "sha", "path", "condition", "detail"];
const NOTICE = "Note: no server-side protection found, or not readable with this credential.";
let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-evaluate-qa-"));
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

async function run(s: Scenario): Promise<Run> {
  const log: Call[] = [];
  const stderr: string[] = [];
  const sleeps: number[] = [];
  const result = await runEvaluate({
    runner: replayRunner(s, log),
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
  const posts = callsMatching(log, /-X POST .*\/comments/)
    .filter((c) => c.input !== null)
    .map((c) => JSON.parse(c.input!).body as string);
  return { ...result, log, stderr, sleeps, posts };
}

const scenario = (o: ScenarioOptions = {}) =>
  buildScenario({ comments: [request(minutesAgo(NOW, 1))], ...o });

const keysOf = (r: Run) => r.log.map((c) => c.argv.join(" "));

describe("the merge call (§8.5, D-14, D-58)", () => {
  it("never asks for squash, rebase or an admin override, on any path that merges", async () => {
    for (const s of [
      scenario(),
      buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 45))] }),
    ]) {
      const r = await run(s);
      expect(r.line?.outcome).toBe("merged");
      const all = keysOf(r).join("\n");
      expect(all).not.toMatch(/squash|rebase|--admin|admin=|bypass/i);
      const merges = callsMatching(r.log, /\/merge$|\/merge /);
      expect(merges.length).toBe(1);
      expect(merges[0].argv).toContain("merge_method=merge");
      expect(merges[0].argv).toContain(`sha=${HEAD}`);
    }
  });

  it("GitHub's 'already merged' message ends with nothing, no comment, no delete, no further read", async () => {
    const r = await run(
      scenario({ merge: fail(405, { message: "Pull Request is already merged" }) }),
    );
    expect(r.exitCode).toBe(0);
    expect(Object.keys(r.line!)).toEqual(KEYS);
    expect(r.line).toMatchObject({ outcome: "nothing", sha: HEAD });
    expect(r.posts).toEqual([]);
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
    // The message alone is enough: the pull request is not read again.
    expect(keysOf(r).filter((k) => k === argv.pull()).length).toBe(1);
  });

  it("a rejected merge whose pull request re-read fails is not-merged: state with GitHub's message", async () => {
    const s = scenario({ merge: fail(409, recorded("merge-409")) });
    s.responses[argv.pull()] = [ok(recorded("pull")), fail(500)];
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(r.line?.detail).toContain("Head branch was modified");
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).toContain("not merged: state");
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("a merge call that answers 200 with merged false is not-merged: state, no delete", async () => {
    const s = scenario({ merge: ok({ merged: false, message: "Merge conflict" }) });
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(r.line?.detail).toContain("Merge conflict");
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
    expect(r.posts.length).toBe(1);
  });

  it("a merge call that answers 200 with an empty body is never read as merged", async () => {
    const r = await run(scenario({ merge: ok(null) }));
    expect(r.line).toMatchObject({ outcome: "not-merged", condition: "state" });
    expect(callsMatching(r.log, /-X DELETE/)).toEqual([]);
  });

  it("the branch is deleted only after the merge call succeeded, and after it", async () => {
    const r = await run(scenario());
    const keys = keysOf(r);
    const merge = keys.indexOf(argv.merge());
    const del = keys.indexOf(argv.deleteRef());
    expect(merge).toBeGreaterThan(-1);
    expect(del).toBeGreaterThan(merge);
  });

  it("the head repository is compared without regard to case: the branch is still deleted", async () => {
    const pull = recorded("pull");
    pull.head.repo = { full_name: REPO.toUpperCase() };
    const r = await run(scenario({ pull }));
    expect(r.line?.outcome).toBe("merged");
    expect(callsMatching(r.log, /-X DELETE/).length).toBe(1);
  });
});

describe("mergeable re-read keeps the judged head (§8.4 row 2, §8.5)", () => {
  it("a head that moves during the re-read: the merge call still carries the sha first judged", async () => {
    const moved = "a".repeat(40);
    const s = scenario();
    s.responses[argv.pull()] = [
      ok({ ...recorded("pull"), mergeable: null }),
      ok({ ...recorded("pull"), mergeable: true, head: { ...recorded("pull").head, sha: moved } }),
    ];
    const r = await run(s);
    expect(r.sleeps).toEqual([5000]);
    const merges = callsMatching(r.log, /-X PUT/);
    expect(merges.map((c) => c.argv.at(-1))).toEqual([`sha=${HEAD}`]);
    expect(keysOf(r).join("\n")).not.toContain(moved);
    expect(r.line?.sha).toBe(HEAD);
  });
});

describe("the protection read never decides an outcome (D-58)", () => {
  it.each([500, 502])(
    "protection %d: no notice, the failure is logged, the comment is unchanged",
    async (code) => {
      const baseline = await run(scenario());
      const s = scenario();
      s.responses[argv.protection()] = fail(code);
      const r = await run(s);
      expect(r.exitCode).toBe(0);
      expect(r.line).toEqual(baseline.line);
      expect(r.posts).toEqual(baseline.posts);
      expect(r.posts[0]).not.toContain(NOTICE);
      expect(r.stderr.join("\n")).toMatch(new RegExp(`protection read failed \\(HTTP ${code}`));
    },
  );
});

describe("errors after the request was identified (§13, FR-29)", () => {
  it("an error comment that cannot be posted: exit 1, one error line, the failure logged", async () => {
    const s = scenario();
    s.responses[argv.checkRuns()] = fail(500);
    s.responses[argv.post()] = fail(502);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(Object.keys(r.line!)).toEqual(KEYS);
    expect(r.line).toMatchObject({ outcome: "error", sha: HEAD, path: "fleet" });
    expect(callsMatching(r.log, /-X POST/).length).toBe(1);
    expect(callsMatching(r.log, /-X PUT/)).toEqual([]);
    expect(r.stderr.join("\n")).toContain("the error comment could not be posted");
  });

  it("an error after the merge succeeded cannot turn into an error answer: the comment post failing keeps merged", async () => {
    const s = scenario();
    s.responses[argv.post()] = fail(502);
    const r = await run(s);
    // D-74 (S-006): retried three times, then exit 1 with the line still `merged`.
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "merged" });
    expect(r.line?.detail).toContain("the comment was not posted");
    expect(callsMatching(r.log, /-X POST/).length).toBe(4);
    expect(callsMatching(r.log, /-X PUT/).length).toBe(1);
  });
});

describe("path from the credential, error modes (D-36)", () => {
  it.each([500, 502])(
    "installation %d with a token GET /user refuses: exit 11, no line, nothing else called",
    async (code) => {
      const s = scenario();
      s.responses[argv.installation] = fail(code);
      const r = await run(s);
      expect(r.exitCode).toBe(11);
      expect(r.line).toBeNull();
      expect(keysOf(r)).toEqual([argv.installation, argv.user]);
    },
  );

  it("installation 500 with a user token is the fallback path, never fleet", async () => {
    const s = buildScenario({ token: "user", comments: [request(minutesAgo(NOW, 10))] });
    s.responses[argv.installation] = fail(500);
    const r = await run(s);
    expect(r.line?.path).toBe("fallback");
    expect(r.line?.outcome).toBe("wait");
    expect(r.posts).toEqual([]);
  });
});

describe("permission endpoint for the request author (D-51)", () => {
  it("404 (not a collaborator): the request is ignored, nothing posted, no merge", async () => {
    const r = await run(scenario({ permissions: {} }));
    expect(r.exitCode).toBe(0);
    expect(r.line?.outcome).toBe("nothing");
    expect(r.posts).toEqual([]);
    expect(callsMatching(r.log, /-X PUT/)).toEqual([]);
  });

  it("500: an error before the request is identified, exit 1, no comment, no merge", async () => {
    const s = scenario();
    s.responses[argv.permission("coordinator")] = fail(500);
    const r = await run(s);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", sha: HEAD });
    expect(r.posts).toEqual([]);
    expect(callsMatching(r.log, /-X (PUT|POST|DELETE)/)).toEqual([]);
  });

  it("a 500 on a permission first read in the pre-merge re-read is an error comment, no merge", async () => {
    const s = scenario({ permissions: { coordinator: "write" } });
    const late = {
      id: 9100,
      user: { login: "lead" },
      body: `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fallback -->`,
      created_at: minutesAgo(NOW, 0),
    };
    s.responses[argv.comments()] = [
      ok([request(minutesAgo(NOW, 1))]),
      ok([request(minutesAgo(NOW, 1)), late]),
    ];
    s.responses[argv.permission("lead")] = fail(500);
    const r = await run(s);
    expect(callsMatching(r.log, /collaborators\/lead\/permission/).length).toBe(1);
    expect(r.exitCode).toBe(1);
    expect(r.line).toMatchObject({ outcome: "error", door: "documentation", sha: HEAD });
    expect(callsMatching(r.log, /-X PUT/)).toEqual([]);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0]).toContain("outcome=error");
  });
});
