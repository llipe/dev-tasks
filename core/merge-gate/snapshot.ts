/**
 * The merge gate's snapshot and decision types (specification §4, D-33).
 *
 * A snapshot is everything the decision layer reads about one pull request,
 * already fetched by the snapshot layer (`core/merge-gate/github.ts`, S-004).
 * It carries no file contents and no patches (PRD FR-13). The decision layer
 * takes a snapshot, the parsed rules and `now`, and returns a `Decision`; it
 * makes no call and reads no clock.
 *
 * Field names follow the GitHub REST payloads they come from, so the snapshot
 * layer can copy them without renaming.
 */
import type { DoorMode, MergeGateRules } from "./rules.js";

/** One entry of `GET /pulls/{n}/files`. A rename carries `previous_filename`. */
export interface ChangedFile {
  filename: string;
  previous_filename?: string;
}

/** The fields of `GET /pulls/{n}` the gate reads. */
export interface PullRequestSnapshot {
  number: number;
  state: "open" | "closed";
  draft: boolean;
  merged: boolean;
  /** `base.ref`. */
  base: string;
  /** `head.sha`, 40 or 64 hexadecimal characters. */
  head_sha: string;
  /** The value after the snapshot layer's re-reads (§8.4): `null` means still unknown. */
  mergeable: boolean | null;
  /** GitHub's own count; a rename counts once (D-47). */
  changed_files: number;
}

/** One check run on the head commit (`GET /commits/{sha}/check-runs`, `filter=latest`). */
export interface CheckRun {
  name: string;
  /** `queued`, `in_progress`, `completed`, or a status GitHub adds later. */
  status: string;
  /** `success`, `failure`, `neutral`, `skipped`, `cancelled`, ... ; `null` until completed. */
  conclusion: string | null;
}

/** One commit status on the head commit: the newest per context (`GET /commits/{sha}/status`). */
export interface CommitStatus {
  context: string;
  /** `pending`, `success`, `failure` or `error`. */
  state: string;
}

/** One issue comment on the pull request (`GET /issues/{n}/comments`). */
export interface IssueComment {
  id: number;
  user: { login: string };
  body: string;
  /** ISO-8601 UTC. */
  created_at: string;
}

/**
 * The merge-hold issue as read (§5.5): its state and label names, or
 * `"unreadable"` when the read failed or the issue does not exist. `null` when
 * nothing was read because `merge_hold_issue` is `null`.
 */
export type HoldIssue = { state: "open" | "closed"; labels: string[] } | "unreadable" | null;

export interface Snapshot {
  /** The repository's default branch. */
  default_branch: string;
  pull_request: PullRequestSnapshot;
  /** Every page of the files list, in API order. */
  files: ChangedFile[];
  /** Every page of check runs, one array per page (D-50). A page that failed to read never reaches here. */
  check_run_pages: CheckRun[][];
  /** Every page of commit statuses, one array per page (D-50). */
  status_pages: CommitStatus[][];
  /** Every issue comment on the pull request, any order. */
  comments: IssueComment[];
  hold: HoldIssue;
  /** The request comment, already selected by form and author (§8.2, S-003). */
  request: IssueComment;
}

export type DoorName = "documentation" | "standard";

/** The seven condition names, in their order of D-54. */
export const CONDITION_NAMES = Object.freeze([
  "rules",
  "request",
  "files",
  "state",
  "checks",
  "review",
  "hold",
] as const);
export type ConditionName = (typeof CONDITION_NAMES)[number];

/**
 * The order in which a decided door's conditions are checked and listed;
 * the first failure is the one named (§8.4). `rules` is decided before any of
 * them (§8.1) and so is not in this list.
 */
export const CONDITION_ORDER = Object.freeze([
  "files",
  "state",
  "checks",
  "review",
  "hold",
  "request",
] as const satisfies readonly ConditionName[]);
export type DoorConditionName = (typeof CONDITION_ORDER)[number];

export interface ConditionResult {
  name: DoorConditionName;
  pass: boolean;
  /** Why, in a few words: the file, check, comment or field that decided it. */
  detail: string;
}

/**
 * What the decision layer answers. `merge` is an instruction to the
 * snapshot layer, which reports `merged`, `not-merged: state` or `nothing`
 * after the call (§8.5). `nothing` posts no comment.
 */
export type DecisionOutcome =
  | "nothing"
  | "no-door"
  | "merge"
  | "not-merged"
  | "would-merge"
  | "would-not-merge";

export interface Decision {
  outcome: DecisionOutcome;
  /** The door selection made, or `none`. */
  door: DoorName | "none";
  /** The mode the door was evaluated under, after forcing; `null` for no door. */
  mode: DoorMode | null;
  /** A standard door set to `on` evaluated as `shadow` in release 1 (PRD AC-12). */
  forced_shadow: boolean;
  /** The first failed condition, or `null`. */
  failed: DoorConditionName | null;
  /** Every condition's result, in `CONDITION_ORDER`; empty when nothing was evaluated. */
  conditions: ConditionResult[];
  /** One line for the comment and the terminal. */
  detail: string;
  /** The head commit judged. */
  sha: string;
}

export interface DecideInput {
  rules: MergeGateRules;
  snapshot: Snapshot;
  /** The only clock the decision layer reads (S-003 uses it for timing). */
  now: Date;
}
