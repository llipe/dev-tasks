/**
 * S-005 (#376): the shadow score (specification §8.7, D-20, D-41, D-42,
 * D-52), pure, over scanned comments and the pull-request answers the
 * snapshot layer reads. Test plan MU-48 to MU-59 and RT-4; MU-60 (the bar
 * changes nothing) is end to end in `evaluate.test.ts`.
 *
 * Acceptance criteria of S-005 to named cases:
 * - AC-1 classification and miss date: "MU-48", "MU-49", "MU-59", "a deploy run"
 * - AC-2 score from the newest miss, first merge date, dedupe: "MU-50", "MU-53", "counts merges after the newest miss"
 * - AC-3 reset, late miss: "MU-51", "MU-58"
 * - AC-4 bar at 10, 13, 14, 15 days, UTC: "MU-52"
 * - AC-5 per door, "0 clean": "MU-54", "MU-56" (the line itself: `comment.test.ts` MU-38, `evaluate-cli.test.ts` MC-44, MC-45)
 * - AC-6 the bar changes nothing: `evaluate.test.ts` "MU-60"
 * - AC-7 90-day window by creation time: "AC-7"
 */
import { describe, it, expect } from "vitest";
import {
  computeScore,
  SCORE_WINDOW_DAYS,
  scoreWindowStart,
  shadowVerdicts,
  type MergeCommitRun,
  type PullFate,
  type ScannedComment,
  type ScoreInput,
} from "#core/merge-gate/score.js";
import type { DoorName, Permissions } from "#core/merge-gate/snapshot.js";
import { oracleScore, type OracleFate } from "./helpers/oracle-score.js";
import { prng, seedFromEnv } from "../migrate-projects/helpers/prng.js";

