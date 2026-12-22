/**
 * QA gap tests for the S-007 (#378) raw API merge block in the Claude Code
 * `git-guard` (D-57). They add to `git-guard-merge-gate.test.ts` the bypass
 * probes of the qa-engineer gap analysis: flag spellings and positions, URL
 * forms, chains, wrappers, continuations, heredocs that run, base resolution
 * per pull request, and the fail-closed paths.
 *
 * Three kinds of case:
 * - `it`: the guard behaves as D-57 asks today.
 * - The must-fix findings F-1 to F-6 were kept as `it.fails` repros and are
 *   now fixed: each is a form the guard's own design claims to cover (a
 *   sibling rule blocks it, or the header names it).
 * - `it.skip` with a reason: an inherent limit of a best-effort, local,
 *   pattern-matching hook (AGENTS.md § Hooks: "Hooks are advisory, not the
 *   gate"). Branch protection is the control; these are reported, not fixed.
 *
 * `gh` is the stub in test/fixtures/git-guard/bin; no call reaches GitHub
 * and nothing is merged. Each test runs inside a throwaway repository whose
 * default branch is `main`.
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
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-qa-"));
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
/** The mutation without inner double quotes, so it can sit inside `bash -c "..."`. */
const PLAIN_MUTATION = `'mutation { mergePullRequest(input: {}) { clientMutationId } }'`;
const MUTATION = `'mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`;

