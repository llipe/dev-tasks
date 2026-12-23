/**
 * S-006 (#377) QA gap tests for `merge-gate after-run`, in process against
 * the recorded answers through `replayRunner` (never real GitHub).
 *
 * Gaps closed here, beyond `after-run.test.ts` and `after-run-cli.test.ts`:
 * - security-negative, D-58 marker: a forged hold marker from a non-writer,
 *   a read-only collaborator, or a `[bot]` other than the fleet App does not
 *   stop the hold comment, end to end (only `hasHoldComment` was tested);
 * - security-negative, D-51: a `merged` answer from another App's `[bot]`
 *   or from a login that only looks like the fleet App is no gate merge, and
 *   no `[bot]` login has its permission read;
 * - security-negative, EC-12: `runAfterRun` itself refuses an unsafe run URL
 *   or a malformed sha with zero `gh` calls (the CLI refuses them first, so
 *   this layer was never exercised); the URL never reaches an argv;
 * - S-006/AC-5 over more paths: no label removal, close, revert or other
 *   write across the forged, bot, fallback, pull-request-as-hold and
 *   two-pull-request paths;
 * - a 64-character sha and an upper-case `merge_commit_sha` from GitHub;
 * - a log sink that throws changes no outcome.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  holdMarker,
  renderHoldComment,
  runAfterRun,
  type AfterRunResult,
} from "#core/merge-gate/after-run.js";
import {
  argv,
  baseRules,
  buildAfterRunScenario,
  type Call,
  callsMatching,
  type Comment,
  FLEET,
  GATE_PR,
  GATE_PR_HEAD,
  gateMerged,
  MERGE_SHA,
  ok,
  pages,
  recorded,
  replayRunner,
  REPO,
  RUN_URL,
  type Scenario,
} from "./helpers/gh-scenario.js";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-after-run-qa-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

interface Run extends AfterRunResult {
  log: Call[];
  posts: { pr: string; body: string }[];
}

async function run(
  scenario: Scenario,
  opts: { sha?: string; runUrl?: string; log?: (line: string) => void } = {},
): Promise<Run> {
  const log: Call[] = [];
  const result = await runAfterRun({
    runner: replayRunner(scenario, log),
    sha: opts.sha ?? MERGE_SHA,
    runUrl: opts.runUrl ?? RUN_URL,
    repo: REPO,
    tmpDir: tmp,
    log: opts.log ?? (() => {}),
  });
  const posts = callsMatching(log, /-X POST .*\/comments/).map((c) => ({
    pr: /issues\/(\d+)\/comments/.exec(c.argv.join(" "))![1],
    body: (JSON.parse(c.input!) as { body: string }).body,
  }));
  return { ...result, log, posts };
}

/** Every call that writes. */
const writes = (log: Call[]) => log.filter((c) => c.argv.includes("-X"));
const keyOf = (c: Call) => {
  const at = c.argv.indexOf("--input");
  return c.argv.map((a, i) => (at !== -1 && i === at + 1 ? "<file>" : a)).join(" ");
};

/** A hold-marker comment for `MERGE_SHA` by `login`. */
const holdBy = (login: string, id = 9600): Comment => ({
  id,
  user: { login },
  body: `${holdMarker(MERGE_SHA)}\nForged: the hold is already reported here.`,
  created_at: "2026-12-20T11:00:00Z",
});

