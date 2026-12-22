/**
 * S-004 (#375): the snapshot layer's reads (specification §6, §7; D-36,
 * D-50, D-51, D-58, D-61). MU-64 to MU-70 of
 * `workstream/test-plan-merge-gate-release-1.md`, run in process against
 * the recorded answers of `test/fixtures/merge-gate/api/` through an
 * injected `GhRunner`. Every result here about tokens or permissions is
 * verified against a double only; real GitHub is MN-1 (TESTING,
 * Security-Negative Tests).
 *
 * Acceptance criteria of S-004 to cases in this file:
 * - AC-1 (path from the credential): "path from the credential" (MU-70)
 * - AC-2 (rules from the default branch): "rules file" (MU-67)
 * - AC-8 (`mergeable: null` re-read, delay a parameter): "mergeable re-read"
 * - AC-9 (every page; an error on any page is an error): "paging" (MU-64 to MU-66)
 * - AC-10 (write access from the permission endpoint): "permissions"
 *
 * S-005 (#376): "the score's reads" (the 90-day scan by creation time, the
 * pull request and merge-commit lookups) and "branch delete" (never the
 * default branch).
 */
import { describe, it, expect } from "vitest";
import {
  deleteBranch,
  detectPath,
  GitHubError,
  readMergeCommitRuns,
  readPullFate,
  readRecentComments,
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
} from "#core/merge-gate/github.js";
import { GhNotFoundError } from "#core/migrate-projects/gh.js";
import { selectRequest } from "#core/merge-gate/request.js";
import {
  argv,
  buildScenario,
  type Call,
  contentsOf,
  fail,
  HEAD,
  HEAD_REF,
  ok,
  pages,
  PR,
  recorded,
  replayRunner,
  REPO,
  type Scenario,
} from "./helpers/gh-scenario.js";

function runnerFor(scenario: Scenario) {
  const log: Call[] = [];
  return { runner: replayRunner(scenario, log), log };
}

function only(key: string, entry: Scenario["responses"][string]): Scenario {
  return { responses: { [key]: entry } };
}

describe("path from the credential (MU-70; D-36, S-004 AC-1)", () => {
  it("an App installation token is the fleet path, with one call", async () => {
    const { runner, log } = runnerFor(buildScenario({ token: "app" }));
    expect(await detectPath(runner)).toBe("fleet");
    expect(log.map((c) => c.argv.join(" "))).toEqual([argv.installation]);
  });

  it.each([401, 403, 404])("installation %d and user 200 is the fallback path", async (code) => {
    const s = buildScenario({ token: "user" });
    s.responses[argv.installation] = fail(code);
    const { runner, log } = runnerFor(s);
    expect(await detectPath(runner)).toBe("fallback");
    expect(log.map((c) => c.argv.join(" "))).toEqual([argv.installation, argv.user]);
  });

  it("both failing (an expired token) is no path", async () => {
    const { runner } = runnerFor(buildScenario({ token: "none" }));
    expect(await detectPath(runner)).toBeNull();
  });

  it("gh missing propagates as GhNotFoundError", async () => {
    await expect(
      detectPath(async () => {
        throw new GhNotFoundError();
      }),
    ).rejects.toBeInstanceOf(GhNotFoundError);
  });
});

describe("repository (D-54)", () => {
  it("--repo defaults to gh repo view --json nameWithOwner", async () => {
    const { runner, log } = runnerFor(buildScenario());
    expect(await resolveRepo(runner)).toBe(REPO);
    expect(log[0].argv).toEqual(["repo", "view", "--json", "nameWithOwner"]);
  });

  it("an answer that is not owner/name is an error", async () => {
    const { runner } = runnerFor(only(argv.repoView, ok({ nameWithOwner: "a b/c" })));
    await expect(resolveRepo(runner)).rejects.toBeInstanceOf(GitHubError);
  });

  it("reads the default branch", async () => {
    const { runner } = runnerFor(
      only(argv.repo(), ok({ ...recorded("repo"), default_branch: "trunk" })),
    );
    expect(await readDefaultBranch(runner, REPO)).toBe("trunk");
  });
});

