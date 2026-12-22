/**
 * S-006 (#377): `merge-gate after-run` in process, against the recorded
 * answers through an injected `GhRunner` (never real GitHub). The spawned
 * binary is `after-run-cli.test.ts`.
 *
 * Test plan: MU-61 (gate-merge detection), MU-62 (two pull requests for the
 * commit), MU-63 (no pull request), and the hold marker of D-58.
 * Acceptance criteria of S-006 to named scenarios (here and in the CLI file):
 * - AC-1 label, reopen, comment on the merged PR: "AC-1" (here), "MC-46" (CLI)
 * - AC-2 not a gate merge: "MU-61", "MU-63", "AC-2" (here), "MC-47", "MC-54" (CLI)
 * - AC-3 marker, no second comment: "hold marker", "AC-3" (here), "MC-48" (CLI)
 * - AC-4 the next evaluate answers hold: "AC-4, MC-49" (here and CLI)
 * - AC-5 no clearing or revert path: "AC-5" (here), "MC-50" (CLI)
 * - AC-6 null or missing hold issue exits 1: "AC-6" (here), "MC-51", "MC-53" (CLI)
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  HOLD_LABEL,
  hasHoldComment,
  holdMarker,
  isGateMerge,
  renderHoldComment,
  runAfterRun,
  validRunUrl,
  type AfterRunResult,
} from "#core/merge-gate/after-run.js";
import { runEvaluate } from "#core/merge-gate/evaluate.js";
import type { IssueComment } from "#core/merge-gate/snapshot.js";
import { GhNotFoundError, type GhRunner } from "#core/migrate-projects/gh.js";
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
  holdIssue,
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

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-after-run-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface Run extends AfterRunResult {
  log: Call[];
  stderr: string[];
  posts: { pr: string; body: string }[];
}

async function run(
  scenario: Scenario,
  opts: { sha?: string; log?: Call[]; wrap?: (r: GhRunner) => GhRunner; repo?: string } = {},
): Promise<Run> {
  const log = opts.log ?? [];
  const stderr: string[] = [];
  const replay = replayRunner(scenario, log);
  const result = await runAfterRun({
    runner: opts.wrap === undefined ? replay : opts.wrap(replay),
    sha: opts.sha ?? MERGE_SHA,
    runUrl: RUN_URL,
    repo: "repo" in opts ? opts.repo : REPO,
    tmpDir: tmp,
    log: (line) => stderr.push(line),
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map((c) => ({
    pr: /issues\/(\d+)\/comments/.exec(c.argv.join(" "))![1],
    body: (JSON.parse(c.input!) as { body: string }).body,
  }));
  return { ...result, log, stderr, posts };
}

/** Every call that writes: anything but a read. */
const writes = (log: Call[]) => log.filter((c) => c.argv.includes("-X"));
/** A call's scenario key: the `--input` path shown as `<file>`. */
const keyOf = (c: Call) => {
  const at = c.argv.indexOf("--input");
  return c.argv.map((a, i) => (at !== -1 && i === at + 1 ? "<file>" : a)).join(" ");
};

const perms = { coordinator: "write", owner: "admin", stranger: "none", reader: "read" };

