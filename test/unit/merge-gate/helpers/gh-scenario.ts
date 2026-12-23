/**
 * Scenarios for the merge gate's snapshot layer and CLI (S-004): one table of
 * `gh` argv to answer, replayed in process by `replayRunner` for the unit
 * tests and written to a file for the fake `gh`
 * (`test/fixtures/merge-gate/fake-gh/gh`) for the spawned CLI tests.
 *
 * The argv strings below restate the contract of specification §6 and the
 * test plan's CT-11 by hand; they are not imported from `github.ts`, so a
 * changed call fails the tests instead of changing them. Answers start from
 * the hand-written recordings in `test/fixtures/merge-gate/api/`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GhResult, GhRunner } from "#core/migrate-projects/gh.js";

const API_DIR = join(import.meta.dirname, "../../../fixtures/merge-gate/api");

/** A recorded answer body, parsed afresh on every call so a test can edit it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function recorded(name: string): any {
  return JSON.parse(readFileSync(join(API_DIR, `${name}.json`), "utf-8"));
}

export interface Answer {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}
export type Entry = Answer | Answer[];
export interface Scenario {
  responses: Record<string, Entry>;
  /**
   * Answers for an argv that has no exact entry, by the longest key that
   * starts it: the score scan's `since=` carries the real clock in the
   * spawned tests (S-005). Still argv only, no logic (RV-3).
   */
  prefixes?: Record<string, Entry>;
}

/** A 2xx answer whose body is `body` (an empty body for `null`). */
export const ok = (body: unknown): Answer => ({
  stdout: body === null ? "" : JSON.stringify(body),
});
/** `gh api --paginate`: the pages printed back to back. */
export const pages = (...list: unknown[]): Answer => ({
  stdout: list.map((p) => JSON.stringify(p)).join(""),
});
/** A failed call as `gh api` reports it: the body on stdout, `(HTTP <code>)` on stderr, exit 1. */
export function fail(status: number, body?: { message: string }): Answer {
  const b = body ?? { message: status === 404 ? "Not Found" : "Server Error" };
  return { stdout: JSON.stringify(b), stderr: `gh: ${b.message} (HTTP ${status})\n`, exitCode: 1 };
}

export const REPO = "llipe/riel";
export const HEAD = "4f9c2e7a1b3d5f6081a2c4e6f8b0d1e3a5c7e9f1";
export const PR = 12;
export const FLEET = "dev-tasks-fleet";
export const REVIEWER = "code-review-agent";
export const HEAD_REF = "docs/guide";

export type Comment = {
  id: number;
  user: { login: string } | null;
  body: string;
  created_at: string;
  updated_at?: string;
};

/** The rules the scenarios start from: documentation `on`, standard `shadow`, hold issue 7. */
export function baseRules(): Record<string, unknown> {
  return {
    version: 1,
    doors: {
      documentation: {
        mode: "on",
        include: ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"],
      },
      standard: { mode: "shadow" },
    },
    always_outside: [
      "docs/runbooks/**",
      "docs/adr/**",
      "docs/tech.md",
      "docs/product.md",
      "DESIGN.md",
      "TESTING.md",
      "infra/**",
      "**/migrations/**",
    ],
    fleet_silence_minutes: 30,
    merge_hold_issue: 7,
    fleet_app: FLEET,
    reviewer_app: REVIEWER,
  };
}

/** The contents API's answer for a text: base64 wrapped at 60 characters, as GitHub sends it. */
export function contentsOf(text: string): unknown {
  const b64 = Buffer.from(text, "utf-8").toString("base64");
  const body = recorded("contents-file");
  body.content = (b64.match(/.{1,60}/g) ?? [""]).join("\n") + "\n";
  body.size = Buffer.byteLength(text);
  return body;
}