describe("rules file (MU-67; §5.1, PRD AC-8, S-004 AC-2)", () => {
  const text = '{\n  "version": 1\n}\n';

  it("is read from the default branch, with the base64 content and its line breaks decoded", async () => {
    const { runner, log } = runnerFor(only(argv.rules(REPO, "trunk"), ok(contentsOf(text))));
    expect(await readRulesSource(runner, REPO, "trunk")).toBe(text);
    expect(log.map((c) => c.argv.join(" "))).toEqual([argv.rules(REPO, "trunk")]);
  });

  it("a default branch name is encoded in the query", async () => {
    const key = `api repos/${REPO}/contents/.dev-tasks/merge-gate.json?ref=rel%2F1%231`;
    const { runner } = runnerFor(only(key, ok(contentsOf(text))));
    expect(await readRulesSource(runner, REPO, "rel/1#1")).toBe(text);
  });

  it("404 is no rules file", async () => {
    const { runner } = runnerFor(only(argv.rules(), fail(404)));
    expect(await readRulesSource(runner, REPO, "main")).toBeNull();
  });

  it.each([500, 502, 403])("%d is an error, never no gate", async (code) => {
    const { runner } = runnerFor(only(argv.rules(), fail(code)));
    await expect(readRulesSource(runner, REPO, "main")).rejects.toBeInstanceOf(GitHubError);
  });

  it.each([
    ["a directory", "contents-dir", /directory/],
    ["a symlink", "contents-symlink", /symlink/],
    ["over the inline size limit", "contents-too-large", /too large|encoding/],
  ])("%s is a problem the rules step refuses", async (_n, name, problem) => {
    const { runner } = runnerFor(only(argv.rules(), ok(recorded(name))));
    const got = await readRulesSource(runner, REPO, "main");
    expect(got).toEqual({ problem: expect.stringMatching(problem) });
  });
});

describe("pull request and mergeable re-read (§8.4 row 2; D-54, S-004 AC-8)", () => {
  it("copies the fields the gate reads, the head branch and its repository", async () => {
    const { runner } = runnerFor(buildScenario());
    expect(await readPullRequest(runner, REPO, PR)).toEqual({
      snapshot: {
        number: 12,
        state: "open",
        draft: false,
        merged: false,
        base: "main",
        head_sha: HEAD,
        mergeable: true,
        changed_files: 1,
      },
      head_ref: HEAD_REF,
      head_repo: REPO,
    });
  });

  it("a deleted fork has no head repository", async () => {
    const pull = recorded("pull");
    pull.head.repo = null;
    const { runner } = runnerFor(only(argv.pull(), ok(pull)));
    expect((await readPullRequest(runner, REPO, PR)).head_repo).toBeNull();
  });

  it("an answer without a 40 or 64 hex head sha is an error", async () => {
    const pull = recorded("pull");
    pull.head.sha = "nothex";
    const { runner } = runnerFor(only(argv.pull(), ok(pull)));
    await expect(readPullRequest(runner, REPO, PR)).rejects.toBeInstanceOf(GitHubError);
  });

  const withMergeable = (...values: (boolean | null)[]) =>
    values.map((m) => ok({ ...recorded("pull"), mergeable: m }));

  it("null on four reads: three re-reads, the given delay between them, still null", async () => {
    const { runner, log } = runnerFor(
      only(argv.pull(), withMergeable(null, null, null, null, true)),
    );
    const sleeps: number[] = [];
    const first = await readPullRequest(runner, REPO, PR);
    const pr = await readMergeable(runner, REPO, PR, first.snapshot, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      delayMs: 5000,
    });
    expect(pr.mergeable).toBeNull();
    expect(log.length).toBe(4);
    expect(sleeps).toEqual([5000, 5000, 5000]);
  });

  it("null then true stops re-reading at true", async () => {
    const { runner, log } = runnerFor(only(argv.pull(), withMergeable(null, true)));
    const first = await readPullRequest(runner, REPO, PR);
    const pr = await readMergeable(runner, REPO, PR, first.snapshot, {
      sleep: async () => {},
      delayMs: 1,
    });
    expect(pr.mergeable).toBe(true);
    expect(log.length).toBe(2);
  });

  it("a known value or a closed pull request is not re-read", async () => {
    const { runner, log } = runnerFor(only(argv.pull(), withMergeable(true)));
    const first = await readPullRequest(runner, REPO, PR);
    await readMergeable(runner, REPO, PR, first.snapshot, { sleep: async () => {}, delayMs: 1 });
    await readMergeable(
      runner,
      REPO,
      PR,
      { ...first.snapshot, mergeable: null, state: "closed" },
      { sleep: async () => {}, delayMs: 1 },
    );
    expect(log.length).toBe(1);
  });
});

