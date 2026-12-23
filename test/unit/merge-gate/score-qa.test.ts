/**
 * S-005 (#376), qa-engineer completion gate: edge cases of the shadow score
 * (specification §8.7; D-20, D-41, D-52, D-67) that `score.test.ts` does not
 * name. Each guards against a score that is higher than the history allows
 * (inflation) or a miss that never resets it.
 */
import { describe, it, expect } from "vitest";
import {
  computeScore,
  type MergeCommitRun,
  type PullFate,
  type ScannedComment,
} from "#core/merge-gate/score.js";
import type { Permissions } from "#core/merge-gate/snapshot.js";

const FLEET = "dev-tasks-fleet";
const PERMS: Permissions = { owner: "admin", coordinator: "write", reader: "read" };
const NOW = Date.parse("2026-12-20T12:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const shaOf = (pr: number, v = 0) => `${pr.toString(16)}f${v.toString(16)}`.padEnd(40, "c");
const mergeCommitOf = (pr: number) => `${pr.toString(16)}e`.padEnd(40, "d");

interface World {
  comments: ScannedComment[];
  pulls: Map<number, PullFate | null>;
  runs: Map<string, MergeCommitRun[]>;
  nextId: number;
}
const world = (): World => ({ comments: [], pulls: new Map(), runs: new Map(), nextId: 100 });

function addVerdict(
  w: World,
  pr: number,
  sha: string,
  at: number,
  o: { login?: string; door?: string; path?: string } = {},
) {
  const id = w.nextId++;
  const path = o.path ?? "fleet";
  w.comments.push({
    id,
    issue: pr,
    user: { login: o.login ?? (path === "fleet" ? `${FLEET}[bot]` : "coordinator") },
    body:
      `<!-- merge-gate:v1 request=${id + 50_000} door=${o.door ?? "documentation"} sha=${sha} ` +
      `outcome=would-merge path=${path} -->\n**Merge gate: would merge**\n`,
    created_at: iso(at),
    updated_at: iso(at),
  });
}

function addNote(w: World, pr: number, kind: "miss" | "unrelated", at: number, login = "owner") {
  w.comments.push({
    id: w.nextId++,
    issue: pr,
    user: { login },
    body: `/merge ${kind} a reason`,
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

const merged = (pr: number, at: number | null, head = shaOf(pr)): Partial<PullFate> => ({
  state: "closed",
  merged: true,
  merged_at: at === null ? null : iso(at),
  closed_at: at === null ? null : iso(at),
  head_sha: head,
  merge_commit_sha: mergeCommitOf(pr),
});

function cleanPr(w: World, pr: number, mergedAt: number) {
  addVerdict(w, pr, shaOf(pr), mergedAt - H);
  setPull(w, pr, merged(pr, mergedAt));
}

const score = (w: World, now = NOW) =>
  computeScore({
    door: "documentation",
    now: new Date(now),
    comments: w.comments,
    fleet_app: FLEET,
    permissions: PERMS,
    pulls: w.pulls,
    merge_runs: w.runs,
  });

describe("score edge cases (qa-engineer, S-005 completion gate)", () => {
  it("D-67: a trusted verdict whose marker sha is upper case is clean when merged at that commit", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1).toUpperCase(), NOW - 5 * DAY);
    setPull(w, 1, merged(1, NOW - 4 * DAY));
    const s = score(w);
    expect(s.verdicts[0]).toMatchObject({ kind: "clean", sha: shaOf(1) });
    expect(s.clean).toBe(1);
  });

  it("a merge at the very moment the newest miss became known does not count (after, not at)", () => {
    const w = world();
    const t = NOW - 3 * DAY;
    cleanPr(w, 1, t);
    addVerdict(w, 2, shaOf(2), t - 2 * H);
    setPull(w, 2, { state: "closed", closed_at: iso(t) });
    const s = score(w);
    expect(s.verdicts.map((v) => v.kind)).toEqual(["miss", "clean"]);
    expect(s).toMatchObject({ clean: 0, since: null, met: false });
  });

  it("an untrusted newer duplicate does not displace the trusted verdict, which counts once", () => {
    const w = world();
    cleanPr(w, 1, NOW - 4 * DAY);
    addVerdict(w, 1, shaOf(1), NOW - 4 * DAY - 30 * MIN, { login: "reader", path: "fallback" });
    addVerdict(w, 1, shaOf(1), NOW - 4 * DAY - 20 * MIN, { login: "github-actions[bot]" });
    const s = score(w);
    expect(s.verdicts.length).toBe(1);
    expect(s.clean).toBe(1);
  });

  it("an owner's /merge miss on a still-open pull request is a miss, dated at the note, and resets", () => {
    const w = world();
    cleanPr(w, 1, NOW - 6 * DAY);
    addVerdict(w, 2, shaOf(2), NOW - 3 * DAY);
    setPull(w, 2, {});
    addNote(w, 2, "miss", NOW - 2 * DAY);
    const s = score(w);
    expect(s.verdicts.find((v) => v.pr === 2)).toMatchObject({
      kind: "miss",
      at: iso(NOW - 2 * DAY),
    });
    expect(s.clean).toBe(0);
  });

  it("a writer's /merge miss counts; a reader's does not", () => {
    for (const [login, clean] of [
      ["coordinator", 0],
      ["reader", 1],
    ] as const) {
      const w = world();
      cleanPr(w, 1, NOW - 4 * DAY);
      addNote(w, 1, "miss", NOW - DAY, login);
      expect(score(w).clean).toBe(clean);
    }
  });

  it("a reader's /merge unrelated does not excuse a failed run on the merge commit", () => {
    const w = world();
    cleanPr(w, 1, NOW - 4 * DAY);
    w.runs.set(mergeCommitOf(1), [
      { name: "deploy", conclusion: "failure", completed_at: iso(NOW - 4 * DAY + H) },
    ]);
    addNote(w, 1, "unrelated", NOW - 3 * DAY, "reader");
    expect(score(w).verdicts[0]).toMatchObject({ kind: "miss", at: iso(NOW - 4 * DAY + H) });
    expect(score(w).clean).toBe(0);
  });

  it("a failed run with no completion time is dated at the merge, not left out", () => {
    const w = world();
    cleanPr(w, 1, NOW - 4 * DAY);
    w.runs.set(mergeCommitOf(1), [{ name: "deploy", conclusion: "failure", completed_at: null }]);
    expect(score(w).verdicts[0]).toMatchObject({ kind: "miss", at: iso(NOW - 4 * DAY) });
  });

  it("closed unmerged with no close time is a miss dated now: it resets every earlier merge", () => {
    const w = world();
    cleanPr(w, 1, NOW - 4 * DAY);
    addVerdict(w, 2, shaOf(2), NOW - 3 * DAY);
    setPull(w, 2, { state: "closed", closed_at: null });
    const s = score(w);
    expect(s.verdicts.find((v) => v.pr === 2)).toMatchObject({ kind: "miss", at: iso(NOW) });
    expect(s.clean).toBe(0);
  });

  it("merged with no merge time is pending, never clean", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 5 * DAY);
    setPull(w, 1, merged(1, null));
    const s = score(w);
    expect(s.verdicts[0]).toMatchObject({ kind: "pending", at: null });
    expect(s.clean).toBe(0);
  });

  it("the bar counts 14 x 24 hours from the first merge itself, not from its UTC day", () => {
    const w = world();
    // The first merge falls on the UTC day 14 days ago, but one minute late.
    const first = NOW - 14 * DAY + MIN;
    for (let i = 0; i < 30; i++) cleanPr(w, i + 1, first + i * H);
    const s = score(w);
    expect(s.since).toBe(iso(NOW - 14 * DAY).slice(0, 10));
    expect(s.clean).toBe(30);
    expect(s.met).toBe(false);
  });

  it("a would-merge for no door counts for no door", () => {
    const w = world();
    addVerdict(w, 1, shaOf(1), NOW - 5 * DAY, { door: "none" });
    setPull(w, 1, merged(1, NOW - 4 * DAY));
    expect(score(w)).toMatchObject({ clean: 0, verdicts: [] });
  });

  it("a miss on another door's verdict does not reset this door", () => {
    const w = world();
    cleanPr(w, 1, NOW - 4 * DAY);
    addVerdict(w, 2, shaOf(2), NOW - 3 * DAY, { door: "standard" });
    setPull(w, 2, { state: "closed", closed_at: iso(NOW - 2 * DAY) });
    expect(score(w).clean).toBe(1);
  });
});
