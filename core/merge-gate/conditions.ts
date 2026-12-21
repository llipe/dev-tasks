/**
 * The six door conditions (specification §8.4, PRD FR-10 to FR-12; D-15,
 * D-28, D-40, D-49, D-50, D-51, D-60). Pure: each reads the snapshot and the rules
 * and returns pass or fail with a short detail. All six are always evaluated
 * so a refusal can list every result; the first failure in `CONDITION_ORDER`
 * is the one named.
 */
import type { DoorSelection } from "./doors.js";
import type { MergeGateRules } from "./rules.js";
import {
  CONDITION_ORDER,
  type ConditionResult,
  type DoorConditionName,
  type IssueComment,
  type Snapshot,
} from "./snapshot.js";

const pass = (name: DoorConditionName, detail: string): ConditionResult => ({
  name,
  pass: true,
  detail,
});
const fail = (name: DoorConditionName, detail: string): ConditionResult => ({
  name,
  pass: false,
  detail,
});

const short = (sha: string) => sha.slice(0, 7);

function files(selection: DoorSelection): ConditionResult {
  return selection.door === "none"
    ? fail("files", selection.detail)
    : pass("files", `${selection.door} door`);
}

function state(snapshot: Snapshot): ConditionResult {
  const pr = snapshot.pull_request;
  if (pr.merged) return fail("state", "the pull request is already merged");
  if (pr.state !== "open") return fail("state", "the pull request is closed");
  if (pr.draft) return fail("state", "the pull request is a draft");
  if (pr.base !== snapshot.default_branch) {
    return fail(
      "state",
      `the base is ${pr.base}, not the default branch ${snapshot.default_branch}`,
    );
  }
  if (pr.mergeable === null) return fail("state", "mergeability unknown after re-reading");
  if (pr.mergeable !== true) return fail("state", "GitHub reports the pull request not mergeable");
  return pass("state", `open, ready and mergeable into ${pr.base}`);
}

/** Conclusions that do not block (§8.4); anything else, a future value included, does. */
const PASSING_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);

function checks(snapshot: Snapshot): ConditionResult {
  const runs = snapshot.check_run_pages.flat();
  for (const run of runs) {
    if (run.status !== "completed") return fail("checks", `check ${run.name} is ${run.status}`);
    if (run.conclusion === null || !PASSING_CONCLUSIONS.has(run.conclusion)) {
      return fail(
        "checks",
        `check ${run.name} concluded ${run.conclusion ?? "without a conclusion"}`,
      );
    }
  }
  const statuses = snapshot.status_pages.flat();
  for (const status of statuses) {
    // Only `success` passes: `pending`, `failure`, `error` and any unknown state fail closed.
    if (status.state !== "success") {
      return fail("checks", `commit status ${status.context} is ${status.state}`);
    }
  }
  if (runs.length === 0 && statuses.length === 0) return pass("checks", "no checks ran");
  return pass("checks", `${runs.length} check runs and ${statuses.length} statuses green`);
}

/** `unrecognised`: a marked comment from the reviewer App whose header is not recognised (D-60). */
export type ReviewVerdict = "clear" | "blocking" | "unrecognised";

const REVIEW_MARKER =
  /^<!-- code-review-agent:v1 run=\S+ sha=([0-9a-fA-F]{64}|[0-9a-fA-F]{40}) -->$/;
const REVIEW_HEADER = /^## Code review: \*\*(clear|blocking)\*\*(?: · .*)?$/;

/**
 * The verdict a comment carries, when it is a reviewer comment (§8.4, CT-8):
 * its author is `<reviewer_app>[bot]` (D-51) and its first line is the
 * marker. A line that is the header gives `clear` or `blocking`; without one
 * the comment is still a verdict, `unrecognised`, which fails `review` on
 * every door (D-60). Anything else is not a verdict, which for the standard
 * door means not reviewed.
 */
export function reviewerVerdict(
  comment: IssueComment,
  reviewerApp: string | null,
): { sha: string; verdict: ReviewVerdict } | null {
  if (reviewerApp === null || comment.user.login !== `${reviewerApp}[bot]`) return null;
  const lines = comment.body.split(/\r?\n/);
  const marker = REVIEW_MARKER.exec(lines[0]);
  if (marker === null) return null;
  const sha = marker[1].toLowerCase();
  for (const line of lines.slice(1)) {
    const header = REVIEW_HEADER.exec(line.trimEnd());
    if (header !== null) return { sha, verdict: header[1] as ReviewVerdict };
  }
  return { sha, verdict: "unrecognised" };
}