describe("paging (MU-64 to MU-66; D-50, D-61, S-004 AC-9)", () => {
  it("MU-64: files over three pages are all collected, previous_filename included", async () => {
    const names = Array.from({ length: 250 }, (_, i) => ({ filename: `docs/f${i}.md` }));
    names[230] = { filename: "docs/new.md", previous_filename: "docs/runbooks/old.md" } as never;
    const s = only(
      argv.files(),
      pages(names.slice(0, 100), names.slice(100, 200), names.slice(200)),
    );
    const { runner } = runnerFor(s);
    const files = await readFiles(runner, REPO, PR);
    expect(files.length).toBe(250);
    expect(files[230]).toEqual({
      filename: "docs/new.md",
      previous_filename: "docs/runbooks/old.md",
    });
    expect(files[0]).toEqual({ filename: "docs/f0.md" });
  });

  it("files carry no patch or content (FR-13)", async () => {
    const { runner } = runnerFor(only(argv.files(), pages(recorded("files-page"))));
    for (const f of await readFiles(runner, REPO, PR)) {
      expect(Object.keys(f).sort()).toEqual(
        f.previous_filename === undefined ? ["filename"] : ["filename", "previous_filename"],
      );
    }
  });

  it("MU-65: comments over two pages; the newest request on page 2 is selected", async () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: 1000 + i,
      user: { login: "coordinator" },
      body: i === 5 ? "/merge 0000000" : "chatter",
      created_at: at(0),
    }));
    const page2 = Array.from({ length: 50 }, (_, i) => ({
      id: 2000 + i,
      user: { login: "coordinator" },
      body: i === 49 ? "/merge 4f9c2e7" : "chatter",
      created_at: at(30),
    }));
    const { runner } = runnerFor(only(argv.comments(), pages(page1, page2)));
    const comments = await readComments(runner, REPO, PR);
    expect(comments.length).toBe(150);
    expect(selectRequest(comments, { coordinator: "write" })?.id).toBe(2049);
  });

  it("a comment by a deleted account reads as ghost, and a null body as empty", async () => {
    const page = recorded("comments-page");
    page[1].body = null;
    const { runner } = runnerFor(only(argv.comments(), pages(page)));
    const comments = await readComments(runner, REPO, PR);
    expect(comments[1]).toMatchObject({ user: { login: "ghost" }, body: "" });
    expect(Object.keys(comments[0]).sort()).toEqual([
      "body",
      "created_at",
      "id",
      "updated_at",
      "user",
    ]);
  });

  it("MU-66: 31 check runs, the failure on page 2, are read as two pages", async () => {
    const run = (i: number, conclusion = "success") => ({
      id: i,
      name: `check-${i}`,
      status: "completed",
      conclusion,
    });
    const p1 = Array.from({ length: 30 }, (_, i) => run(i));
    const p2 = [run(30, "failure")];
    const s = only(
      argv.checkRuns(),
      pages({ total_count: 31, check_runs: p1 }, { total_count: 31, check_runs: p2 }),
    );
    const { runner, log } = runnerFor(s);
    const got = await readCheckRunPages(runner, REPO, HEAD);
    expect(got.length).toBe(2);
    expect(got[1]).toEqual([{ name: "check-30", status: "completed", conclusion: "failure" }]);
    expect(log[0].argv).toContain("--paginate");
  });

  it("statuses come from the combined endpoint, every page (D-61)", async () => {
    const st = (context: string, state: string) => ({ context, state, description: "x" });
    const s = only(
      argv.status(),
      pages(
        { state: "pending", statuses: [st("a", "success")] },
        { state: "pending", statuses: [st("b", "failure")] },
      ),
    );
    const { runner } = runnerFor(s);
    expect(await readStatusPages(runner, REPO, HEAD)).toEqual([
      [{ context: "a", state: "success" }],
      [{ context: "b", state: "failure" }],
    ]);
  });

  it.each([
    ["files", (r: never) => readFiles(r, REPO, PR), argv.files()],
    ["comments", (r: never) => readComments(r, REPO, PR), argv.comments()],
    ["check runs", (r: never) => readCheckRunPages(r, REPO, HEAD), argv.checkRuns()],
    ["statuses", (r: never) => readStatusPages(r, REPO, HEAD), argv.status()],
  ])("an error on any page of %s is an error, never an empty list", async (_n, read, key) => {
    // `gh api --paginate` prints the pages it got, then fails on the next one.
    const partial = { stdout: "[]", stderr: "gh: Server Error (HTTP 502)\n", exitCode: 1 };
    const { runner } = runnerFor(only(key, partial));
    await expect(read(runner as never)).rejects.toBeInstanceOf(GitHubError);
  });

  it("an answer that is not the documented shape is an error", async () => {
    const { runner } = runnerFor(only(argv.checkRuns(), pages({ total_count: 1 })));
    await expect(readCheckRunPages(runner, REPO, HEAD)).rejects.toBeInstanceOf(GitHubError);
  });
});

