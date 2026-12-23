/**
 * The shadow score (specification §8.7, §8.6; D-20, D-41, D-42, D-52). Pure:
 * it reads comments already scanned from the repository and the answers the
 * snapshot layer read for each pull request; `now` is the only clock. The
 * score is derived on every shadow verdict and stored nowhere (D-42).
 *
 * 1. Verdicts: trusted gate comments (D-51) with a `v1` marker, outcome
 *    `would-merge`, for the door, created in the last 90 days (by creation
 *    time, so an old verdict edited recently stays out). The newest per pull
 *    request and commit is kept, so several verdicts for one pull request
 *    and commit count once.
 * 2. Each is a miss when its pull request was closed unmerged, merged at
 *    another commit, carries `/merge miss`, or has a check run on its merge
 *    commit that concluded other than `success`, `neutral` or `skipped` (a
 *    deploy workflow included; every run, so a failure re-run green still
 *    counts, D-73) and no `/merge unrelated`. A run not yet concluded is not
 *    a miss yet. A miss is dated when it became known: the close,
 *    the merge, the note, or the failed run's completion; with several
 *    reasons, the first. Clean when merged at the verdict's commit and not
 *    a miss; pending otherwise.
 * 3. The score counts the clean verdicts whose merge came after the newest
 *    miss became known; its date is the first such merge, as a UTC day.
 * 4. The bar is met with 30 or more and a first merge at least 14 times 24
 *    hours before now. Meeting it changes no mode (PRD FR-26).
 */
import { trustedGateComment, type ScoreLine } from "./comment.js";
import { ownerNotes } from "./request.js";
import type { DoorName, IssueComment, Permissions } from "./snapshot.js";

/** The window of comments the score reads (D-52). */
export const SCORE_WINDOW_DAYS = 90;
/** The bar (D-20, D-52): 30 clean verdicts, the first at least 14 times 24 hours old. */
export const BAR_CLEAN = 30;
export const BAR_MS = 14 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One comment of the repository-wide scan, with the issue or pull request it is on. */
export interface ScannedComment extends IssueComment {
  issue: number;
}

/** What `GET /pulls/{n}` answers about an earlier verdict's pull request. */
export interface PullFate {
  number: number;
  state: "open" | "closed";
  merged: boolean;
  /** ISO-8601 UTC, or `null` when not merged. */
  merged_at: string | null;
  closed_at: string | null;
  /** The head commit; for a merged pull request, the commit it merged at. */
  head_sha: string;
  /** The merge commit, read only when `merged`. */
  merge_commit_sha: string | null;
}

/** The conclusions that are not a miss, as for the `checks` condition (D-73). */
const PASSING_CONCLUSIONS: ReadonlySet<string> = new Set(["success", "neutral", "skipped"]);

/** One check run on a merge commit. */
export interface MergeCommitRun {
  name: string;
  conclusion: string | null;
  completed_at: string | null;
}

export interface ScoreInput {
  door: DoorName;
  now: Date;
  /** The repository's comments as scanned; filtered here by creation time. */
  comments: readonly ScannedComment[];
  fleet_app: string | null;
  /** Write permission of the authors of gate comments and owner notes (D-51). */
  permissions: Permissions;
  /** Per pull request of a verdict; `null` when the number is not a pull request. */
  pulls: ReadonlyMap<number, PullFate | null>;
  /** Check runs per merge commit, for the merged pull requests. */
  merge_runs: ReadonlyMap<string, readonly MergeCommitRun[]>;
}

/** A verdict, one per pull request and commit. */
export interface ShadowVerdict {
  pr: number;
  sha: string;
  comment_id: number;
  created_at: string;
}

export interface ClassifiedVerdict extends ShadowVerdict {
  kind: "clean" | "miss" | "pending";
  /** Clean: the merge; miss: when it became known (ISO-8601 UTC); pending: `null`. */
  at: string | null;
  /** In a few words, for stderr. */
  reason: string;
}

export interface ScoreResult extends ScoreLine {
  /** Oldest first. */
  verdicts: ClassifiedVerdict[];
}

/** The oldest creation time a scanned comment may have (D-52). */
export function scoreWindowStart(now: Date): Date {
  return new Date(now.getTime() - SCORE_WINDOW_DAYS * DAY_MS);
}

const created = (c: IssueComment) => Date.parse(c.created_at);

function inWindow(c: IssueComment, now: Date): boolean {
  const t = created(c);
  return !Number.isNaN(t) && t >= scoreWindowStart(now).getTime();
}

/** Oldest first, by creation time and then id. */
function oldestFirst(a: { created_at: string; id: number }, b: { created_at: string; id: number }) {
  const byTime = Date.parse(a.created_at) - Date.parse(b.created_at);
  return byTime !== 0 ? byTime : a.id - b.id;
}