const FLEET = "dev-tasks-fleet";
const PERMS: Permissions = { owner: "admin", coordinator: "write", reader: "read" };
const NOW = Date.parse("2026-12-20T12:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
/** A 40-hex commit for pull request `pr`, variant `v`. */
const shaOf = (pr: number, v = 0) => `${pr.toString(16)}f${v.toString(16)}`.padEnd(40, "c");
const mergeCommitOf = (pr: number) => `${pr.toString(16)}e`.padEnd(40, "d");

interface World {
  comments: ScannedComment[];
  pulls: Map<number, PullFate | null>;
  runs: Map<string, MergeCommitRun[]>;
  nextId: number;
}

const world = (): World => ({ comments: [], pulls: new Map(), runs: new Map(), nextId: 100 });

interface VerdictOptions {
  door?: DoorName | "none";
  outcome?: string;
  login?: string;
  path?: "fleet" | "fallback";
  id?: number;
  updatedAt?: number;
}

function addVerdict(w: World, pr: number, sha: string, createdAt: number, o: VerdictOptions = {}) {
  const id = o.id ?? w.nextId++;
  const path = o.path ?? "fleet";
  w.comments.push({
    id,
    issue: pr,
    user: { login: o.login ?? (path === "fleet" ? `${FLEET}[bot]` : "coordinator") },
    body:
      `<!-- merge-gate:v1 request=${id + 50_000} door=${o.door ?? "documentation"} sha=${sha} ` +
      `outcome=${o.outcome ?? "would-merge"} path=${path} -->\n**Merge gate: would merge** · documentation door\n`,
    created_at: iso(createdAt),
    updated_at: iso(o.updatedAt ?? createdAt),
  });
  return id;
}

function addNote(
  w: World,
  pr: number,
  kind: "miss" | "unrelated",
  at: number,
  login = "owner",
  reason = "the guide broke the build",
) {
  w.comments.push({
    id: w.nextId++,
    issue: pr,
    user: { login },
    body: `/merge ${kind} ${reason}`,
    created_at: iso(at),
    updated_at: iso(at),
  });
}

function setPull(w: World, pr: number, fate: Partial<PullFate>) {
  w.pulls.set(pr, {
    number: pr,
    state: "open",
    merged: false,
    merged_at: null,
    closed_at: null,
    head_sha: shaOf(pr),
    merge_commit_sha: null,
    ...fate,
  });
}

const merged = (pr: number, at: number, head = shaOf(pr)): Partial<PullFate> => ({
  state: "closed",
  merged: true,
  merged_at: iso(at),
  closed_at: iso(at),
  head_sha: head,
  merge_commit_sha: mergeCommitOf(pr),
});

/** A `would-merge` verdict an hour before a merge at the same commit, with green runs. */
function cleanPr(w: World, pr: number, mergedAt: number, door: DoorName = "documentation") {
  addVerdict(w, pr, shaOf(pr), mergedAt - H, { door });
  setPull(w, pr, merged(pr, mergedAt));
  w.runs.set(mergeCommitOf(pr), [
    { name: "test", conclusion: "success", completed_at: iso(mergedAt + 10 * MIN) },
  ]);
}

function input(w: World, door: DoorName = "documentation", now = NOW): ScoreInput {
  return {
    door,
    now: new Date(now),
    comments: w.comments,
    fleet_app: FLEET,
    permissions: PERMS,
    pulls: w.pulls,
    merge_runs: w.runs,
  };
}

const score = (w: World, door: DoorName = "documentation", now = NOW) =>
  computeScore(input(w, door, now));

describe("classification (MU-48; S-005 AC-1, D-20, D-52)", () => {
  const verdictAt = NOW - 5 * DAY;
  const mergeAt = NOW - 4 * DAY;

  it.each<[string, (w: World) => void, "clean" | "miss" | "pending", number | null]>([
    [
      "merged at the verdict's commit: clean, dated at the merge",
      (w) => {
        setPull(w, 1, merged(1, mergeAt));
      },
      "clean",
      mergeAt,
    ],
    [
      "closed unmerged: a miss, known at the close",
      (w) => {
        setPull(w, 1, { state: "closed", closed_at: iso(mergeAt + H) });
      },
      "miss",
      mergeAt + H,
    ],
    [
      "merged at another commit: a miss, known at the merge",
      (w) => {
        setPull(w, 1, merged(1, mergeAt, shaOf(1, 9)));
      },
      "miss",
      mergeAt,
    ],
    [
      "/merge miss: a miss, known at the note",
      (w) => {
        setPull(w, 1, merged(1, mergeAt));
        addNote(w, 1, "miss", mergeAt + 2 * DAY);
      },
      "miss",
      mergeAt + 2 * DAY,
    ],
    [
      "a failed check run on the merge commit with no /merge unrelated: a miss, known at its completion",
      (w) => {
        setPull(w, 1, merged(1, mergeAt));
        w.runs.set(mergeCommitOf(1), [
          { name: "test", conclusion: "success", completed_at: iso(mergeAt + MIN) },
          { name: "test-e2e", conclusion: "failure", completed_at: iso(mergeAt + 20 * MIN) },
        ]);
      },
      "miss",
      mergeAt + 20 * MIN,
    ],
    [
      "the same failed run with /merge unrelated: clean",
      (w) => {
        setPull(w, 1, merged(1, mergeAt));
        w.runs.set(mergeCommitOf(1), [
          { name: "test-e2e", conclusion: "failure", completed_at: iso(mergeAt + 20 * MIN) },
        ]);
        addNote(w, 1, "unrelated", mergeAt + H, "coordinator", "flaky runner");
      },
      "clean",
      mergeAt,
    ],
    [
      "still open: pending",
      (w) => {
        setPull(w, 1, {});
      },
      "pending",
      null,
    ],
  ])("%s", (_name, arrange, kind, at) => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    arrange(w);
    const s = score(w);
    expect(s.verdicts.length).toBe(1);
    expect(s.verdicts[0].kind).toBe(kind);
    expect(s.verdicts[0].at).toBe(at === null ? null : iso(at));
  });

  it("a deploy run is a check run on the merge commit and reads like any other (A-16)", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    w.runs.set(mergeCommitOf(1), [
      { name: "deploy / production", conclusion: "failure", completed_at: iso(mergeAt + H) },
    ]);
    expect(score(w).verdicts[0]).toMatchObject({ kind: "miss", at: iso(mergeAt + H) });
  });

  it("D-73: success, skipped, neutral and a run not yet concluded are not a miss", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    w.runs.set(mergeCommitOf(1), [
      { name: "a", conclusion: "success", completed_at: iso(mergeAt + H) },
      { name: "b", conclusion: "skipped", completed_at: iso(mergeAt + H) },
      { name: "c", conclusion: "neutral", completed_at: iso(mergeAt + H) },
      { name: "d", conclusion: null, completed_at: null },
    ]);
    expect(score(w).verdicts[0].kind).toBe("clean");
  });

  it.each(["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure"])(
    "D-73: a merge-commit run that concluded %s is a miss, dated by its completion",
    (conclusion) => {
      const w = world();
      addVerdict(w, 1, shaOf(1), verdictAt);
      setPull(w, 1, merged(1, mergeAt));
      w.runs.set(mergeCommitOf(1), [
        { name: "test", conclusion: "success", completed_at: iso(mergeAt + MIN) },
        { name: "deploy", conclusion, completed_at: iso(mergeAt + 2 * H) },
      ]);
      expect(score(w).verdicts[0]).toMatchObject({
        kind: "miss",
        at: iso(mergeAt + 2 * H),
        reason: `check deploy concluded ${conclusion} on the merge commit`,
      });
    },
  );

  it("D-73: a failure re-run green still counts (every run is read, not the latest)", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    w.runs.set(mergeCommitOf(1), [
      { name: "deploy", conclusion: "failure", completed_at: iso(mergeAt + H) },
      { name: "deploy", conclusion: "success", completed_at: iso(mergeAt + 2 * H) },
    ]);
    expect(score(w).verdicts[0]).toMatchObject({ kind: "miss", at: iso(mergeAt + H) });
  });

  it("D-73: /merge unrelated excuses a cancelled or timed-out run as it does a failure", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    w.runs.set(mergeCommitOf(1), [
      { name: "a", conclusion: "cancelled", completed_at: iso(mergeAt + H) },
      { name: "b", conclusion: "timed_out", completed_at: iso(mergeAt + H) },
    ]);
    addNote(w, 1, "unrelated", mergeAt + 2 * H);
    expect(score(w).verdicts[0].kind).toBe("clean");
  });

  it("with several reasons a miss is dated by the first that became known", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    w.runs.set(mergeCommitOf(1), [
      { name: "deploy", conclusion: "failure", completed_at: iso(mergeAt + 3 * H) },
    ]);
    addNote(w, 1, "miss", mergeAt + 2 * DAY);
    expect(score(w).verdicts[0]).toMatchObject({ kind: "miss", at: iso(mergeAt + 3 * H) });
  });

  it("MU-49: a miss note and an unrelated note on one pull request: the miss wins", () => {
    for (const order of [
      ["miss", "unrelated"],
      ["unrelated", "miss"],
    ] as const) {
      const w = world();
      addVerdict(w, 1, shaOf(1), verdictAt);
      setPull(w, 1, merged(1, mergeAt));
      addNote(w, 1, order[0], mergeAt + H);
      addNote(w, 1, order[1], mergeAt + 2 * H);
      const v = score(w).verdicts[0];
      expect(v.kind, order.join(",")).toBe("miss");
    }
  });

  it("MU-59: /merge miss and /merge unrelated from a non-writer, an App or without a reason change nothing", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    setPull(w, 1, merged(1, mergeAt));
    addNote(w, 1, "miss", mergeAt + H, "reader");
    addNote(w, 1, "miss", mergeAt + H, "stranger");
    addNote(w, 1, "miss", mergeAt + H, "github-actions[bot]");
    addNote(w, 1, "miss", mergeAt + H, `${FLEET}[bot]`);
    w.comments.push({
      id: 7,
      issue: 1,
      user: { login: "owner" },
      body: "/merge miss",
      created_at: iso(mergeAt + H),
    });
    expect(score(w).verdicts[0].kind).toBe("clean");

    const v = world();
    addVerdict(v, 1, shaOf(1), verdictAt);
    setPull(v, 1, merged(1, mergeAt));
    v.runs.set(mergeCommitOf(1), [
      { name: "deploy", conclusion: "failure", completed_at: iso(mergeAt + H) },
    ]);
    addNote(v, 1, "unrelated", mergeAt + 2 * H, "reader");
    expect(score(v).verdicts[0].kind).toBe("miss");
  });

  it("a note on another pull request does not touch this one", () => {
    const w = world();
    cleanPr(w, 1, mergeAt);
    cleanPr(w, 2, mergeAt + H);
    addNote(w, 2, "miss", mergeAt + 2 * H);
    const s = score(w);
    expect(s.verdicts.find((v) => v.pr === 1)?.kind).toBe("clean");
    expect(s.verdicts.find((v) => v.pr === 2)?.kind).toBe("miss");
  });

  it("a verdict whose number is not a pull request (404) is left out", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), verdictAt);
    w.pulls.set(1, null);
    expect(score(w)).toMatchObject({ clean: 0, since: null, verdicts: [] });
  });
});

