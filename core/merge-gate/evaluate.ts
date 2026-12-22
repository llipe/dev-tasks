/**
 * `dev-tasks merge-gate evaluate <pr>` (specification §6, §7, §8.1, §8.5,
 * §13; D-14, D-36, D-50, D-51, D-54, D-58): read the pull request through
 * the snapshot layer, decide with the pure decision layer, answer with one
 * marked comment, and merge when the door is `on` and every condition holds.
 *
 * Order:
 * 1. The path from the credential (D-36); neither token works: exit 11.
 * 2. The repository (`--repo`, else `gh repo view`), its default branch, the
 *    rules file from that branch. No file: `nothing`, and nothing else read.
 * 3. The pull request, its comments and their authors' permission; the steps
 *    before the door (`decidePreDoor`). A stop ends here: a fleet rules
 *    refusal is posted; `nothing` and `wait` post nothing.
 * 4. The request is now identified. The files, checks, statuses and hold
 *    are read, `mergeable: null` re-read, and the whole sequence decided
 *    (`decideGate`).
 * 5. `merge`: the comments are re-read and another trusted answer to the
 *    request ends with `nothing`; the merge call carries the judged sha;
 *    "already merged" ends with `nothing`; a rejected merge is
 *    `not-merged: state` with GitHub's message. A call that gets no answer
 *    (no HTTP status, a 5xx, or a runner that throws) is followed by a
 *    re-read, itself retried up to three times when it fails: merged at the
 *    sha sent is `merged` (D-70). On success the head branch is deleted when
 *    it lives in the repository, and never when it is the default branch.
 * 6. A shadow verdict carries its door's score (§8.7, S-005): the
 *    repository's comments of the last 90 days, then each earlier verdict's
 *    pull request and, when merged at the verdict's commit, the check runs
 *    on its merge commit. A GitHub read error while reading it leaves the
 *    verdict standing with `Score: unavailable (<reason>)` (D-75); any other
 *    exception is the normal `error` answer (D-77).
 *
 * A GitHub error after the request was identified posts an `error` comment
 * and exits 1; before that, it exits 1 with no comment. Once a merge has
 * succeeded nothing turns the outcome into `error`: a failed branch delete
 * or protection read is reported on stderr and the run exits 0 as `merged`
 * (D-70). The `merged` comment is retried up to three times, only after a
 * network error or a 5xx, and each retry first re-reads the comments and
 * stops if a trusted `merged` answer to the request is already there (D-76);
 * if it still cannot be posted the run exits 1 with the JSON line saying
 * `merged` (D-74). Every run that exits 0 or 1 returns exactly one JSON line, an
 * unexpected exception included (D-54). The clock and the retry delays are
 * parameters; no environment variable is read.
 */
import { GhNotFoundError, type GhRunner } from "../migrate-projects/gh.js";
import {
  answersTo,
  gateCommentFor,
  renderGateComment,
  type GateCommentExtras,
  type ScoreShown,
} from "./comment.js";
import { decideGate, decidePreDoor } from "./decide.js";
import {
  deleteBranch,
  detectPath,
  GitHubError,
  mergePullRequest,
  postComment,
  readCheckRunPages,
  readComments,
  readDefaultBranch,
  readFiles,
  readHold,
  readMergeable,
  readMergeCommitRuns,
  readPermissions,
  readPullFate,
  readRecentComments,
  readProtection,
  readPullRequest,
  readRulesSource,
  readStatusPages,
  resolveRepo,
  type MergeAnswer,
  type RetryOptions,
} from "./github.js";
import { loginsToCheck } from "./request.js";
import type { MergeGateRules } from "./rules.js";
import {
  computeScore,
  scoreWindowStart,
  shadowVerdicts,
  type MergeCommitRun,
  type PullFate,
} from "./score.js";
import type {
  ConditionName,
  DoorName,
  GateDecision,
  GatePath,
  IssueComment,
  Permissions,
  PullRequestSnapshot,
} from "./snapshot.js";

/** How many times a failed write or read after a merge call is tried again (§8.5, D-74). */
export const AFTER_MERGE_RETRIES = 3;

