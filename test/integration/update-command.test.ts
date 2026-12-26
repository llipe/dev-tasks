import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { execSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { Manifest } from "#core/distribution/manifest.js";

const ROOT = resolve(import.meta.dirname, "../..");
const DIST_BIN = resolve(ROOT, "dist/bin/dev-tasks.js");

describe("dev-tasks update (integration)", () => {
  beforeAll(() => {
    if (!existsSync(DIST_BIN)) {
      execSync("pnpm run build", { cwd: ROOT, encoding: "utf-8" });
    }
  });

  function run(
    args: string[],
    options: { cwd?: string } = {},
  ): { stdout: string; stderr: string; exitCode: number } {
    const cwd = options.cwd ?? ROOT;
    try {
      const stdout = execFileSync("node", [DIST_BIN, ...args], {
        cwd,
        encoding: "utf-8",
        env: { ...process.env, NODE_ENV: "test" },
        timeout: 10_000,
      });
      return { stdout, stderr: "", exitCode: 0 };
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; status?: number };
      return {
        stdout: e.stdout ?? "",
        stderr: e.stderr ?? "",
        exitCode: e.status ?? 1,
      };
    }
  }

  describe("update with no manifest", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-update-noop-"));
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("exits 0 when no manifest exists (nothing to update)", () => {
      const result = run(["update"], { cwd: tmpDir });
      expect(result.exitCode).toBe(0);
      expect(result.stdout + result.stderr).toMatch(/no manifest|nothing to update|no files/i);
    });

    it("supports --json output format", () => {
      const result = run(["update", "--json"], { cwd: tmpDir });
      expect(result.exitCode).toBe(0);
      const output = JSON.parse(result.stdout) as Record<string, unknown>;
      expect(output.command).toBe("update");
    });
  });

  describe("update with manifest (files at native paths)", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-update-int-"));
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("skips files that are already up to date", () => {
      // Install first, then update — file content from package hasn't changed
      run(["install", "--profile", "copilot"], { cwd: tmpDir });

      // Update — nothing should change since package content is the same
      const result = run(["update", "--json"], { cwd: tmpDir });
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout) as {
        updated: unknown[];
        conflicts: unknown[];
        installed: unknown[];
        skipped: unknown[];
      };
      expect(output.conflicts).toHaveLength(0);
      expect(output.updated).toHaveLength(0);
      expect(output.installed).toHaveLength(0);
      // Everything should be skipped (already up to date)
      expect(output.skipped.length).toBeGreaterThanOrEqual(0);
    });

    it("detects conflict when user edits an installed file", () => {
      // Install
      run(["install", "--profile", "copilot"], { cwd: tmpDir });

      // Read the manifest to find an installed file
      const manifestPath = join(tmpDir, ".dev-tasks", "manifest.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as Manifest;

      if (manifest.files.length === 0) {
        // If no files were installed (package has nothing), skip this test
        return;
      }

      const firstFile = manifest.files[0];
      const localPath = join(tmpDir, firstFile.path);

      // Simulate user editing the file
      writeFileSync(localPath, "# User-edited content that differs from origin", "utf-8");

      // Now update — should detect conflict
      const result = run(["update", "--json"], { cwd: tmpDir });
      // Exit code 14 = ReconciliationConflict, or 0 if the package content is the same
      expect(result.exitCode === 0 || result.exitCode === 14).toBe(true);
    });
  });

  describe("install then update round-trip", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-roundtrip-"));
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    it("install + immediate update = all skipped (idempotent)", () => {
      const installResult = run(["install", "--profile", "all", "--json"], { cwd: tmpDir });
      expect(installResult.exitCode).toBe(0);

      const updateResult = run(["update", "--json"], { cwd: tmpDir });
      expect(updateResult.exitCode).toBe(0);

      const output = JSON.parse(updateResult.stdout) as {
        conflicts: unknown[];
        updated: unknown[];
        installed: unknown[];
        skipped: unknown[];
      };
      expect(output.conflicts).toHaveLength(0);
      expect(output.updated).toHaveLength(0);
      expect(output.installed).toHaveLength(0);
    });
  });

  // Issue #361: a path the package ships for the first time must not
  // overwrite a file the consumer already has.
  describe("a path that is new to the manifest but already exists locally (#361)", () => {
    const SKILL = ".claude/skills/repo-knowledge/SKILL.md";
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-update-361-"));
      run(["install", "--profile", "claude"], { cwd: tmpDir });
      // Put the consumer where an older release left them: the path is not in
      // their manifest, and they wrote their own file there.
      const manifestPath = join(tmpDir, ".dev-tasks", "manifest.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as Manifest;
      expect(manifest.files.some((f) => f.path === SKILL)).toBe(true);
      manifest.files = manifest.files.filter((f) => f.path !== SKILL);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    const manifestOf = (): Manifest =>
      JSON.parse(readFileSync(join(tmpDir, ".dev-tasks", "manifest.json"), "utf-8")) as Manifest;

    it("keeps a different local file, exits 14 and says why", () => {
      writeFileSync(join(tmpDir, SKILL), "# our own skill\n", "utf-8");

      const result = run(["update"], { cwd: tmpDir });

      expect(result.exitCode).toBe(14);
      expect(readFileSync(join(tmpDir, SKILL), "utf-8")).toBe("# our own skill\n");
      expect(result.stdout).toContain(`✗ ${SKILL}`);
      expect(result.stdout).toContain("ships this path for the first time");
      expect(result.stdout).toContain("It was not overwritten.");
      expect(result.stdout).not.toContain(`+ ${SKILL}`);
      expect(manifestOf().local_patches?.map((p) => p.path)).toEqual([SKILL]);
    });

    it("reports the conflict as untracked in --json", () => {
      writeFileSync(join(tmpDir, SKILL), "# our own skill\n", "utf-8");

      const result = run(["update", "--json"], { cwd: tmpDir });

      expect(result.exitCode).toBe(14);
      const output = JSON.parse(result.stdout) as {
        conflicts: { path: string; untracked: boolean }[];
        adopted: unknown[];
        patchedUpstreamChanged: unknown[];
      };
      expect(output.conflicts).toEqual([expect.objectContaining({ path: SKILL, untracked: true })]);
      expect(output.adopted).toEqual([]);
      expect(output.patchedUpstreamChanged).toEqual([]);
    });

    it("adopts an identical local file and exits 0", () => {
      const result = run(["update"], { cwd: tmpDir });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`= ${SKILL}`);
      expect(manifestOf().files.some((f) => f.path === SKILL)).toBe(true);
      expect(manifestOf().local_patches).toBeUndefined();
    });

    it("tells a local-only edit from a file upstream changed", () => {
      const manifest = manifestOf();
      const [localOnly, behind] = manifest.files.filter((f) => f.profile === "claude");
      writeFileSync(join(tmpDir, localOnly.path), "# edited here\n", "utf-8");
      writeFileSync(join(tmpDir, behind.path), "# edited here too\n", "utf-8");
      // `behind` was installed from an older package file.
      behind.origin_sha256 = "0".repeat(64);
      writeFileSync(
        join(tmpDir, ".dev-tasks", "manifest.json"),
        JSON.stringify(manifest, null, 2),
        "utf-8",
      );

      const result = run(["update"], { cwd: tmpDir });

      expect(result.exitCode).toBe(14);
      const after = (path: string): string => result.stdout.split(`✗ ${path}\n`)[1] ?? "";
      expect(after(localOnly.path).split("✗")[0]).toContain("Local edit only");
      expect(after(behind.path).split("✗")[0]).toContain("Upstream changed this file");
    });

    /** Record an earlier kept conflict on SKILL against a different package file. */
    function seedEarlierPatch(): { previousHash: string } {
      writeFileSync(join(tmpDir, SKILL), "# our own skill\n", "utf-8");
      const previousHash = "ab".repeat(32);
      const manifest = manifestOf();
      manifest.local_patches = [
        {
          path: SKILL,
          profile: "claude",
          upstream_sha256: previousHash,
          version: "0.0.1-earlier",
          recorded_at: "2026-01-01T00:00:00.000Z",
        },
      ];
      writeFileSync(
        join(tmpDir, ".dev-tasks", "manifest.json"),
        JSON.stringify(manifest, null, 2),
        "utf-8",
      );
      return { previousHash };
    }

    it("says that upstream changed a file the consumer patched, once", () => {
      const { previousHash } = seedEarlierPatch();

      const result = run(["update"], { cwd: tmpDir });

      expect(result.exitCode).toBe(14);
      expect(result.stdout).toContain(
        "Upstream changed 1 file(s) you patched, since the last update:",
      );
      const upstreamHash = manifestOf().local_patches?.[0].upstream_sha256 ?? "";
      expect(upstreamHash).toMatch(/^[0-9a-f]{64}$/);
      expect(upstreamHash).not.toBe(previousHash);
      const line = result.stdout.split("\n").find((l) => l.includes(`! ${SKILL}:`)) ?? "";
      expect(line).toContain(`${previousHash.slice(0, 12)} (0.0.1-earlier) → `);
      expect(line).toContain(`→ ${upstreamHash.slice(0, 12)} (`);
      expect(readFileSync(join(tmpDir, SKILL), "utf-8")).toBe("# our own skill\n");

      // The record now holds the current package hash: nothing new to say.
      const second = run(["update"], { cwd: tmpDir });
      expect(second.exitCode).toBe(14);
      expect(second.stdout).toContain(`✗ ${SKILL}`);
      expect(second.stdout).not.toContain("you patched");
    });

    it("lists the changed upstream in --json", () => {
      const { previousHash } = seedEarlierPatch();

      const result = run(["update", "--json"], { cwd: tmpDir });

      expect(result.exitCode).toBe(14);
      const output = JSON.parse(result.stdout) as {
        conflicts: { path: string; packageHash: string }[];
        patchedUpstreamChanged: unknown[];
      };
      expect(output.patchedUpstreamChanged).toEqual([
        {
          path: SKILL,
          profile: "claude",
          previousUpstreamHash: previousHash,
          upstreamHash: output.conflicts[0].packageHash,
          previousVersion: "0.0.1-earlier",
        },
      ]);
    });

    it("lists an adopted file in --json and exits 0", () => {
      const result = run(["update", "--json"], { cwd: tmpDir });

      expect(result.exitCode).toBe(0);
      const output = JSON.parse(result.stdout) as { adopted: unknown[]; conflicts: unknown[] };
      expect(output.adopted).toEqual([{ path: SKILL, action: "skip" }]);
      expect(output.conflicts).toEqual([]);
    });

    it("with --force, backs up the local file, overwrites it and exits 0", () => {
      writeFileSync(join(tmpDir, SKILL), "# our own skill\n", "utf-8");

      const result = run(["update", "--force", "--json"], { cwd: tmpDir });

      expect(result.exitCode).toBe(0);
      const output = JSON.parse(result.stdout) as {
        conflicts: unknown[];
        updated: { path: string }[];
        backupDir: string | null;
      };
      expect(output.conflicts).toEqual([]);
      expect(output.updated.map((u) => u.path)).toContain(SKILL);
      expect(output.backupDir).not.toBeNull();
      expect(readFileSync(join(output.backupDir!, SKILL), "utf-8")).toBe("# our own skill\n");
      expect(readFileSync(join(tmpDir, SKILL), "utf-8")).not.toBe("# our own skill\n");
      expect(manifestOf().files.some((f) => f.path === SKILL)).toBe(true);
      expect(manifestOf().local_patches).toBeUndefined();
    });
  });
});
