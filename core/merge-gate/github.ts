/**
 * The merge gate's snapshot layer (specification §4, §6, §7; D-33, D-36,
 * D-50, D-51, D-54, D-58, D-61): every GitHub read and write `evaluate`
 * makes, REST only, through the `GhRunner` of `core/migrate-projects/gh.ts`
 * (an argument vector, never a shell).
 *
 * Each read returns the fields the decision layer reads and nothing else: no
 * file contents, no patches (PRD FR-13). A failed call throws `GitHubError`,
 * except where a failure has a meaning of its own: 404 on the rules file is
 * no gate, a failed hold read is an unreadable hold (§5.5), 403 and 404 on
 * the protection endpoint are the protection notice (D-58), 404 on the
 * permission endpoint is no permission. An error on any page of a paged
 * read is an error, never an empty list (D-50).
 *
 * The only value from a comment that reaches an argument vector is a login,
 * checked against GitHub's login form first (§12). Comment bodies are passed
 * as a file (`--input`), never inline.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  firstLine,
  parseJsonStream,
  type GhResult,
  type GhRunner,
} from "../migrate-projects/gh.js";
import type { RulesSource } from "./path-rules.js";
import { RULES_FILE_PATH } from "./rules.js";
import type { MergeCommitRun, PullFate, ScannedComment } from "./score.js";
import type {
  ChangedFile,
  CheckRun,
  CommitStatus,
  GatePath,
  HoldIssue,
  IssueComment,
  Permissions,
  PullRequestSnapshot,
} from "./snapshot.js";

/** A GitHub call that failed, or answered something the gate cannot read. */
export class GitHubError extends Error {
  constructor(
    /** What was being read or written, for the comment and stderr. */
    readonly what: string,
    /** The HTTP status `gh` reported, when it reported one. */
    readonly status: number | null,
    /** GitHub's message, or `gh`'s first line of stderr. */
    readonly reason: string,
  ) {
    super(`${what}: ${status === null ? "" : `HTTP ${status}: `}${reason}`);
    this.name = "GitHubError";
  }
}

type Answer =
  | { ok: true; json: unknown; text: string }
  | { ok: false; status: number | null; message: string };

/** GitHub's `message` from a failed call's body, else `gh`'s stderr. */
function failure(r: GhResult): { status: number | null; message: string } {
  const code = /\(HTTP (\d{3})\)/.exec(r.stderr);
  let message = "";
  try {
    const body = JSON.parse(r.stdout) as { message?: unknown };
    if (typeof body?.message === "string") message = body.message;
  } catch {
    // Not JSON: fall back to stderr.
  }
  if (message === "") message = firstLine(r.stderr) || `gh exited ${r.exitCode}`;
  return { status: code === null ? null : Number(code[1]), message };
}

async function call(runner: GhRunner, args: string[], json = true): Promise<Answer> {
  const r = await runner(args);
  if (r.exitCode !== 0) return { ok: false, ...failure(r) };
  if (!json || r.stdout.trim() === "") return { ok: true, json: null, text: r.stdout };
  try {
    return { ok: true, json: JSON.parse(r.stdout), text: r.stdout };
  } catch {
    // A paged answer: several JSON values back to back; the caller splits it.
    return { ok: true, json: undefined, text: r.stdout };
  }
}