describe("the score (S-005 AC-2; §8.7 step 3)", () => {
  it("counts merges after the newest miss became known, dated by the first such merge", () => {
    const w = world();
    cleanPr(w, 1, NOW - 20 * DAY);
    cleanPr(w, 2, NOW - 18 * DAY);
    addVerdict(w, 3, shaOf(3), NOW - 17 * DAY);
    setPull(w, 3, { state: "closed", closed_at: iso(NOW - 16 * DAY) });
    cleanPr(w, 4, NOW - 15 * DAY);
    cleanPr(w, 5, NOW - 12 * DAY);
    addVerdict(w, 6, shaOf(6), NOW - DAY);
    setPull(w, 6, {});
    const s = score(w);
    expect(s).toMatchObject({ clean: 2, since: iso(NOW - 15 * DAY).slice(0, 10), met: false });
  });

  it("with no miss, every clean verdict counts", () => {
    const w = world();
    for (let pr = 1; pr <= 5; pr++) cleanPr(w, pr, NOW - (10 - pr) * DAY);
    expect(score(w)).toMatchObject({ clean: 5, since: iso(NOW - 9 * DAY).slice(0, 10) });
  });

  it("MU-50: three verdicts for one pull request and commit count once", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY);
    addVerdict(w, 1, shaOf(1), NOW - 2 * DAY - H);
    addVerdict(w, 1, shaOf(1), NOW - 2 * DAY - 30 * MIN);
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    const s = score(w);
    expect(s.clean).toBe(1);
    expect(s.verdicts.length).toBe(1);
    expect(s.verdicts[0].created_at).toBe(iso(NOW - 2 * DAY - 30 * MIN));
  });

  it("MU-50: one pull request judged at two commits counts per commit; the earlier commit is a miss", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1, 1), NOW - 3 * DAY);
    addVerdict(w, 1, shaOf(1), NOW - 2 * DAY - H);
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    const s = score(w);
    expect(s.verdicts.map((v) => [v.sha, v.kind])).toEqual([
      [shaOf(1, 1), "miss"],
      [shaOf(1), "clean"],
    ]);
    // The miss became known at the merge; a merge that is not after it does not count.
    expect(s.clean).toBe(0);
  });

  it("MU-53: ties in creation time keep the higher comment id; shuffled input gives the same score", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY, { id: 41 });
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY, { id: 42 });
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    for (let pr = 2; pr <= 8; pr++) cleanPr(w, pr, NOW - (12 - pr) * DAY);
    addVerdict(w, 9, shaOf(9), NOW - 6 * DAY);
    setPull(w, 9, { state: "closed", closed_at: iso(NOW - 5.5 * DAY) });
    const first = score(w);
    expect(first.verdicts.find((v) => v.pr === 1)?.comment_id).toBe(42);
    const r = prng(376_053);
    for (let i = 0; i < 20; i++) {
      const shuffled = { ...w, comments: r.shuffle(w.comments) };
      expect(score(shuffled)).toEqual(first);
    }
  });
});