/** The door's verdicts in the window, the newest per pull request and commit, oldest first. */
export function shadowVerdicts(
  input: Pick<ScoreInput, "door" | "now" | "comments" | "fleet_app" | "permissions">,
): ShadowVerdict[] {
  const newest = new Map<string, ScannedComment & { sha: string }>();
  for (const c of input.comments) {
    if (!inWindow(c, input.now)) continue;
    const parsed = trustedGateComment(c, input.fleet_app, input.permissions);
    if (parsed === null || !parsed.known) continue;
    const m = parsed.marker;
    if (m.outcome !== "would-merge" || m.door !== input.door) continue;
    const key = `${c.issue} ${m.sha}`;
    const kept = newest.get(key);
    if (kept === undefined || oldestFirst(kept, c) < 0) newest.set(key, { ...c, sha: m.sha });
  }
  return [...newest.values()]
    .sort(oldestFirst)
    .map((c) => ({ pr: c.issue, sha: c.sha, comment_id: c.id, created_at: c.created_at }));
}

/** A time GitHub gave, or `fallback` when it is missing or unreadable. */
function timeOr(value: string | null, fallback: number): number {
  const t = value === null ? NaN : Date.parse(value);
  return Number.isNaN(t) ? fallback : t;
}

function classify(
  v: ShadowVerdict,
  fate: PullFate,
  input: ScoreInput,
): Omit<ClassifiedVerdict, keyof ShadowVerdict> {
  const now = input.now.getTime();
  const notes = ownerNotes(
    input.comments.filter((c) => c.issue === v.pr && inWindow(c, input.now)),
    input.permissions,
  );
  const misses: { at: number; reason: string }[] = [];
  const atSha = fate.merged && fate.head_sha.toLowerCase() === v.sha;

  if (fate.state === "closed" && !fate.merged) {
    misses.push({ at: timeOr(fate.closed_at, now), reason: "closed unmerged" });
  }
  if (fate.merged && !atSha) {
    misses.push({
      at: timeOr(fate.merged_at, now),
      reason: `merged at ${fate.head_sha.slice(0, 7)}, not ${v.sha.slice(0, 7)}`,
    });
  }
  for (const note of notes) {
    if (note.kind === "miss") {
      misses.push({
        at: created(note.comment),
        reason: `/merge miss (comment ${note.comment.id})`,
      });
    }
  }
  if (atSha && fate.merge_commit_sha !== null) {
    const unrelated = notes.some((n) => n.kind === "unrelated");
    const runs = input.merge_runs.get(fate.merge_commit_sha) ?? [];
    for (const run of runs) {
      if (unrelated || run.conclusion === null || PASSING_CONCLUSIONS.has(run.conclusion)) continue;
      misses.push({
        at: timeOr(run.completed_at, timeOr(fate.merged_at, now)),
        reason: `check ${run.name} concluded ${run.conclusion} on the merge commit`,
      });
    }
  }

  if (misses.length > 0) {
    const first = misses.reduce((a, b) => (b.at < a.at ? b : a), misses[0]);
    return { kind: "miss", at: new Date(first.at).toISOString(), reason: first.reason };
  }
  if (atSha) {
    const at = fate.merged_at === null ? Number.NaN : Date.parse(fate.merged_at);
    if (!Number.isNaN(at))
      return { kind: "clean", at: new Date(at).toISOString(), reason: "merged" };
  }
  return { kind: "pending", at: null, reason: "not merged yet" };
}

/** The score of §8.7 for `input.door`. */
export function computeScore(input: ScoreInput): ScoreResult {
  const verdicts: ClassifiedVerdict[] = [];
  for (const v of shadowVerdicts(input)) {
    const fate = input.pulls.get(v.pr);
    if (fate === undefined || fate === null) continue;
    verdicts.push({ ...v, ...classify(v, fate, input) });
  }

  let newestMiss = -Infinity;
  for (const v of verdicts) {
    if (v.kind === "miss") newestMiss = Math.max(newestMiss, Date.parse(v.at!));
  }
  const counted = verdicts
    .filter((v) => v.kind === "clean" && Date.parse(v.at!) > newestMiss)
    .map((v) => Date.parse(v.at!));
  if (counted.length === 0) return { clean: 0, since: null, met: false, verdicts };
  const first = Math.min(...counted);
  return {
    clean: counted.length,
    since: new Date(first).toISOString().slice(0, 10),
    met: counted.length >= BAR_CLEAN && input.now.getTime() - first >= BAR_MS,
    verdicts,
  };
}
