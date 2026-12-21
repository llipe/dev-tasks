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
 *    `not-merged: state` with GitHub's message; on success the head branch
 *    is deleted when it lives in the repository.
 *
 * A GitHub error after the request was identified posts an `error` comment
 * and exits 1; before that, it exits 1 with no comment. Every run that exits
 * 0 or 1 returns exactly one JSON line (D-54). The clock and the retry delay
 * are parameters; no environment variable is read.
 */
import { GhNotFoundError, type GhRunner } from "../migrate-projects/gh.js";
import { answersTo, gateCommentFor, renderGateComment, type GateCommentExtras } from "./comment.js";
import { decideGate, decidePreDoor } from "./decide.js";
import {
  deleteBranch,
  detectPath,
  mergePullRequest,
  postComment,
  readCheckRunPages,
  readComments,
  readDefaultBranch,
  readFiles,
  readHold,
  readMergeable,
  readPermissions,
  readProtection,
  readPullRequest,
  readRulesSource,
  readStatusPages,
  resolveRepo,
  type RetryOptions,
} from "./github.js";
import { loginsToCheck } from "./request.js";
import type {
  ConditionName,
  DoorName,
  GateDecision,
  GatePath,
  IssueComment,
  Permissions,
} from "./snapshot.js";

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
  path: GatePath;
  condition: ConditionName | null;
  detail: string;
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

export async function runEvaluate(o: EvaluateOptions): Promise<EvaluateResult> {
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

  let sha: string | null = null;
  let answering: Answering | null = null;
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
      const protection = await readProtection(o.runner, repo, defaultBranch);
      if (protection.error !== null) {
        o.log(`merge-gate evaluate: the protection read failed (${protection.error}); no notice`);
      }
      const body = renderGateComment(
        gateCommentFor(decision, outcome, { ...extras, protection_notice: protection.notice }),
      );
      try {
        await postComment(o.runner, repo, o.pr, body, o.tmpDir);
      } catch (err) {
        const why = (err as Error).message;
        o.log(`merge-gate evaluate: ${outcome}, but the comment could not be posted: ${why}`);
        return {
          exitCode: 1,
          line: { ...reported, detail: `${reported.detail}; the comment was not posted: ${why}` },
        };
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
    if (decision.outcome !== "merge") return await answer(decision, decision.outcome);

    // §8.5, D-58: another trusted answer may have appeared since the first read.
    const again = await readComments(o.runner, repo, o.pr);
    const fresh = loginsToCheck(again).filter((l) => !checked.has(l));
    if (fresh.length > 0) {
      permissions = { ...permissions, ...(await readPermissions(o.runner, repo, fresh)) };
    }
    // Only an answer that was not there at the first read is new: the fleet
    // `error` the fallback acts on is still there.
    const known = new Set(comments.map((c) => c.id));
    const other = answersTo(pre.request.id, again, pre.rules.fleet_app, permissions).filter(
      (a) => !known.has(a.comment.id),
    );
    if (other.length > 0) {
      const detail = `request ${pre.request.id} was answered (comment ${other[0].comment.id}) before the merge; nothing to do`;
      o.log(`merge-gate evaluate: nothing: ${detail}`);
      return {
        exitCode: 0,
        line: line({ outcome: "nothing", door: decision.door, sha, detail }),
      };
    }

    const merged = await mergePullRequest(o.runner, repo, o.pr, sha);
    if (!merged.ok) {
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

    let branchDeleteError: string | null = null;
    const sameRepo = read.head_repo !== null && read.head_repo.toLowerCase() === repo.toLowerCase();
    if (sameRepo) branchDeleteError = await deleteBranch(o.runner, repo, read.head_ref);
    if (branchDeleteError !== null) {
      o.log(`merge-gate evaluate: the head branch was not deleted: ${branchDeleteError}`);
    }
    return await answer(decision, "merged", { branch_delete_error: branchDeleteError });
  } catch (err) {
    const detail = `GitHub error: ${(err as Error).message}`;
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