describe("reset (S-005 AC-3; PRD AC-10, D-52)", () => {
  it("MU-51: 29 clean, then a miss newer than all: score 0, no date", () => {
    const w = world();
    for (let pr = 1; pr <= 29; pr++) cleanPr(w, pr, NOW - (40 - pr) * DAY);
    addVerdict(w, 30, shaOf(30), NOW - 5 * DAY);
    setPull(w, 30, { state: "closed", closed_at: iso(NOW - 4 * DAY) });
    expect(score(w)).toMatchObject({ clean: 0, since: null, met: false });
  });

  it("MU-58: a /merge miss posted late on an old verdict resets the score to 0 (A-15)", () => {
    const w = world();
    for (let pr = 1; pr <= 29; pr++) cleanPr(w, pr, NOW - (40 - pr) * DAY);
    expect(score(w).clean).toBe(29);
    addNote(w, 5, "miss", NOW - DAY);
    expect(score(w)).toMatchObject({ clean: 0, since: null });
  });

  it("clean merges after the reset count again from the first of them", () => {
    const w = world();
    for (let pr = 1; pr <= 10; pr++) cleanPr(w, pr, NOW - (40 - pr) * DAY);
    addNote(w, 5, "miss", NOW - 20 * DAY);
    cleanPr(w, 11, NOW - 19 * DAY);
    cleanPr(w, 12, NOW - 18 * DAY);
    expect(score(w)).toMatchObject({ clean: 2, since: iso(NOW - 19 * DAY).slice(0, 10) });
  });
});