describe("permissions (§5.2; D-51, S-004 AC-10)", () => {
  it("reads the collaborator permission endpoint for each login", async () => {
    const s = buildScenario({ permissions: { coordinator: "write", reader: "read" } });
    s.responses[argv.permission("stranger")] = fail(404);
    const { runner, log } = runnerFor(s);
    expect(await readPermissions(runner, REPO, ["coordinator", "reader", "stranger"])).toEqual({
      coordinator: "write",
      reader: "read",
    });
    expect(log.map((c) => c.argv.join(" "))).toEqual([
      argv.permission("coordinator"),
      argv.permission("reader"),
      argv.permission("stranger"),
    ]);
  });

  it("a login that is not a GitHub login is never put in a URL", async () => {
    const { runner, log } = runnerFor({ responses: {} });
    expect(await readPermissions(runner, REPO, ["../x", "a b", "x?y", "[bot]"])).toEqual({});
    expect(log).toEqual([]);
  });

  it("an error other than 404 is an error", async () => {
    const { runner } = runnerFor(only(argv.permission("coordinator"), fail(500)));
    await expect(readPermissions(runner, REPO, ["coordinator"])).rejects.toBeInstanceOf(
      GitHubError,
    );
  });
});

describe("hold and protection (MU-68, MU-69; §5.5, D-40, D-58)", () => {
  it("MU-68: 404 is unreadable; 200 gives the state and every label name", async () => {
    const s = buildScenario({ hold: { state: "open", labels: ["pinned", "Merge-Hold"] } });
    expect(await readHold(runnerFor(s).runner, REPO, 7)).toEqual({
      state: "open",
      labels: ["pinned", "Merge-Hold"],
    });
    const closed = buildScenario({ hold: { state: "closed", labels: [] } });
    expect(await readHold(runnerFor(closed).runner, REPO, 7)).toEqual({
      state: "closed",
      labels: [],
    });
    expect(await readHold(runnerFor(only(argv.hold(), fail(404))).runner, REPO, 7)).toBe(
      "unreadable",
    );
    expect(await readHold(runnerFor(only(argv.hold(), fail(500))).runner, REPO, 7)).toBe(
      "unreadable",
    );
  });

  it("merge_hold_issue null reads nothing", async () => {
    const { runner, log } = runnerFor({ responses: {} });
    expect(await readHold(runner, REPO, null)).toBeNull();
    expect(log).toEqual([]);
  });

  it("MU-69: 200 is protected; 404 and 403 both give the notice (D-58)", async () => {
    for (const [code, notice] of [
      [200, false],
      [404, true],
      [403, true],
    ] as const) {
      const s = buildScenario({ protection: code });
      expect(await readProtection(runnerFor(s).runner, REPO, "main"), String(code)).toEqual({
        notice,
        error: null,
      });
    }
  });

  it("any other failure gives no notice and says why", async () => {
    const { runner } = runnerFor(only(argv.protection(), fail(500)));
    expect(await readProtection(runner, REPO, "main")).toEqual({
      notice: false,
      error: expect.stringContaining("500"),
    });
  });
});

