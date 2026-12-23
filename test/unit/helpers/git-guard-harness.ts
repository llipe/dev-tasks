/**
 * Shared harness for the git-guard merge-gate suites
 * (`test/unit/git-guard-merge-gate*.test.ts`).
 *
 * `useGuardRepo(prefix)` registers a `beforeAll` that builds a bare origin
 * and a clone checked out on `issue/12-x`, with `origin/HEAD` set to `main`,
 * and an `afterAll` that removes it. The returned runners spawn
 * `bash .claude/hooks/git-guard.sh` in that clone with the JSON payload on
 * stdin, `PATH` led by the stub bin in `test/fixtures/git-guard/bin`, and
 * `GIT_GUARD_STUB_PR_BASE=main` unless the caller's env overrides it. No call
 * reaches GitHub and nothing is merged.
 *
 * This file is not collected as a suite: vitest includes `test/**\/*.test.ts`
 * only.
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, resolve } from "node:path";
import { afterAll, beforeAll } from "vitest";

const ROOT = resolve(__dirname, "../../..");
const HOOK = resolve(ROOT, ".claude/hooks/git-guard.sh");
const STUB_BIN = resolve(ROOT, "test/fixtures/git-guard/bin");

export type GuardEnv = Record<string, string>;

export interface HookResult {
  status: number;
  stderr: string;
  /** Wall-clock milliseconds the hook took. */
  ms: number;
}

export interface AsyncHookResult {
  status: number | null;
  stderr: string;
}

export interface GuardRepo {
  /** The clone the hook runs in; set once the `beforeAll` has run. */
  cloneDir: () => string;
  /** Runs the hook on an arbitrary JSON payload. */
  runPayload: (payload: unknown, env?: GuardEnv) => HookResult;
  /** Runs the hook on a `Bash` tool call with `command`. */
  runHook: (command: string, env?: GuardEnv) => HookResult;
  /** `runHook` without blocking the event loop, for suites that run rows in parallel. */
  runHookAsync: (command: string, env?: GuardEnv) => Promise<AsyncHookResult>;
}

function git(args: string[], cwd: string): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf-8" }); // NOSONAR: test-only temp repository
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

function hookEnv(env: GuardEnv): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: `${STUB_BIN}${delimiter}${process.env.PATH ?? ""}`,
    GIT_GUARD_STUB_PR_BASE: "main",
    ...env,
  };
}

function bashPayload(command: string): string {
  return JSON.stringify({ tool_name: "Bash", tool_input: { command } });
}

/** Registers the test repository's `beforeAll`/`afterAll` and returns runners bound to it. */
export function useGuardRepo(prefix: string): GuardRepo {
  let repoRoot = "";
  let cloneDir = "";

  beforeAll(() => {
    repoRoot = mkdtempSync(resolve(tmpdir(), prefix));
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
    if (repoRoot) rmSync(repoRoot, { recursive: true, force: true });
  });

  function runPayloadText(input: string, env: GuardEnv): HookResult {
    const start = Date.now();
    // The hook runs with the stub `gh` first on PATH on purpose (test/fixtures/git-guard/bin).
    const options = { input, encoding: "utf-8" as const, cwd: cloneDir, env: hookEnv(env) };
    const result = spawnSync("bash", [HOOK], options); // NOSONAR: stub gh on PATH by design
    return { status: result.status ?? -1, stderr: result.stderr ?? "", ms: Date.now() - start };
  }

  return {
    cloneDir: () => cloneDir,
    runPayload: (payload, env = {}) => runPayloadText(JSON.stringify(payload), env),
    runHook: (command, env = {}) => runPayloadText(bashPayload(command), env),
    runHookAsync: (command, env = {}) =>
      new Promise((done) => {
        const child = spawn("bash", [HOOK], { cwd: cloneDir, env: hookEnv(env) }); // NOSONAR: stub gh on PATH by design
        let stderr = "";
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.stdout.resume();
        child.on("close", (status) => done({ status, stderr }));
        child.stdin.end(bashPayload(command));
      }),
  };
}