describe("gate-merge detection (MU-61; §8.8 step 1, D-51)", () => {
  const merged = gateMerged();
  it.each<[string, Comment[], boolean]>([
    ["a trusted fleet `merged` answer", [merged], true],
    [
      "a trusted fallback `merged` answer from a writer",
      [
        gateMerged(
          { user: { login: "coordinator" } },
          `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
        ),
      ],
      true,
    ],
    [
      "the fields in another order and the sha in upper case (D-67)",
      [
        gateMerged(
          {},
          `path=fleet outcome=merged sha=${GATE_PR_HEAD.toUpperCase()} door=documentation request=8001`,
        ),
      ],
      true,
    ],
    [
      "`merged` from an account without access (NONE)",
      [{ ...merged, user: { login: "stranger" } }],
      false,
    ],
    ["`merged` from a read-only collaborator", [{ ...merged, user: { login: "reader" } }], false],
    [
      "`merged` from github-actions[bot]",
      [{ ...merged, user: { login: "github-actions[bot]" } }],
      false,
    ],
    [
      "`path=fallback` from the fleet App (trusted only for path=fleet)",
      [
        gateMerged(
          {},
          `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
        ),
      ],
      false,
    ],
    [
      "only a `would-merge` verdict",
      [
        gateMerged(
          {},
          `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=would-merge path=fleet`,
        ),
      ],
      false,
    ],
    [
      "`not-merged`, then the owner merged by hand",
      [
        gateMerged(
          {},
          `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=not-merged path=fleet`,
        ),
        {
          id: 8100,
          user: { login: "owner" },
          body: "Merged by hand.",
          created_at: "2026-12-19T13:00:00Z",
        },
      ],
      false,
    ],
    ["a `merged` marker on line 2", [{ ...merged, body: `hello\n${merged.body}` }], false],
    [
      "a marker of another version (outcome unknown, D-53)",
      [{ ...merged, body: merged.body.replace("merge-gate:v1", "merge-gate:v2") }],
      false,
    ],
    ["no comment at all", [], false],
  ])("%s → %s", (_name, comments, expected) => {
    expect(isGateMerge(comments as IssueComment[], FLEET, perms)).toBe(expected);
  });

  it("with fleet_app null, only a writer's fallback answer counts", () => {
    expect(isGateMerge([gateMerged() as IssueComment], null, perms)).toBe(false);
    const fallback = gateMerged(
      { user: { login: "owner" } },
      `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
    );
    expect(isGateMerge([fallback as IssueComment], null, perms)).toBe(true);
  });
});

describe("hold marker (D-58)", () => {
  const sha = MERGE_SHA;
  const own = (body: string, login = `${FLEET}[bot]`): IssueComment => ({
    id: 8200,
    user: { login },
    body,
    created_at: "2026-12-20T00:00:00Z",
  });

  it("the comment starts with the marker, links the run and says gate merges are held", () => {
    const body = renderHoldComment({ sha, runUrl: RUN_URL, holdIssue: 7 });
    expect(body.startsWith(`<!-- merge-gate-hold:v1 sha=${sha} -->\n`)).toBe(true);
    expect(holdMarker(sha)).toBe(`<!-- merge-gate-hold:v1 sha=${sha} -->`);
    expect(body).toContain(RUN_URL);
    expect(body).toContain("#7");
    expect(body).toMatch(/[Gg]ate merges are held until the hold is cleared/);
    expect(body).toContain(`\`${sha.slice(0, 7)}\``);
  });

  it("an existing comment counts with the sha in any case", () => {
    expect(hasHoldComment([own(holdMarker(sha) + "\nx")], sha, FLEET, perms)).toBe(true);
    expect(hasHoldComment([own(holdMarker(sha.toUpperCase()) + "\nx")], sha, FLEET, perms)).toBe(
      true,
    );
    expect(
      hasHoldComment(
        [own(holdMarker(sha).replace("merge-gate-hold:v1", "MERGE-GATE-HOLD:V1"))],
        sha,
        FLEET,
        perms,
      ),
    ).toBe(true);
  });

  it("another sha, a marker not at the start, or an untrusted author does not count", () => {
    expect(hasHoldComment([own(holdMarker("a".repeat(40)))], sha, FLEET, perms)).toBe(false);
    expect(hasHoldComment([own(`x\n${holdMarker(sha)}`)], sha, FLEET, perms)).toBe(false);
    expect(hasHoldComment([own(holdMarker(sha), "stranger")], sha, FLEET, perms)).toBe(false);
    expect(hasHoldComment([own(holdMarker(sha), "coordinator")], sha, FLEET, perms)).toBe(true);
  });

  it.each([
    [RUN_URL, true],
    [`${RUN_URL}/job/99?check_suite_focus=true`, true],
    ["http://github.com/llipe/riel/actions/runs/1", false],
    ["https://github.com/x/y/actions/runs/1)\n[click](https://evil)", false],
    ["https://github.com/x/y/actions/runs/1 <b>", false],
    ["https://github.com/x/y/actions/runs/[1]", false],
    ["javascript:alert(1)", false],
    ["", false],
  ])("run URL %j is valid: %s", (url, expected) => {
    expect(validRunUrl(url)).toBe(expected);
  });
});