describe("QA: REST merge forms the guard blocks (base main)", () => {
  it.each([
    // method spellings and positions
    `gh api --method=put ${EP}`,
    `gh api --method put ${EP}`,
    `gh api -XPut ${EP}`,
    `gh api -X 'PUT' ${EP}`,
    `gh api -X P''UT ${EP}`,
    `gh api ${EP} --method=PUT -f merge_method=squash`,
    `gh api -X PUT ${EP} -f merge_method=squash -f sha=abc`,
    `gh api -X PUT -- ${EP}`,
    `gh api -X GET ${EP} -X PUT`,
    // endpoint forms
    `gh api -X PUT https://ghe.example.com/api/v3/${EP}`,
    `gh api -X PUT ${EP}/`,
    `gh api -X PUT /${EP}?a=1#x`,
    `gh api -X PUT 're''pos/o/r/pulls/12/merge'`,
    `gh api -X PUT "repos/$OWNER/r/pulls/12/merge"`,
    `gh api --method PUT --hostname ghe.example.com ${EP}`,
    // --input
    `gh api -X PUT ${EP} --input body.json`,
    `gh api --input body.json -X PUT ${EP}`,
    `echo '{}' | gh api -X PUT ${EP} --input -`,
    // chains and grouping
    `true; gh api -X PUT ${EP}`,
    `false || gh api -X PUT ${EP}`,
    `gh api -X PUT ${EP} | cat`,
    `gh api -X PUT ${EP} &`,
    `(gh api -X PUT ${EP})`,
    `{ gh api -X PUT ${EP}; }`,
    `if true; then gh api -X PUT ${EP}; fi`,
    // wrappers that keep gh as a plain word
    `env gh api -X PUT ${EP}`,
    `env GH_TOKEN=x gh api -X PUT ${EP}`,
    `GH_HOST=github.com gh api -X PUT ${EP}`,
    `command gh api -X PUT ${EP}`,
    `/usr/bin/gh api -X PUT ${EP}`,
    // backslash continuation
    `gh api -X PUT \\\n  ${EP}`,
    `gh api \\\n  -X PUT \\\n  ${EP}`,
    // a heredoc that runs
    `bash <<'EOF'\ngh api -X PUT ${EP}\nEOF`,
    `bash <<EOF\ngh api -X PUT ${EP}\nEOF`,
    // quoted values with spaces or apostrophes do not split the segment
    `gh api -X PUT ${EP} -f commit_title='a b'`,
    `gh api -X PUT ${EP} -f commit_message="it's merged"`,
  ])("blocks %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });
});

describe("QA: base resolution and fail-closed", () => {
  it("an empty base from gh pr view fails closed", () => {
    const { status, stderr } = runHook(`gh api -X PUT ${EP}`, { GIT_GUARD_STUB_PR_BASE: "" });
    expect(status).toBe(2);
    expect(stderr).toContain("fail-closed");
  });

  it("a gh pr view failure fails closed even when the stub would answer a non-default base", () => {
    const { status } = runHook(`gh api -X PUT ${EP}`, {
      GIT_GUARD_STUB_PR_BASE: "integration/x",
      GIT_GUARD_STUB_PR_BASE_EXIT: "1",
    });
    expect(status).toBe(2);
  });

  it("each merge in a chain is resolved by its own number: the second targets main", () => {
    const { status } = runHook(`gh api -X PUT ${EP} && gh api -X PUT repos/o/r/pulls/13/merge`, {
      GIT_GUARD_STUB_PR_BASE: "integration/x",
      GIT_GUARD_STUB_PR_BASE_FOR_13: "main",
    });
    expect(status).toBe(2);
  });

  it("the named pull request's non-default base is allowed even when the current branch's PR targets main", () => {
    const { status, stderr } = runHook("gh api -X PUT repos/o/r/pulls/13/merge", {
      GIT_GUARD_STUB_PR_BASE: "main",
      GIT_GUARD_STUB_PR_BASE_FOR_13: "integration/x",
    });
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });

  it("a gh that drains stdin does not swallow the rest of the segment list", () => {
    const { status } = runHook("gh api -X PUT repos/o/r/pulls/13/merge", {
      GIT_GUARD_STUB_DRAIN_STDIN: "1",
      GIT_GUARD_STUB_PR_BASE_FOR_13: "main",
    });
    expect(status).toBe(2);
  });
});

describe("QA: forms the guard allows", () => {
  it.each([
    // gh sends a GET here, but the guard counts any PUT on a merge endpoint
    // (D-87), so only a non-default base is allowed; the main base blocks below
    [`gh api -X PUT ${EP} -X GET`, { GIT_GUARD_STUB_PR_BASE: "integration/x" }],
    [`gh api -X PUT repos/o/r/pulls/12/update-branch`, {}],
    [`cat <<'EOF'\ngh api -X PUT ${EP}\nEOF`, {}],
    [`gh pr comment 5 --body-file - <<'EOF'\ngh api graphql -f query=${MUTATION}\nEOF`, {}],
    [`echo 'mergePullRequest' && gh api graphql -f query='query { viewer { login } }'`, {}],
    [`dev-tasks merge-gate evaluate 12 && gh pr view 12`, {}],
  ] as [string, Record<string, string>][])("allows %j", (command, env) => {
    const { status, stderr } = runHook(command, env);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});

describe("QA: a later method does not override a PUT (D-87)", () => {
  it("blocks a later GET on a merge endpoint when the pull request targets main", () => {
    expect(runHook(`gh api -X PUT ${EP} -X GET`).status).toBe(2);
  });
});

describe("QA: GraphQL merge forms the guard blocks (fail closed)", () => {
  it.each([
    `gh api -X POST graphql -f query=${MUTATION}`,
    `gh api graphql --input - <<EOF\n{"query":"mutation { mergePullRequest(input: {pullRequestId: \\"PR_x\\"}) { clientMutationId } }"}\nEOF`,
    `true && gh api graphql -f query=${MUTATION}`,
  ])("blocks %j with a non-default stub base", (command) => {
    expect(runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(2);
  });
});

describe("QA must-fix findings (fixed)", () => {
  // F-1 (high): the REST rule tokenized with xargs, so `bash -c "<cmd>"` was
  // one token and the word `api` was never seen. The guard now re-scans the
  // inner script of a shell wrapper or `eval` as its own command line.
  it("control: bash -c around gh pr merge is blocked today", () => {
    expect(runHook(`bash -c "gh pr merge 12 --merge"`).status).toBe(2);
  });
  it.each([
    `bash -c "gh api -X PUT ${EP}"`,
    `bash -c 'gh api -X PUT ${EP}'`,
    `sh -c 'gh api --method=PUT /${EP}'`,
  ])("F-1: blocks the REST merge inside %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  // F-2 (high): GraphQL is detected only by the bare `graphql` or `/graphql`
  // token. A full URL reaches the same endpoint (the REST rule accepts full
  // URLs; the header says GraphQL always fails closed).
  it.each([
    `gh api https://api.github.com/graphql -f query=${MUTATION}`,
    `gh api https://ghe.example.com/api/graphql -f query=${MUTATION}`,
  ])("F-2: blocks the GraphQL merge at a full URL %j", (command) => {
    expect(runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(2);
  });

  // F-3 (medium): combined short flags. pflag reads `-iX PUT` and `-iXPUT` as
  // `--include --method PUT`; the guard only reads a token starting `-X`.
  it.each([`gh api -iX PUT ${EP}`, `gh api -iXPUT ${EP}`])(
    "F-3: blocks the combined short flag %j",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );

  // F-4 (medium): a `#fragment` on the endpoint. gh builds the request with
  // Go's URL parser, which drops the fragment, so the call still hits
  // `.../merge`; the endpoint regex is anchored at `$` and allows only `?`.
  it.each([`gh api -X PUT ${EP}#x`, `gh api -X PUT ${EP}#`])(
    "F-4: blocks the endpoint with a fragment %j",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );

  // F-5 (medium): the GraphQL check greps the raw executed text, not the
  // shell-unquoted words, so adjacent quotes split the mutation name. The
  // REST rule unquotes (xargs) and blocks the same trick (`'re''pos/...'`).
  it.each([
    `gh api graphql -f query='mutation { merge''PullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
  ])("F-5: blocks the GraphQL mutation split by adjacent quotes %j", (command) => {
    expect(runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(2);
  });

  // F-6 (low, over-block): the GraphQL check reads the whole command, so the
  // mutation name in another segment blocks a read-only GraphQL query.
  it("F-6: allows a read-only GraphQL query chained with an unrelated mention", () => {
    const { status } = runHook(
      `gh api graphql -f query='query { viewer { login } }'; git log --grep=mergePullRequest`,
    );
    expect(status).toBe(0);
  });
});

describe("QA follow-up: wrappers, re-scanned as their own command line (F-1)", () => {
  it.each([
    `eval 'gh api -X PUT ${EP}'`,
    `eval gh api -X PUT ${EP}`,
    `zsh -c "gh api -X PUT ${EP}"`,
    `bash -lc "gh api -X PUT ${EP}"`,
    `bash -e -c "gh api -X PUT ${EP}"`,
    `sudo bash -c "gh api -X PUT ${EP}"`,
    `timeout 30 sh -c 'gh api -X PUT ${EP}'`,
    `bash -c "true;gh api -X PUT ${EP}"`,
    `bash -c "true && gh api -X PUT ${EP}"`,
    `bash -c "bash -c 'gh api -X PUT ${EP}'"`,
    `sh -c "eval 'gh api -X PUT ${EP}'"`,
    `bash -c "gh api -iX PUT ${EP}#x"`,
    `env -S 'gh api -X PUT ${EP}'`,
  ])("blocks the REST merge inside %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `bash -c "gh api graphql -f query=${PLAIN_MUTATION}"`,
    `eval "gh api graphql -f query=${PLAIN_MUTATION}"`,
    `sh -c "gh api https://api.github.com/graphql -f query=${PLAIN_MUTATION}"`,
    `bash -c "gh api graphql -f query='mutation { merge''PullRequest(input: {}) { clientMutationId } }'"`,
    `echo '{"query":"mutation { mergePullRequest(input: {}) { clientMutationId } }"}' | bash -c 'gh api graphql --input -'`,
  ])("blocks the GraphQL merge inside %j with a non-default stub base", (command) => {
    expect(runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(2);
  });

  // Fix pass 2 (#378): the block reads segment text like the `gh pr merge`
  // check, with no tokenizer and no depth limit, so an unbalanced inner
  // quote or deep nesting no longer hides the PR number: the base is
  // resolved, and only a default base is blocked.
  it("an inner script with an unbalanced quote is still read and its base resolved", () => {
    const c = `bash -c "gh api -X PUT 'repos/o/r/pulls/12/merge"`;
    expect(runHook(c).status).toBe(2);
    expect(runHook(c, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(0);
  });

  it("deep nesting is still read and its base resolved", () => {
    const c = `${"eval ".repeat(8)}gh api -X PUT ${EP}`;
    expect(runHook(c).status).toBe(2);
    expect(runHook(c, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(0);
  });

  it.each([
    [`bash -c "gh api -X PUT ${EP}"`, { GIT_GUARD_STUB_PR_BASE: "integration/x" }],
    [`bash -c "gh api -X PUT repos/o/r/pulls/12/update-branch"`, {}],
    [`bash -c "gh api graphql -f query='query { viewer { login } }'"`, {}],
    [`sh -c 'gh pr view 12'`, {}],
    [`bash -c "dev-tasks merge-gate evaluate 12"`, {}],
  ] as [string, Record<string, string>][])("allows %j", (command, env) => {
    const { status, stderr } = runHook(command, env);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});

describe("QA follow-up: flag, endpoint and quoting forms (F-2 to F-6)", () => {
  it.each([
    `gh api -X PUT ${EP}/#x`,
    `gh api -X PUT ${EP}?a=1#x`,
    `gh api -i -X PUT ${EP}`,
    `gh api -iX=PUT ${EP}`,
  ])("blocks the REST merge %j", (command) => {
    expect(runHook(command).status).toBe(2);
  });

  it.each([
    `gh api /graphql -f query=${MUTATION}`,
    `gh api https://api.github.com/graphql/ -f query=${MUTATION}`,
    `gh api graphql -f query='mutation { "merge"PullRequest(input: {}) { clientMutationId } }'`,
    `gh api graphql -f query='mutation { enable''PullRequestAutoMerge(input: {}) { clientMutationId } }'`,
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { mergePullRequest(input: {}) { clientMutationId } }"}\nEOF`,
    `Q='mutation { mergePullRequest(input: {}) { clientMutationId } }'; gh api graphql -f query="$Q"`,
  ])("blocks the GraphQL merge %j", (command) => {
    expect(runHook(command, { GIT_GUARD_STUB_PR_BASE: "integration/x" }).status).toBe(2);
  });

  it.each([
    // -f takes a value, so -fX is not the method flag
    [`gh api -fX=PUT ${EP}`, {}],
    [`gh api -iX GET ${EP}`, {}],
    [
      `gh api graphql -f query='query { viewer { login } }' && git log --grep=enablePullRequestAutoMerge`,
      {},
    ],
  ] as [string, Record<string, string>][])("allows %j", (command, env) => {
    const { status, stderr } = runHook(command, env);
    expect(stderr).toBe("");
    expect(status).toBe(0);
  });
});

describe("QA former limits the D-86 text backstop sees (the endpoint text is on the line)", () => {
  it.each([`echo ${EP} | xargs gh api -X PUT`, `E=${EP}; gh api -X PUT $E`])(
    "blocks %j",
    (command) => {
      expect(runHook(command).status).toBe(2);
    },
  );
});

describe("QA inherent limits of a best-effort hook (reported, not fixed)", () => {
  const reason =
    "inherent limit: the endpoint, method or query is not in the command text the hook reads; branch protection is the control (AGENTS.md § Hooks)";
  it.skip.each([
    `xargs gh api -X PUT < endpoints.txt`,
    `gh api graphql -F query=@merge.graphql`,
    `gh api graphql --input body.json`,
    `gh api graphql -f query="$(cat q.graphql)"`,
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { \\u006dergePullRequest(input: {}) { clientMutationId } }"}\nEOF`,
    `gh m (an alias set in an earlier command)`,
    `gh api -X PUT repos/o/r/pulls/13/../12/merge (server-side path normalisation unverified)`,
  ])(`%j: ${reason}`, () => {});
});
