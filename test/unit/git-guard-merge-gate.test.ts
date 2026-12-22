/**
 * S-007 (#378): the Claude Code `git-guard` and the merge gate (PRD AC-16,
 * FR-33; D-35, D-57). Test plan cases GG-1 to GG-8 and E2E-13, with the v1.1
 * resolution A-23 (GG-8 now expects a block; GG-9's "no diff" is superseded
 * by D-57, which adds the raw API block).
 *
 * The hook reads the PreToolUse payload as JSON on stdin; exit 2 blocks and
 * exit 0 allows. `gh` is the stub in test/fixtures/git-guard/bin, so no call
 * here reaches GitHub. Each test runs inside a throwaway repository whose
 * default branch is `main`, so default-branch resolution is local.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const HOOK = resolve(ROOT, ".claude/hooks/git-guard.sh");
const STUB_BIN = resolve(ROOT, "test/fixtures/git-guard/bin");

let repoRoot = "";
let cloneDir = "";

function git(args: string[], cwd: string): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf-8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

beforeAll(() => {
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-"));
  const bare = resolve(repoRoot, "origin.git");
  cloneDir = resolve(repoRoot, "clone");
  git(["init", "--bare", "-b", "main", bare], repoRoot);
  git(["clone", bare, cloneDir], repoRoot);
  git(["config", "user.email", "test@example.com"], cloneDir);
  git(["config", "user.name", "Test"], cloneDir);
  git(["commit", "--allow-empty", "-m", "chore: init"], cloneDir);
  git(["push", "origin", "HEAD:main"], cloneDir);
  git(["fetch", "origin"], cloneDir);
  git(["remote", "set-head", "origin", "main"], cloneDir);
  git(["checkout", "-b", "issue/12-x"], cloneDir);
});

afterAll(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

interface Result {
  status: number;
  stderr: string;
}

function runPayload(payload: unknown, env: Record<string, string> = {}): Result {
  const result = spawnSync("bash", [HOOK], {
    input: JSON.stringify(payload),
    encoding: "utf-8",
    cwd: cloneDir,
    env: {
      ...process.env,
      PATH: `${STUB_BIN}${delimiter}${process.env.PATH ?? ""}`,
      GIT_GUARD_STUB_PR_BASE: "main",
      ...env,
    },
  });
  return { status: result.status ?? -1, stderr: result.stderr ?? "" };
}

function runHook(command: string, env: Record<string, string> = {}): Result {
  return runPayload({ tool_name: "Bash", tool_input: { command } }, env);
}

const SHA = "0123456789abcdef0123456789abcdef01234567";
const RUN_URL = "https://github.com/o/r/actions/runs/42";

describe("git-guard allows the merge gate's own command (D-35, PRD AC-16)", () => {
  // GG-1, GG-2, S-007/AC-5
  it.each([
    "dev-tasks merge-gate evaluate 12",
    "dev-tasks merge-gate init",
    `dev-tasks merge-gate after-run ${SHA} --run-url ${RUN_URL}`,
    "npx @llipe.com/dev-tasks@1.2.3 merge-gate evaluate 12",
    "pnpm exec dev-tasks merge-gate evaluate 12",
    "dev-tasks merge-gate evaluate 12 --repo o/r",
  ])("allows `%s`", (command) => {
    const { status, stderr } = runHook(command);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});

describe("git-guard still blocks every session merge into the default branch", () => {
  // GG-3
  it("blocks `gh pr merge 12 --merge` with base main", () => {
    expect(runHook("gh pr merge 12 --merge").status).toBe(2);
  });

  // GG-4
  it("blocks `gh pr merge 12 --admin`", () => {
    const { status, stderr } = runHook("gh pr merge 12 --admin", {
      GIT_GUARD_STUB_PR_BASE: "integration/x",
    });
    expect(status).toBe(2);
    expect(stderr).toContain("--admin");
  });

  // GG-5
  it("blocks `gh pr merge 12 --auto --merge` with base main", () => {
    expect(runHook("gh pr merge 12 --auto --merge").status).toBe(2);
  });

  // GG-6
  it.each(["mcp__github__merge_pull_request", "mcp__github__enable_pr_auto_merge"])(
    "blocks MCP `%s` into main",
    (tool) => {
      const { status } = runPayload({
        tool_name: tool,
        tool_input: { owner: "o", repo: "r", pullNumber: 12 },
      });
      expect(status).toBe(2);
    },
  );

  // GG-7, S-007 edge-case matrix: a chain never smuggles a merge past the gate command.
  it.each([
    "dev-tasks merge-gate evaluate 12 && gh pr merge 12 --merge",
    "dev-tasks merge-gate evaluate 12; gh pr merge 12 --merge",
    "dev-tasks merge-gate evaluate 12 || gh pr merge 12 --merge",
    "dev-tasks merge-gate evaluate 12\ngh pr merge 12 --merge",
    "dev-tasks merge-gate evaluate 12 $(gh pr merge 12 --merge)",
    "dev-tasks merge-gate evaluate 12 && gh api -X PUT repos/o/r/pulls/12/merge",
  ])("blocks the chain %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("git-guard blocks a session's raw API merge into the default branch (D-57)", () => {
  // GG-8 (A-23 resolved), EC-49, S-007/AC-6 and the edge-case matrix
  it.each([
    "gh api -X PUT repos/o/r/pulls/12/merge -f merge_method=merge",
    "gh api -XPUT repos/o/r/pulls/12/merge",
    "gh api -X put repos/o/r/pulls/12/merge",
    "gh api -X=PUT repos/o/r/pulls/12/merge",
    "gh api --method PUT repos/o/r/pulls/12/merge",
    "gh api --method=PUT repos/o/r/pulls/12/merge",
    "gh api -X PUT /repos/o/r/pulls/12/merge",
    "gh api repos/o/r/pulls/12/merge -X PUT -f sha=abc",
    "gh api -X PUT 'repos/{owner}/{repo}/pulls/12/merge'",
    'gh api -X PUT "/repos/o/r/pulls/12/merge?merge_method=merge"',
    "gh api -X PUT https://api.github.com/repos/o/r/pulls/12/merge",
    "gh api -H 'Accept: application/vnd.github+json' --method PUT repos/o/r/pulls/12/merge",
  ])("blocks %j when the base is main", (command) => {
    const { status, stderr } = runHook(command);
    expect(status).toBe(2);
    expect(stderr).toContain("gh api");
  });

  it("resolves the base of the named pull request, not the current branch's", () => {
    const { status } = runHook("gh api -X PUT repos/o/r/pulls/12/merge", {
      GIT_GUARD_STUB_PR_BASE: "integration/x",
      GIT_GUARD_STUB_PR_BASE_FOR_12: "main",
    });
    expect(status).toBe(2);
  });

  it("allows a raw merge into a non-default base", () => {
    const { status, stderr } = runHook("gh api -X PUT repos/o/r/pulls/12/merge", {
      GIT_GUARD_STUB_PR_BASE: "integration/x",
    });
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });

  it("fails closed when the base cannot be resolved", () => {
    const { status, stderr } = runHook("gh api -X PUT repos/o/r/pulls/12/merge", {
      GIT_GUARD_STUB_PR_BASE_EXIT: "1",
    });
    expect(status).toBe(2);
    expect(stderr).toContain("fail-closed");
  });

  it.each([
    `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    `gh api /graphql -F query='mutation{mergePullRequest(input:{pullRequestId:"PR_x"}){clientMutationId}}'`,
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { mergePullRequest(input: {pullRequestId: \\"PR_x\\"}) { clientMutationId } }"}\nEOF`,
  ])("blocks the GraphQL merge mutation %j (base cannot be resolved: fail closed)", (command) => {
    const { status, stderr } = runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" });
    expect(status).toBe(2);
    expect(stderr).toContain("graphql");
  });

  it.each([
    "gh api repos/o/r/pulls/12/merge",
    "gh api -X GET repos/o/r/pulls/12/merge",
    "gh api repos/o/r/pulls/12",
    "gh api -X PUT repos/o/r/pulls/12/requested_reviewers",
    "gh api -X PATCH repos/o/r/pulls/12 -f title=x",
    `gh api graphql -f query='query { repository(owner: "o", name: "r") { pullRequest(number: 12) { mergeable } } }'`,
  ])("allows the read or non-merge call %j", (command) => {
    const { status, stderr } = runHook(command);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });

  // D-57: merge-endpoint text that never runs stays allowed.
  it.each([
    "gh issue comment 5 --body-file - <<'EOF'\nA session must not run gh api -X PUT repos/o/r/pulls/12/merge.\nNor gh api graphql with mergePullRequest.\nEOF",
    "cat > /tmp/note.md <<'EOF'\ngh api --method=PUT /repos/o/r/pulls/12/merge\nEOF",
    "echo 'gh api -X PUT repos/o/r/pulls/12/merge'",
  ])("allows merge-endpoint text that never runs: %j", (command) => {
    const { status, stderr } = runHook(command);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});