describe("the bar (MU-52; S-005 AC-4, PRD AC-10, D-52)", () => {
  /** `n` clean verdicts, the first merged `firstAgo` before now, the rest after it. */
  function history(n: number, firstAgo: number): World {
    const w = world();
    for (let i = 0; i < n; i++) cleanPr(w, i + 1, NOW - firstAgo + (i * firstAgo) / (n + 1));
    return w;
  }

  it.each<[string, number, number, boolean]>([
    ["30 clean, first 10 days old: not met", 30, 10 * DAY, false],
    ["30 clean, first 13 days old: not met", 30, 13 * DAY, false],
    ["30 clean, first one millisecond short of 14 x 24 hours: not met", 30, 14 * DAY - 1, false],
    ["30 clean, first exactly 14 x 24 hours old: met", 30, 14 * DAY, true],
    ["30 clean, first 15 days old: met", 30, 15 * DAY, true],
    ["31 clean, first 15 days old: met", 31, 15 * DAY, true],
    ["29 clean over 20 days: not met", 29, 20 * DAY, false],
  ])("%s", (_n, n, firstAgo, met) => {
    const s = score(history(n, firstAgo));
    expect(s.clean).toBe(n);
    expect(s.met).toBe(met);
    expect(s.since).toBe(iso(NOW - firstAgo).slice(0, 10));
  });

  it("the date is the UTC calendar day of the first merge", () => {
    const w = world();
    cleanPr(w, 1, Date.parse("2026-12-05T23:30:00Z"));
    cleanPr(w, 2, Date.parse("2026-12-06T00:30:00Z"));
    expect(score(w).since).toBe("2026-12-05");
  });
});