/** What every `evaluate` run that exits 0 or 1 prints, as one JSON line (§6, D-54). */
export interface EvaluateLine {
  marker: "merge-gate:v1";
  /** The CLI version. */
  cli: string;
  /** A comment outcome, `nothing` or `wait`. */
  outcome:
    | "merged"
    | "not-merged"
    | "would-merge"
    | "would-not-merge"
    | "no-door"
    | "error"
    | "nothing"
    | "wait";
  door: DoorName | "none" | null;
  /** The head commit, or `null` when the pull request was not read. */
  sha: string | null;
  /** `null` only when the run failed before the path could be read (D-54). */
  path: GatePath | null;
  condition: ConditionName | null;
  detail: string;
}

/**
 * The JSON line for an exception no step expected (D-54): outcome `error`,
 * with the path, door and sha as far as they were known. `bin/dev-tasks.ts`
 * uses it too, for a failure outside `runEvaluate` (the temporary directory).
 */
export function unexpectedErrorLine(
  cli: string,
  err: unknown,
  known: { path?: GatePath | null; door?: EvaluateLine["door"]; sha?: string | null } = {},
): EvaluateLine {
  const message = err instanceof Error ? err.message : String(err);
  return {
    marker: "merge-gate:v1",
    cli,
    outcome: "error",
    door: known.door ?? null,
    sha: known.sha ?? null,
    path: known.path ?? null,
    condition: null,
    detail: `unexpected error: ${message}`,
  };
}

export interface EvaluateResult {
  /** 0 answered or nothing to do; 1 an error of its own; 11 `gh` missing or not authenticated. */
  exitCode: 0 | 1 | 11;
  /** `null` only for exit 11. */
  line: EvaluateLine | null;
}

export interface EvaluateOptions {
  runner: GhRunner;
  pr: number;
  /** `owner/name`; `undefined` reads it from `gh repo view` (D-54). */
  repo: string | undefined;
  cli: string;
  /** The only clock (D-54). */
  now: () => Date;
  /** The `mergeable: null` re-read's delay (D-54). */
  retry: RetryOptions;
  /**
   * The delay between the retries after a merge call (D-54): the post of the
   * `merged` comment (D-74) and the re-read after a merge call with no
   * answer. `retry` when not given.
   */
  afterMerge?: RetryOptions;
  /** Where comment bodies are written before they are posted. */
  tmpDir: string;
  /** One human-readable line to stderr. */
  log: (line: string) => void;
}

/** The request being answered, once the steps before the door chose to evaluate it. */
interface Answering {
  repo: string;
  request: IssueComment;
  fallback_reason: string | null;
  door: DoorName | "none" | null;
}

/** What the run knew when an exception escaped, for the JSON line (D-54). */
interface Known {
  path: GatePath | null;
  door: EvaluateLine["door"];
  sha: string | null;
}

/**
 * `evaluate`. Never throws: an exception no step expected still returns the
 * one JSON line with outcome `error` and exit 1 (D-54), and a log sink that
 * fails is ignored, since a lost stderr line changes no outcome.
 */
