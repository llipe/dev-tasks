/**
 * Issue #361 — `dev-tasks update` and files the consumer already has.
 *
 * Part 1: a path the package ships for the first time must never overwrite a
 * local file that is already there. An identical file is adopted into the
 * manifest; a different one is a conflict, exactly as for a tracked file.
 *
 * Part 2: a kept conflict is recorded in the manifest's `local_patches`, so a
 * later update can say that upstream changed a file the consumer patched.
 */
import { describe, it, expect, afterEach } from "vitest";
import { runUpdate, describeTrackedConflict } from "#core/distribution/update.js";
import { hashContent } from "#core/distribution/hash.js";
import { readManifest, type Manifest } from "#core/distribution/manifest.js";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const TRACKED = ".claude/agents/developer.md";
const NEW_SKILL = ".claude/skills/repo-knowledge/SKILL.md";
const HOOK = ".claude/hooks/git-guard.sh";

describe("core/distribution/update — files the consumer already has (#361)", () => {
  let tmpDir: string;

  function setup(): { repoRoot: string; packageRoot: string } {
    tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-update-361-"));
    return { repoRoot: tmpDir, packageRoot: join(tmpDir, "__pkg__") };
  }

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  function createFile(baseDir: string, relativePath: string, content: string): void {
    const fullPath = join(baseDir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content, "utf-8");
  }

  function writeManifestFile(repoRoot: string, manifest: Record<string, unknown>): void {
    const dir = join(repoRoot, ".dev-tasks");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");
  }

  function readManifestFile(repoRoot: string): Manifest {
    return JSON.parse(
      readFileSync(join(repoRoot, ".dev-tasks", "manifest.json"), "utf-8"),
    ) as Manifest;
  }

  /** A consumer on the claude profile with one tracked, unedited file. */
  function seedTracked(repoRoot: string, packageRoot: string, extra: object[] = []): void {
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
        ...extra,
      ],
      extraction: {},
    });
  }

  const update = (repoRoot: string, packageRoot: string, version: string, force = false) =>
    runUpdate({ targetDir: repoRoot, sourceDir: packageRoot, force, version });

  describe("a path the package ships for the first time", () => {
    it("reports a conflict and leaves a different local file unchanged", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      const local = "# my own repo-knowledge skill\n";
      const shipped = "# repo-knowledge, as shipped\n";
      createFile(repoRoot, NEW_SKILL, local);
      createFile(packageRoot, NEW_SKILL, shipped);

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe(local);
      expect(result.installed.map((f) => f.path)).not.toContain(NEW_SKILL);
      expect(result.updated.map((f) => f.path)).not.toContain(NEW_SKILL);
      expect(result.conflicts).toHaveLength(1);
      expect(result.conflicts[0]).toMatchObject({
        path: NEW_SKILL,
        profile: "claude",
        action: "conflict",
        untracked: true,
        localHash: hashContent(local),
        packageHash: hashContent(shipped),
      });
      expect(result.backupDir).toBeNull();
      // Not tracked: the manifest must not claim dev-tasks installed it.
      expect(readManifestFile(repoRoot).files.map((f) => f.path)).not.toContain(NEW_SKILL);
    });

    it("reports the same conflict again on the next update", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");

      await update(repoRoot, packageRoot, "0.19.0");
      const second = await update(repoRoot, packageRoot, "0.19.0");

      expect(second.conflicts.map((f) => f.path)).toEqual([NEW_SKILL]);
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("local");
    });

    it("adopts an identical local file into the manifest without a conflict", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      const same = "# repo-knowledge, as shipped\n";
      createFile(repoRoot, NEW_SKILL, same);
      createFile(packageRoot, NEW_SKILL, same);

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts).toEqual([]);
      expect(result.installed).toEqual([]);
      expect(result.adopted.map((f) => f.path)).toEqual([NEW_SKILL]);
      const entry = readManifestFile(repoRoot).files.find((f) => f.path === NEW_SKILL);
      expect(entry).toEqual({
        path: NEW_SKILL,
        profile: "claude",
        sha256: hashContent(same),
        origin_sha256: hashContent(same),
      });

      // Once adopted it is an ordinary tracked file.
      const second = await update(repoRoot, packageRoot, "0.19.0");
      expect(second.adopted).toEqual([]);
      expect(second.conflicts).toEqual([]);
      expect(second.skipped.map((f) => f.path)).toContain(NEW_SKILL);
    });

    it("with --force, backs up the local file, overwrites it and tracks it", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0", true);

      expect(result.conflicts).toEqual([]);
      expect(result.updated.map((f) => f.path)).toContain(NEW_SKILL);
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("shipped");
      expect(result.backupDir).not.toBeNull();
      expect(readFileSync(join(result.backupDir!, NEW_SKILL), "utf-8")).toBe("local");
      const entry = readManifestFile(repoRoot).files.find((f) => f.path === NEW_SKILL);
      expect(entry?.origin_sha256).toBe(hashContent("shipped"));
      expect(readManifestFile(repoRoot).local_patches ?? []).toEqual([]);
    });

    it("still installs a new path that does not exist locally", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(packageRoot, NEW_SKILL, "shipped");

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.installed.map((f) => f.path)).toEqual([NEW_SKILL]);
      expect(result.installed[0].untracked).toBeUndefined();
      expect(readFileSync(join(repoRoot, NEW_SKILL), "utf-8")).toBe("shipped");
    });

    it("protects a root file that already exists and differs", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, "TESTING.md", "# our testing contract\n");
      createFile(packageRoot, "TESTING.md", "# placeholder\n");

      // No consumerOwnedPaths: the guard must hold on its own.
      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(readFileSync(join(repoRoot, "TESTING.md"), "utf-8")).toBe("# our testing contract\n");
      expect(result.conflicts.map((f) => f.path)).toEqual(["TESTING.md"]);
      expect(result.conflicts[0].untracked).toBe(true);
    });
  });

  describe("local_patches", () => {
    /** A tracked hook the consumer edited; the package still ships `shipped`. */
    function seedPatchedHook(repoRoot: string, packageRoot: string, shipped: string): void {
      const origin = "#!/bin/sh\n# v1\n";
      seedTracked(repoRoot, packageRoot, [
        {
          path: HOOK,
          profile: "claude",
          sha256: hashContent(origin),
          origin_sha256: hashContent(origin),
        },
      ]);
      createFile(repoRoot, HOOK, "#!/bin/sh\n# v1 plus my patch\n");
      createFile(packageRoot, HOOK, shipped);
    }

    it("records a kept conflict on a tracked file", async () => {
      const { repoRoot, packageRoot } = setup();
      const shipped = "#!/bin/sh\n# v2\n";
      seedPatchedHook(repoRoot, packageRoot, shipped);

      const result = await update(repoRoot, packageRoot, "0.19.0");

      expect(result.conflicts.map((f) => f.path)).toEqual([HOOK]);
      expect(result.patchedUpstreamChanged).toEqual([]);
      const patches = readManifestFile(repoRoot).local_patches;
      expect(patches).toHaveLength(1);
      expect(patches![0]).toMatchObject({
        path: HOOK,
        profile: "claude",
        upstream_sha256: hashContent(shipped),
        version: "0.19.0",
      });
      expect(typeof patches![0].recorded_at).toBe("string");
      // A kept conflict does not move the manifest's version or its origin hash.
      const manifest = readManifestFile(repoRoot);
      expect(manifest.version).toBe("0.18.0");
      expect(manifest.files.find((f) => f.path === HOOK)?.origin_sha256).toBe(
        hashContent("#!/bin/sh\n# v1\n"),
      );
    });

    it("records a kept conflict on an untracked path too", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      createFile(repoRoot, NEW_SKILL, "local");
      createFile(packageRoot, NEW_SKILL, "shipped");

      await update(repoRoot, packageRoot, "0.19.0");

      expect(readManifestFile(repoRoot).local_patches).toMatchObject([
        { path: NEW_SKILL, upstream_sha256: hashContent("shipped"), version: "0.19.0" },
      ]);
    });

    it("reports when upstream changes a patched file again, once", async () => {
      const { repoRoot, packageRoot } = setup();
      const v2 = "#!/bin/sh\n# v2\n";
      const v3 = "#!/bin/sh\n# v3\n";
      seedPatchedHook(repoRoot, packageRoot, v2);
      await update(repoRoot, packageRoot, "0.19.0");

      createFile(packageRoot, HOOK, v3);
      const second = await update(repoRoot, packageRoot, "0.19.1");

      expect(second.conflicts.map((f) => f.path)).toEqual([HOOK]);
      expect(second.patchedUpstreamChanged).toEqual([
        {
          path: HOOK,
          profile: "claude",
          previousUpstreamHash: hashContent(v2),
          upstreamHash: hashContent(v3),
          previousVersion: "0.19.0",
        },
      ]);
      expect(readManifestFile(repoRoot).local_patches).toMatchObject([
        { path: HOOK, upstream_sha256: hashContent(v3), version: "0.19.1" },
      ]);
      expect(readFileSync(join(repoRoot, HOOK), "utf-8")).toBe("#!/bin/sh\n# v1 plus my patch\n");

      // Same upstream on the next run: still a conflict, nothing new to report.
      const third = await update(repoRoot, packageRoot, "0.19.1");
      expect(third.conflicts.map((f) => f.path)).toEqual([HOOK]);
      expect(third.patchedUpstreamChanged).toEqual([]);
      expect(readManifestFile(repoRoot).local_patches).toMatchObject([
        { path: HOOK, upstream_sha256: hashContent(v3), version: "0.19.1" },
      ]);
    });

    it("drops the record when the conflict is gone", async () => {
      const { repoRoot, packageRoot } = setup();
      const shipped = "#!/bin/sh\n# v2\n";
      seedPatchedHook(repoRoot, packageRoot, shipped);
      await update(repoRoot, packageRoot, "0.19.0");
      expect(readManifestFile(repoRoot).local_patches).toHaveLength(1);

      // The consumer takes upstream's version by hand.
      createFile(repoRoot, HOOK, shipped);
      const second = await update(repoRoot, packageRoot, "0.19.0");

      expect(second.conflicts).toEqual([]);
      expect(readManifestFile(repoRoot).local_patches ?? []).toEqual([]);
    });

    it("drops the record when --force overwrites the patched file", async () => {
      const { repoRoot, packageRoot } = setup();
      seedPatchedHook(repoRoot, packageRoot, "#!/bin/sh\n# v2\n");
      await update(repoRoot, packageRoot, "0.19.0");

      await update(repoRoot, packageRoot, "0.19.0", true);

      expect(readManifestFile(repoRoot).local_patches ?? []).toEqual([]);
      expect(existsSync(join(repoRoot, HOOK))).toBe(true);
    });

    it("readManifest keeps local_patches and tolerates a manifest without it", async () => {
      const { repoRoot, packageRoot } = setup();
      seedTracked(repoRoot, packageRoot);
      expect((await readManifest(repoRoot))?.local_patches).toBeUndefined();

      const patch = {
        path: HOOK,
        profile: "claude",
        upstream_sha256: "a".repeat(64),
        version: "0.19.0",
        recorded_at: "2026-12-26T00:00:00.000Z",
      };
      writeManifestFile(repoRoot, { ...readManifestFile(repoRoot), local_patches: [patch] });
      expect((await readManifest(repoRoot))?.local_patches).toEqual([patch]);

      // Anything that is not a list of well-formed records is ignored, not fatal.
      writeManifestFile(repoRoot, { ...readManifestFile(repoRoot), local_patches: "nope" });
      expect((await readManifest(repoRoot))?.local_patches).toBeUndefined();
      writeManifestFile(repoRoot, {
        ...readManifestFile(repoRoot),
        local_patches: [patch, { path: 1 }, null],
      });
      expect((await readManifest(repoRoot))?.local_patches).toEqual([patch]);
    });
  });

  describe("a stale origin", () => {
    it("follows the package once the local file equals it, so the next change is an overwrite", async () => {
      const { repoRoot, packageRoot } = setup();
      const origin = "#!/bin/sh\n# v1\n";
      const patched = "#!/bin/sh\n# v1 plus my patch\n";
      seedTracked(repoRoot, packageRoot, [
        {
          path: HOOK,
          profile: "claude",
          sha256: hashContent(origin),
          origin_sha256: hashContent(origin),
        },
      ]);
      // Upstream ships exactly the consumer's patch.
      createFile(repoRoot, HOOK, patched);
      createFile(packageRoot, HOOK, patched);

      const first = await update(repoRoot, packageRoot, "0.19.0");

      expect(first.conflicts).toEqual([]);
      expect(first.skipped.map((f) => f.path)).toContain(HOOK);
      const manifest = readManifestFile(repoRoot);
      expect(manifest.files.find((f) => f.path === HOOK)).toMatchObject({
        sha256: hashContent(patched),
        origin_sha256: hashContent(patched),
      });
      // Nothing was installed or updated, so the version does not move.
      expect(manifest.version).toBe("0.18.0");

      createFile(packageRoot, HOOK, "#!/bin/sh\n# v3\n");
      const second = await update(repoRoot, packageRoot, "0.19.1");

      expect(second.conflicts).toEqual([]);
      expect(second.updated.map((f) => f.path)).toEqual([HOOK]);
      expect(readFileSync(join(repoRoot, HOOK), "utf-8")).toBe("#!/bin/sh\n# v3\n");
    });
  });

  describe("describeTrackedConflict", () => {
    const a = "a".repeat(64);
    const b = "b".repeat(64);

    it("says local edit only when the package file is the installed one", () => {
      expect(describeTrackedConflict(a, a)).toContain("Local edit only");
    });

    it("says upstream changed when the two differ", () => {
      expect(describeTrackedConflict(a, b)).toContain("Upstream changed this file");
    });

    it.each(["unknown", "", "abc"])(
      "claims nothing about upstream when the origin is %j (auto-migrated or legacy manifest)",
      (origin) => {
        const line = describeTrackedConflict(origin, b);
        expect(line).toContain("not recorded");
        expect(line).not.toContain("Upstream changed");
        expect(line).not.toContain("Local edit only");
      },
    );
  });
});
