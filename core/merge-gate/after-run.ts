/**
 * `dev-tasks merge-gate after-run <sha> --run-url <url>` (specification §8.8,
 * §5.5, §6; PRD FR-21, FR-22; D-19, D-39, D-40, D-51, D-58): after the
 * default branch's run failed on `<sha>`, set the merge hold when that commit
 * is a gate merge, and say so on the merged pull request.
 *
 * Order:
 * 1. The path from the credential, for authentication only: neither an App
 *    installation token nor a user token works, or `gh` is missing: exit 11.
 *    Trust does not depend on the path: a `merged` answer counts from
 *    `<fleet_app>[bot]` for `path=fleet` and from a writer for
 *    `path=fallback`, as everywhere else (§5.3, D-51).
 * 0. A trailing `#fragment` is stripped from the run URL before it is
 *    checked (D-78); a URL still unsafe is refused before any call.
 * 2. The repository, its default branch and the rules file from that branch.
 *    No file: no gate, so "not a gate merge", exit 0. A file that is not
 *    valid: exit 1 naming the first error. On an App token (the fleet path)
 *    with `fleet_app: null`: exit 1 with the reason, nothing written (D-79).
 * 3. The pull requests GitHub lists for the commit, keeping those merged
 *    with `<sha>` as their merge commit; their comments and the authors'
 *    permission. None carries a trusted `merged` answer: "not a gate merge",
 *    nothing written, exit 0.
 * 4. `merge_hold_issue` is `null`, or the issue is not found: the reason,
 *    exit 1, nothing written.
 * 5. Add the label `merge-hold` to the hold issue, reopen it when it is
 *    closed, then post one comment on each gate-merged pull request that has
 *    none starting `<!-- merge-gate-hold:v1 sha=<sha> -->` (the sha in any
 *    case) from a trusted author. Run twice, the second run adds no comment.
 *
 * It never removes the label, never closes an issue, never opens a revert
 * and does not check that the run failed: the caller invokes it only for a
 * failed run (§8.8). Unlike `evaluate` it prints no JSON line: the summary
 * goes to stdout on exit 0 and stderr otherwise (§6 binds the JSON line to
 * `evaluate` only). It never throws: an exception no step expected is exit
 * 1 with its message (the D-54 pattern). No environment variable is read.
 */
import { GhNotFoundError, type GhRunner } from "../migrate-projects/gh.js";
import { trustedGateComment } from "./comment.js";
import {
  addLabel,
  detectPath,
  postComment,
  readComments,
  readCommitPulls,
  readDefaultBranch,
  readHoldIssue,
  readPermissions,
  readRulesSource,
  reopenIssue,
  resolveRepo,
} from "./github.js";
import { firstLine, hasWrite, loginsToCheck } from "./request.js";
import { parseRules, RULES_FILE_PATH } from "./rules.js";
import type { IssueComment, Permissions } from "./snapshot.js";

/** The label whose presence on the open hold issue is the hold (§5.5, D-40). */
export const HOLD_LABEL = "merge-hold";

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

/** Whether `sha` is a commit `after-run` accepts: 40 or 64 hexadecimal characters, any case. */
export function validSha(sha: string): boolean {
  return SHA.test(sha);
}

/**
 * Whether `url` may be the run link: `https`, a host, and a path of URL
 * characters only. No space, line break, angle bracket, square bracket,
 * parenthesis, backquote, `*`, `|`, `#` or `@`, so it cannot add Markdown, a
 * second line, a mention or a marker to the comment, where it is written
 * as an autolink between `<` and `>` (test plan EC-12).
 */
export function validRunUrl(url: string): boolean {
  return /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~/?&=%+:,-]*)?$/.test(url);
}

/** A trailing fragment of URL characters only (D-78). */
const TRAILING_FRAGMENT = /#[A-Za-z0-9._~/?&=%+:,-]*$/;

/**
 * The run URL without a trailing `#fragment` (D-78), so a link to a step or
 * a job summary is accepted. Only a fragment of URL characters is stripped:
 * anything unsafe in it stays, and `validRunUrl` refuses it.
 */
export function stripRunUrlFragment(url: string): string {
  return url.replace(TRAILING_FRAGMENT, "");
}

/** The first line of `after-run`'s comment (D-58), the sha in lower case. */
export function holdMarker(sha: string): string {
  return `<!-- merge-gate-hold:v1 sha=${sha.toLowerCase()} -->`;
}

/** Whether the author may speak for the gate: the fleet App, or a writer (D-51). */
function trustedAuthor(login: string, fleetApp: string | null, permissions: Permissions): boolean {
  return (fleetApp !== null && login === `${fleetApp}[bot]`) || hasWrite(login, permissions);
}

/**
 * Whether the comments carry a trusted gate answer with outcome `merged`
 * (§8.8 step 1, §5.3, D-51, D-53): a `v1` marker on the first line from an
 * author trusted for its path. A forged one from an account without write
 * permission, a `would-merge` verdict, or a `not-merged` answer followed by
 * a merge by hand is no gate merge.
 */