describe("after-run (S-006; §8.8, D-19, D-40, D-58)", () => {
  it("AC-1: a gate merge with the hold issue closed: label, reopen, one comment on the merged PR", async () => {
    const r = await run(buildAfterRunScenario({ hold: { state: "closed", labels: ["pinned"] } }));
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
    expect(r.message).toMatch(/^hold set/);
    expect(writes(r.log).map(keyOf)).toEqual([
      argv.holdLabel(),
      argv.reopen(),
      argv.post(REPO, GATE_PR),
    ]);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0].pr).toBe(String(GATE_PR));
    expect(r.posts[0].body.startsWith(holdMarker(MERGE_SHA))).toBe(true);
    expect(r.posts[0].body).toContain(RUN_URL);
    expect(HOLD_LABEL).toBe("merge-hold");
  });

  it("AC-1: an open hold issue is not reopened; the label is still added", async () => {
    const r = await run(buildAfterRunScenario({ hold: { state: "open", labels: [] } }));
    expect(r.exitCode).toBe(0);
    expect(writes(r.log).map(keyOf)).toEqual([argv.holdLabel(), argv.post(REPO, GATE_PR)]);
  });

  it("AC-1: the sha is matched without regard to case, and the marker carries it in lower case", async () => {
    const r = await run(buildAfterRunScenario(), { sha: MERGE_SHA.toUpperCase() });
    expect(r.exitCode).toBe(0);
    expect(r.posts[0].body.startsWith(holdMarker(MERGE_SHA))).toBe(true);
  });

  it("AC-2 (MU-63): no pull request for the commit is not a gate merge: zero writes, exit 0", async () => {
    const r = await run(buildAfterRunScenario({ pulls: [] }));
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("not-a-gate-merge");
    expect(r.message).toMatch(/^not a gate merge/);
    expect(writes(r.log)).toEqual([]);
    expect(callsMatching(r.log, /issues\/7/)).toEqual([]);
  });

  it("AC-2: a merged pull request without a trusted merged answer is not a gate merge, even with no hold issue", async () => {
    const r = await run(
      buildAfterRunScenario({
        rules: { ...baseRules(), merge_hold_issue: null },
        comments: { [GATE_PR]: [{ ...gateMerged(), user: { login: "stranger" } }] },
        permissions: { coordinator: "write" },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.message).toMatch(/^not a gate merge/);
    expect(writes(r.log)).toEqual([]);
  });

  it("AC-2: a pull request that only contains the commit (not merged at it) is not read", async () => {
    const open = {
      ...recorded("commit-pulls")[0],
      number: 13,
      state: "open",
      merged_at: null,
      merge_commit_sha: "c".repeat(40),
    };
    const r = await run(buildAfterRunScenario({ pulls: [open] }));
    expect(r.exitCode).toBe(0);
    expect(r.message).toMatch(/^not a gate merge/);
    expect(callsMatching(r.log, /issues\/13\/comments/)).toEqual([]);
    expect(writes(r.log)).toEqual([]);
  });

  it("AC-2: no rules file on the default branch is not a gate merge (no gate), exit 0", async () => {
    const r = await run(buildAfterRunScenario({ rules: null }));
    expect(r.exitCode).toBe(0);
    expect(r.message).toMatch(/^not a gate merge: .*no gate/);
    expect(writes(r.log)).toEqual([]);
    expect(callsMatching(r.log, /commits\//)).toEqual([]);
  });

  it("MU-62: two pull requests for the commit, one gate-merged: the comment names that one only", async () => {
    const other = {
      ...recorded("commit-pulls")[0],
      number: 13,
      head: { ...recorded("commit-pulls")[0].head, sha: "d".repeat(40) },
    };
    const r = await run(
      buildAfterRunScenario({
        pulls: [other, ...recorded("commit-pulls")],
        comments: {
          13: [request("2026-12-19T11:00:00Z")],
          [GATE_PR]: [gateMerged()],
        },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.pulls).toEqual([GATE_PR]);
    expect(r.posts.map((p) => p.pr)).toEqual([String(GATE_PR)]);
  });

  it("AC-3 (MC-48): run twice for the same commit, the second run adds no comment", async () => {
    const log: Call[] = [];
    const first = buildAfterRunScenario();
    const r1 = await run(first, { log });
    expect(r1.posts.length).toBe(1);
    const posted: Comment = {
      id: 9500,
      user: { login: `${FLEET}[bot]` },
      body: r1.posts[0].body,
      created_at: "2026-12-20T11:32:00Z",
    };
    const second = buildAfterRunScenario({
      hold: { state: "open", labels: ["pinned", "merge-hold"] },
      comments: { [GATE_PR]: [gateMerged(), posted] },
    });
    const log2: Call[] = [];
    const r2 = await run(second, { log: log2 });
    expect(r2.exitCode).toBe(0);
    expect(r2.posts).toEqual([]);
    expect(r2.message).toMatch(/already/);
    // The label is set again; GitHub keeps one label of a name.
    expect(writes(log2).map(keyOf)).toEqual([argv.holdLabel()]);
  });

  it("AC-3: a hold comment by a coordinator on the fallback (a writer) also stops a second one", async () => {
    const posted: Comment = {
      id: 9501,
      user: { login: "coordinator" },
      body: `${holdMarker(MERGE_SHA.toUpperCase())}\nheld`,
      created_at: "2026-12-20T11:32:00Z",
    };
    const r = await run(buildAfterRunScenario({ comments: { [GATE_PR]: [gateMerged(), posted] } }));
    expect(r.posts).toEqual([]);
  });

  it("AC-4 (MC-49): with the label set, the next evaluate answers not-merged: hold, no merge call", async () => {
    const log: Call[] = [];
    const now = Date.parse("2026-12-20T12:00:00Z");
    const s = buildAfterRunScenario({ hold: [holdIssue("closed", ["pinned"])] });
    await run(s, { log });
    // Evaluate on another pull request, the hold issue now read as after-run left it.
    const e = buildScenario({ comments: [request(minutesAgo(now, 1))] });
    e.responses[argv.hold()] = [holdIssue("open", ["pinned", "merge-hold"])];
    const result = await runEvaluate({
      runner: replayRunner(e, log),
      pr: 12,
      repo: REPO,
      cli: "9.9.9",
      now: () => new Date(now),
      retry: { sleep: async () => {}, delayMs: 0 },
      tmpDir: tmp,
      log: () => {},
    });
    expect(result.exitCode).toBe(0);
    expect(result.line).toMatchObject({ outcome: "not-merged", condition: "hold" });
    expect(callsMatching(log, /pulls\/12\/merge/)).toEqual([]);
  });

  it("AC-5: across every path, no label removal, no closing, no revert, no other write", async () => {
    const scenarios: Scenario[] = [
      buildAfterRunScenario({ hold: { state: "closed", labels: ["merge-hold"] } }),
      buildAfterRunScenario({ hold: { state: "open", labels: ["merge-hold"] } }),
      buildAfterRunScenario({ pulls: [] }),
      buildAfterRunScenario({ rules: { ...baseRules(), merge_hold_issue: null } }),
      buildAfterRunScenario({ hold: fail(404) }),
      buildAfterRunScenario({ post: fail(500) }),
    ];
    for (const s of scenarios) {
      const r = await run(s);
      for (const c of writes(r.log)) {
        const line = keyOf(c);
        expect(line).not.toMatch(/-X DELETE/);
        expect(line).not.toMatch(/state=closed/);
        expect(line).not.toMatch(/\/pulls( |$)|\/git\/|\/merges|\/revert/);
        expect([argv.holdLabel(), argv.reopen(), argv.post(REPO, GATE_PR)]).toContain(line);
      }
    }
  });

  it("AC-6 (MC-51): merge_hold_issue null reports it and exits 1, with no write", async () => {
    const r = await run(
      buildAfterRunScenario({ rules: { ...baseRules(), merge_hold_issue: null } }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.message).toMatch(/no merge-hold issue is configured/);
    expect(writes(r.log)).toEqual([]);
  });

  it("AC-6 (MC-53): a hold issue that is not found (404) reports it and exits 1, with no write", async () => {
    const r = await run(buildAfterRunScenario({ hold: fail(404) }));
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/hold issue #7 was not found/);
    expect(writes(r.log)).toEqual([]);
  });

  it("a hold issue that cannot be read for another reason (500) exits 1, with no write", async () => {
    const r = await run(buildAfterRunScenario({ hold: fail(500) }));
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/HTTP 500/);
    expect(writes(r.log)).toEqual([]);
  });

  it("a hold issue number that is a pull request is not a hold issue: exit 1, no write", async () => {
    const r = await run(
      buildAfterRunScenario({
        hold: ok({ ...recorded("issue-hold"), pull_request: { url: "x" } }),
      }),
    );
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/pull request/);
    expect(writes(r.log)).toEqual([]);
  });

  it("a label that cannot be added exits 1 and posts no comment saying the hold is set", async () => {
    const r = await run(buildAfterRunScenario({ label: fail(403) }));
    expect(r.exitCode).toBe(1);
    expect(r.posts).toEqual([]);
  });

  it("a comment that cannot be posted exits 1; the label stays", async () => {
    const r = await run(buildAfterRunScenario({ post: fail(502) }));
    expect(r.exitCode).toBe(1);
    expect(callsMatching(r.log, /labels/).length).toBe(1);
    expect(r.message).toMatch(/comment/);
  });

  it("a failed gate-merge lookup is an error, never 'not a gate merge'", async () => {
    const r = await run(buildAfterRunScenario({ pulls: fail(502) }));
    expect(r.exitCode).toBe(1);
    expect(r.outcome).toBe("error");
    expect(writes(r.log)).toEqual([]);
  });

  it("an invalid rules file exits 1 naming the first error", async () => {
    const r = await run(buildAfterRunScenario({ rules: { ...baseRules(), version: 2 } }));
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/version/);
    expect(writes(r.log)).toEqual([]);
  });

  it("neither token works: exit 11, no call after the path check", async () => {
    const r = await run(buildAfterRunScenario({ token: "none" }));
    expect(r.exitCode).toBe(11);
    expect(r.log.map((c) => c.argv.join(" "))).toEqual([argv.installation, argv.user]);
  });

  it("gh missing: exit 11", async () => {
    const r = await run(buildAfterRunScenario(), {
      wrap: () => async () => {
        throw new GhNotFoundError();
      },
    });
    expect(r.exitCode).toBe(11);
  });

  it("the fallback path (a user token) is accepted too", async () => {
    const r = await run(buildAfterRunScenario({ token: "user" }));
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(1);
  });

  it("--repo absent: the repository is read from gh repo view", async () => {
    const r = await run(buildAfterRunScenario(), { repo: undefined });
    expect(r.exitCode).toBe(0);
    expect(callsMatching(r.log, /^repo view/).length).toBe(1);
  });

  it("never throws: an unexpected exception is exit 1 with the reason", async () => {
    const r = await run(buildAfterRunScenario(), {
      wrap: (inner) => async (args) => {
        if (/commits\//.test(args.join(" "))) throw new Error("socket hang up");
        return inner(args);
      },
    });
    expect(r.exitCode).toBe(1);
    expect(r.message).toContain("socket hang up");
  });

  it("the body file is removed after posting", async () => {
    await run(buildAfterRunScenario());
    expect(readdirSync(tmp)).toEqual([]);
  });

  it("reads the gate-merge lookup with every page", async () => {
    const s = buildAfterRunScenario();
    s.responses[argv.commitPulls()] = pages([], recorded("commit-pulls"));
    const r = await run(s);
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(1);
  });
});
