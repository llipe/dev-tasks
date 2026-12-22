/**
 * Closing QA for the S-007 guard under D-85 (#378).
 *
 * Scope: the last bounded fix pass (77016e1..0b6bae4) to the raw API merge
 * block in `.claude/hooks/git-guard.sh`: double-quoted regions decoded before
 * they are re-read (Q4-1), an unquoted `<` or `>` and its target dropped
 * (Q4-2), and a balanced `(...)`, `$(...)` or backtick group read as one word
 * (R4-1).
 *
 * How the rows were found: every probe the guard suites send, and the
 * verifier's r4 probe sets, were run against the hook at b5b2797, b0585c7,
 * 273573b, 0405d40 and 0b6bae4, plus an adversarial pass on the three new
 * mechanisms.
 *
 * - Regression rows are forms some earlier hook blocked that 0b6bae4
 *   allowed, and that no recorded exception (D-81, or a non-default base an
 *   older hook failed closed on) covers. Each one names the versions that
 *   blocked it. Real bash runs every one of them as
 *   `gh api -X PUT repos/o/r/pulls/12/merge` (checked with a stub `gh` that
 *   prints its argv). They were `it.fails` at 0b6bae4; the D-86 text
 *   backstop blocks them all, so they are plain `it` rows now.
 * - Limit rows are bypasses no version ever blocked. The D-86 backstop
 *   catches five of them (plain `it`); the one it cannot see stays `it.skip`
 *   as a documented limit.
 * - Plain `it` rows pin forms of the three new mechanisms the guard blocks
 *   or allows correctly today, and normal work that must not be blocked.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa5-"));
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

// --- Regressions under D-85: earlier hooks blocked, 0b6bae4 allowed (D-86) --
// [command, env, versions that blocked it]
const REGRESSIONS: [string, Env, string][] = [
  // Q4-2 drops a redirection and its target. An empty here-string word (`''`
  // or `""`) leaves nothing for the target, so the next real word (the
  // endpoint, the method flag, `api`, `graphql` or `gh` itself) is dropped.
  [`gh api -X PUT <<<'' ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh api -X PUT <<<"" ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh api -X PUT <<< '' ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh api -X PUT -f merge_method=squash<<<'' ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh api <<<'' -X PUT ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`<<<'' gh api -X PUT ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`true; <<<"" gh api -X PUT ${EP}`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh <<<'' api -X PUT ${EP}`, {}, "b0585c7, 273573b, 0405d40"],
  [`gh api <<<'' graphql -f query='${MUT}'`, NB, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh <<<'' api graphql -f query='${MUT}'`, NB, "b0585c7, 273573b, 0405d40"],
  // R4-1 reads a balanced group as one unknown word. When the group holds the
  // whole endpoint as literal text, the endpoint the older hooks read is gone.
  // AGENTS.md lists "an endpoint produced by another command" as a limit;
  // older hooks still blocked these because the literal text was visible.
  [`gh api -X PUT $(echo ${EP})`, {}, "b5b2797, b0585c7, 273573b, 0405d40"],
  [`gh api -X PUT \`echo ${EP}\``, {}, "b5b2797, b0585c7"],
  [`x=$(gh api -X PUT \`echo ${EP}\`)`, {}, "b5b2797"],
];

describe("QA5 regressions under D-85 (blocked by an earlier hook, allowed at 0b6bae4, blocked again by D-86)", () => {
  REGRESSIONS.forEach(([command, env, versions]) => {
    it(`blocks ${JSON.stringify(command)} (blocked by ${versions})`, () => {
      expect(runHook(command, env).status).toBe(2);
    });
  });
});

// --- Bypasses no version ever blocked that the D-86 backstop now catches ---
const CAUGHT_LIMITS: [string, string][] = [
  [`gh api -X PUT >| x ${EP}`, "a `>|` redirection is cut at `|` as a pipe"],
  [`gh api -X 2>/dev/null PUT ${EP}`, "a redirection between `-X` and its method"],
  [`gh api -X <<<'' PUT ${EP}`, "an empty here-string between `-X` and its method"],
  [`gh api -X $(echo PUT) ${EP}`, "a method produced by a command substitution"],
  [
    `gh api -X PUT repos/o/r/pulls/12/$(echo merge)`,
    "an endpoint suffix produced by a command substitution",
  ],
];

describe("QA5 former limits the D-86 backstop catches", () => {
  CAUGHT_LIMITS.forEach(([command, why]) => {
    it(`blocks ${JSON.stringify(command)} (${why})`, () => {
      expect(runHook(command).status).toBe(2);
    });
  });
});

// --- Bypasses no version ever blocked: documented limits (D-85) ----------
// The D-86 backstop reads `gh api` merges only; this one is a `gh pr merge`.
const LIMITS: [string, string][] = [
  [`gh <<<'' pr merge 12`, "an empty here-string between `gh` and `pr merge`"],
];

describe("QA5 documented limits (D-85)", () => {
  LIMITS.forEach(([command, why]) => {
    it.skip(`documented limit (D-85): ${JSON.stringify(command)} is allowed: ${why}`, () => {
      expect(runHook(command).status).toBe(2);
    });
  });
});

// --- The three new mechanisms: forms the guard blocks today -------------------
const BLOCK: [string, Env?][] = [
  // `>` inside quotes, redirections around the call (Q4-2)
  [`gh api -X PUT -f t="a > b" ${EP}`],
  [`gh api -f t="x>" -X PUT ${EP}`],
  [`bash -c "gh api -X PUT ${EP} > /dev/null"`],
  [`gh api -X PUT 2>/dev/null ${EP}`],
  [`gh api -X PUT 2> /dev/null ${EP}`],
  [`gh api -X PUT 2>&1 ${EP}`],
  [`gh api -X PUT &>/dev/null ${EP}`],
  [`gh api -X PUT 3<&0 ${EP}`],
  [`>out gh api -X PUT ${EP}`],
  [`2>/dev/null gh api -X PUT ${EP}`],
  [`gh 2>/dev/null api -X PUT ${EP}`],
  [`gh pr merge 2>/dev/null 12`],
  // here-strings with a non-empty word
  [`bash <<< "gh api -X PUT ${EP}"`],
  [`sh <<<'gh api -X PUT ${EP}'`],
  [`gh api -X PUT <<< x ${EP}`],
  [`gh api -X PUT <<<$'' ${EP}`],
  [`bash -c "gh api -X PUT <<<'' ${EP}"`],
  [`gh pr merge <<<'' 12`],
  // unbalanced parentheses and backticks
  [`gh api -X PUT ${EP} )`],
  [`(gh api -X PUT ${EP}`],
  [`x=$(echo a)) ; gh api -X PUT ${EP}`],
  [`(echo a; (gh api -X PUT ${EP})`],
  ["echo `a; gh api -X PUT " + EP],
  [`gh api -f a='(' -X PUT ${EP} -f b=')'`],
  // `$(` inside double quotes inside `bash -c` (Q4-1)
  [`bash -c "echo \\"\\$(gh api -X PUT ${EP})\\""`],
  [`echo "$(gh api -X PUT ${EP})"`],
  [`bash -c "echo \\"\\$(echo ')')\\"; gh api -X PUT ${EP}"`],
  [`bash -c "echo \\\\'; gh api -X PUT ${EP}; echo \\\\'"`],
  [`bash -c "gh api -X PUT \\"repos/o/r/pulls/12/merge\\""`],
  // a backtick inside `$(...)` (R4-1)
  ["x=$(echo `gh api -X PUT " + EP + "`)"],
  ["x=$(gh api -X PUT -f sha=`git rev-parse HEAD` " + EP + ")"],
  ["echo `echo $(gh api -X PUT " + EP + ")`"],
  // arithmetic around the PR number fails closed
  [`gh api -X PUT repos/o/r/pulls/$((11+1))/merge`],
  [`gh api -X PUT "repos/o/r/pulls/$((12))/merge"`],
  [`bash -c 'gh api -X PUT repos/o/r/pulls/$((12))/merge'`],
  [`(( x = 1 )) && gh api -X PUT ${EP}`],
  // process substitution that holds the call
  [`cat <(gh api -X PUT ${EP})`],
  [`echo x > >(gh api -X PUT ${EP})`],
  [`cat < <(gh api -X PUT ${EP})`],
  [`source <(echo 'gh api -X PUT ${EP}')`],
  [`bash -c "cat <(gh api -X PUT ${EP})"`],
  // GraphQL with the new mechanisms
  [`gh api graphql -f query='${MUT}' 2>/dev/null`, NB],
  [`gh api graphql <<<'' -f query='${MUT}'`, NB],
  [`x=$(gh api graphql -f query='${MUT}')`, NB],
];

describe("QA5 new-mechanism forms the guard blocks", () => {
  BLOCK.forEach(([command, env]) => {
    it(`blocks ${JSON.stringify(command)}${env ? ` with ${JSON.stringify(env)}` : ""}`, () => {
      expect(runHook(command, env).status).toBe(2);
    });
  });
});

// --- Normal work that must stay allowed --------------------------------------
const ALLOW: [string, Env?][] = [
  ["pnpm run test > out.log 2>&1"],
  [`bash -c "pnpm run lint && pnpm run test"`],
  [`git commit -m "fix(x): handle (a) > b and \\$(c) text (#378)"`],
  [`git commit -m 'fix(x): keep $(foo) and a > b literal (#378)'`],
  ['git commit -m "docs: `x` and (y) > z"'],
  ["gh api repos/o/r/pulls/12 > pr.json"],
  ["gh api repos/o/r/pulls/12/merge 2>/dev/null"],
  ["gh api -X GET repos/o/r/pulls/12/merge > m.json 2>&1"],
  ["gh api repos/o/r/pulls/12 --jq .base.ref < /dev/null"],
  ["gh api graphql -f query='query { viewer { login } }' > me.json"],
  ["gh api -X PUT repos/o/r/pulls/12/update-branch > out.json 2>&1"],
  ["dev-tasks merge-gate evaluate 12"],
  ["dev-tasks merge-gate init"],
  [
    "dev-tasks merge-gate after-run --run-url https://github.com/o/r/actions/runs/1 > gate.log 2>&1",
  ],
  ["pnpm exec dev-tasks merge-gate evaluate 12 --json | jq ."],
  [`cat > notes.md <<'EOF'\ngh api -X PUT ${EP}\nx=$(gh api -X PUT ${EP})\n(gh pr merge 12)\nEOF`],
  [
    `gh pr create --title "feat(x): y" --body-file - <<'EOF'\nWe refuse gh api -X PUT ${EP} > here.\nEOF`,
  ],
  [
    `git commit -F - <<'EOF'\nfix(git-guard): drop > and its target (#378)\n\nx=$(gh api ...) is judged.\nEOF`,
  ],
  ["(cd core && pnpm run typecheck) > tc.log"],
  [`x=$(git rev-parse HEAD) && echo "$x" > sha.txt`],
  [`echo "$(date) > start" >> run.log`],
  ["for f in $(ls test/unit); do echo $f; done > list.txt"],
  [`gh api -X PUT <<<'' ${EP}`, NB],
  [`cat <(gh api -X PUT ${EP})`, NB],
];

describe("QA5 normal work stays allowed", () => {
  ALLOW.forEach(([command, env]) => {
    it(`allows ${JSON.stringify(command)}${env ? ` with ${JSON.stringify(env)}` : ""}`, () => {
      const result = runHook(command, env);
      expect(result.status, result.stderr).toBe(0);
    });
  });
});
