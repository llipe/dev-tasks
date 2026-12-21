/**
 * S-001 AC-1, AC-2, AC-7 at Layer 2 (D-38, D-46): the real binary runs
 * `dev-tasks merge-gate init` in an empty temporary directory, with a fake
 * `gh` that logs every call placed alone on a purpose-built `PATH`.
 * MC-1 to MC-6 and MC-8 of `workstream/test-plan-merge-gate-release-1.md`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseRules } from "#core/merge-gate/rules.js";

vi.setConfig({ testTimeout: 120_000 });

const ROOT = resolve(import.meta.dirname, "../../..");
const TSX_CLI = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");
const BIN = resolve(ROOT, "bin/dev-tasks.ts");
const RULES = ".dev-tasks/merge-gate.json";

/** Specification §5.1, written here by hand: what `init` must write (MC-1). */
const SPEC_OBJECT = {
  version: 1,
  doors: {
    documentation: {
      mode: "off",
      include: ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"],
    },
    standard: { mode: "off" },
  },
  always_outside: [
    "docs/runbooks/**",
    "docs/adr/**",
    "docs/tech.md",
    "docs/product.md",
    "DESIGN.md",
    "TESTING.md",
    "infra/**",
    "**/migrations/**",
  ],
  fleet_silence_minutes: 30,
  merge_hold_issue: null,
  fleet_app: null,
  reviewer_app: null,
};

let tmp: string;
let cwd: string;
let pathDir: string;
let ghLog: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-init-"));
  cwd = join(tmp, "repo");
  pathDir = join(tmp, "bin");
  ghLog = join(tmp, "gh.log");
  mkdirSync(cwd);
  mkdirSync(pathDir);
  // A fake gh that records any call: `init` must make none (MC-4).
  writeFileSync(join(pathDir, "gh"), `#!/bin/sh\necho "$@" >> '${ghLog}'\nexit 0\n`);
  chmodSync(join(pathDir, "gh"), 0o755);
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function run(args: string[], opts: { path?: string } = {}) {
  const r = spawnSync(process.execPath, [TSX_CLI, BIN, ...args], {
    cwd,
    encoding: "utf-8",
    timeout: 60_000,
    env: {
      ...process.env,
      PATH: opts.path ?? pathDir,
      TSX_TSCONFIG_PATH: resolve(ROOT, "tsconfig.json"),
    },
  });
  if (r.error !== undefined) throw r.error;
  return { stdout: r.stdout, stderr: r.stderr, exitCode: r.status ?? -1 };
}

describe("dev-tasks merge-gate init", () => {
  it("MC-1: writes the §5.1 object with two-space indentation and a final newline, and prints the setup steps", () => {
    const r = run(["merge-gate", "init"]);
    expect(r.exitCode).toBe(0);
    const text = readFileSync(join(cwd, RULES), "utf-8");
    expect(JSON.parse(text)).toEqual(SPEC_OBJECT);
    expect(text).toBe(JSON.stringify(SPEC_OBJECT, null, 2) + "\n");
    // The five steps of specification §8.9, in order.
    const steps = [
      /merge-hold issue.*pin/i,
      /label `merge-hold`/,
      /merge_hold_issue/,
      /fleet rules/i,
      /pull request/i,
    ];
    let at = 0;
    for (const step of steps) {
      const found = r.stdout.slice(at).search(step);
      expect(found, String(step)).toBeGreaterThanOrEqual(0);
      at += found + 1;
    }
    expect(readdirSync(cwd)).toEqual([".dev-tasks"]);
    expect(readdirSync(join(cwd, ".dev-tasks"))).toEqual(["merge-gate.json"]);
  });

  it("MC-8: the written file is accepted by the parser evaluate uses", () => {
    run(["merge-gate", "init"]);
    const r = parseRules(readFileSync(join(cwd, RULES), "utf-8"));
    expect(r.ok).toBe(true);
  });

  it("MC-2: a second run changes nothing and says the file exists", () => {
    run(["merge-gate", "init"]);
    const before = readFileSync(join(cwd, RULES));
    const mtime = statSync(join(cwd, RULES)).mtimeMs;
    const r = run(["merge-gate", "init"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toMatch(/already exists/);
    expect(r.stdout).toMatch(/nothing changed/i);
    expect(readFileSync(join(cwd, RULES)).equals(before)).toBe(true);
    expect(statSync(join(cwd, RULES)).mtimeMs).toBe(mtime);
  });

  it("MC-2: an edited file is left exactly as it is", () => {
    mkdirSync(join(cwd, ".dev-tasks"));
    const edited = JSON.stringify({ ...SPEC_OBJECT, merge_hold_issue: 12 }, null, 4);
    writeFileSync(join(cwd, RULES), edited);
    const r = run(["merge-gate", "init"]);
    expect(r.exitCode).toBe(0);
    expect(readFileSync(join(cwd, RULES), "utf-8")).toBe(edited);
  });

  it("MC-3: an existing invalid file is not overwritten, and its first error is named", () => {
    mkdirSync(join(cwd, ".dev-tasks"));
    writeFileSync(join(cwd, RULES), "{ not json");
    const r = run(["merge-gate", "init"]);
    expect(r.exitCode).toBe(0);
    expect(readFileSync(join(cwd, RULES), "utf-8")).toBe("{ not json");
    expect(r.stdout).toMatch(/already exists/);
    expect(r.stderr).toMatch(/not valid JSON/);
  });

  it("MC-4: makes no GitHub call, and succeeds with no gh on PATH", () => {
    expect(run(["merge-gate", "init"]).exitCode).toBe(0);
    expect(existsSync(ghLog)).toBe(false);
    rmSync(join(cwd, ".dev-tasks"), { recursive: true });
    const empty = join(tmp, "empty-bin");
    mkdirSync(empty);
    expect(run(["merge-gate", "init"], { path: empty }).exitCode).toBe(0);
    expect(existsSync(join(cwd, RULES))).toBe(true);
  });

  it.each([
    [["merge-gate", "init", "--force"], "--force"],
    [["merge-gate", "init", "--json"], "--json"],
    [["merge-gate", "init", "--repo", "a/b"], "--repo"],
    [["merge-gate", "init", "--bogus"], "--bogus"],
    [["merge-gate", "init", "extra"], "extra"],
    [["merge-gate", "frobnicate"], "frobnicate"],
    [["merge-gate", "--bogus"], "--bogus"],
    [["merge-gate"], "merge-gate"],
  ])("MC-5: %j exits 2 and leaves the directory unchanged", (args, named) => {
    const r = run(args);
    expect(r.exitCode).toBe(2);
    expect(r.stderr).toContain(named);
    expect(r.stderr).toMatch(/Usage: dev-tasks merge-gate/);
    expect(readdirSync(cwd)).toEqual([]);
    expect(existsSync(ghLog)).toBe(false);
  });

  it("MC-6: --help lists the merge-gate command and its init verb", () => {
    const r = run(["--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stderr).toMatch(/^\s+merge-gate\s/m);
    expect(r.stderr).toMatch(/merge-gate init/);
  });
});