async function must(
  runner: GhRunner,
  args: string[],
  what: string,
): Promise<Answer & { ok: true }> {
  const a = await call(runner, args);
  if (!a.ok) throw new GitHubError(what, a.status, a.message);
  return a;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function shape(what: string, detail: string): never {
  throw new GitHubError(what, null, `unexpected answer: ${detail}`);
}

/** A path segment for a URL: a branch name may hold `#`, `%` or `/`. */
const segments = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");

/** GitHub's login form: letters, digits and single hyphens, at most 39 characters. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * The path from the credential (D-36): the installation endpoint answers
 * only an App installation token (fleet); else `GET /user` answers only a
 * user token (fallback); `null` when neither does. No flag or environment
 * variable is read. `GhNotFoundError` propagates.
 */
export async function detectPath(runner: GhRunner): Promise<GatePath | null> {
  if ((await call(runner, ["api", "installation/repositories?per_page=1"])).ok) return "fleet";
  if ((await call(runner, ["api", "user"])).ok) return "fallback";
  return null;
}

/** `--repo`'s default: the working directory's repository (D-54). */
export async function resolveRepo(runner: GhRunner): Promise<string> {
  const what = "the repository of the working directory (gh repo view)";
  const a = await must(runner, ["repo", "view", "--json", "nameWithOwner"], what);
  const name = isObject(a.json) ? a.json.nameWithOwner : undefined;
  if (typeof name !== "string" || !REPO.test(name)) shape(what, "no owner/name");
  return name;
}

export async function readDefaultBranch(runner: GhRunner, repo: string): Promise<string> {
  const what = `repository ${repo}`;
  const a = await must(runner, ["api", `repos/${repo}`], what);
  const branch = isObject(a.json) ? a.json.default_branch : undefined;
  if (typeof branch !== "string" || branch === "") shape(what, "no default_branch");
  return branch;
}

/**
 * The rules file on the default branch, never the pull request's copy
 * (PRD FR-3, AC-8): its text, `null` on 404 (no gate), or a problem the
 * rules step refuses when the path is not a readable file. Any other
 * failure is an error, never "no gate".
 */
export async function readRulesSource(
  runner: GhRunner,
  repo: string,
  defaultBranch: string,
): Promise<RulesSource> {
  const what = `the rules file ${RULES_FILE_PATH} on ${defaultBranch}`;
  const a = await call(runner, [
    "api",
    `repos/${repo}/contents/${RULES_FILE_PATH}?ref=${encodeURIComponent(defaultBranch)}`,
  ]);
  if (!a.ok) {
    if (a.status === 404) return null;
    throw new GitHubError(what, a.status, a.message);
  }
  if (Array.isArray(a.json)) return { problem: "is a directory, not a file" };
  if (!isObject(a.json)) shape(what, "not an object");
  const body = a.json;
  if (body.type !== "file") return { problem: `is a ${String(body.type)}, not a file` };
  if (body.encoding !== "base64" || typeof body.content !== "string") {
    return { problem: `is too large for the contents API (encoding ${String(body.encoding)})` };
  }
  return Buffer.from(body.content.replace(/\s/g, ""), "base64").toString("utf-8");
}

export interface PullRequestRead {
  snapshot: PullRequestSnapshot;
  /** `head.ref`: the branch deleted after a merge. */
  head_ref: string;
  /** `head.repo.full_name`; `null` when the fork was deleted. */
  head_repo: string | null;
}

export async function readPullRequest(
  runner: GhRunner,
  repo: string,
  n: number,
): Promise<PullRequestRead> {
  const what = `pull request #${n}`;
  const a = await must(runner, ["api", `repos/${repo}/pulls/${n}`], what);
  const p = a.json;
  if (!isObject(p) || !isObject(p.head) || !isObject(p.base)) shape(what, "no head or base");
  const head = p.head;
  const sha = typeof head.sha === "string" ? head.sha.toLowerCase() : "";
  if (!SHA.test(sha)) shape(what, "head.sha is not 40 or 64 hexadecimal characters");
  if (p.state !== "open" && p.state !== "closed") shape(what, "state");
  if (typeof p.base.ref !== "string" || typeof head.ref !== "string") shape(what, "ref");
  if (typeof p.changed_files !== "number") shape(what, "changed_files");
  const headRepo =
    isObject(head.repo) && typeof head.repo.full_name === "string" ? head.repo.full_name : null;
  return {
    snapshot: {
      number: n,
      state: p.state,
      draft: p.draft === true,
      merged: p.merged === true,
      base: p.base.ref,
      head_sha: sha,
      mergeable: p.mergeable === true ? true : p.mergeable === false ? false : null,
      changed_files: p.changed_files,
    },
    head_ref: head.ref,
    head_repo: headRepo,
  };
}

export interface RetryOptions {
  /** Injected so tests do not wait (D-54); no environment variable sets it. */
  sleep: (ms: number) => Promise<void>;
  /** Five seconds in the CLI (§8.4 row 2). */
  delayMs: number;
}

/** How many times `mergeable: null` is read again (§8.4 row 2). */
export const MERGEABLE_REREADS = 3;

/**
 * `mergeable` after GitHub has computed it: an open pull request whose
 * `mergeable` is `null` is read again up to three times, `delayMs` apart.
 * `null` after that fails `state` ("mergeability unknown").
 */
export async function readMergeable(
  runner: GhRunner,
  repo: string,
  n: number,
  pr: PullRequestSnapshot,
  retry: RetryOptions,
): Promise<PullRequestSnapshot> {
  let current = pr;
  for (let i = 0; i < MERGEABLE_REREADS; i++) {
    if (current.mergeable !== null || current.state !== "open" || current.merged) break;
    await retry.sleep(retry.delayMs);
    const again = (await readPullRequest(runner, repo, n)).snapshot;
    // The head that was judged is kept: a moved head fails at the merge call (409).
    current = { ...again, head_sha: pr.head_sha };
  }
  return current;
}

async function paged(runner: GhRunner, path: string, what: string): Promise<unknown[]> {
  const a = await call(runner, ["api", "--paginate", path], false);
  if (!a.ok) throw new GitHubError(what, a.status, a.message);
  try {
    return parseJsonStream(a.text);
  } catch (err) {
    shape(what, (err as Error).message);
  }
}

export async function readFiles(runner: GhRunner, repo: string, n: number): Promise<ChangedFile[]> {
  const what = `the files of pull request #${n}`;
  const items = (await paged(runner, `repos/${repo}/pulls/${n}/files?per_page=100`, what)).flatMap(
    (page) => (Array.isArray(page) ? page : shape(what, "a page is not a list")),
  );
  return items.map((f) => {
    if (!isObject(f) || typeof f.filename !== "string") shape(what, "an entry without filename");
    return typeof f.previous_filename === "string"
      ? { filename: f.filename, previous_filename: f.previous_filename }
      : { filename: f.filename };
  });
}

export async function readComments(
  runner: GhRunner,
  repo: string,
  n: number,
): Promise<IssueComment[]> {
  const what = `the comments of pull request #${n}`;
  const items = (
    await paged(runner, `repos/${repo}/issues/${n}/comments?per_page=100`, what)
  ).flatMap((page) => (Array.isArray(page) ? page : shape(what, "a page is not a list")));
  return items.map((c) => {
    if (!isObject(c) || typeof c.id !== "number" || typeof c.created_at !== "string") {
      shape(what, "a comment without id or created_at");
    }
    const login = isObject(c.user) && typeof c.user.login === "string" ? c.user.login : "ghost";
    return {
      id: c.id,
      user: { login },
      body: typeof c.body === "string" ? c.body : "",
      created_at: c.created_at,
      ...(typeof c.updated_at === "string" ? { updated_at: c.updated_at } : {}),
    };
  });
}

/**
 * Write permission per login, from the collaborator permission endpoint
 * (D-51). A login GitHub does not know (404), or one that is not a GitHub
 * login at all, is left out: no permission.
 */
export async function readPermissions(
  runner: GhRunner,
  repo: string,
  logins: readonly string[],
): Promise<Permissions> {
  const out: Record<string, string> = {};
  for (const login of logins) {
    if (!LOGIN.test(login)) continue;
    const what = `the permission of ${login}`;
    const a = await call(runner, ["api", `repos/${repo}/collaborators/${login}/permission`]);
    if (!a.ok) {
      if (a.status === 404) continue;
      throw new GitHubError(what, a.status, a.message);
    }
    const permission = isObject(a.json) ? a.json.permission : undefined;
    if (typeof permission !== "string") shape(what, "no permission");
    out[login] = permission;
  }
  return out;
}

/** Every page of the latest check runs on `sha`, one array per page (D-50). */
export async function readCheckRunPages(
  runner: GhRunner,
  repo: string,
  sha: string,
): Promise<CheckRun[][]> {
  const what = `the check runs on ${sha.slice(0, 7)}`;
  const list = await paged(
    runner,
    `repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=latest`,
    what,
  );
  return list.map((page) => {
    if (!isObject(page) || !Array.isArray(page.check_runs))
      shape(what, "a page without check_runs");
    return page.check_runs.map((r: unknown) => {
      if (!isObject(r) || typeof r.name !== "string" || typeof r.status !== "string") {
        shape(what, "a check run without name or status");
      }
      return {
        name: r.name,
        status: r.status,
        conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
      };
    });
  });
}

/** Every page of the combined status on `sha`: the newest status per context (D-61). */
export async function readStatusPages(
  runner: GhRunner,
  repo: string,
  sha: string,
): Promise<CommitStatus[][]> {
  const what = `the commit statuses on ${sha.slice(0, 7)}`;
  const list = await paged(runner, `repos/${repo}/commits/${sha}/status?per_page=100`, what);
  return list.map((page) => {
    if (!isObject(page) || !Array.isArray(page.statuses)) shape(what, "a page without statuses");
    return page.statuses.map((s: unknown) => {
      if (!isObject(s) || typeof s.context !== "string" || typeof s.state !== "string") {
        shape(what, "a status without context or state");
      }
      return { context: s.context, state: s.state };
    });
  });
}

/**
 * The merge-hold issue (§5.5): its state and label names, `"unreadable"`
 * when it cannot be read for any reason (fail closed), `null` when no issue
 * is configured.
 */
export async function readHold(
  runner: GhRunner,
  repo: string,
  issue: number | null,
): Promise<HoldIssue> {
  if (issue === null) return null;
  const a = await call(runner, ["api", `repos/${repo}/issues/${issue}`]);
  if (!a.ok || !isObject(a.json)) return "unreadable";
  const { state, labels } = a.json;
  if ((state !== "open" && state !== "closed") || !Array.isArray(labels)) return "unreadable";
  return {
    state,
    labels: labels.flatMap((l: unknown) =>
      typeof l === "string" ? [l] : isObject(l) && typeof l.name === "string" ? [l.name] : [],
    ),
  };
}

/**
 * Whether the comment carries the protection notice (§8.6, D-58): 403 and
 * 404 both do. Any other failure changes nothing and is only reported, so
 * an informational read never decides an outcome.
 */
export async function readProtection(
  runner: GhRunner,
  repo: string,
  branch: string,
): Promise<{ notice: boolean; error: string | null }> {
  const a = await call(runner, ["api", `repos/${repo}/branches/${segments(branch)}/protection`]);
  if (a.ok) return { notice: false, error: null };
  if (a.status === 403 || a.status === 404) return { notice: true, error: null };
  return {
    notice: false,
    error: `HTTP ${a.status ?? "?"}: ${a.message}`,
  };
}

/**
 * `answered` is false when GitHub's answer is unknown: no HTTP status (a
 * network failure) or a 5xx. The merge may then have happened, so the
 * caller re-reads the pull request (D-70).
 */
export type MergeAnswer =
  | { ok: true }
  | { ok: false; status: number | null; message: string; answered: boolean };

/**
 * The merge (§8.5, D-14): a merge commit, at the head that was judged. No
 * squash, no rebase, no admin override. GitHub rejects the call if the head
 * moved.
 */
export async function mergePullRequest(
  runner: GhRunner,
  repo: string,
  n: number,
  sha: string,
): Promise<MergeAnswer> {
  const a = await call(runner, [
    "api",
    "-X",
    "PUT",
    `repos/${repo}/pulls/${n}/merge`,
    "-f",
    "merge_method=merge",
    "-f",
    `sha=${sha}`,
  ]);
  if (!a.ok) {
    const answered = a.status !== null && a.status < 500;
    return { ok: false, status: a.status, message: a.message, answered };
  }
  if (isObject(a.json) && a.json.merged === true) return { ok: true };
  const message =
    isObject(a.json) && typeof a.json.message === "string" ? a.json.message : "not merged";
  return { ok: false, status: null, message, answered: true };
}

/**
 * Delete the head branch after a merge; the reason when it was not deleted.
 * Never the repository's default branch, compared without regard to case
 * and with or without `refs/heads/` (defence in depth: a pull request's head
 * is never its base, but a delete of the default branch must be impossible
 * here, not merely unlikely). Never throws: the merge has already happened,
 * so a failure here is reported, not an error (D-70).
 */
export async function deleteBranch(
  runner: GhRunner,
  repo: string,
  ref: string,
  defaultBranch: string,
): Promise<string | null> {
  const bare = (name: string) => name.replace(/^refs\/heads\//i, "").toLowerCase();
  if (bare(ref) === bare(defaultBranch)) {
    return `the head branch ${ref} is the default branch, which the gate never deletes`;
  }
  try {
    const a = await call(
      runner,
      ["api", "-X", "DELETE", `repos/${repo}/git/refs/heads/${segments(ref)}`],
      false,
    );
    return a.ok ? null : `HTTP ${a.status ?? "?"}: ${a.message}`;
  } catch (err) {
    return (err as Error).message;
  }
}

/**
 * The score's scan (§6 "Score", D-52): every comment in the repository
 * updated since `since`, every page, with the number of the issue or pull
 * request it is on. GitHub's `since` filters by update time; the score
 * filters by creation time itself. A comment whose `issue_url` names no
 * number is left out.
 */
export async function readRecentComments(
  runner: GhRunner,
  repo: string,
  since: Date,
): Promise<ScannedComment[]> {
  const what = `the comments of ${repo} since ${since.toISOString()}`;
  const items = (
    await paged(
      runner,
      `repos/${repo}/issues/comments?since=${since.toISOString()}&per_page=100`,
      what,
    )
  ).flatMap((page) => (Array.isArray(page) ? page : shape(what, "a page is not a list")));
  return items.flatMap((c) => {
    if (!isObject(c) || typeof c.id !== "number" || typeof c.created_at !== "string") {
      shape(what, "a comment without id or created_at");
    }
    const issue =
      typeof c.issue_url === "string" ? /\/issues\/([1-9][0-9]{0,15})$/.exec(c.issue_url) : null;
    if (issue === null) return [];
    const login = isObject(c.user) && typeof c.user.login === "string" ? c.user.login : "ghost";
    return [
      {
        id: c.id,
        issue: Number(issue[1]),
        user: { login },
        body: typeof c.body === "string" ? c.body : "",
        created_at: c.created_at,
        ...(typeof c.updated_at === "string" ? { updated_at: c.updated_at } : {}),
      },
    ];
  });
}

/**
 * What became of an earlier verdict's pull request (§8.7): its state, merge
 * time, head and merge commit. `null` on 404 (the number is not a pull
 * request). The merge commit is read only for a merged pull request, and
 * only as hexadecimal, since it is put in a URL next.
 */
export async function readPullFate(
  runner: GhRunner,
  repo: string,
  n: number,
): Promise<PullFate | null> {
  const what = `pull request #${n} (score)`;
  const a = await call(runner, ["api", `repos/${repo}/pulls/${n}`]);
  if (!a.ok) {
    if (a.status === 404) return null;
    throw new GitHubError(what, a.status, a.message);
  }
  const p = a.json;
  if (!isObject(p) || !isObject(p.head)) shape(what, "no head");
  const head = typeof p.head.sha === "string" ? p.head.sha.toLowerCase() : "";
  if (!SHA.test(head)) shape(what, "head.sha is not 40 or 64 hexadecimal characters");
  if (p.state !== "open" && p.state !== "closed") shape(what, "state");
  const merged = p.merged === true;
  let mergeCommit: string | null = null;
  if (merged) {
    mergeCommit = typeof p.merge_commit_sha === "string" ? p.merge_commit_sha.toLowerCase() : "";
    if (!SHA.test(mergeCommit)) shape(what, "merge_commit_sha is not hexadecimal");
  }
  const time = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    number: n,
    state: p.state,
    merged,
    merged_at: time(p.merged_at),
    closed_at: time(p.closed_at),
    head_sha: head,
    merge_commit_sha: mergeCommit,
  };
}

/**
 * Every check run on a merge commit, with its conclusion and completion time
 * (§8.7): every run, re-runs included (`filter=all`), every page, so a
 * failure later re-run green is still seen (D-73).
 */
export async function readMergeCommitRuns(
  runner: GhRunner,
  repo: string,
  sha: string,
): Promise<MergeCommitRun[]> {
  const what = `the check runs on the merge commit ${sha.slice(0, 7)}`;
  if (!SHA.test(sha)) shape(what, "the merge commit is not hexadecimal");
  const list = await paged(
    runner,
    `repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=all`,
    what,
  );
  return list.flatMap((page) => {
    if (!isObject(page) || !Array.isArray(page.check_runs))
      shape(what, "a page without check_runs");
    return page.check_runs.map((r: unknown) => {
      if (!isObject(r) || typeof r.name !== "string") shape(what, "a check run without name");
      return {
        name: r.name,
        conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
        completed_at: typeof r.completed_at === "string" ? r.completed_at : null,
      };
    });
  });
}

/** Post a comment, its body passed as a JSON file, never inline (§12). */
export async function postComment(
  runner: GhRunner,
  repo: string,
  n: number,
  body: string,
  tmpDir: string,
): Promise<void> {
  const file = join(tmpDir, `merge-gate-comment-${n}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ body }), { encoding: "utf-8", mode: 0o600 });
  const what = `the comment on pull request #${n}`;
  try {
    await must(
      runner,
      ["api", "-X", "POST", `repos/${repo}/issues/${n}/comments`, "--input", file],
      what,
    );
  } finally {
    rmSync(file, { force: true });
  }
}

/** A pull request `GET /commits/{sha}/pulls` lists (§6 "Gate merge lookup"). */
export interface CommitPull {
  number: number;
  /** `merged_at` is set. */
  merged: boolean;
  /** Lower case; `null` when GitHub gives none. */
  merge_commit_sha: string | null;
}

/**
 * The pull requests GitHub associates with `sha`, every page (`after-run`,
 * §8.8). A pull request that merely contains the commit is listed too; the
 * caller keeps the one whose merge commit is `sha`.
 */
export async function readCommitPulls(
  runner: GhRunner,
  repo: string,
  sha: string,
): Promise<CommitPull[]> {
  const what = `the pull requests of commit ${sha.slice(0, 7)}`;
  if (!SHA.test(sha)) shape(what, "the commit is not hexadecimal");
  const items = (
    await paged(runner, `repos/${repo}/commits/${sha}/pulls?per_page=100`, what)
  ).flatMap((page) => (Array.isArray(page) ? page : shape(what, "a page is not a list")));
  return items.map((p) => {
    if (!isObject(p) || typeof p.number !== "number" || !Number.isSafeInteger(p.number)) {
      shape(what, "a pull request without number");
    }
    const merge = typeof p.merge_commit_sha === "string" ? p.merge_commit_sha.toLowerCase() : null;
    return {
      number: p.number,
      merged: typeof p.merged_at === "string" && p.merged_at !== "",
      merge_commit_sha: merge !== null && SHA.test(merge) ? merge : null,
    };
  });
}

/**
 * The merge-hold issue for `after-run` (§8.8 step 2): its state and labels,
 * `null` when GitHub answers 404 (not found). Any other failure throws, and
 * so does a number that is a pull request rather than an issue.
 */
export async function readHoldIssue(
  runner: GhRunner,
  repo: string,
  issue: number,
): Promise<{ state: "open" | "closed"; labels: string[] } | null> {
  const what = `the merge-hold issue #${issue}`;
  const a = await call(runner, ["api", `repos/${repo}/issues/${issue}`]);
  if (!a.ok) {
    if (a.status === 404) return null;
    throw new GitHubError(what, a.status, a.message);
  }
  if (!isObject(a.json)) shape(what, "not an object");
  if (a.json.pull_request !== undefined) {
    throw new GitHubError(what, null, "is a pull request, not an issue");
  }
  const { state, labels } = a.json;
  if ((state !== "open" && state !== "closed") || !Array.isArray(labels)) {
    shape(what, "no state or labels");
  }
  return {
    state,
    labels: labels.flatMap((l: unknown) =>
      typeof l === "string" ? [l] : isObject(l) && typeof l.name === "string" ? [l.name] : [],
    ),
  };
}

/**
 * Add `label` to issue `n` (§6 "Hold"): `POST .../labels`, which keeps the
 * labels the issue has. The gate never removes a label (PRD FR-22).
 */
export async function addLabel(
  runner: GhRunner,
  repo: string,
  n: number,
  label: string,
): Promise<void> {
  await must(
    runner,
    ["api", "-X", "POST", `repos/${repo}/issues/${n}/labels`, "-f", `labels[]=${label}`],
    `the label ${label} on issue #${n}`,
  );
}

/** Reopen issue `n` (§6 "Hold"). The gate never closes an issue (PRD FR-22). */
export async function reopenIssue(runner: GhRunner, repo: string, n: number): Promise<void> {
  await must(
    runner,
    ["api", "-X", "PATCH", `repos/${repo}/issues/${n}`, "-f", "state=open"],
    `reopening issue #${n}`,
  );
}
