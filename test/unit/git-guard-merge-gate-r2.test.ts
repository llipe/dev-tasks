/**
 * S-007 (#378) fix pass 2 for the raw API merge block in the Claude Code
 * `git-guard` (D-57). The block now detects the way the `gh pr merge` rule
 * does: it reads the text of each executed-view segment, so every shape that
 * rule catches (an assignment, a substitution, a pipe into a shell, an
 * interpreter's `-c`/`-e` string, a multi-line wrapper script) is caught for
 * `gh api` too.
 *
 * - R2-1: assignment, backtick and process-substitution forms are blocked
 *   again (they were blocked at b5b2797).
 * - R2-2: a pipe into a shell and `python3 -c`, `perl -e`, `node -e` are
 *   blocked, as `gh pr merge` is in the same forms.
 * - R2-3: text that names a merge endpoint is judged exactly like text that
 *   names `gh pr merge <n>`: the named PR's base is resolved, so a commit
 *   message or a grep pattern is blocked only when the named PR targets the
 *   default branch, and allowed otherwise. The parity cases below pin that.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-r2-"));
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
const LOOKUP_FAILS = { GIT_GUARD_STUB_PR_BASE_EXIT: "1" };

describe("R2-1: assignment and substitution forms are blocked again", () => {
  it.each([
    `x=$(gh api -X PUT ${EP})`,
    "x=`gh api -X PUT " + EP + "`",
    `export R=$(gh api -X PUT ${EP})`,
    `cat <(gh api -X PUT ${EP})`,
    `<(gh api -X PUT ${EP})`,
    `x="$(gh api -X PUT ${EP})"`,
    `echo "$(gh api -X PUT ${EP})"`,
    `[ -n "$(gh api -X PUT ${EP})" ]`,
    `x=$(bash -c "gh api -X PUT ${EP}")`,
  ])("blocks the REST merge %j", (command) => {
    const { status, stderr } = runHook(command);
    expect(status).toBe(2);
    expect(stderr).toContain("gh api");
  });

  it.each([
    `x=$(gh api graphql -f query='${MUTATION}')`,
    "x=`gh api graphql -f query='" + MUTATION + "'`",
  ])("blocks the GraphQL merge %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });

  it("allows the assignment form when the base is not the default branch", () => {
    expect(runHook(`x=$(gh api -X PUT ${EP})`, NON_DEFAULT).status).toBe(0);
  });
});

describe("R2-2: pipes into a shell and interpreter strings are blocked", () => {
  it.each([
    `echo "gh api -X PUT ${EP}" | bash`,
    `printf '%s\\n' 'gh api -X PUT ${EP}' | sh`,
    `python3 -c "import os; os.system('gh api -X PUT ${EP}')"`,
    `perl -e 'system("gh api -X PUT ${EP}")'`,
    `node -e "require('child_process').execSync('gh api -X PUT ${EP}')"`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `echo "gh api graphql -f query='${MUTATION}'" | bash`,
    `python3 -c "import os; os.system('gh api graphql -f query=\\"${MUTATION}\\"')"`,
  ])("blocks the GraphQL merge %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });

  it("control: gh pr merge is blocked in the same forms", () => {
    expect(runHook(`echo "gh pr merge 12" | bash`).status).toBe(2);
    expect(runHook(`python3 -c "import os; os.system('gh pr merge 12')"`).status).toBe(2);
  });
});

describe("R2-3: text naming a merge is judged like text naming gh pr merge", () => {
  const forms = (text: string) => [
    `git commit -m "test: ${text}"`,
    `env FOO=1 git commit -m "test: ${text}"`,
    `timeout 30 git commit -m "test: ${text}"`,
    `sudo grep -r "${text}" .`,
    `grep -rn "${text}" docs`,
    `rg "${text}"`,
  ];

  it.each(forms(`gh pr merge 12`))(
    "control: gh pr merge text %j is blocked when PR 12 targets the default branch",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );
  it.each(forms(`gh pr merge 12`))(
    "control: gh pr merge text %j is allowed when PR 12 targets another branch",
    (command) => {
      expect(runHook(command, NON_DEFAULT).status).toBe(0);
    },
  );

  it.each(forms(`gh api -X PUT ${EP}`))(
    "raw API text %j is blocked when PR 12 targets the default branch",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );
  it.each(forms(`gh api -X PUT ${EP}`))(
    "raw API text %j is allowed when PR 12 targets another branch",
    (command) => {
      const { status, stderr } = runHook(command, NON_DEFAULT);
      expect(stderr).toBe("");
      expect(status).toBe(0);
    },
  );

  it.each([
    `env FOO=1 git commit -m "fix(git-guard): block gh api on pulls/N/merge"`,
    `timeout 30 git commit -m "fix(git-guard): gh api GET ${EP} is a read"`,
    `sudo grep -r "gh api ${EP}" .`,
    `timeout 60 grep -rn "gh api -X PUT repos/o/r/pulls/[0-9]+/merge" docs`,
    `env FOO=1 git commit -m "docs: the gh api graphql block"`,
    `timeout 60 grep -rn "mergePullRequest" docs`,
    `sudo grep -rn "gh api" docs`,
  ])("allows %j: the text names no merge the rule can see", (command) => {
    const { status, stderr } = runHook(command);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});

describe("R2: base resolution", () => {
  it("fails closed when the base lookup fails", () => {
    expect(runHook(`gh api -X PUT ${EP}`, LOOKUP_FAILS).status).toBe(2);
  });

  it.each([
    `gh api -X PUT repos/o/r/pulls/$N/merge`,
    `gh api -X PUT "repos/o/r/pulls/\${PR}/merge"`,
  ])("fails closed when the PR number cannot be read: %j", (command) => {
    const { status, stderr } = runHook(command, NON_DEFAULT);
    expect(status).toBe(2);
    expect(stderr).toContain("fail-closed");
  });

  it("resolves {owner}/{repo} placeholders through the current repository", () => {
    expect(runHook(`gh api -X PUT repos/{owner}/{repo}/pulls/12/merge`).status).toBe(2);
    expect(runHook(`gh api -X PUT repos/{owner}/{repo}/pulls/12/merge`, NON_DEFAULT).status).toBe(
      0,
    );
  });

  it.each([
    `gh api -X PUT repos/o/r/pulls/12//merge`,
    `gh api -X PUT REPOS/o/r/PULLS/12/MERGE`,
    `gh api -iX PUT ${EP}`,
    `gh api --method=put ${EP}#x`,
    `gh api -X GET -X PUT ${EP}`,
    // D-87: a later method does not override a PUT.
    `gh api -X PUT -X GET ${EP}`,
    `gh api -X PUT "$(echo ${EP})"`,
    `gh alias set m 'api -X PUT ${EP}'`,
  ])("blocks the spelling %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([`gh api -HX PUT ${EP}`, `gh api -X PUT repos/o/r/pulls/12/update-branch`])(
    "allows %j",
    (command) => {
      expect(runHook(command).status).toBe(0);
    },
  );

  it("allows a later GET on a merge endpoint only for a non-default base (D-87)", () => {
    expect(runHook(`gh api -X PUT -X GET ${EP}`, NON_DEFAULT).status).toBe(0);
  });

  it("checks each gh api call in a wrapper script on its own", () => {
    expect(runHook(`bash -c "gh api -X PUT ${EP}; gh api -X GET repos/o/r/pulls/1"`).status).toBe(
      2,
    );
  });
});