describe("whose verdicts count (MU-54 to MU-57; S-005 AC-5 and edge cases)", () => {
  it("MU-54: doors interleaved: each door's score ignores the other door's verdicts", () => {
    const w = world();
    cleanPr(w, 1, NOW - 10 * DAY, "documentation");
    cleanPr(w, 2, NOW - 9 * DAY, "standard");
    cleanPr(w, 3, NOW - 8 * DAY, "documentation");
    addVerdict(w, 4, shaOf(4), NOW - 7 * DAY, { door: "standard" });
    setPull(w, 4, { state: "closed", closed_at: iso(NOW - 6 * DAY) });
    cleanPr(w, 5, NOW - 5 * DAY, "standard");
    expect(score(w, "documentation")).toMatchObject({
      clean: 2,
      since: iso(NOW - 10 * DAY).slice(0, 10),
    });
    expect(score(w, "standard")).toMatchObject({
      clean: 1,
      since: iso(NOW - 5 * DAY).slice(0, 10),
    });
    expect(shadowVerdicts(input(w, "standard")).map((v) => v.pr)).toEqual([2, 4, 5]);
  });

  it.each<[string, VerdictOptions]>([
    ["github-actions[bot] marked fleet", { login: "github-actions[bot]", path: "fleet" }],
    ["another App marked fleet", { login: "other-app[bot]", path: "fleet" }],
    ["the fleet App marked fallback", { login: `${FLEET}[bot]`, path: "fallback" }],
    ["a read-only collaborator marked fallback", { login: "reader", path: "fallback" }],
    ["an account with no permission marked fallback", { login: "stranger", path: "fallback" }],
  ])("MU-55: a forged would-merge from %s is not a verdict", (_n, o) => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY, o);
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    expect(score(w)).toMatchObject({ clean: 0, verdicts: [] });
  });

  it("a would-merge marked fallback from a writer is a verdict", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY, { path: "fallback", login: "coordinator" });
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    expect(score(w).clean).toBe(1);
  });

  it("MU-56: no earlier verdicts: 0 clean, no date, not met", () => {
    expect(score(world())).toEqual({ clean: 0, since: null, met: false, verdicts: [] });
  });

  it.each(["would-not-merge", "not-merged", "merged", "no-door", "error"])(
    "MU-57: a %s comment is not a verdict for the score",
    (outcome) => {
      const w = world();
      addVerdict(w, 1, shaOf(1), NOW - 3 * DAY, { outcome });
      setPull(w, 1, merged(1, NOW - 2 * DAY));
      w.runs.set(mergeCommitOf(1), []);
      expect(score(w)).toMatchObject({ clean: 0, verdicts: [] });
    },
  );

  it("a marker of another version is not a verdict", () => {
    const w = world();
    w.comments.push({
      id: 1,
      issue: 1,
      user: { login: `${FLEET}[bot]` },
      body: `<!-- merge-gate:v2 request=5 door=documentation sha=${shaOf(1)} outcome=would-merge path=fleet -->`,
      created_at: iso(NOW - 3 * DAY),
    });
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    expect(score(w).verdicts).toEqual([]);
  });

  it("no fleet App named: no fleet verdict is trusted", () => {
    const w = world();
    cleanPr(w, 1, NOW - 2 * DAY);
    expect(computeScore({ ...input(w), fleet_app: null }).clean).toBe(0);
  });
});

describe("the 90-day window (S-005 AC-7; D-52, A-16)", () => {
  it("is 90 days of 24 hours before now", () => {
    expect(SCORE_WINDOW_DAYS).toBe(90);
    expect(scoreWindowStart(new Date(NOW)).toISOString()).toBe(iso(NOW - 90 * DAY));
  });

  it("AC-7: a verdict created more than 90 days ago is excluded even when edited recently", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 91 * DAY, { updatedAt: NOW - DAY });
    setPull(w, 1, merged(1, NOW - 89 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    cleanPr(w, 2, NOW - 10 * DAY);
    const s = score(w);
    expect(s.verdicts.map((v) => v.pr)).toEqual([2]);
    expect(s.clean).toBe(1);
  });

  it("a verdict created exactly 90 days ago counts; one millisecond earlier does not", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 90 * DAY);
    setPull(w, 1, merged(1, NOW - 89 * DAY));
    w.runs.set(mergeCommitOf(1), []);
    addVerdict(w, 2, shaOf(2), NOW - 90 * DAY - 1);
    setPull(w, 2, merged(2, NOW - 89 * DAY));
    w.runs.set(mergeCommitOf(2), []);
    expect(score(w).verdicts.map((v) => v.pr)).toEqual([1]);
  });

  it("a verdict with an unreadable creation time is left out", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 3 * DAY);
    w.comments[0].created_at = "yesterday";
    setPull(w, 1, merged(1, NOW - 2 * DAY));
    expect(score(w).verdicts).toEqual([]);
  });

  it("is computed from the given time only, whatever the system clock says", () => {
    const w = world();
    for (let pr = 1; pr <= 30; pr++) cleanPr(w, pr, NOW - 20 * DAY + pr * H);
    const first = score(w);
    expect(first.met).toBe(true);
    expect(score(w, "documentation", NOW - 10 * DAY).met).toBe(false);
  });
});

