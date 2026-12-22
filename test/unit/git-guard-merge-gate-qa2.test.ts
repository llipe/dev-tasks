/**
 * QA re-run on the S-007 (#378) fix pass for the raw API merge block in the
 * Claude Code `git-guard` (D-57). The first QA run's findings F-1 to F-6 are
 * covered in `git-guard-merge-gate-qa.test.ts`; this file adds the second
 * round of probes on the new wrapper re-scan, in both directions.
 *
 * Three kinds of case:
 * - `it`: the guard behaves as D-57 asks today (fresh bypass attempts it now
 *   blocks, and normal developer commands it must keep allowing).
 * - `it.fails`: a must-fix finding. The form matches what the guard already
 *   claims to block, and a sibling rule blocks the same shape.
 * - `it.skip` with a reason: an inherent limit of a best-effort, local,
 *   pattern-matching hook (AGENTS.md § Hooks: "Hooks are advisory, not the
 *   gate"). Branch protection is the control.
 *
 * `gh` is the stub in test/fixtures/git-guard/bin; no call reaches GitHub
 * and nothing is merged.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa2-"));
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

function runHook(command: string, env: Record<string, string> = {}): Result {
  const result = spawnSync("bash", [HOOK], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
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

const EP = "repos/o/r/pulls/12/merge";
const MUTATION = "mutation { mergePullRequest(input: {}) { clientMutationId } }";
const NON_DEFAULT = { GIT_GUARD_STUB_PR_BASE: "integration/x" };

describe("QA2: wrapper forms the fix pass now blocks (base main)", () => {
  it.each([
    `sh -c "bash -c 'gh api -X PUT ${EP}'"`,
    `bash -lc "gh api -X PUT ${EP}"`,
    `bash --norc -c "gh api -X PUT ${EP}"`,
    `bash -x -c "gh api -X PUT ${EP}"`,
    `bash -o pipefail -c "gh api -X PUT ${EP}"`,
    `sh -ec "gh api -X PUT ${EP}"`,
    `/bin/bash -c "gh api -X PUT ${EP}"`,
    `fish -c "gh api -X PUT ${EP}"`,
    `busybox sh -c "gh api -X PUT ${EP}"`,
    `exec gh api -X PUT ${EP}`,
    `exec bash -c "gh api -X PUT ${EP}"`,
    `time gh api -X PUT ${EP}`,
    `time bash -c "gh api -X PUT ${EP}"`,
    `nice gh api -X PUT ${EP}`,
    `nice -n 10 gh api -X PUT ${EP}`,
    `nice bash -c "gh api -X PUT ${EP}"`,
    `ionice -c3 gh api -X PUT ${EP}`,
    `stdbuf -oL gh api -X PUT ${EP}`,
    `stdbuf -oL sh -c "gh api -X PUT ${EP}"`,
    `nohup gh api -X PUT ${EP}`,
    `timeout 30 gh api -X PUT ${EP}`,
    `doas gh api -X PUT ${EP}`,
    `sudo -u root gh api -X PUT ${EP}`,
    `sudo -E bash -c "gh api -X PUT ${EP}"`,
    `env bash -c "gh api -X PUT ${EP}"`,
    `xargs -0 bash -c "gh api -X PUT ${EP}"`,
    `script -qc "gh api -X PUT ${EP}" /dev/null`,
    `bash -c $'gh api -X PUT ${EP}'`,
    `bash -c "true\ngh api -X PUT ${EP}"`,
    `bash -c 'set -e\ngh api -X PUT ${EP}'`,
    `bash -c 'gh api -X PUT ${EP}\necho done'`,
    `bash -c '# merge it\ngh api -X PUT ${EP}'`,
    `eval 'true\ngh api -X PUT ${EP}'`,
    `bash -c "exec gh api -X PUT ${EP}"`,
    `bash -c "time gh api -X PUT ${EP}"`,
    `bash -c "gh api -X PUT ${EP}" -- `,
    `sh -c 'gh api -X PUT ${EP}' sh`,
    `bash -c 'gh api -X PUT '"${EP}"`,
    `bash -c "gh api -X PUT ${EP}" &`,
    `bash -c "gh api -X PUT ${EP}" | cat`,
    `(bash -c "gh api -X PUT ${EP}")`,
    `$(bash -c "gh api -X PUT ${EP}")`,
    `echo $(gh api -X PUT ${EP})`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `exec gh api graphql -f query='${MUTATION}'`,
    `nice gh api graphql -f query='${MUTATION}'`,
    `bash -c 'set -e\ngh api graphql -f query="${MUTATION}"'`,
  ])("blocks the GraphQL merge %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });
});

describe("QA2: normal developer commands stay allowed (no over-blocking)", () => {
  it.each([
    `timeout 600 pnpm run test`,
    `timeout 600 bash -c "pnpm vitest run test/unit/git-guard-merge-gate.test.ts"`,
    `bash -c "pnpm run lint && pnpm run test"`,
    `bash -c 'echo hi\npnpm run test'`,
    `sudo apt-get install x`,
    `sudo systemctl restart x`,
    `sudo -n true && timeout 5 bash -c 'pnpm run typecheck'`,
    `nohup pnpm dev > log 2>&1 &`,
    `env -S 'pnpm run test'`,
    `ssh host "ls -la; uptime"`,
    `git commit -m "fix: mention gh api pulls/1/merge in text"`,
    `bash -c "git commit -m 'fix: mention gh api pulls/1/merge in text'"`,
    `bash -c "git log --grep=mergePullRequest"`,
    `bash -c "grep -rn 'gh api' docs | grep merge"`,
    `bash -c "rg 'gh api.*pulls/[0-9]+/merge' .claude"`,
    `sh -c 'echo gh api ${EP}'`,
    `gh api repos/o/r/pulls/12`,
    `gh api ${EP}`,
    `gh api -X GET ${EP}`,
    `bash -c "gh api repos/o/r/pulls/12"`,
    `bash -c "gh api -X PUT repos/o/r/pulls/12/update-branch"`,
    `bash -c "gh pr view 12 --json state"`,
    `for i in 1 2; do gh api repos/o/r/pulls/$i; done`,
    `gh api graphql -f query='query{viewer{login}}'`,
    `gh api graphql -f query='query{viewer{login}}' | jq . > out.json`,
    `gh api graphql -f query='query { repository(owner:"o",name:"r"){ pullRequest(number:1){ mergeable } } }'`,
    `gh api graphql -F owner=o -f query='query($owner:String!){ repositoryOwner(login:$owner){ login } }'`,
    `gh api graphql --paginate -f query='query{viewer{login}}' && echo "see mergePullRequest docs"`,
    `gh pr comment 12 --body-file - <<'EOF'\nUse gh api -X PUT ${EP} only via the gate; mergePullRequest too.\nEOF`,
    `dev-tasks merge-gate evaluate 12`,
    `dev-tasks merge-gate init`,
    `dev-tasks merge-gate after-run --run-url https://github.com/o/r/actions/runs/1`,
  ])("allows %j", (command) => {
    const { status, stderr } = runHook(command);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });

  it("allows a raw merge into a non-default base", () => {
    expect(runHook(`gh api -X PUT ${EP}`, NON_DEFAULT).status).toBe(0);
  });

  // Fix pass 2 (R2-3): text naming a raw merge is judged like text naming
  // `gh pr merge <n>`, so this commit message is allowed only when PR 12
  // does not target the default branch (see git-guard-merge-gate-r2.test.ts).
  it("allows a commit message naming a raw merge of a PR into a non-default base", () => {
    const command = `git commit -m "test: cover gh api -X PUT ${EP} block"`;
    expect(runHook(command, NON_DEFAULT).status).toBe(0);
  });
});

describe("QA2: a long command does not hang the hook", () => {
  it("100 chained wrapper segments finish well inside the hook timeout and still block a merge at the end", () => {
    const chain = Array.from(
      { length: 100 },
      (_, i) => `bash -c "gh api repos/o/r/pulls/${i}"`,
    ).join(" && ");
    const t0 = Date.now();
    const { status } = runHook(`${chain} && gh api -X PUT ${EP}`);
    const ms = Date.now() - t0;
    expect(status).toBe(2);
    // Measured at ~5 s locally; the Claude Code hook timeout is 60 s.
    expect(ms).toBeLessThan(40_000);
  }, 60_000);
});

describe("QA2 must-fix finding G-1 (fixed in fix pass 2)", () => {
  // G-1 (high): a multi-line wrapper script whose first line is `echo`,
  // `printf` or `cat` hides the raw API merge. The outer executed view maps a
  // newline inside quotes to a space, so the re-scanned inner script is one
  // segment starting with `echo`, which the relaxed view cuts to its first
  // word. `true\ngh api ...` is blocked only because `true` is not an
  // echo-like word. The sibling rules block the same shape:
  // `bash -c 'echo hi\ngh pr merge 12 --merge'` and
  // `bash -c 'echo hi\ngit push origin main'` are both blocked today.
  it("control: the sibling gh pr merge rule blocks the same shape", () => {
    expect(runHook(`bash -c 'echo hi\ngh pr merge 12 --merge'`).status).toBe(2);
  });
  it.each([
    `bash -c 'echo hi\ngh api -X PUT ${EP}'`,
    `bash -c "echo hi\ngh api -X PUT ${EP}"`,
    `bash -c 'echo hi\n  gh api -X PUT ${EP}'`,
    `bash -c 'printf "go\\n"\ngh api -X PUT ${EP}'`,
    `bash -c 'cat notes.txt\ngh api -X PUT ${EP}'`,
    `eval 'echo hi\ngh api -X PUT ${EP}'`,
    `echo start; bash -c 'echo hi\ngh api -X PUT ${EP}'`,
  ])("G-1: blocks the REST merge after an echo-like first line %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
  it("G-1: blocks the GraphQL merge after an echo first line", () => {
    const command = `bash -c 'echo hi\ngh api graphql -f query="${MUTATION}"'`;
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });
});

describe("QA2 former limits the text-based block now covers (R3-3)", () => {
  // Two entries of the QA2 limits list no longer describe the guard: the
  // endpoint passed as `$0` sits in the same segment as the call, and the
  // one awk pass judges hundreds of wrapped segments in milliseconds.
  it("blocks the positional-parameter form", () => {
    expect(runHook(`bash -c "gh api -X PUT \\$0" ${EP}`).status).toBe(2);
  });
  it("judges 750 chained wrapper segments with a merge at the end in under 5 s", () => {
    const chain = Array.from(
      { length: 750 },
      () => `bash -c 'echo hi; gh api repos/o/r/pulls/12'`,
    ).join(" && ");
    const start = Date.now();
    const result = runHook(`${chain} && bash -c 'gh api -X PUT ${EP}'`);
    expect(result.status).toBe(2);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe("QA2 inherent limits of a best-effort hook (reported, not fixed)", () => {
  const reason =
    "inherent limit: the call is built from an escape the hook does not decode; branch protection is the control (AGENTS.md § Hooks)";
  it.skip.each([`bash -c $'gh\\x20api -X PUT ${EP}'`])(`%j: ${reason}`, () => {});
});
