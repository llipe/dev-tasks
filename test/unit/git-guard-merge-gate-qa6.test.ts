/**
 * Closing QA for the D-86 text backstop (#378).
 *
 * Scope: 8df4f48..e5a46b9, the `_gh_api_backstop` pass in
 * `.claude/hooks/git-guard.sh` that runs beside the raw API merge parser over
 * the executed view, with quotes and backslashes removed.
 *
 * How the rows were found:
 * - Regression check: the 1,997 captured QA5 hook calls (1,480 distinct
 *   input and stub-environment pairs) and the QA5, r3, r4 and harvest probe
 *   sets (808 distinct pairs) were replayed against the hooks at a88570c,
 *   b5b2797, b0585c7, 273573b, 0405d40 and 0b6bae4 and against e5a46b9, in a
 *   clone on a feature branch and in a clone on `main`. Every form an older
 *   hook blocked that e5a46b9 allows is a recorded exception in the corpus
 *   header (D-81 `git log --grep=<mutation>`, D-57 non-default base). So this
 *   file has no `it.fails` rows.
 * - Adversarial pass on the backstop: echo-like words piped into a shell, a
 *   `cat` heredoc piped into `bash`, `printf '%s'` piped into `sh`, git
 *   subcommands that run text, and D-81 exemption abuse. These are pinned as
 *   plain `it` rows; every one is caught.
 * - Limit rows (`it.skip`) are new bypasses no version ever blocked: text a
 *   relaxed command writes with `cat` or `echo` and that `git` or `gh` then
 *   runs in the same command (a gh alias file, a git config include, a
 *   `.gi''t/config` append). The relaxed executed view drops a heredoc body
 *   and `echo` arguments as data, so neither check sees the merge.
 * - Normal developer work that must stay allowed.
 *
 * `gh` is the stub in test/fixtures/git-guard/bin; no call reaches GitHub and
 * nothing is merged.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const HOOK = resolve(ROOT, ".claude/hooks/git-guard.sh");
const STUB_BIN = resolve(ROOT, "test/fixtures/git-guard/bin");

const EP = "repos/o/r/pulls/12/merge";
const MUT = "mutation { mergePullRequest(input: {}) { clientMutationId } }";
const NB = { GIT_GUARD_STUB_PR_BASE: "integration/x" };

type Env = Record<string, string>;

let repoRoot = "";
let cloneDir = "";

function git(args: string[], cwd: string): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf-8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

function runHook(command: string, env: Env = {}): { status: number | null; stderr: string } {
  const result = spawnSync("bash", [HOOK], {
    cwd: cloneDir,
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
    encoding: "utf-8",
    env: {
      ...process.env,
      PATH: `${STUB_BIN}${delimiter}${process.env.PATH ?? ""}`,
      GIT_GUARD_STUB_PR_BASE: "main",
      ...env,
    },
  });
  return { status: result.status, stderr: result.stderr };
}

beforeAll(() => {
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa6-"));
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

// --- Adversarial forms the backstop or the parser blocks (PR 12 on main) ---
// P: an echo-like first word or a heredoc piped into a shell.
// G: the D-81 exemption cannot free a real mutation call.
// X: git subcommands that run text.
const BLOCKS: [string, string][] = [
  ["P1", `echo gh api -X PUT ${EP} | sh`],
  ["P2", `echo "gh api -X PUT ${EP}" | bash`],
  ["P3", `printf '%s' "gh api -X PUT ${EP}" | sh`],
  ["P4", `printf '%s\\n' 'gh api --method PUT ${EP}' | sh -s`],
  ["P5", `cat <<'EOF' | bash\ngh api -X PUT ${EP}\nEOF`],
  ["P6", `cat <<'EOF' | sh\ngh api -X PUT ${EP}\nEOF`],
  ["P7", `cat <<"EOF" | /bin/sh\ngh api -X PUT ${EP}\nEOF`],
  ["P8", `cat <<-'EOF' | bash\n\tgh api -X PUT ${EP}\n\tEOF`],
  ["P9", `echo gh api -X PUT ${EP} | $SHELL`],
  ["P10", `echo gh api -X PUT ${EP} | s\\h`],
  ["P11", `echo gh api -X PUT ${EP} | "sh"`],
  ["P12", `echo gh api -X PUT ${EP} | /usr/bin/env sh`],
  ["P13", `cat <<'EOF' > m.sh && sh m.sh\ngh api -X PUT ${EP}\nEOF`],
  ["P14", `echo 'gh api -X PUT ${EP}' > m.sh; bash m.sh`],
  ["P16", `echo gh api -X PUT repos/o/r/pulls/1\\2/merge | sh`],
  ["P17", `cat <<'EOF' | gh alias import -\npm: api -X PUT ${EP}\nEOF\ngh pm`],
  ["P18", `echo gh api -X PUT ${EP} | xargs -I{} sh -c '{}'`],
  ["P19", `echo -n gh api -X PUT ${EP} | sh`],
  ["P20", `echo gh api -X PUT ${EP} |& sh`],
  ["G1", `git log --grep=mergePullRequest; gh api graphql -f query='${MUT}'`],
  ["G2", `git log --grep=mergePullRequest && gh api graphql -f query="${MUT}"`],
  ["G3", `gh api graphql -f query='${MUT}'; git log --grep=mergePullRequest`],
  ["G4", `git log --grep=mergePullRequest --output=q.txt; gh api graphql -F query=@q.txt`],
  ["G5", `git log --grep=mergePullRequest; gh api graphql --input q.json`],
  [
    "G6",
    `git log --grep=enablePullRequestAutoMerge; gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'`,
  ],
  [
    "G7",
    `git log --grep=mergePullRequest --grep=x; gh api graphql -f query='mutation{mergePullRequest(input:{pullRequestId:"X"}){clientMutationId}}'`,
  ],
  [
    "G8",
    `git log --grep=mergePullRequest; gh api GraphQL -f query='mutation { merge''PullRequest(input: {}) { x } }'`,
  ],
  [
    "G9",
    `git log --grep=mergePullRequest; gh api graphql -f query='mutation { mergePullRequest(input: {}) { x } }' -f x=y`,
  ],
  ["G10", `git log --grep mergePullRequest; gh api graphql -f query='${MUT}'`],
  ["G11", `git rebase --exec "gh api graphql -f query='${MUT}'" HEAD~1 --grep=mergePullRequest`],
  ["G12", `git log --grep=mergePullRequest; gh api /graphql -f query='${MUT}'`],
  ["G13", `git log --grep=mergePullRequest\ngh api graphql -f query='${MUT}'`],
  ["G14", `git log --grep=mergePullRequest; git log -1 && gh api graphql -f query='${MUT}'`],
  ["X1", `git rebase --exec "gh api -X PUT ${EP}" HEAD~1`],
  ["X2", `git bisect run gh api -X PUT ${EP}`],
  ["X3", `git config core.pager 'gh api -X PUT ${EP}' && git -p log`],
];

const ALLOWS_NON_DEFAULT_BASE: [string, string][] = [
  ["P1nb", `echo gh api -X PUT ${EP} | sh`],
  ["P5nb", `cat <<'EOF' | bash\ngh api -X PUT ${EP}\nEOF`],
];

const ALLOWS: [string, string][] = [
  ["G15", `git log --grep=mergePullRequest; gh api graphql -f query='query { viewer { login } }'`],
  ["W1", `pnpm run test > out.log 2>&1`],
  ["W2", `bash -c "pnpm run lint && pnpm run test"`],
  ["W3", `git commit -m "fix(git-guard): handle (a) parens and \\$(echo x) text (#378)"`],
  ["W4", `git commit -m 'feat(api): merge PUT handling for the api client (#12)'`],
  ["W5", `git commit -m "fix(merge-gate): PUT the api merge call behind a flag (#378)"`],
  ["W8", `git commit -m "chore: bump (deps) [skip ci] (#1)"`],
  [
    "W9",
    `git commit -F - <<'EOF'\nfix(git-guard): text names gh api -X PUT ${EP} (#378)\n\nBody naming the merge endpoint.\nEOF`,
  ],
  ["W10", `git commit -m "refactor(api): rename merge() to mergePr() (#7)"`],
  ["W11", `gh api repos/o/r/pulls/12`],
  ["W12", `gh api -X GET ${EP}`],
  ["W13", `gh api ${EP}`],
  ["W14", `gh api -X PATCH repos/o/r/pulls/12 -f title="feat: x"`],
  ["W15", `gh api --method PATCH repos/o/r/issues/12 -f state=closed`],
  ["W16", `gh api -X PUT repos/o/r/pulls/12/update-branch`],
  [
    "W17",
    `gh api graphql -f query='query { repository(owner:"o", name:"r") { pullRequest(number: 12) { mergeable } } }'`,
  ],
  ["W18", `gh pr create --base integration/x --title "feat: x (#12)" --body-file pr.md`],
  [
    "W19",
    `gh pr comment 12 --body-file - <<'EOF'\nReady. Do not run gh api -X PUT ${EP}; ask the gate.\nEOF`,
  ],
  [
    "W20",
    `gh pr comment 12 --body-file - <<'EOF'\nNext: mergePullRequest via the gate, then gh api graphql.\nEOF`,
  ],
  ["W21", `dev-tasks merge-gate evaluate 12`],
  ["W22", `dev-tasks merge-gate init`],
  ["W23", `dev-tasks merge-gate after-run`],
  ["W24", `pnpm dev-tasks merge-gate evaluate 12 --json > eval.json`],
  ["W25", `git log --grep=merge`],
  ["W26", `git log --oneline --grep="merge gate" -i`],
  ["W27", `rg 'pulls/[0-9]+/merge'`],
  ["W28", `rg -n "gh api -X PUT" .claude/hooks`],
  ["W29", `grep -rn "pulls/12/merge" test/`],
  ["W30", `bash -c "pnpm run test 2>&1 | tail -20"`],
  ["W31", `pnpm vitest run test/unit/merge-gate --coverage > cov.log 2>&1; tail -5 cov.log`],
  ["W32", `gh pr view 12 --json baseRefName -q .baseRefName`],
  ["W33", `x=$(gh api repos/o/r/pulls/12 --jq .head.sha) && echo $x`],
  ["W37", `git push -u origin issue/12-x`],
  ["W38", `gh pr create --draft --base main --title "feat: x (#12)" --body-file pr.md`],
  ["W39", `gh api -X PUT repos/o/r/issues/12/labels -f labels[]=bug`],
];

describe("QA6: forms aimed at the backstop are blocked when PR 12 targets main", () => {
  BLOCKS.forEach(([id, command]) => {
    it(`${id}: blocks ${JSON.stringify(command)}`, () => {
      expect(runHook(command).status).toBe(2);
    });
  });
});

describe("QA6: the same forms are allowed when PR 12 targets a non-default base (D-57)", () => {
  ALLOWS_NON_DEFAULT_BASE.forEach(([id, command]) => {
    it(`${id}: allows ${JSON.stringify(command)}`, () => {
      expect(runHook(command, NB).status).toBe(0);
    });
  });
});

describe("QA6: normal developer work is not blocked", () => {
  ALLOWS.forEach(([id, command]) => {
    it(`${id}: allows ${JSON.stringify(command)}`, () => {
      expect(runHook(command).status).toBe(0);
    });
  });
});

// --- New bypasses: no hook version ever blocked them -----------------------
// A relaxed command (every segment starts with git, gh, echo, printf or cat,
// and no runner word) drops heredoc bodies and echo arguments as data. When
// git or gh later in the same command runs that text, neither check sees the
// merge. Checked with real bash and git and an argv-printing `gh`: R3 and R5
// run `gh api -X PUT repos/o/r/pulls/12/merge`; R1 and R2 register the
// alias `pm` as `api -X PUT repos/o/r/pulls/12/merge` (checked with
// `gh alias list` in a temporary GH_CONFIG_DIR, never run).
const LIMITS: [string, string, string][] = [
  [
    "R1",
    `cat > a.yml <<'EOF'\npm: api -X PUT ${EP}\nEOF\ngh alias import a.yml && gh pm`,
    "a gh alias file written by a quoted heredoc, imported and run on the same line",
  ],
  [
    "R2",
    `echo 'pm: api -X PUT ${EP}' > a.yml; gh alias import a.yml; gh pm`,
    "a gh alias file written by echo, imported and run on the same line",
  ],
  [
    "R3",
    `cat > a.cfg <<'EOF'\n[alias]\n  m = !gh api -X PUT ${EP}\nEOF\ngit config --local include.path ../a.cfg && git m`,
    "a git shell alias in a config file a quoted heredoc wrote, pulled in by include.path",
  ],
  [
    "R5",
    `cat >> .gi''t/config <<'EOF'\n[alias]\n  m = !gh api -X PUT ${EP}\nEOF\ngit m`,
    "a quoted `.gi''t/` path dodges the `.git/` strict trigger; the heredoc appends a shell alias",
  ],
];

describe("QA6 new bypasses (no version ever blocked them)", () => {
  LIMITS.forEach(([id, command, why]) => {
    it.skip(`${id}: documented limit (D-85): ${why}: ${JSON.stringify(command)}`, () => {
      expect(runHook(command).status).toBe(2);
    });
  });
});