describe("RT-4: random histories against the reference oracle (PRD AC-10; S-005 AC-1 to AC-4)", () => {
  it("score and bar equal the oracle; duplicates and order do not change them", () => {
    const seed = seedFromEnv(376_004);
    const r = prng(seed);
    for (let iteration = 0; iteration < 2000; iteration++) {
      const label = `seed ${seed}, iteration ${iteration}`;
      const w = world();
      const fates: OracleFate[] = [];
      const n = r.int(0, 80);
      for (let pr = 1; pr <= n; pr++) {
        const door: DoorName = r.bool(0.8) ? "documentation" : "standard";
        const verdictAt = NOW - r.int(0, 120 * 24) * H - r.int(0, 59) * MIN;
        const inWindow = verdictAt >= NOW - 90 * DAY;
        addVerdict(w, pr, shaOf(pr), verdictAt, { door });
        for (let d = r.int(0, 2); d > 0; d--) {
          addVerdict(w, pr, shaOf(pr), verdictAt - r.int(1, 600) * MIN, { door });
        }
        const mergeAt = Math.min(NOW, verdictAt + r.int(1, 72) * H);
        const later = (from: number) => from + Math.floor(r.next() * (NOW - from));
        const kind = r.pick(["clean", "pending", "closed", "other", "note", "run", "unrelated"]);
        let fate: OracleFate;
        switch (kind) {
          case "clean":
            setPull(w, pr, merged(pr, mergeAt));
            w.runs.set(mergeCommitOf(pr), []);
            if (r.bool(0.2)) addNote(w, pr, "unrelated", later(mergeAt));
            fate = { kind: "clean", mergedAt: mergeAt };
            break;
          case "pending":
            setPull(w, pr, {});
            if (r.bool(0.2)) addNote(w, pr, "unrelated", later(verdictAt));
            fate = { kind: "pending" };
            break;
          case "closed":
            setPull(w, pr, { state: "closed", closed_at: iso(mergeAt) });
            fate = { kind: "miss", knownAt: mergeAt };
            break;
          case "other":
            setPull(w, pr, merged(pr, mergeAt, shaOf(pr, 7)));
            fate = { kind: "miss", knownAt: mergeAt };
            break;
          case "note": {
            const noteAt = later(mergeAt);
            setPull(w, pr, merged(pr, mergeAt));
            w.runs.set(mergeCommitOf(pr), []);
            addNote(w, pr, "miss", noteAt);
            if (r.bool(0.3)) addNote(w, pr, "unrelated", later(mergeAt));
            fate = { kind: "miss", knownAt: noteAt };
            break;
          }
          case "run": {
            const doneAt = mergeAt + r.int(1, 120) * MIN;
            setPull(w, pr, merged(pr, mergeAt));
            w.runs.set(mergeCommitOf(pr), [
              { name: "deploy", conclusion: "failure", completed_at: iso(doneAt) },
            ]);
            fate = { kind: "miss", knownAt: doneAt };
            break;
          }
          default: {
            setPull(w, pr, merged(pr, mergeAt));
            w.runs.set(mergeCommitOf(pr), [
              { name: "deploy", conclusion: "failure", completed_at: iso(mergeAt + MIN) },
            ]);
            addNote(w, pr, "unrelated", later(mergeAt));
            fate = { kind: "clean", mergedAt: mergeAt };
          }
        }
        if (door === "documentation" && inWindow) fates.push(fate);
      }
      const expected = oracleScore(fates, NOW);
      const got = score(w);
      expect({ clean: got.clean, since: got.since, met: got.met }, label).toEqual(expected);
      const shuffled = score({ ...w, comments: r.shuffle(w.comments) });
      expect({ clean: shuffled.clean, since: shuffled.since, met: shuffled.met }, label).toEqual(
        expected,
      );
      for (const v of got.verdicts) {
        if (v.kind === "pending") expect(v.at, label).toBeNull();
      }
    }
  });
});