export function isGateMerge(
  comments: readonly IssueComment[],
  fleetApp: string | null,
  permissions: Permissions,
): boolean {
  return comments.some((c) => {
    const parsed = trustedGateComment(c, fleetApp, permissions);
    return parsed !== null && parsed.known && parsed.marker.outcome === "merged";
  });
}

/**
 * Whether a trusted author already posted the hold comment for `sha`: a
 * comment starting with its marker, compared without regard to case (D-58).
 */
export function hasHoldComment(
  comments: readonly IssueComment[],
  sha: string,
  fleetApp: string | null,
  permissions: Permissions,
): boolean {
  const marker = holdMarker(sha);
  return comments.some(
    (c) =>
      c.body.slice(0, marker.length).toLowerCase() === marker &&
      trustedAuthor(c.user.login, fleetApp, permissions),
  );
}

/** The logins whose permission decides trust here: gate and request authors, and hold-comment authors. */
function loginsFor(comments: readonly IssueComment[]): string[] {
  const logins = new Set(loginsToCheck(comments));
  for (const c of comments) {
    if (c.user.login.endsWith("[bot]")) continue;
    if (/^<!-- merge-gate-hold:v\d/i.test(firstLine(c.body))) logins.add(c.user.login);
  }
  return [...logins];
}

export interface HoldCommentInput {
  sha: string;
  /** Checked by `validRunUrl` first. */
  runUrl: string;
  holdIssue: number;
}

/** The comment on the merged pull request (§8.8 step 3): the marker, the run, and the hold. */
export function renderHoldComment(input: HoldCommentInput): string {
  const sha = input.sha.toLowerCase();
  if (!validSha(sha))
    throw new Error("hold comment: the sha must be 40 or 64 hexadecimal characters");
  if (!validRunUrl(input.runUrl))
    throw new Error("hold comment: the run URL is not a plain https URL");
  return [
    holdMarker(sha),
    `**Merge gate: hold set** · \`${sha.slice(0, 7)}\``,
    "",
    `The default branch's run failed after this gate merge: <${input.runUrl}>`,
    "",
    `Gate merges are held until the hold is cleared: the label \`${HOLD_LABEL}\` is on #${input.holdIssue}. ` +
      "The gate never clears the hold and never reverts; the coordinator or the owner diagnoses the run " +
      `and removes the label (or closes #${input.holdIssue}) when it is safe to merge again.`,
    "",
  ].join("\n");
}

export interface AfterRunOptions {
  runner: GhRunner;
  /** Checked by `validSha` first; any case. */
  sha: string;
  /** Checked by `validRunUrl` first. */
  runUrl: string;
  /** `owner/name`; `undefined` reads it from `gh repo view`. */
  repo: string | undefined;
  /** Where the comment body is written before it is posted. */
  tmpDir: string;
  /** One human-readable progress line to stderr. */
  log: (line: string) => void;
}

export interface AfterRunResult {
  /** 0 the job is done (hold set, or not a gate merge); 1 an error; 11 `gh` missing or not authenticated. */
  exitCode: 0 | 1 | 11;
  outcome: "hold-set" | "not-a-gate-merge" | "error" | "no-credential";
  /** The one summary line: stdout on exit 0, stderr otherwise. */
  message: string;
  /** The gate-merged pull requests found for the commit. */
  pulls: number[];
}

/** `after-run`. Never throws (D-54 pattern); a log sink that fails is ignored. */
export async function runAfterRun(options: AfterRunOptions): Promise<AfterRunResult> {
  const log = (line: string) => {
    try {
      options.log(line);
    } catch {
      // stderr is gone; the result still reports the outcome.
    }
  };
  const found: number[] = [];
  try {
    return await afterRun({ ...options, log }, found);
  } catch (err) {
    if (err instanceof GhNotFoundError) {
      return { exitCode: 11, outcome: "no-credential", message: err.message, pulls: [] };
    }
    const why = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, outcome: "error", message: `error: ${why}`, pulls: found };
  }
}

