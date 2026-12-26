/**
 * Issue #361 — edge cases of `dev-tasks update` over files the consumer
 * already has, added at the completion gate (qa-engineer).
 *
 * `distribution-update-existing-local.test.ts` covers the acceptance
 * criteria. This file covers what it leaves out: the `local_patches`
 * bookkeeping branches, the consumer-owned and `--force` combinations, and the
 * negative cases (a backup that cannot be written, a symlink that leaves the
 * repository, a tampered manifest).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { runUpdate } from "#core/distribution/update.js";
import { hashContent } from "#core/distribution/hash.js";
import type { Manifest } from "#core/distribution/manifest.js";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const TRACKED = ".claude/agents/developer.md";
const NEW_SKILL = ".claude/skills/repo-knowledge/SKILL.md";
const HOOK = ".claude/hooks/git-guard.sh";
const HOOK_ORIGIN = "#!/bin/sh\n# v1\n";
const HOOK_LOCAL = "#!/bin/sh\n# v1 plus my patch\n";

describe("core/distribution/update — existing local files, edge cases (#361)", () => {
  const tmpDirs: string[] = [];

  function tmp(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tmpDirs.push(dir);
    return dir;
  }

  function setup(): { repoRoot: string; packageRoot: string } {
    const repoRoot = tmp("dev-tasks-update-361-edge-");
    return { repoRoot, packageRoot: join(repoRoot, "__pkg__") };
  }

  afterEach(() => {
    vi.useRealTimers();
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function createFile(baseDir: string, relativePath: string, content: string): void {
    const fullPath = join(baseDir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content, "utf-8");
  }

  const manifestPath = (repoRoot: string): string => join(repoRoot, ".dev-tasks", "manifest.json");

  function writeManifestFile(repoRoot: string, manifest: Record<string, unknown>): void {
    mkdirSync(join(repoRoot, ".dev-tasks"), { recursive: true });
    writeFileSync(manifestPath(repoRoot), JSON.stringify(manifest, null, 2), "utf-8");
  }

  function readManifestFile(repoRoot: string): Manifest {
    return JSON.parse(readFileSync(manifestPath(repoRoot), "utf-8")) as Manifest;
  }

  const hookEntry = {
    path: HOOK,
    profile: "claude",
    sha256: hashContent(HOOK_ORIGIN),
    origin_sha256: hashContent(HOOK_ORIGIN),
  };

  /** A consumer on the claude profile with one tracked, unedited file. */
  function seedTracked(
    repoRoot: string,
    packageRoot: string,
    extra: { files?: object[]; local_patches?: unknown } = {},
  ): void {
    const content = "# developer";
    createFile(repoRoot, TRACKED, content);
    createFile(packageRoot, TRACKED, content);
    writeManifestFile(repoRoot, {
      version: "0.18.0",
      pinned: "0.18.0",
      installed_at: "2026-11-17T00:00:00.000Z",
      files: [
        {
          path: TRACKED,
          profile: "claude",
          sha256: hashContent(content),
          origin_sha256: hashContent(content),
        },
        ...(extra.files ?? []),
      ],
      extraction: {},
      ...(extra.local_patches === undefined ? {} : { local_patches: extra.local_patches }),
    });
  }

  const patch = (path: string, upstream: string, version = "0.18.5") => ({
    path,
    profile: "claude",
    upstream_sha256: hashContent(upstream),
    version,
    recorded_at: "2026-01-01T00:00:00.000Z",
  });

  const update = (
    repoRoot: string,
    packageRoot: string,
    version: string,
    options: { force?: boolean; consumerOwnedPaths?: string[] } = {},
  ) =>
    runUpdate({
      targetDir: repoRoot,
      sourceDir: packageRoot,
      force: options.force ?? false,
      version,
      consumerOwnedPaths: options.consumerOwnedPaths,
    });

  describe("local_patches bookkeeping", () => {
    it("keeps a record exactly as it is when a later version ships the same file", async () => {
      const { repoRoot, packageRoot } = setup();
      const shipped = "#!/bin/sh\n# v2\n";
      const recorded = patch(HOOK, shipped);
      seedTracked(repoRoot, packageRoot, { files: [hookEntry], local_patches: [recorded] });
      createFile(repoRoot, HOOK, HOOK_LOCAL);
      createFile(packageRoot, HOOK, shipped);

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts.map((f) => f.path)).toEqual([HOOK]);
      expect(result.patchedUpstreamChanged).toEqual([]);
      // Neither the version nor the time it was first recorded moves.
      expect(readManifestFile(repoRoot).local_patches).toEqual([recorded]);
    });

    it("does not rewrite the manifest when the same conflict is kept again", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot, { files: [hookEntry] });
      createFile(repoRoot, HOOK, HOOK_LOCAL);
      createFile(packageRoot, HOOK, "#!/bin/sh\n# v2\n");
      await update(repoRoot, packageRoot, "0.19.0");
      const before = readFileSync(manifestPath(repoRoot), "utf-8");

      await update(repoRoot, packageRoot, "0.19.0");

      expect(readFileSync(manifestPath(repoRoot), "utf-8")).toBe(before);
    });

    it("reports a changed upstream for a path that was never tracked", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped v1");
      await update(repoRoot, packageRoot, "0.19.0");

      createFile(packageRoot, NEW_SKILL, "shipped v2");
      const second = await update(repoRoot, packageRoot, "0.19.1");

      expect(second.patchedUpstreamChanged).toEqual([
        {
          path: NEW_SKILL,
          profile: "claude",
          previousUpstreamHash: hashContent("shipped v1"),
          upstreamHash: hashContent("shipped v2"),
          previousVersion: "0.19.0",
        },
      ]);
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("local");
      expect(readManifestFile(repoRoot).files.map((f) => f.path)).not.toContain(NEW_SKILL);
    });

    it("adopts a never-tracked file once the consumer makes it identical, and drops its record", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");
      await update(repoRoot, packageRoot, "0.19.0");
      expect(readManifestFile(repoRoot).local_patches).toHaveLength(1);

      createFile(repoRoot, NEW_SKILL, "shipped");
      const second = await update(repoRoot, packageRoot, "0.19.0");

      expect(second.conflicts).toEqual([]);
      expect(second.adopted.map((f) => f.path)).toEqual([NEW_SKILL]);
      const manifest = readManifestFile(repoRoot);
      expect(manifest.local_patches).toBeUndefined();
      expect(manifest.files.map((f) => f.path)).toContain(NEW_SKILL);
      // Adoption changes the tracked set, so the manifest moves to this version.
      expect(manifest.version).toBe("0.19.0");
    });

    it("reports only the changed file when two conflicts are kept", async () => {
      const { repoRoot, packageRoot } = setup();
      const hookShipped = "#!/bin/sh\n# v2\n";
      const unchanged = patch(HOOK, hookShipped);
      seedTracked(repoRoot, packageRoot, {
        files: [hookEntry],
        local_patches: [unchanged, patch(NEW_SKILL, "skill v1")],
      });
      createFile(repoRoot, HOOK, HOOK_LOCAL);
      createFile(packageRoot, HOOK, hookShipped);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "skill v2");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts.map((f) => f.path).sort()).toEqual([HOOK, NEW_SKILL].sort());
      expect(result.patchedUpstreamChanged).toEqual([
        {
          path: NEW_SKILL,
          profile: "claude",
          previousUpstreamHash: hashContent("skill v1"),
          upstreamHash: hashContent("skill v2"),
          previousVersion: "0.18.5",
        },
      ]);
      const patches = readManifestFile(repoRoot).local_patches ?? [];
      expect(patches.find((p) => p.path === HOOK)).toEqual(unchanged);
      expect(patches.find((p) => p.path === NEW_SKILL)).toMatchObject({
        upstream_sha256: hashContent("skill v2"),
        version: "0.19.0",
      });
      expect(patches).toHaveLength(2);
    });

    it("records a kept conflict in the same run that installs another file", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");
      const other = ".claude/skills/git-ops/SKILL.md";
      createFile(packageRoot, other, "git-ops");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.installed.map((f) => f.path)).toEqual([other]);
      expect(result.conflicts.map((f) => f.path)).toEqual([NEW_SKILL]);
      const manifest = readManifestFile(repoRoot);
      expect(manifest.version).toBe("0.19.0");
      expect(manifest.files.map((f) => f.path)).toContain(other);
      expect(manifest.files.map((f) => f.path)).not.toContain(NEW_SKILL);
      expect(manifest.local_patches?.map((p) => p.path)).toEqual([NEW_SKILL]);
    });

    it("recovers from a local_patches value that is not a list", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot, { local_patches: { [NEW_SKILL]: "nope" } });
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.patchedUpstreamChanged).toEqual([]);
      expect(readManifestFile(repoRoot).local_patches).toMatchObject([
        { path: NEW_SKILL, upstream_sha256: hashContent("shipped"), version: "0.19.0" },
      ]);
    });
  });

  describe("consumer-owned paths", () => {
    it("neither reports nor overwrites a never-tracked file under a consumer-owned prefix, even with --force", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");
      const consumerOwnedPaths = [".claude/skills/repo-knowledge/"];

      for (const force of [false, true]) {
        const result = await update(repoRoot, packageRoot, "0.19.0", { force, consumerOwnedPaths });

        expect(result.conflicts).toEqual([]);
        expect(result.updated).toEqual([]);
        expect(result.adopted).toEqual([]);
        expect(result.backupDir).toBeNull();
        expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("local");
        expect(readManifestFile(repoRoot).local_patches).toBeUndefined();
      }
    });
  });

  describe("--force", () => {
    it("backs up a tracked and a never-tracked conflict into one backup directory", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot, { files: [hookEntry] });
      createFile(repoRoot, HOOK, HOOK_LOCAL);
      createFile(packageRoot, HOOK, "#!/bin/sh\n# v2\n");
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0", { force: true });

      expect(result.conflicts).toEqual([]);
      expect(result.backupDir).not.toBeNull();
      expect(readFileSync(join(result.backupDir!, HOOK), "utf-8")).toBe(HOOK_LOCAL);
      expect(readFileSync(join(result.backupDir!, NEW_SKILL), "utf-8")).toBe("local");
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("shipped");
      const overwritten = result.updated.find((f) => f.path === NEW_SKILL);
      expect(overwritten).toMatchObject({ action: "overwrite", untracked: true });
      expect(result.updated.find((f) => f.path === HOOK)?.untracked).toBeUndefined();
    });

    /**
     * Make every backup copy fail. Only the clock is faked, so the backup
     * directory's name is known; a regular file where the backup needs a
     * directory then makes the copy fail for any user, root included.
     */
    function blockBackups(repoRoot: string): string {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-26T10:00:00.000Z"));
      const backupDir = join(repoRoot, ".dev-tasks", "backup", "2026-12-26T10-00-00.000Z");
      createFile(backupDir, ".claude", "in the way");
      return backupDir;
    }

    it("does not overwrite a never-tracked file when its backup cannot be written", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");
      const backupDir = blockBackups(repoRoot);

      // Rejecting is one acceptable outcome; reporting and moving on is another.
      await update(repoRoot, packageRoot, "0.19.0", { force: true }).catch(() => undefined);

      // The run used the blocked directory and no other, and wrote no backup,
      // so the consumer's only copy must still be there.
      expect(readdirSync(join(repoRoot, ".dev-tasks", "backup"))).toEqual([
        "2026-12-26T10-00-00.000Z",
      ]);
      expect(existsSync(join(backupDir, NEW_SKILL))).toBe(false);
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("local");
    });

    it("does not overwrite a tracked, edited file when its backup cannot be written", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot, { files: [hookEntry] });
      createFile(repoRoot, HOOK, HOOK_LOCAL);
      createFile(packageRoot, HOOK, "#!/bin/sh\n# v2\n");
      const backupDir = blockBackups(repoRoot);

      await update(repoRoot, packageRoot, "0.19.0", { force: true }).catch(() => undefined);

      expect(readdirSync(join(repoRoot, ".dev-tasks", "backup"))).toEqual([
        "2026-12-26T10-00-00.000Z",
      ]);
      expect(existsSync(join(backupDir, HOOK))).toBe(false);
      expect(readFileSync(join(repoRoot, HOOK), "utf-8")).toBe(HOOK_LOCAL);
    });
  });

  describe("path handling", () => {
    it("keeps a never-tracked symlink and the file it points to outside the repository", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      const outside = join(tmp("dev-tasks-update-361-outside-"), "shared-skill.md");
      writeFileSync(outside, "shared across repositories", "utf-8");
      mkdirSync(join(repoRoot, NEW_SKILL, ".."), { recursive: true });
      symlinkSync(outside, join(repoRoot, NEW_SKILL));
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(readFileSync(outside, "utf-8")).toBe("shared across repositories");
      expect(result.conflicts).toMatchObject([
        { path: NEW_SKILL, untracked: true, localHash: hashContent("shared across repositories") },
      ]);
    });

    it("drops a tampered local_patches record that points outside the repository", async () => {
      const { repoRoot, packageRoot } = setup();
      const outsideDir = tmp("dev-tasks-update-361-outside-");
      const escaping = join("..", outsideDir.split("/").pop()!, "planted.md");
      seedTracked(repoRoot, packageRoot, { local_patches: [patch(escaping, "anything")] });
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts).toEqual([]);
      expect(result.patchedUpstreamChanged).toEqual([]);
      expect(existsSync(join(outsideDir, "planted.md"))).toBe(false);
      expect(readManifestFile(repoRoot).local_patches).toBeUndefined();
    });

    it("drops a stale record on a run that changes no file", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot, { local_patches: [patch(HOOK, "gone")] });

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts).toEqual([]);
      const manifest = readManifestFile(repoRoot);
      expect(manifest.local_patches).toBeUndefined();
      // Only the record went: nothing was installed, so the version stays.
      expect(manifest.version).toBe("0.18.0");
      expect(manifest.installed_at).toBe("2026-11-17T00:00:00.000Z");
    });
  });
});