/** Every argv the snapshot layer may make, by name (specification §6, CT-11). */
export const argv = {
  installation: "api installation/repositories?per_page=1",
  user: "api user",
  repoView: "repo view --json nameWithOwner",
  repo: (r = REPO) => `api repos/${r}`,
  rules: (r = REPO, ref = "main") =>
    `api repos/${r}/contents/.dev-tasks/merge-gate.json?ref=${ref}`,
  pull: (r = REPO, n = PR) => `api repos/${r}/pulls/${n}`,
  files: (r = REPO, n = PR) => `api --paginate repos/${r}/pulls/${n}/files?per_page=100`,
  comments: (r = REPO, n = PR) => `api --paginate repos/${r}/issues/${n}/comments?per_page=100`,
  permission: (login: string, r = REPO) => `api repos/${r}/collaborators/${login}/permission`,
  checkRuns: (sha = HEAD, r = REPO) =>
    `api --paginate repos/${r}/commits/${sha}/check-runs?per_page=100&filter=latest`,
  /** Every run on a merge commit, re-runs included (§8.7, D-73): `filter=all`. */
  mergeRuns: (sha: string, r = REPO) =>
    `api --paginate repos/${r}/commits/${sha}/check-runs?per_page=100&filter=all`,
  status: (sha = HEAD, r = REPO) => `api --paginate repos/${r}/commits/${sha}/status?per_page=100`,
  hold: (n = 7, r = REPO) => `api repos/${r}/issues/${n}`,
  protection: (b = "main", r = REPO) => `api repos/${r}/branches/${b}/protection`,
  merge: (sha = HEAD, r = REPO, n = PR) =>
    `api -X PUT repos/${r}/pulls/${n}/merge -f merge_method=merge -f sha=${sha}`,
  deleteRef: (ref = HEAD_REF, r = REPO) => `api -X DELETE repos/${r}/git/refs/heads/${ref}`,
  post: (r = REPO, n = PR) => `api -X POST repos/${r}/issues/${n}/comments --input <file>`,
  /** The score's repository-wide scan (§6 "Score", D-52); `since` is ISO-8601 UTC. */
  scan: (since: string, r = REPO) =>
    `api --paginate repos/${r}/issues/comments?since=${since}&per_page=100`,
  scanPrefix: (r = REPO) => `api --paginate repos/${r}/issues/comments?since=`,
  /** `after-run` (S-006, §6 "Gate merge lookup", "Hold"). */
  commitPulls: (sha = MERGE_SHA, r = REPO) =>
    `api --paginate repos/${r}/commits/${sha}/pulls?per_page=100`,
  holdLabel: (n = 7, r = REPO) =>
    `api -X POST repos/${r}/issues/${n}/labels -f labels[]=merge-hold`,
  reopen: (n = 7, r = REPO) => `api -X PATCH repos/${r}/issues/${n} -f state=open`,
};

/** `after-run`'s commit: the merge commit of `GATE_PR` in `commit-pulls.json`. */
export const MERGE_SHA = "9d1e0b2c3a4f5e6d7c8b9a0f1e2d3c4b5a697887";
/** The pull request the gate merged at `MERGE_SHA`, and its head. */
export const GATE_PR = 11;
export const GATE_PR_HEAD = "b11a2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d";
export const RUN_URL = "https://github.com/llipe/riel/actions/runs/4242";

/** The fleet's `merged` answer on `GATE_PR`, as `evaluate` writes it. */
export const gateMerged = (
  over: Partial<Comment> = {},
  fields = `request=8001 door=documentation sha=${GATE_PR_HEAD} outcome=merged path=fleet`,
): Comment => ({
  id: 8002,
  user: { login: `${FLEET}[bot]` },
  body: `<!-- merge-gate:v1 ${fields} -->\n**Merge gate: merged** · documentation door\n`,
  created_at: "2026-12-19T12:00:05Z",
  ...over,
});

export interface AfterRunScenarioOptions {
  token?: "app" | "user" | "none";
  rules?: Record<string, unknown> | string | null | Answer;
  /** The answer of `GET /commits/{sha}/pulls`: pull requests, or a failed call. */
  pulls?: Record<string, unknown>[] | Answer;
  /** Comments per pull request number; `GATE_PR` defaults to one fleet `merged` answer. */
  comments?: Record<number, Comment[]>;
  /** Login to `permission`; a login not listed answers 404. */
  permissions?: Record<string, string>;
  /** The hold issue's read; a list answers call by call. */
  hold?: { state: "open" | "closed"; labels: string[] } | Answer | Answer[];
  label?: Answer;
  reopen?: Answer;
  post?: Answer;
}

/** A hold issue's `GET` answer. */
export const holdIssue = (state: "open" | "closed", labels: string[]): Answer =>
  ok({
    ...recorded("issue-hold"),
    state,
    labels: labels.map((name, id) => ({ id, name })),
  });

