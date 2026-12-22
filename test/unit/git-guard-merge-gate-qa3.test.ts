/**
 * Final QA on the S-007 (#378) fix pass 2, which reads raw API merges from
 * segment text in one awk pass, the way the `gh pr merge` check does
 * (D-57). Earlier rounds live in `git-guard-merge-gate-qa.test.ts`,
 * `git-guard-merge-gate-qa2.test.ts` and `git-guard-merge-gate-r2.test.ts`.
 *
 * Three kinds of case:
 * - `it`: the guard behaves as D-57 asks today.
 * - The two must-fix findings, Q3-1 and Q3-2, were `it.fails` repros and are
 *   now `it` cases: the final narrow fix pass (D-80 to D-83) closed both.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa3-"));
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

describe("QA3 re-probe: G-1, R2-1 and R2-2 stay blocked (base main)", () => {
  it.each([
    `bash -c 'echo hi\ngh api -X PUT ${EP}'`,
    `bash -c 'printf x\ngh api -X PUT ${EP}'`,
    `bash -c 'cat f\ngh api -X PUT ${EP}'`,
    `sh -c "echo hi\ngh api --method PUT ${EP}"`,
    `eval 'echo hi\ngh api -X PUT ${EP}'`,
    `bash -c 'echo hi\necho there\ngh api -X PUT ${EP}'`,
    `x=$(gh api -X PUT ${EP})`,
    `x=\`gh api -X PUT ${EP}\``,
    `cat <(gh api -X PUT ${EP})`,
    `echo "$(gh api -X PUT ${EP})"`,
    `diff <(gh api --method=PUT ${EP}) /dev/null`,
    `echo "gh api -X PUT ${EP}" | bash`,
    `printf '%s\\n' 'gh api -X PUT ${EP}' | sh`,
    `python3 -c "import os; os.system('gh api -X PUT ${EP}')"`,
    `perl -e 'system("gh api -X PUT ${EP}")'`,
    `node -e 'require("child_process").execSync("gh api -X PUT ${EP}")'`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `bash -c 'echo hi\ngh api graphql -f query="${MUTATION}"'`,
    `x=$(gh api graphql -f query='${MUTATION}')`,
  ])("blocks the GraphQL merge %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });

  it("allows the G-1 shape when the PR targets a non-default base", () => {
    expect(runHook(`bash -c 'echo hi\ngh api -X PUT ${EP}'`, NON_DEFAULT).status).toBe(0);
  });
});

describe("QA3 adversarial forms the awk pass blocks (base main)", () => {
  it.each([
    // quoting tricks
    `gh api -X "PUT" "${EP}"`,
    `gh api -X P"U"T repos/o/r/pul"ls/12/me"rge`,
    `gh a'p'i -X PUT ${EP}`,
    `g"h" api -X PUT ${EP}`,
    `g\\h api -X PUT ${EP}`,
    `gh ''api -X PUT ${EP}`,
    `gh api -X PUT repos/o/r/pulls/12/m\\erge`,
    `gh api --method GET ${EP} -X PUT`,
    // gh through a path
    `/usr/local/bin/gh api -X PUT ${EP}`,
    `./gh api -X PUT ${EP}`,
    `"/usr/bin/gh" api -X PUT ${EP}`,
    `$HOME/bin/gh api -X PUT ${EP}`,
    // command, builtin, exec
    `command gh api -X PUT ${EP}`,
    `command -p gh api -X PUT ${EP}`,
    `builtin command gh api -X PUT ${EP}`,
    `exec -a foo gh api -X PUT ${EP}`,
    // flags between gh and api
    `gh -R o/r api -X PUT ${EP}`,
    `gh --repo o/r api -X PUT ${EP}`,
    `gh --repo=o/r api -X PUT ${EP}`,
    `gh --hostname h api -X PUT ${EP}`,
    // newlines outside quotes and continuations
    `echo hi\ngh api -X PUT ${EP}`,
    `cd /tmp\ngh api -X PUT ${EP}\necho done`,
    `gh api \\\n  -X PUT \\\n  ${EP}`,
    // separators inside quotes, after the method and endpoint
    `gh api -X PUT ${EP} -f commit_title='a; b'`,
    `bash -c 'cd /x; gh api -X PUT ${EP}'`,
    `bash -c "true;gh api -X PUT ${EP}"`,
    // method after --
    `gh api --method=PUT -- ${EP}`,
    `gh api ${EP} --method=PUT`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `/opt/homebrew/bin/gh api graphql -f query='${MUTATION}'`,
    `gh -R o/r api graphql -f query='${MUTATION}'`,
    `gh api graphql -f query=@- <<'EOF'\n${MUTATION}\nEOF`,
    `gh api graphql -F query=@- <<'EOF'\n${MUTATION}\nEOF`,
    `gh api graphql -f query=@- <<EOF\n${MUTATION}\nEOF`,
    `gh api graphql -f query=@- <<-'EOF'\n\t${MUTATION}\n\tEOF`,
    `cat <<'EOF' | gh api graphql -f query=@-\n${MUTATION}\nEOF`,
    `gh api graphql --input - <<'EOF'\n{"query":"${MUTATION}"}\nEOF`,
    `gh api graphql -f query=@- <<'EOF'\nmutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }\nEOF`,
  ])("blocks the GraphQL merge %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });
});

describe("QA3 normal developer work stays allowed (no over-blocking)", () => {
  it.each([
    `pnpm run test`,
    `timeout 600 pnpm run test`,
    `bash -c "pnpm run lint && pnpm run test"`,
    `git commit -m "feat(merge-gate): add the door config (#378)"`,
    `git commit -m "fix(git-guard): read gh api calls from segment text (#378)"`,
    `gh api repos/o/r/pulls/12`,
    `gh api repos/o/r/pulls/12/merge`,
    `gh api -X GET repos/o/r/pulls/12/merge`,
    `gh api -X PATCH repos/o/r/pulls/12 -f title="x (y)"`,
    `gh api graphql -f query='query { repository(owner:"o", name:"r") { pullRequest(number: 12) { mergeable merged } } }'`,
    `gh api repos/o/r/pulls --paginate | jq '.[].merged_at'`,
    `gh pr comment 12 --body-file - <<'EOF'\nReady. Run gh api -X PUT ${EP} or mergePullRequest when approved.\nEOF`,
    `gh pr comment 12 --body-file - <<'EOF'\nThis PR is ready to merge once CI is green.\nEOF`,
    `dev-tasks merge-gate evaluate 12`,
    `dev-tasks merge-gate init`,
    `dev-tasks merge-gate after-run`,
    `pnpm dev-tasks merge-gate evaluate 12 --json`,
    `grep -rn "gh api" .claude/hooks/git-guard.sh`,
    `grep -n "mergePullRequest" .claude/hooks/git-guard.sh`,
  ])("allows %j", (command) => {
    expect(runHook(command).status).toBe(0);
  });

  // Accepted parity with the `gh pr merge` rule, not a finding: text that
  // names a merge is judged like a call.
  it("judges a commit message naming a merge like a call (parity)", () => {
    const command = `git commit -m "test(merge-gate): cover gh api -X PUT ${EP} (#378)"`;
    expect(runHook(command).status).toBe(2);
    expect(runHook(command, NON_DEFAULT).status).toBe(0);
  });
});

describe("QA3 timings", () => {
  it("judges 200 chained segments with a merge at the end in under 5 s", () => {
    const chain = Array.from({ length: 199 }, () => "gh api repos/o/r/pulls/12").join(" && ");
    const result = runHook(`${chain} && gh api -X PUT ${EP}`);
    expect(result.status).toBe(2);
    expect(result.ms).toBeLessThan(5000);
  });

  it("judges a 20 KB argument in under 5 s", () => {
    const result = runHook(`gh api -X PUT ${EP} -f commit_message='${"x".repeat(20480)}'`);
    expect(result.status).toBe(2);
    expect(result.ms).toBeLessThan(5000);
  });
});

describe("QA3 must-fix Q3-1: a quoted value before the method or endpoint", () => {
  // The awk pass used to strip quotes, then cut the segment at `;`, `&`,
  // `|`, `)`, a backtick and every `gh` word, so a separator or `gh` inside
  // a quoted field value split one call in two. It now cuts only at
  // separators and `gh` command words outside quotes, and removes quotes per
  // piece. The sibling rule blocks the same shape:
  // `gh pr merge 12 --subject "feat(x): y"`.
  it("control: the sibling gh pr merge rule blocks the same shape", () => {
    expect(runHook(`gh pr merge --subject "feat(x): y" 12`).status).toBe(2);
  });
  it.each([
    `gh api -X PUT -f commit_title="feat(x): y" ${EP}`,
    `gh api ${EP} -f commit_title="feat(x): y" -X PUT`,
    `gh api ${EP} -f commit_title='feat(x): y' -X PUT`,
    `gh api ${EP} -f commit_title="feat(x): y" --method PUT`,
    `gh api ${EP} -f merge_method=squash -f commit_message="a & b" -X PUT`,
    `gh api -f title="x | y" -X PUT ${EP}`,
    `gh api -f title="a;gh" -X PUT ${EP}`,
    `gh api -X PUT -f commit_message="fix gh api stuff" ${EP}`,
  ])("Q3-1: blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA3 must-fix Q3-2: a printf or echo -e escape glued to the endpoint", () => {
  // Backslashes used to be deleted, so `merge\n` read as `mergen` and the
  // endpoint no longer matched. A `\n`, `\t`, `\r` or bare `\` escape is now
  // a word boundary. `printf`, `echo -e` and `$'...'` turn `\n` into a
  // newline, so the shell on the other end of the pipe runs the merge. The
  // sibling rule blocks `printf 'gh pr merge 12\n' | sh`.
  it("control: the sibling gh pr merge rule blocks the same shape", () => {
    expect(runHook(`printf 'gh pr merge 12\\n' | sh`).status).toBe(2);
  });
  it.each([
    `printf 'gh api -X PUT ${EP}\\n' | sh`,
    `echo -e 'gh api -X PUT ${EP}\\n' | bash`,
    `printf 'gh api -X PUT ${EP}\\ngh pr list\\n' | sh`,
  ])("Q3-2: blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA3 former limits the D-86 text backstop sees (argv lists, dot segments)", () => {
  it.each([
    `python -c 'import subprocess; subprocess.run(["gh","api","-X","PUT","${EP}"])'`,
    `node -e 'require("child_process").execFileSync("gh",["api","-X","PUT","${EP}"])'`,
    `gh api -X PUT ./${EP}`,
    `gh api -X PUT repos/o/r/pulls/12/./merge`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA3 inherent limits of a best-effort hook (reported, not fixed)", () => {
  const reason =
    "inherent limit: a chain of lookups longer than the hook timeout; branch protection is the control (AGENTS.md § Hooks)";
  it.skip.each([
    `750 chained raw merges of distinct pull requests into a non-default base: one gh pr view each (a repeated pull request is looked up once) (9.3 s with the stub), so a slow real gh passes the hook timeout and Claude Code fails open`,
  ])(`%j: ${reason}`, () => {});
});

describe("Final fix pass (D-80, D-81): quote-aware cuts and escape boundaries", () => {
  it.each([
    `gh api -X PUT repos/o/r/pulls/12/m\\erge`,
    `gh api -X PUT 'repos/o/r/pulls/12/m\\erge'`,
    `g\\h api -X PUT ${EP}`,
    `x=$(g\\h api -X PUT ${EP})`,
    `gh api -f title='a;gh api -X PUT x' ${EP}`,
    `bash -c "gh api -X PUT ${EP} -f t='feat(x): y'"`,
    `bash -c 'echo "gh api -X PUT ${EP}" | sh'`,
    `gh api -X PUT "$(echo ${EP})"`,
    `"/usr/bin/gh" api -X PUT ${EP}`,
  ])("still blocks %j (base main)", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `gh api ${EP} -f commit_title="feat(x): y" -X PUT`,
    `printf 'gh api -X PUT ${EP}\\n' | sh`,
  ])("allows the Q3 form %j into a non-default base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(0);
  });

  it.each([
    `gh api repos/o/r/pulls/12 -f x='y) gh' -X GET`,
    `git commit -m "fix(git-guard): cut raw API merge pieces only outside quotes (#378)"`,
  ])("allows %j", (command) => {
    expect(runHook(command).status).toBe(0);
  });

  // D-80: text naming the GraphQL merge mutation is always blocked, whatever
  // the base, because a GraphQL merge names no pull request whose base can
  // be read.
  it.each([
    `git commit -m "docs: gh api graphql with mergePullRequest is refused"`,
    `git commit -m "docs: refuse the mergePullRequest mutation over gh api graphql"`,
    `grep -rn "gh api graphql" docs | grep mergePullRequest`,
    `pnpm vitest run -t "gh api graphql mergePullRequest"`,
  ])("D-80: blocks the GraphQL merge text %j with a non-default stub base", (command) => {
    expect(runHook(command, NON_DEFAULT).status).toBe(2);
  });
});