describe("the score's reads (S-005; §6 Score, D-52)", () => {
  const SINCE = new Date("2026-09-21T12:00:00.000Z");

  it("scans the repository's comments since the window start, every page, with the issue number", async () => {
    const page = recorded("repo-comments-page");
    const key = argv.scan(SINCE.toISOString());
    const { runner, log } = runnerFor(only(key, pages(page.slice(0, 1), page.slice(1))));
    const comments = await readRecentComments(runner, REPO, SINCE);
    expect(log.map((c) => c.argv.join(" "))).toEqual([key]);
    expect(comments.map((c) => [c.id, c.issue, c.user.login])).toEqual([
      [8101, 3, "dev-tasks-fleet[bot]"],
      [8102, 3, "owner"],
    ]);
    expect(comments[0].created_at).toBe("2026-12-10T09:00:00Z");
  });

  it("a scanned comment without a readable issue_url is left out", async () => {
    const page = recorded("repo-comments-page");
    page[0].issue_url = "https://api.github.com/repos/llipe/riel/pulls/comments/3";
    const { runner } = runnerFor(only(argv.scan(SINCE.toISOString()), pages(page)));
    expect((await readRecentComments(runner, REPO, SINCE)).map((c) => c.id)).toEqual([8102]);
  });

  it("an error on any page of the scan is an error, never an empty history (D-50)", async () => {
    const { runner } = runnerFor(
      only(argv.scan(SINCE.toISOString()), {
        stdout: JSON.stringify(recorded("repo-comments-page")),
        stderr: "gh: Server Error (HTTP 502)\n",
        exitCode: 1,
      }),
    );
    await expect(readRecentComments(runner, REPO, SINCE)).rejects.toBeInstanceOf(GitHubError);
  });

  it("reads a pull request's fate: state, merge time, head and merge commit", async () => {
    const { runner } = runnerFor(only(argv.pull(REPO, 3), ok(recorded("pull-merged"))));
    expect(await readPullFate(runner, REPO, 3)).toEqual({
      number: 3,
      state: "closed",
      merged: true,
      merged_at: "2026-12-10T12:00:00Z",
      closed_at: "2026-12-10T12:00:00Z",
      head_sha: "3f0ccccccccccccccccccccccccccccccccccccc",
      merge_commit_sha: "3edddddddddddddddddddddddddddddddddddddd",
    });
  });

  it("an open pull request has no merge commit, whatever GitHub's test merge says", async () => {
    const pull = recorded("pull");
    pull.merge_commit_sha = "9".repeat(40);
    const { runner } = runnerFor(only(argv.pull(REPO, 12), ok(pull)));
    expect(await readPullFate(runner, REPO, 12)).toMatchObject({
      state: "open",
      merged: false,
      merge_commit_sha: null,
    });
  });

  it("404 is not a pull request (null); any other failure is an error", async () => {
    expect(await readPullFate(runnerFor(only(argv.pull(REPO, 4), fail(404))).runner, REPO, 4)).toBe(
      null,
    );
    await expect(
      readPullFate(runnerFor(only(argv.pull(REPO, 4), fail(500))).runner, REPO, 4),
    ).rejects.toBeInstanceOf(GitHubError);
  });

  it("a merge commit that is not hexadecimal is never put in a URL", async () => {
    const pull = recorded("pull-merged");
    pull.merge_commit_sha = "main; rm -rf";
    const { runner } = runnerFor(only(argv.pull(REPO, 3), ok(pull)));
    await expect(readPullFate(runner, REPO, 3)).rejects.toBeInstanceOf(GitHubError);
  });

  it("reads every check run on a merge commit, re-runs included (filter=all, D-73), with its completion time", async () => {
    const sha = "3edddddddddddddddddddddddddddddddddddddd";
    const { runner, log } = runnerFor(
      only(argv.mergeRuns(sha), pages(recorded("check-runs-merge-commit"))),
    );
    expect(await readMergeCommitRuns(runner, REPO, sha)).toEqual([
      { name: "test", conclusion: "success", completed_at: "2026-12-10T12:09:00Z" },
      {
        name: "deploy / production",
        conclusion: "failure",
        completed_at: "2026-12-10T12:14:00Z",
      },
    ]);
    expect(log.map((c) => c.argv.join(" "))).toEqual([argv.mergeRuns(sha)]);
    expect(argv.mergeRuns(sha)).toContain("filter=all");
  });

  it("reads every page of a merge commit's runs (D-50, D-73)", async () => {
    const sha = "3edddddddddddddddddddddddddddddddddddddd";
    const run = (name: string, conclusion: string) => ({
      name,
      status: "completed",
      conclusion,
      completed_at: "2026-12-10T12:14:00Z",
    });
    const { runner } = runnerFor(
      only(
        argv.mergeRuns(sha),
        pages(
          { total_count: 2, check_runs: [run("deploy", "failure")] },
          { total_count: 2, check_runs: [run("deploy", "success")] },
        ),
      ),
    );
    expect((await readMergeCommitRuns(runner, REPO, sha)).map((r) => r.conclusion)).toEqual([
      "failure",
      "success",
    ]);
  });
});

describe("branch delete (S-005 AC review fix; §8.5)", () => {
  it("deletes the head branch", async () => {
    const { runner, log } = runnerFor(only(argv.deleteRef(), ok(null)));
    expect(await deleteBranch(runner, REPO, HEAD_REF, "main")).toBeNull();
    expect(log.length).toBe(1);
  });

  it.each(["main", "MAIN", "refs/heads/main"])(
    "never deletes the default branch (%s): no call, a reason instead",
    async (ref) => {
      const { runner, log } = runnerFor({ responses: {} });
      expect(await deleteBranch(runner, REPO, ref, "main")).toMatch(/default branch/);
      expect(log).toEqual([]);
    },
  );

  it("a runner that throws is reported as a reason, never thrown", async () => {
    const runner = async () => {
      throw new Error("socket hang up");
    };
    expect(await deleteBranch(runner, REPO, HEAD_REF, "main")).toMatch(/socket hang up/);
  });
});