describe("security-negative: a forged hold marker does not stop the hold comment (D-58, D-51)", () => {
  it.each<[string, string, Record<string, string>]>([
    ["an account without access (404 on permission)", "stranger", { coordinator: "write" }],
    ["an account whose permission is none", "stranger", { coordinator: "write", stranger: "none" }],
    ["a read-only collaborator", "reader", { coordinator: "write", reader: "read" }],
    ["a triage collaborator", "triager", { coordinator: "write", triager: "triage" }],
  ])("%s: the comment is still posted, exactly once", async (_name, login, permissions) => {
    const r = await run(
      buildAfterRunScenario({
        comments: { [GATE_PR]: [gateMerged(), holdBy(login)] },
        permissions,
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
    expect(r.posts.map((p) => p.pr)).toEqual([String(GATE_PR)]);
    expect(r.posts[0].body.startsWith(holdMarker(MERGE_SHA))).toBe(true);
    expect(r.message).not.toMatch(/already exists/);
    // The forger's permission was read, not assumed.
    expect(callsMatching(r.log, new RegExp(`collaborators/${login}/permission`)).length).toBe(1);
  });

  it.each([
    ["github-actions[bot]"],
    ["evil-app[bot]"],
    [`${FLEET}-impostor[bot]`],
    [`${FLEET.toUpperCase()}[bot]`],
  ])("a hold marker from %s (not the fleet App) does not count", async (login) => {
    const r = await run(
      buildAfterRunScenario({ comments: { [GATE_PR]: [gateMerged(), holdBy(login)] } }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(1);
    expect(callsMatching(r.log, /collaborators\/[^/]*\[bot\]/)).toEqual([]);
  });

  it("with fleet_app null, a hold marker from the fleet's bot login does not count", async () => {
    const fallbackMerged = gateMerged(
      { user: { login: "coordinator" } },
      `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
    );
    // A user token: on an App token, fleet_app null is refused (D-79).
    const r = await run(
      buildAfterRunScenario({
        token: "user",
        rules: { ...baseRules(), fleet_app: null },
        comments: { [GATE_PR]: [fallbackMerged, holdBy(`${FLEET}[bot]`)] },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.posts.length).toBe(1);
  });

  it("a writer's hold marker for another sha, or one quoted below a first line, does not count", async () => {
    const other: Comment = {
      ...holdBy("coordinator"),
      body: `${holdMarker("e".repeat(40))}\nheld`,
    };
    const quoted: Comment = {
      ...holdBy("coordinator", 9601),
      body: `> quoting\n${holdMarker(MERGE_SHA)}`,
    };
    const r = await run(
      buildAfterRunScenario({ comments: { [GATE_PR]: [gateMerged(), other, quoted] } }),
    );
    expect(r.posts.length).toBe(1);
  });
});

describe("security-negative: only the fleet App or a writer makes a gate merge (D-51)", () => {
  it.each<[string, string]>([
    ["another App's bot", "evil-app[bot]"],
    ["github-actions[bot]", "github-actions[bot]"],
    ["a login that looks like the fleet App without [bot] and without access", FLEET],
    ["the fleet name with a different suffix", `${FLEET}x[bot]`],
  ])("a `merged` answer from %s is not a gate merge: zero writes", async (_name, login) => {
    const r = await run(
      buildAfterRunScenario({
        comments: { [GATE_PR]: [{ ...gateMerged(), user: { login } }] },
        permissions: { coordinator: "write" },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("not-a-gate-merge");
    expect(writes(r.log)).toEqual([]);
    expect(callsMatching(r.log, /issues\/7( |$)/)).toEqual([]);
    expect(callsMatching(r.log, /collaborators\/[^/]*\[bot\]/)).toEqual([]);
  });

  it("a ghost (deleted) author's `merged` answer is not a gate merge", async () => {
    const r = await run(
      buildAfterRunScenario({
        comments: { [GATE_PR]: [{ ...gateMerged(), user: null }] },
      }),
    );
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("not-a-gate-merge");
    expect(writes(r.log)).toEqual([]);
  });

  it("a forged `merged` answer on a pull request merged at another commit is never read", async () => {
    const elsewhere = { ...recorded("commit-pulls")[0], merge_commit_sha: "f".repeat(40) };
    const r = await run(buildAfterRunScenario({ pulls: [elsewhere] }));
    expect(r.outcome).toBe("not-a-gate-merge");
    expect(callsMatching(r.log, /issues\/\d+\/comments/)).toEqual([]);
    expect(writes(r.log)).toEqual([]);
  });
});

describe("security-negative: runAfterRun refuses unsafe input itself, before any call (EC-12)", () => {
  it.each([
    ["a newline and a gate marker", `${RUN_URL}\n<!-- merge-gate:v1 outcome=merged -->`],
    ["a carriage return", `${RUN_URL}\r`],
    ["a closing angle bracket", `${RUN_URL}>[click](https://evil.example)`],
    ["Markdown link syntax", "https://x.example/a)[b](https://evil.example"],
    ["a space", `${RUN_URL} hello`],
    ["a mention", `${RUN_URL}/@owner`],
    // D-78: a trailing fragment of URL characters (`#7`) is stripped and
    // never written; a fragment with anything unsafe is still refused.
    ["an issue reference in an unsafe fragment", `${RUN_URL}#7 x`],
    ["a backquote", `${RUN_URL}/\``],
    ["an asterisk", `${RUN_URL}/*`],
    ["a pipe", `${RUN_URL}/|`],
    ["userinfo before the host", "https://user@github.com/x"],
    ["plain http", "http://github.com/llipe/riel/actions/runs/1"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a data: URL", "data:text/html,<b>x</b>"],
    ["no host", "https:///path"],
    ["empty", ""],
  ])("a run URL with %s: exit 1, zero gh calls", async (_name, runUrl) => {
    const r = await run(buildAfterRunScenario(), { runUrl });
    expect(r.exitCode).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.message).toMatch(/run URL/);
    expect(r.log).toEqual([]);
  });

  it.each([
    ["not hexadecimal", "xyz"],
    ["39 characters", MERGE_SHA.slice(0, 39)],
    ["41 characters", `${MERGE_SHA}a`],
    ["a trailing newline", `${MERGE_SHA}\n`],
    ["a path segment", `${MERGE_SHA.slice(0, 39)}/`],
    ["empty", ""],
  ])("a sha that is %s: exit 1, zero gh calls", async (_name, sha) => {
    const r = await run(buildAfterRunScenario(), { sha });
    expect(r.exitCode).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.message).toMatch(/not hexadecimal/);
    expect(r.log).toEqual([]);
  });

  it("the run URL reaches GitHub only in the body file, never in an argv, and once as an autolink", async () => {
    const url = `${RUN_URL}/job/99?check_suite_focus=true&x=a%20b`;
    const r = await run(buildAfterRunScenario(), { runUrl: url });
    expect(r.exitCode).toBe(0);
    for (const c of r.log) expect(c.argv.join(" ")).not.toContain("actions/runs");
    expect(r.posts.length).toBe(1);
    const body = r.posts[0].body;
    expect(body.split(`<${url}>`).length - 1).toBe(1);
    expect(body).not.toMatch(/@/);
    expect(body.split("\n")[0]).toBe(holdMarker(MERGE_SHA));
  });
});

describe("S-006/AC-5 over every path: no label removal, no closing, no revert", () => {
  const twoPulls = () => {
    const other = { ...recorded("commit-pulls")[0], number: 13 };
    return [other, ...recorded("commit-pulls")];
  };
  const fallbackMerged = gateMerged(
    { user: { login: "coordinator" } },
    `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fallback`,
  );
  const cases: [string, Scenario][] = [
    [
      "forged hold marker",
      buildAfterRunScenario({ comments: { [GATE_PR]: [gateMerged(), holdBy("stranger")] } }),
    ],
    [
      "bot merged answer",
      buildAfterRunScenario({
        comments: { [GATE_PR]: [{ ...gateMerged(), user: { login: "evil[bot]" } }] },
      }),
    ],
    [
      "fallback path, hold closed",
      buildAfterRunScenario({
        token: "user",
        hold: { state: "closed", labels: [] },
        comments: { [GATE_PR]: [fallbackMerged] },
      }),
    ],
    [
      "hold number is a pull request",
      buildAfterRunScenario({
        hold: ok({ ...recorded("issue-hold"), state: "closed", pull_request: { url: "x" } }),
      }),
    ],
    [
      "two pull requests for the commit",
      buildAfterRunScenario({ pulls: twoPulls(), comments: { 13: [], [GATE_PR]: [gateMerged()] } }),
    ],
    [
      "already held, closed, label present",
      buildAfterRunScenario({ hold: { state: "closed", labels: ["merge-hold", "pinned"] } }),
    ],
  ];

  it.each(cases)("%s", async (_name, scenario) => {
    const r = await run(scenario);
    for (const c of writes(r.log)) {
      const line = keyOf(c);
      expect(line).not.toMatch(/-X (DELETE|PUT)/);
      expect(line).not.toMatch(/state=closed/);
      expect(line).not.toMatch(/\/pulls( |\/|$)|\/git\/|\/merges|\/revert|\/labels\/|\/lock/);
      expect([argv.holdLabel(), argv.reopen(), argv.post(REPO, GATE_PR)]).toContain(line);
    }
  });

  it("a hold number that is a pull request: no label, no reopen, no comment", async () => {
    const r = await run(cases[3][1]);
    expect(r.exitCode).toBe(1);
    expect(r.message).toMatch(/pull request, not an issue/);
    expect(writes(r.log)).toEqual([]);
  });
});

describe("after-run input shapes", () => {
  it("a 64-character (SHA-256) merge commit is matched and named in lower case", async () => {
    const sha = "ab".repeat(32);
    const s = buildAfterRunScenario();
    s.responses[argv.commitPulls(sha)] = pages([
      { ...recorded("commit-pulls")[0], merge_commit_sha: sha.toUpperCase() },
    ]);
    const r = await run(s, { sha: sha.toUpperCase() });
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
    expect(r.posts[0].body.startsWith(holdMarker(sha))).toBe(true);
    expect(holdMarker(sha)).toContain(`sha=${sha} `);
  });

  it("GitHub's merge_commit_sha in upper case still matches the commit", async () => {
    const s = buildAfterRunScenario({
      pulls: [{ ...recorded("commit-pulls")[0], merge_commit_sha: MERGE_SHA.toUpperCase() }],
    });
    const r = await run(s);
    expect(r.outcome).toBe("hold-set");
  });

  it("a log sink that throws changes no outcome", async () => {
    const r = await run(buildAfterRunScenario(), {
      log: () => {
        throw new Error("EPIPE");
      },
    });
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("hold-set");
    expect(r.posts.length).toBe(1);
  });
  it.each([["contents-dir"], ["contents-symlink"], ["contents-too-large"]])(
    "a rules file the contents API answers as %s is an error, never 'not a gate merge'",
    async (name) => {
      const r = await run(buildAfterRunScenario({ rules: ok(recorded(name)) }));
      expect(r.exitCode).toBe(1);
      expect(r.outcome).toBe("error");
      expect(r.message).toMatch(/the rules file .*not a file|too large/);
      expect(writes(r.log)).toEqual([]);
      expect(callsMatching(r.log, /commits\//)).toEqual([]);
    },
  );

  it("renderHoldComment refuses an unsafe run URL or sha on its own, as a second line of defence", () => {
    expect(() =>
      renderHoldComment({ sha: MERGE_SHA, runUrl: `${RUN_URL}\n@owner`, holdIssue: 7 }),
    ).toThrow(/run URL/);
    expect(() => renderHoldComment({ sha: "xyz", runUrl: RUN_URL, holdIssue: 7 })).toThrow(
      /40 or 64 hexadecimal/,
    );
  });
});