/** Newest first: by creation time, then by id for comments created in the same second. */
function newestFirst(a: IssueComment, b: IssueComment): number {
  const byTime = Date.parse(b.created_at) - Date.parse(a.created_at);
  return byTime !== 0 && !Number.isNaN(byTime) ? byTime : b.id - a.id;
}

function review(
  rules: Readonly<MergeGateRules>,
  snapshot: Snapshot,
  selection: DoorSelection,
): ConditionResult {
  const head = snapshot.pull_request.head_sha.toLowerCase();
  const newest = [...snapshot.comments]
    .sort(newestFirst)
    .map((c) => ({ comment: c, verdict: reviewerVerdict(c, rules.reviewer_app) }))
    .find((v) => v.verdict !== null && v.verdict.sha === head);
  const at = `at ${short(head)}`;
  if (newest === undefined) {
    return selection.door === "standard"
      ? fail("review", `no reviewer verdict ${at}; the standard door needs clear`)
      : pass("review", `no reviewer verdict ${at}`);
  }
  const verdict = newest.verdict!.verdict;
  if (verdict === "unrecognised") {
    return fail(
      "review",
      `the newest reviewer comment ${at} has a header that is not recognised (comment ${newest.comment.id})`,
    );
  }
  if (verdict === "blocking") {
    return fail(
      "review",
      `the newest reviewer verdict ${at} is blocking (comment ${newest.comment.id})`,
    );
  }
  return pass(
    "review",
    `the newest reviewer verdict ${at} is clear (comment ${newest.comment.id})`,
  );
}

const HOLD_LABEL = "merge-hold";

function hold(rules: Readonly<MergeGateRules>, snapshot: Snapshot): ConditionResult {
  const n = rules.merge_hold_issue;
  if (n === null) return fail("hold", "merge_hold_issue is not set, which counts as a hold");
  const issue = snapshot.hold;
  if (issue === null || issue === "unreadable") {
    return fail("hold", `merge-hold issue #${n} cannot be read, which counts as a hold`);
  }
  // GitHub label names compare without regard to case.
  const labelled = issue.labels.some((l) => l.toLowerCase() === HOLD_LABEL);
  if (issue.state === "open" && labelled) {
    return fail("hold", `merge-hold issue #${n} is open with the label ${HOLD_LABEL}`);
  }
  return pass("hold", `no hold on issue #${n}`);
}

/** The form a request must take (§5.2). */
export const REQUEST_FORM = "/merge <sha>";
const REQUEST = /^\/merge[ \t]+([0-9a-fA-F]{7,64})$/;

/**
 * Condition `request` (§5.2, D-48, D-58): the request comment, as it now
 * stands, is `/merge <sha>` and nothing else, with 7 to 64 hexadecimal
 * characters that are a prefix of the head commit, compared without regard
 * to case. Selecting which comment is the request is S-003's.
 */
function request(snapshot: Snapshot): ConditionResult {
  const head = snapshot.pull_request.head_sha.toLowerCase();
  const body = snapshot.request.body.trim();
  const form = REQUEST.exec(body);
  if (form === null) {
    const what = body === "/merge" ? "a bare /merge" : "a malformed request";
    return fail("request", `${what}; use ${REQUEST_FORM} with the head commit ${short(head)}`);
  }
  const sha = form[1].toLowerCase();
  if (!head.startsWith(sha)) {
    return fail("request", `the request names ${sha}, but the head commit is ${short(head)}`);
  }
  return pass("request", `the request names the head commit ${short(head)}`);
}

/** Every condition for the selected door, in `CONDITION_ORDER`. */
export function evaluateConditions(
  rules: Readonly<MergeGateRules>,
  snapshot: Snapshot,
  selection: DoorSelection,
): ConditionResult[] {
  const results: Record<DoorConditionName, ConditionResult> = {
    files: files(selection),
    state: state(snapshot),
    checks: checks(snapshot),
    review: review(rules, snapshot, selection),
    hold: hold(rules, snapshot),
    request: request(snapshot),
  };
  return CONDITION_ORDER.map((name) => results[name]);
}