/** The whole table for one `after-run <MERGE_SHA>` (S-006). */
export function buildAfterRunScenario(o: AfterRunScenarioOptions = {}): Scenario {
  const base = buildScenario({ token: o.token, rules: o.rules, comments: [] });
  const r: Record<string, Entry> = {};
  for (const key of [argv.installation, argv.user, argv.repoView, argv.repo(), argv.rules()]) {
    r[key] = base.responses[key];
  }
  const pulls = o.pulls ?? recorded("commit-pulls");
  r[argv.commitPulls()] = Array.isArray(pulls) ? pages(pulls) : (pulls as Answer);
  const comments = o.comments ?? { [GATE_PR]: [gateMerged()] };
  const logins = new Set<string>();
  for (const [n, list] of Object.entries(comments)) {
    r[argv.comments(REPO, Number(n))] = pages(list);
    for (const c of list) logins.add(c.user?.login ?? "ghost");
  }
  const perms = o.permissions ?? { coordinator: "write", owner: "admin" };
  for (const login of Object.keys(perms)) logins.add(login);
  for (const login of logins) {
    if (login.endsWith("[bot]")) continue;
    r[argv.permission(login)] =
      perms[login] !== undefined
        ? ok({ ...recorded("permission"), permission: perms[login], user: { login } })
        : fail(404);
  }
  const hold = o.hold ?? { state: "open", labels: ["pinned"] };
  r[argv.hold()] = Array.isArray(hold)
    ? hold
    : "exitCode" in hold || "stdout" in hold
      ? (hold as Answer)
      : holdIssue(
          (hold as { state: "open" | "closed" }).state,
          (hold as { labels: string[] }).labels,
        );
  r[argv.holdLabel()] = o.label ?? ok(recorded("labels-added"));
  r[argv.reopen()] = o.reopen ?? ok(recorded("issue-reopened"));
  for (const n of Object.keys(comments)) {
    r[argv.post(REPO, Number(n))] = o.post ?? ok(recorded("comment-created"));
  }
  return { responses: r };
}

export interface ScenarioOptions {
  /** `app`: an App installation token; `user`: a user token; `none`: neither works. */
  token?: "app" | "user" | "none";
  /** With `--repo` the CLI makes no `gh repo view` call; the scenario answers it anyway. */
  rules?: Record<string, unknown> | string | null | Answer;
  pull?: Record<string, unknown>;
  /** File names, or entries with `previous_filename`; one page unless `filePages` is set. */
  files?: (string | { filename: string; previous_filename?: string })[];
  filePages?: unknown[][];
  comments?: Comment[];
  /** Login to `permission`; a login not listed answers 404. */
  permissions?: Record<string, string>;
  checkRunPages?: unknown[][];
  statusPages?: { state: string; statuses: unknown[] }[];
  hold?: { state: "open" | "closed"; labels: string[] } | Answer;
  protection?: 200 | 403 | 404;
  merge?: Answer;
  deleteRef?: Answer;
  /** The score scan's comments (S-005); answered by prefix, whatever `since` is. */
  scan?: ScanComment[];
  /** `GET /pulls/{n}` for earlier verdicts' pull requests, by number. */
  pulls?: Record<number, Record<string, unknown> | Answer>;
  /** Check runs on merge commits, by sha: one page each. */
  mergeRuns?: Record<string, unknown[]>;
}

/** A comment of the repository-wide scan: a comment plus the number it is on. */
export type ScanComment = Comment & { issue: number };

/** The scan's API shape: `issue_url` names the issue or pull request. */
export const scanned = (c: ScanComment, r = REPO): Record<string, unknown> => {
  const { issue, ...rest } = c;
  return { ...rest, issue_url: `https://api.github.com/repos/${r}/issues/${issue}` };
};

export const minutesAgo = (now: number, minutes: number) =>
  new Date(now - minutes * 60_000).toISOString();

/** A request from `coordinator` (a writer) for the head commit. */
export const request = (at: string, body = `/merge ${HEAD.slice(0, 7)}`, id = 9001): Comment => ({
  id,
  user: { login: "coordinator" },
  body,
  created_at: at,
  updated_at: at,
});

