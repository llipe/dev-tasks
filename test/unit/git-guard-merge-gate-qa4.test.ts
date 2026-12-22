/**
 * QA on the S-007 (#378) final narrow fix pass (273573b..0405d40), which
 * cuts raw API merge pieces only at separators and `gh` words outside
 * quotes, re-reads quoted regions that name `gh`, and treats a `\n`, `\t`,
 * `\r` or bare `\` escape as a word boundary. Earlier rounds live in
 * `git-guard-merge-gate-qa.test.ts`, `-qa2`, `-qa3` and `-r2`.
 *
 * Three kinds of case:
 * - `it`: the guard behaves as D-57, D-80 and D-81 ask today.
 * - The two must-fix findings were `it.fails` repros and are `it` cases now
 *   that the last fix pass (D-85) closes them:
 *   - Q4-1 (regression in 0e83f5e): an escaped double quote inside a
 *     double-quoted wrapper script (`bash -c "gh api -X PUT \"...\""`).
 *     The commit before this pass blocked every one of these shapes.
 *   - Q4-2: a redirection glued to the endpoint (`.../merge>/dev/null`).
 *   Their rows, and every other probe, also sit in the regression corpus,
 *   `git-guard-merge-gate-corpus.test.ts`.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa4-"));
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
  ms: number;
}

function runHook(command: string, env: Record<string, string> = {}): Result {
  const start = Date.now();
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
  return { status: result.status ?? -1, stderr: result.stderr ?? "", ms: Date.now() - start };
}

const EP = "repos/o/r/pulls/12/merge";
const MUTATION = "mutation { mergePullRequest(input: {}) { clientMutationId } }";
const NON_DEFAULT = { GIT_GUARD_STUB_PR_BASE: "integration/x" };

describe("QA4 re-probe: Q3-1 and Q3-2 stay blocked (base main)", () => {
  it.each([
    `gh api -X PUT -f commit_title="feat(x): y" ${EP}`,
    `gh api ${EP} -f commit_title="feat(x): y" -X PUT`,
    `gh api -f 'msg=a; b|c' -X PUT ${EP}`,
    `gh api -f m="use gh api here" -X PUT ${EP}`,
    `printf 'gh api -X PUT ${EP}\\n' | sh`,
    `echo -e 'gh api -X PUT ${EP}\\n' | bash`,
    `printf 'gh api -X PUT ${EP}\\ngh pr list\\n' | sh`,
    `printf 'gh api -X PUT ${EP}\\t\\n' | sh`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it("allows the Q3-1 shape when the named PR targets a non-default base", () => {
    expect(runHook(`gh api -f commit_title="feat(x): y" -X PUT ${EP}`, NON_DEFAULT).status).toBe(0);
  });
});

describe("QA4 adversarial forms the quote-aware cutter blocks (base main)", () => {
  it.each([
    // mixed quotes inside a value
    `gh api -f x="a'b" -X PUT ${EP}`,
    `gh api -f x='a"b' -X PUT ${EP}`,
    // escaped quote inside a double-quoted value
    `gh api -f x="a\\"" -X PUT ${EP}`,
    `bash -c "gh api -f x=\\"a;b\\" -X PUT ${EP}"`,
    `bash -c "echo \\"x\\"; gh api -X PUT ${EP}"`,
    // unbalanced quotes
    `gh api -X PUT ${EP} -f x="unbalanced`,
    `gh api -X PUT ${EP}; echo "unterminated`,
    // $'...' and $"..." around a whole wrapper script or the endpoint
    `bash -c $'gh api -X PUT ${EP}'`,
    `bash -c $"gh api -X PUT ${EP}"`,
    `gh api -X PUT $'${EP}'`,
    `$'gh' api -X PUT ${EP}`,
    // a gh word adjacent to quotes
    `"gh" api -X PUT ${EP}`,
    `'gh' api -X PUT ${EP}`,
    `gh"" api -X PUT ${EP}`,
    `g''h api -X PUT ${EP}`,
    `gh "api" -X PUT ${EP}`,
    `gh a"p"i -X PUT ${EP}`,
    `x;"gh" api -X PUT ${EP}`,
    `echo a&&"gh" api -X PUT ${EP}`,
    `true;'gh' api -X PUT ${EP}`,
    `"gh" "api" "-X" "PUT" "${EP}"`,
    `echo "a";gh api -X PUT ${EP}`,
    `"/usr/bin/gh" api -X PUT ${EP}`,
    `gh api -X P"U"T re"pos/o/r/pulls/12/mer"ge`,
    // a separator inside $(...) or backticks inside double quotes
    `echo "$(true; gh api -X PUT ${EP})"`,
    `echo "$(gh pr list; gh api -X PUT ${EP})"`,
    `echo "\`true; gh api -X PUT ${EP}\`"`,
    `gh api -f "a=$(echo \\"q\\")" -X PUT ${EP}`,
    // nesting the cutter reads
    `sh -c 'bash -c "gh api -X PUT ${EP}"'`,
    `bash -c "sh -c 'gh api -X PUT ${EP}'"`,
    `bash -c 'gh api -X PUT "${EP}"'`,
    `bash -c "gh api -X PUT '${EP}'"`,
    `eval "gh api -X PUT '${EP}'"`,
    `gh api -X PUT ${EP} -f 'x=)'`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `gh api graphql -f query='${MUTATION}' -f x="a;b"`,
    `bash -c "gh api graphql -f query='${MUTATION}'"`,
  ])("blocks the GraphQL merge %j with a non-default stub base (D-80)", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });

  it("blocks single-quote wrapper nesting at 9 and 10 levels", () => {
    let command = `gh api -X PUT ${EP}`;
    for (let level = 1; level <= 10; level++) {
      command = `bash -c '${command.replace(/'/g, "'\\''")}'`;
      if (level >= 9) expect(runHook(command).status).toBe(2);
    }
  });
});

describe("QA4 no over-blocking of normal work (base main)", () => {
  it.each([
    "pnpm run test",
    'bash -c "pnpm run lint && pnpm run test"',
    'git commit -m "fix(git-guard): cut at ; and ) outside gh quotes (#378)"',
    "git commit -m 'test(gh): gh api calls; parse (a) b'",
    'git commit -m "docs: mention merge gate and gh api usage"',
    'gh api repos/o/r/pulls/12 -q ".base.ref"',
    'gh api -X GET repos/o/r/pulls -f state="open; closed" -f q="gh api"',
    `gh api ${EP}`,
    'gh api -X PATCH repos/o/r/pulls/12 -f title="feat(x): y; z"',
    "gh api -X PUT repos/o/r/pulls/12/update-branch",
    'gh api graphql -f query="query { viewer { login } }"',
    `gh api graphql -f query='query($n:Int!){ repository(owner:"o",name:"r"){ pullRequest(number:$n){ baseRefName } } }' -F n=12`,
    `gh pr comment 12 --body-file - <<'EOF'\nUse gh api -X PUT ${EP}? No.\nEOF`,
    "gh pr comment 12 --body-file - <<'EOF'\nnotes; (a) gh pr list\nEOF",
    "pnpm dev-tasks merge-gate evaluate 12",
    "dev-tasks merge-gate init",
    "dev-tasks merge-gate after-run",
    'git log --oneline | grep "gh api"',
    "rg -n 'pulls/[0-9]+/merge' .claude/hooks",
    `echo "x"gh api -X PUT ${EP}`,
  ])("allows %j", (command) => {
    expect(runHook(command).status).toBe(0);
  });
});

describe("QA4 timing", () => {
  it("judges 200 segments well inside the hook timeout", () => {
    const result = runHook(`${Array(200).fill("echo a").join("; ")}; gh api -X PUT ${EP}`);
    expect(result.status).toBe(2);
    expect(result.ms).toBeLessThan(5000);
  });

  it("judges 100 quoted regions that each name gh well inside the hook timeout", () => {
    const regions = Array.from({ length: 100 }, (_, i) => `"gh api x${i}; gh pr list"`).join(" ");
    const result = runHook(`bash -c ${regions} "gh api -X PUT ${EP}"`);
    expect(result.status).toBe(2);
    expect(result.ms).toBeLessThan(5000);
  });
});

describe("QA4 must-fix Q4-1: an escaped double quote inside a double-quoted wrapper", () => {
  // Regression in 0e83f5e; 273573b blocked every case below. The recursive
  // pass re-read the raw region without undoing the double-quote escapes,
  // so the inner `\"` quotes stayed on the endpoint or method, a `"gh"` was
  // not seen as a command word, and a nested `\"...\"` script was never
  // entered. Fixed: a double-quoted region is decoded before it is re-read.
  // The sibling rule blocks `bash -c "gh pr merge \"12\""` and
  // `bash -c "bash -c \"gh pr merge 12\""`.
  it("control: the sibling gh pr merge rule blocks the same shapes", () => {
    expect(runHook(`bash -c "gh pr merge \\"12\\""`).status).toBe(2);
    expect(runHook(`bash -c "bash -c \\"gh pr merge 12\\""`).status).toBe(2);
  });
  it.each([
    `bash -c "gh api -X PUT \\"${EP}\\""`,
    `bash -c "gh api -X \\"PUT\\" ${EP}"`,
    `bash -c "echo hi; \\"gh\\" api -X PUT ${EP}"`,
    `bash -c "bash -c \\"gh api -X PUT ${EP}\\""`,
    `sh -c "gh api --method \\"PUT\\" \\"/${EP}\\""`,
    `eval "gh api -X PUT \\"${EP}\\""`,
    `ssh host "gh api -X PUT \\"${EP}\\""`,
  ])("Q4-1: blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA4 must-fix Q4-2: a redirection glued to the endpoint or method", () => {
  // Pre-existing (273573b allowed these too). The endpoint token read
  // `.../merge>/dev/null` and no longer ended in `merge`; `-X PUT>/dev/null`
  // read the method as `PUT>/dev/null`. The shell strips the redirection and
  // runs the merge. Fixed: a redirection outside quotes and its target are
  // dropped from the piece. The sibling rule blocks
  // `gh pr merge 12>/dev/null`.
  it("control: the sibling gh pr merge rule and a spaced redirection are blocked", () => {
    expect(runHook("gh pr merge 12>/dev/null").status).toBe(2);
    expect(runHook(`gh api -X PUT ${EP} >/dev/null`).status).toBe(2);
  });
  it.each([
    `gh api -X PUT ${EP}>/dev/null`,
    `gh api -X PUT ${EP}>out.json`,
    `gh api -X PUT ${EP}>>log`,
    `gh api -X PUT ${EP}</dev/null`,
    `gh api -X PUT "${EP}">/dev/null`,
    `gh api -X PUT>/dev/null ${EP}`,
  ])("Q4-2: blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA4 inherent limits of a best-effort hook (reported, not fixed)", () => {
  it.skip.each([
    `gh api -X $'PUT' ${EP}`,
    `gh api -X $"PUT" ${EP}`,
    `gh api --method $'PUT' ${EP}`,
    `gh api $'-X' PUT ${EP}`,
  ])(
    "inherent limit: a $'...' or $\"...\" quoted method or flag reads as `$PUT` or `$-X`; AGENTS.md § Hooks lists $'...' text as not seen and branch protection is the control: %j",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );

  it.skip("inherent limit: one quoted region of 400 KB or more takes seconds (about 3 s after the D-85 pass, 14 s before it), because the awk cutter walks its text one character at a time; a Bash command that size is not a plausible form and the call still blocks or allows correctly inside the 60 s hook timeout", () => {
    const result = runHook(`gh api -f x="${"ab gh ".repeat(70000)}" repos/o/r/pulls/1`);
    expect(result.ms).toBeLessThan(5000);
  });

  it("past the depth-8 recursion cap a region is read flat, so 12 double-quoted wrapper levels still block", () => {
    let command = `gh api -X PUT ${EP}`;
    for (let level = 1; level <= 12; level++) {
      command = `bash -c "${command.replace(/[\\"$`]/g, (m) => `\\${m}`)}"`;
      if (level >= 8) expect(runHook(command).status).toBe(2);
    }
  });
});