async function afterRun(given: AfterRunOptions, found: number[]): Promise<AfterRunResult> {
  // D-78: a trailing fragment is stripped before the URL is checked.
  const o: AfterRunOptions = { ...given, runUrl: stripRunUrlFragment(given.runUrl) };
  const sha = o.sha.toLowerCase();
  const sha7 = sha.slice(0, 7);
  if (!validSha(sha)) {
    return {
      exitCode: 1,
      outcome: "error",
      message: "error: the commit is not hexadecimal",
      pulls: [],
    };
  }
  if (!validRunUrl(o.runUrl)) {
    return {
      exitCode: 1,
      outcome: "error",
      message: "error: the run URL is not a plain https URL",
      pulls: [],
    };
  }
  const error = (message: string): AfterRunResult => ({
    exitCode: 1,
    outcome: "error",
    message: `error: ${message}`,
    pulls: [...found],
  });
  const notGateMerge = (why: string): AfterRunResult => ({
    exitCode: 0,
    outcome: "not-a-gate-merge",
    message: `not a gate merge: ${why}`,
    pulls: [],
  });

  const path = await detectPath(o.runner);
  if (path === null) {
    return {
      exitCode: 11,
      outcome: "no-credential",
      message:
        "gh is not authenticated as a GitHub App installation or a user " +
        "(both GET /installation/repositories and GET /user failed); run `gh auth login` or set GH_TOKEN",
      pulls: [],
    };
  }
  o.log(`merge-gate after-run: path ${path}`);

  const repo = o.repo ?? (await resolveRepo(o.runner));
  const defaultBranch = await readDefaultBranch(o.runner, repo);
  const source = await readRulesSource(o.runner, repo, defaultBranch);
  if (source === null) {
    return notGateMerge(`no rules file at ${RULES_FILE_PATH} on ${defaultBranch}: no gate`);
  }
  if (typeof source !== "string") return error(`the rules file ${source.problem}`);
  const parsed = parseRules(source);
  if (!parsed.ok) return error(`the rules file is invalid: ${parsed.error}`);
  const rules = parsed.rules;
  // D-79, the rule `evaluate` applies (D-66): on the fleet path a null
  // fleet_app means the fleet's own answers and hold comments cannot be
  // trusted, so its hold comment would be one its dedupe ignores.
  if (path === "fleet" && rules.fleet_app === null) {
    return error(
      "fleet_app is null in the rules file, so on an App token (the fleet path) no fleet answer " +
        "can be trusted; name the fleet's GitHub App in fleet_app. Nothing was written",
    );
  }

  const merged = (await readCommitPulls(o.runner, repo, sha)).filter(
    (p) => p.merged && p.merge_commit_sha === sha,
  );
  const commentsOf = new Map<number, IssueComment[]>();
  let permissions: Permissions = {};
  const checked = new Set<string>();
  for (const p of merged) {
    const comments = await readComments(o.runner, repo, p.number);
    commentsOf.set(p.number, comments);
    const fresh = loginsFor(comments).filter((l) => !checked.has(l));
    for (const l of fresh) checked.add(l);
    if (fresh.length > 0) {
      permissions = { ...permissions, ...(await readPermissions(o.runner, repo, fresh)) };
    }
    if (isGateMerge(comments, rules.fleet_app, permissions)) found.push(p.number);
  }
  if (found.length === 0) {
    const why =
      merged.length === 0
        ? `no pull request was merged with ${sha7} as its merge commit`
        : `no trusted merged answer from the gate on ${merged.map((p) => `#${p.number}`).join(", ")}`;
    return notGateMerge(why);
  }
  const list = found.map((n) => `#${n}`).join(", ");
  o.log(`merge-gate after-run: ${sha7} is the gate merge of ${list}`);

  const holdNumber = rules.merge_hold_issue;
  if (holdNumber === null) {
    return error(
      `${sha7} is a gate merge (${list}), but no merge-hold issue is configured ` +
        "(merge_hold_issue is null): the hold cannot be set",
    );
  }
  const hold = await readHoldIssue(o.runner, repo, holdNumber);
  if (hold === null) {
    return error(
      `${sha7} is a gate merge (${list}), but the merge-hold issue #${holdNumber} was not found: the hold cannot be set`,
    );
  }

  await addLabel(o.runner, repo, holdNumber, HOLD_LABEL);
  o.log(`merge-gate after-run: label ${HOLD_LABEL} added to #${holdNumber}`);
  if (hold.state === "closed") {
    await reopenIssue(o.runner, repo, holdNumber);
    o.log(`merge-gate after-run: #${holdNumber} reopened`);
  }

  const body = renderHoldComment({ sha, runUrl: o.runUrl, holdIssue: holdNumber });
  const posted: number[] = [];
  const already: number[] = [];
  for (const n of found) {
    if (hasHoldComment(commentsOf.get(n) ?? [], sha, rules.fleet_app, permissions)) {
      already.push(n);
      continue;
    }
    try {
      await postComment(o.runner, repo, n, body, o.tmpDir);
    } catch (err) {
      return error(
        `the hold is set on #${holdNumber}, but the comment on #${n} could not be posted: ${(err as Error).message}`,
      );
    }
    posted.push(n);
  }
  const comments = [
    posted.length > 0 ? `commented on ${posted.map((n) => `#${n}`).join(", ")}` : null,
    already.length > 0
      ? `the hold comment on ${already.map((n) => `#${n}`).join(", ")} already exists`
      : null,
  ]
    .filter((x) => x !== null)
    .join("; ");
  return {
    exitCode: 0,
    outcome: "hold-set",
    message: `hold set: ${HOLD_LABEL} on #${holdNumber} after the gate merge ${sha7} (${list}); ${comments}; run ${o.runUrl}`,
    pulls: [...found],
  };
}