export async function runEvaluate(options: EvaluateOptions): Promise<EvaluateResult> {
  const log = (line: string) => {
    try {
      options.log(line);
    } catch {
      // stderr is gone; the JSON line still reports the outcome.
    }
  };
  const o: EvaluateOptions = { ...options, log };
  const known: Known = { path: null, door: null, sha: null };
  try {
    return await evaluate(o, known);
  } catch (err) {
    log(
      `merge-gate evaluate: error: unexpected: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { exitCode: 1, line: unexpectedErrorLine(o.cli, err, known) };
  }
}

async function evaluate(o: EvaluateOptions, known: Known): Promise<EvaluateResult> {
  let path: GatePath | null;
  try {
    path = await detectPath(o.runner);
  } catch (err) {
    if (err instanceof GhNotFoundError) {
      o.log(`merge-gate evaluate: ${err.message}`);
      return { exitCode: 11, line: null };
    }
    throw err;
  }
  if (path === null) {
    o.log(
      "merge-gate evaluate: gh is not authenticated as a GitHub App installation or a user " +
        "(both GET /installation/repositories and GET /user failed); run `gh auth login` or set GH_TOKEN",
    );
    return { exitCode: 11, line: null };
  }
  const gatePath: GatePath = path;
  known.path = gatePath;
  o.log(`merge-gate evaluate: path ${gatePath}`);

  const line = (
    over: Partial<EvaluateLine> & Pick<EvaluateLine, "outcome" | "detail">,
  ): EvaluateLine => ({
    marker: "merge-gate:v1",
    cli: o.cli,
    outcome: over.outcome,
    door: over.door ?? null,
    sha: over.sha ?? null,
    path: gatePath,
    condition: over.condition ?? null,
    detail: over.detail,
  });

  const afterMerge = o.afterMerge ?? o.retry;
  let sha: string | null = null;
  let answering: Answering | null = null;
  /** Set once GitHub has merged: from then on nothing is an `error` (D-70). */
  let mergedLine: EvaluateLine | null = null;
  try {
    const repo = o.repo ?? (await resolveRepo(o.runner));
    const defaultBranch = await readDefaultBranch(o.runner, repo);
    const rulesSource = await readRulesSource(o.runner, repo, defaultBranch);
    if (rulesSource === null) {
      const detail = "no rules file at .dev-tasks/merge-gate.json on the default branch: no gate";
      o.log(`merge-gate evaluate: ${detail}`);
      return { exitCode: 0, line: line({ outcome: "nothing", detail }) };
    }

    const read = await readPullRequest(o.runner, repo, o.pr);
    sha = read.snapshot.head_sha;
    known.sha = sha;
    const comments = await readComments(o.runner, repo, o.pr);
    const checked = new Set(loginsToCheck(comments));
    let permissions: Permissions = await readPermissions(o.runner, repo, [...checked]);
    const now = o.now();

    const pre = decidePreDoor({
      rules_text: rulesSource,
      path,
      comments,
      permissions,
      sha,
      now,
    });

    /**
     * Whether a trusted `merged` answer to the request being answered is
     * already on the pull request (D-76), read before each retry of the
     * post. A read that fails is "not known": the retry goes ahead.
     */
    const mergedAnswerThere = async (headSha: string): Promise<boolean> => {
      if (answering === null) return false;
      try {
        const now = await readComments(o.runner, repo, o.pr);
        const fresh = loginsToCheck(now).filter((l) => !checked.has(l));
        if (fresh.length > 0) {
          for (const l of fresh) checked.add(l);
          permissions = { ...permissions, ...(await readPermissions(o.runner, repo, fresh)) };
        }
        const rules = pre.kind === "stop" ? null : pre.rules;
        return answersTo(answering.request.id, now, rules?.fleet_app ?? null, permissions).some(
          (a) =>
            a.parsed.known &&
            a.parsed.marker.outcome === "merged" &&
            a.parsed.marker.sha === headSha.toLowerCase(),
        );
      } catch (err) {
        o.log(
          `merge-gate evaluate: the comments could not be re-read before the retry (${(err as Error).message}); posting again`,
        );
        return false;
      }
    };

    /** Post the answer for `decision` as `outcome`, then report it. */
    const answer = async (
      decision: GateDecision,
      outcome: Parameters<typeof gateCommentFor>[1],
      extras: Omit<GateCommentExtras, "protection_notice"> = {},
    ): Promise<EvaluateResult> => {
      const reported = line({
        outcome,
        door: decision.door,
        sha: decision.sha,
        condition: extras.failed !== undefined ? extras.failed : decision.failed,
        detail: extras.detail ?? decision.detail,
      });
      // An informational read: it never decides an outcome, even when it throws.
      let notice = false;
      try {
        const protection = await readProtection(o.runner, repo, defaultBranch);
        notice = protection.notice;
        if (protection.error !== null) {
          o.log(`merge-gate evaluate: the protection read failed (${protection.error}); no notice`);
        }
      } catch (err) {
        o.log(
          `merge-gate evaluate: the protection read failed (${(err as Error).message}); no notice`,
        );
      }
      const body = renderGateComment(
        gateCommentFor(decision, outcome, { ...extras, protection_notice: notice }),
      );
      // After a merge the answer is retried (D-74), only after a network
      // error or a 5xx (D-76); any other answer is tried once.
      const retries = outcome === "merged" ? AFTER_MERGE_RETRIES : 0;
      for (let attempt = 0; ; attempt++) {
        try {
          await postComment(o.runner, repo, o.pr, body, o.tmpDir);
          break;
        } catch (err) {
          const why = (err as Error).message;
          if (attempt < retries && retryablePost(err)) {
            o.log(`merge-gate evaluate: the comment could not be posted (${why}); trying again`);
            await afterMerge.sleep(afterMerge.delayMs);
            // D-76: a post GitHub took but did not confirm is not posted twice.
            if (await mergedAnswerThere(decision.sha)) {
              o.log(
                `merge-gate evaluate: merged: the merged answer is already there; not posting it again`,
              );
              return { exitCode: 0, line: reported };
            }
            continue;
          }
          o.log(`merge-gate evaluate: ${outcome}, but the comment could not be posted: ${why}`);
          // Exit 1 either way; after a merge the line still says `merged` (D-74).
          return {
            exitCode: 1,
            line: {
              ...reported,
              detail: `${reported.detail}; the comment was not posted: ${why}`,
            },
          };
        }
      }
      o.log(`merge-gate evaluate: ${outcome}: ${reported.detail}`);
      return { exitCode: 0, line: reported };
    };

    if (pre.kind === "stop") {
      const d = pre.decision;
      if (d.outcome === "not-merged") {
        // A fleet rules refusal: the request is answered, once (§8.1).
        return await answer(d, "not-merged");
      }
      o.log(`merge-gate evaluate: ${d.outcome}: ${d.detail}`);
      return {
        exitCode: 0,
        line: line({
          outcome: d.outcome === "wait" ? "wait" : "nothing",
          door: d.door,
          sha,
          condition: d.failed,
          detail: d.detail,
        }),
      };
    }

    answering = {
      repo,
      request: pre.request,
      fallback_reason: pre.fallback_reason,
      door: null,
    };
    const pr = await readMergeable(o.runner, repo, o.pr, read.snapshot, o.retry);
    const files = await readFiles(o.runner, repo, o.pr);
    const checkRunPages = await readCheckRunPages(o.runner, repo, sha);
    const statusPages = await readStatusPages(o.runner, repo, sha);
    const hold = await readHold(o.runner, repo, pre.rules.merge_hold_issue);

    const decision = decideGate({
      rules_text: rulesSource,
      path,
      snapshot: {
        default_branch: defaultBranch,
        pull_request: pr,
        files,
        check_run_pages: checkRunPages,
        status_pages: statusPages,
        comments,
        hold,
        permissions,
      },
      now,
    });
    answering.door = decision.door;
    known.door = decision.door;
    for (const c of decision.conditions) {
      o.log(`merge-gate evaluate: ${c.name}: ${c.pass ? "pass" : "fail"}: ${c.detail}`);
    }

    if (decision.outcome === "nothing" || decision.outcome === "wait") {
      o.log(`merge-gate evaluate: ${decision.outcome}: ${decision.detail}`);
      return {
        exitCode: 0,
        line: line({
          outcome: decision.outcome,
          door: decision.door,
          sha,
          condition: decision.failed,
          detail: decision.detail,
        }),
      };
    }
    if (decision.outcome !== "merge") {
      const shadow = decision.outcome === "would-merge" || decision.outcome === "would-not-merge";
      if (shadow && (decision.door === "documentation" || decision.door === "standard")) {
        const score = await readScoreOrReason(o, {
          repo,
          door: decision.door,
          rules: pre.rules,
          permissions,
          checked,
          now,
        });
        return await answer(decision, decision.outcome, { score });
      }
      return await answer(decision, decision.outcome);
    }

    // §8.5, D-58: another trusted answer may have appeared since the first read.
    const again = await readComments(o.runner, repo, o.pr);
    const fresh = loginsToCheck(again).filter((l) => !checked.has(l));
    if (fresh.length > 0) {
      permissions = { ...permissions, ...(await readPermissions(o.runner, repo, fresh)) };
    }
    // Only an answer that was not there at the first read is new: the fleet
    // `error` the fallback acts on is still there.
    const firstRead = new Set(comments.map((c) => c.id));
    const other = answersTo(pre.request.id, again, pre.rules.fleet_app, permissions).filter(
      (a) => !firstRead.has(a.comment.id),
    );
    if (other.length > 0) {
      const detail = `request ${pre.request.id} was answered (comment ${other[0].comment.id}) before the merge; nothing to do`;
      o.log(`merge-gate evaluate: nothing: ${detail}`);
      return {
        exitCode: 0,
        line: line({ outcome: "nothing", door: decision.door, sha, detail }),
      };
    }

    let merged: MergeAnswer;
    try {
      merged = await mergePullRequest(o.runner, repo, o.pr, sha);
    } catch (err) {
      // No answer at all: GitHub may still have merged (D-70).
      merged = { ok: false, status: null, message: (err as Error).message, answered: false };
    }
    if (!merged.ok) {
      if (!merged.answered) {
        const after = await reReadAfterMerge(o, repo, afterMerge);
        if (after.merged && after.head_sha === sha) {
          o.log(
            `merge-gate evaluate: the merge call got no answer (${merged.message}), ` +
              `but the pull request is merged at ${sha.slice(0, 7)}`,
          );
        } else if (after.merged) {
          const detail = "the pull request is already merged; nothing to do";
          o.log(`merge-gate evaluate: nothing: ${detail}`);
          return {
            exitCode: 0,
            line: line({ outcome: "nothing", door: decision.door, sha, detail }),
          };
        } else {
          return await answer(decision, "not-merged", {
            failed: "state",
            detail: `GitHub did not answer the merge call and the pull request is not merged: ${merged.message}`,
          });
        }
      } else {
        if (await alreadyMerged(o.runner, repo, o.pr, merged.message)) {
          const detail = "the pull request is already merged; nothing to do";
          o.log(`merge-gate evaluate: nothing: ${detail}`);
          return {
            exitCode: 0,
            line: line({ outcome: "nothing", door: decision.door, sha, detail }),
          };
        }
        return await answer(decision, "not-merged", {
          failed: "state",
          detail: `GitHub refused the merge: ${merged.message}`,
        });
      }
    }

    // Merged. From here a failure is reported, never an `error` (D-70).
    mergedLine = line({ outcome: "merged", door: decision.door, sha, detail: decision.detail });
    let branchDeleteError: string | null = null;
    const sameRepo = read.head_repo !== null && read.head_repo.toLowerCase() === repo.toLowerCase();
    if (sameRepo) {
      branchDeleteError = await deleteBranch(o.runner, repo, read.head_ref, defaultBranch);
    }
    if (branchDeleteError !== null) {
      o.log(`merge-gate evaluate: the head branch was not deleted: ${branchDeleteError}`);
    }
    return await answer(decision, "merged", { branch_delete_error: branchDeleteError });
  } catch (err) {
    if (mergedLine !== null) {
      const why = thrownMessage(err);
      o.log(`merge-gate evaluate: merged, but reporting it failed: ${why}`);
      // The comment was not posted: exit 1, the line still `merged` (D-74).
      return {
        exitCode: 1,
        line: { ...mergedLine, detail: `${mergedLine.detail}; the comment was not posted: ${why}` },
      };
    }
    // Only a GitHubError is a GitHub error. Anything else thrown here is the
    // gate's own failure, and a thrown non-Error value keeps its text (E-1).
    const detail =
      err instanceof GitHubError
        ? `GitHub error: ${err.message}`
        : `internal error: ${thrownMessage(err)}`;
    o.log(`merge-gate evaluate: error: ${detail}`);
    const reported = line({ outcome: "error", door: answering?.door ?? null, sha, detail });
    if (answering !== null && sha !== null) {
      // The request was identified: answer it with an error, so the fallback can act (FR-29).
      const body = renderGateComment({
        marker: {
          request: answering.request.id,
          door: answering.door ?? "none",
          sha,
          outcome: "error",
          path,
        },
        failed: null,
        detail,
        conditions: [],
        fallback_reason: answering.fallback_reason,
        forced_shadow: false,
        score: null,
        protection_notice: false,
        branch_delete_error: null,
      });
      try {
        await postComment(o.runner, answering.repo, o.pr, body, o.tmpDir);
      } catch (postErr) {
        o.log(
          `merge-gate evaluate: the error comment could not be posted: ${(postErr as Error).message}`,
        );
      }
    }
    return { exitCode: 1, line: reported };
  }
}

/** The message of a thrown value: an Error's message, otherwise `String(value)`. */
function thrownMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface ScoreContext {
  repo: string;
  door: DoorName;
  rules: MergeGateRules;
  /** The permissions read so far; the scan's new authors are added. */
  permissions: Permissions;
  /** The logins whose permission was already asked for. */
  checked: Set<string>;
  now: Date;
}

/**
 * The door's score (§8.7, D-52): the repository's comments of the last 90
 * days, the permission of their authors not yet read, then for each earlier
 * verdict its pull request and, when it merged at the verdict's commit, the
 * check runs on its merge commit. Any read error is an error, never a score
 * of 0 (D-50).
 */
async function readScore(o: EvaluateOptions, c: ScoreContext): Promise<ScoreShown> {
  const comments = await readRecentComments(o.runner, c.repo, scoreWindowStart(c.now));
  const fresh = loginsToCheck(comments).filter((l) => !c.checked.has(l));
  for (const login of fresh) c.checked.add(login);
  const permissions =
    fresh.length > 0
      ? { ...c.permissions, ...(await readPermissions(o.runner, c.repo, fresh)) }
      : c.permissions;
  const base = {
    door: c.door,
    now: c.now,
    comments,
    fleet_app: c.rules.fleet_app,
    permissions,
  };
  const verdicts = shadowVerdicts(base);
  const pulls = new Map<number, PullFate | null>();
  for (const v of verdicts) {
    if (!pulls.has(v.pr)) pulls.set(v.pr, await readPullFate(o.runner, c.repo, v.pr));
  }
  const runs = new Map<string, MergeCommitRun[]>();
  for (const v of verdicts) {
    const fate = pulls.get(v.pr);
    if (!fate?.merged || fate.merge_commit_sha === null || fate.head_sha !== v.sha) continue;
    if (!runs.has(fate.merge_commit_sha)) {
      runs.set(
        fate.merge_commit_sha,
        await readMergeCommitRuns(o.runner, c.repo, fate.merge_commit_sha),
      );
    }
  }
  const score = computeScore({ ...base, pulls, merge_runs: runs });
  const misses = score.verdicts.filter((v) => v.kind === "miss").length;
  o.log(
    `merge-gate evaluate: score, ${c.door} door: ${score.clean} clean` +
      (score.since === null ? "" : ` since ${score.since}`) +
      ` (${score.verdicts.length} verdicts, ${misses} misses); bar ${score.met ? "met" : "not met"}`,
  );
  return { clean: score.clean, since: score.since, met: score.met };
}

/**
 * The score, or why it is unavailable (§8.7 step 4, D-75): a GitHub read
 * error while reading it leaves the verdict standing, and an unavailable
 * score never counts toward the bar. Any other exception propagates to the
 * normal `error` answer, so a bug stays visible (D-77).
 */
async function readScoreOrReason(o: EvaluateOptions, c: ScoreContext): Promise<ScoreShown> {
  try {
    return await readScore(o, c);
  } catch (err) {
    if (!(err instanceof GitHubError)) throw err;
    const why = err.message;
    o.log(`merge-gate evaluate: score unavailable, ${c.door} door: ${why}`);
    return { unavailable: why };
  }
}

/**
 * The pull request after a merge call that got no answer (D-70): read again
 * up to three more times, `delayMs` apart, while the read itself fails. The
 * last failure propagates, which is an `error` answer.
 */
async function reReadAfterMerge(
  o: EvaluateOptions,
  repo: string,
  retry: RetryOptions,
): Promise<PullRequestSnapshot> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await readPullRequest(o.runner, repo, o.pr)).snapshot;
    } catch (err) {
      if (attempt >= AFTER_MERGE_RETRIES) throw err;
      o.log(
        `merge-gate evaluate: the re-read after the merge call failed (${(err as Error).message}); trying again`,
      );
      await retry.sleep(retry.delayMs);
    }
  }
}

/**
 * Whether a failed post of the `merged` answer is tried again (D-76): only
 * after a network error (no HTTP status, or a runner that threw) or a 5xx.
 * A 4xx is GitHub's answer and is not retried.
 */
function retryablePost(err: unknown): boolean {
  if (err instanceof GitHubError) return err.status === null || err.status >= 500;
  return !(err instanceof GhNotFoundError);
}

/** Whether a rejected merge call means the pull request is already merged (D-58). */
async function alreadyMerged(
  runner: GhRunner,
  repo: string,
  n: number,
  message: string,
): Promise<boolean> {
  if (/already merged/i.test(message)) return true;
  try {
    return (await readPullRequest(runner, repo, n)).snapshot.merged;
  } catch {
    // Unknown: report the rejection with GitHub's message.
    return false;
  }
}