/** The whole table for one evaluation; override any entry after building it. */
export function buildScenario(o: ScenarioOptions = {}): Scenario {
  const token = o.token ?? "app";
  const r: Record<string, Entry> = {};
  r[argv.installation] =
    token === "app"
      ? ok(recorded("installation-repositories"))
      : fail(403, recorded("error-403-installation"));
  r[argv.user] =
    token === "user"
      ? ok(recorded("user"))
      : token === "app"
        ? fail(403, recorded("error-403-user"))
        : fail(401, recorded("error-401"));
  r[argv.repoView] = ok(recorded("repo-view"));
  r[argv.repo()] = ok(recorded("repo"));
  const rules = o.rules === undefined ? baseRules() : o.rules;
  r[argv.rules()] =
    rules === null
      ? fail(404)
      : typeof rules === "string"
        ? ok(contentsOf(rules))
        : "exitCode" in rules || "stdout" in rules
          ? (rules as Answer)
          : ok(contentsOf(JSON.stringify(rules, null, 2) + "\n"));
  const pull = recorded("pull");
  Object.assign(pull, o.pull ?? {});
  const files = (o.files ?? ["docs/guide.md"]).map((f) =>
    typeof f === "string" ? { filename: f, status: "modified" } : { status: "renamed", ...f },
  );
  if (o.pull?.changed_files === undefined) pull.changed_files = files.length;
  r[argv.pull()] = ok(pull);
  r[argv.files()] = o.filePages !== undefined ? pages(...o.filePages) : pages(files);
  const comments = o.comments ?? [];
  r[argv.comments()] = pages(comments);
  const perms = o.permissions ?? { coordinator: "write", owner: "admin" };
  const logins = new Set(comments.map((c) => c.user?.login ?? "ghost"));
  for (const c of o.scan ?? []) logins.add(c.user?.login ?? "ghost");
  for (const login of Object.keys(perms)) logins.add(login);
  for (const login of logins) {
    if (login.endsWith("[bot]")) continue;
    r[argv.permission(login)] =
      perms[login] !== undefined
        ? ok({ ...recorded("permission"), permission: perms[login], user: { login } })
        : fail(404);
  }
  const runPages = o.checkRunPages ?? [[]];
  r[argv.checkRuns()] = pages(
    ...runPages.map((runs) => ({ total_count: runPages.flat().length, check_runs: runs })),
  );
  const statusPages = o.statusPages ?? [{ state: "pending", statuses: [] }];
  r[argv.status()] = pages(
    ...statusPages.map((p) => ({
      ...p,
      sha: HEAD,
      total_count: statusPages.flatMap((x) => x.statuses).length,
    })),
  );
  const hold = o.hold ?? { state: "open", labels: ["pinned"] };
  r[argv.hold()] =
    "exitCode" in hold || "stdout" in hold
      ? (hold as Answer)
      : ok({
          ...recorded("issue-hold"),
          state: (hold as { state: string }).state,
          labels: (hold as { labels: string[] }).labels.map((name, id) => ({ id, name })),
        });
  const protection = o.protection ?? 200;
  r[argv.protection()] =
    protection === 200
      ? ok(recorded("protection"))
      : fail(protection, recorded(`protection-${protection}`));
  r[argv.merge()] = o.merge ?? ok(recorded("merge-200"));
  r[argv.deleteRef()] = o.deleteRef ?? ok(null);
  r[argv.post()] = ok(recorded("comment-created"));
  for (const [n, pull] of Object.entries(o.pulls ?? {})) {
    r[argv.pull(REPO, Number(n))] =
      "exitCode" in pull || "stdout" in pull ? (pull as Answer) : ok(pull);
  }
  for (const [sha, runs] of Object.entries(o.mergeRuns ?? {})) {
    r[argv.mergeRuns(sha)] = pages({ total_count: runs.length, check_runs: runs });
  }
  return {
    responses: r,
    prefixes: { [argv.scanPrefix()]: pages((o.scan ?? []).map((c) => scanned(c))) },
  };
}

export interface Call {
  argv: string[];
  input: string | null;
}

/**
 * The fake `gh`'s replay, in process: the same keys, the same list rule
 * (the n-th call gets the n-th entry, then the last), the same log.
 */
export function replayRunner(scenario: Scenario, log: Call[]): GhRunner {
  return async (args): Promise<GhResult> => {
    const inputAt = args.indexOf("--input");
    const input = inputAt === -1 ? null : readFileSync(args[inputAt + 1], "utf-8");
    const key = args.map((a, i) => (inputAt !== -1 && i === inputAt + 1 ? "<file>" : a)).join(" ");
    const keyOf = (c: Call) => {
      const at = c.argv.indexOf("--input");
      return c.argv.map((a, i) => (at !== -1 && i === at + 1 ? "<file>" : a)).join(" ");
    };
    const seen = log.filter((c) => keyOf(c) === key).length;
    log.push({ argv: [...args], input });
    const entry = scenario.responses[key] ?? byPrefix(scenario, key);
    if (entry === undefined) {
      return { stdout: "", stderr: `FAKE_GH_UNHANDLED ${args.join(" ")}\n`, exitCode: 1 };
    }
    const a = Array.isArray(entry) ? entry[Math.min(seen, entry.length - 1)] : entry;
    return { stdout: a.stdout ?? "", stderr: a.stderr ?? "", exitCode: a.exitCode ?? 0 };
  };
}

/** The entry of the longest prefix key that starts `key`, as the fake `gh` reads it. */
function byPrefix(scenario: Scenario, key: string): Entry | undefined {
  const match = Object.keys(scenario.prefixes ?? {})
    .filter((p) => key.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  return match === undefined ? undefined : scenario.prefixes![match];
}

/** The calls whose argv joined by spaces matches `pattern`. */
export const callsMatching = (log: Call[], pattern: RegExp) =>
  log.filter((c) => pattern.test(c.argv.join(" ")));
