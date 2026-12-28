import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readManifest, writeManifest, type Manifest } from "#core/distribution/manifest.js";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("core/distribution/manifest", () => {
  let tmpDir: string;
  let devTasksDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-manifest-test-"));
    devTasksDir = join(tmpDir, ".dev-tasks");
    mkdirSync(devTasksDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  const sampleManifest: Manifest = {
    version: "0.1.0",
    pinned: "0.1.0",
    installed_at: "2024-01-01T00:00:00.000Z",
    files: [
      {
        path: ".claude/skills/activity-refine/SKILL.md",
        profile: "claude",
        sha256: "abc123",
        origin_sha256: "def456",
      },
    ],
    extraction: {},
  };

  describe("writeManifest", () => {
    it("writes manifest.json to .dev-tasks directory", async () => {
      await writeManifest(tmpDir, sampleManifest);
      const raw = readFileSync(join(devTasksDir, "manifest.json"), "utf-8");
      const parsed = JSON.parse(raw) as Manifest;
      expect(parsed.version).toBe("0.1.0");
      expect(parsed.files).toHaveLength(1);
    });

    it("creates .dev-tasks directory if missing", async () => {
      const freshDir = mkdtempSync(join(tmpdir(), "dev-tasks-manifest-fresh-"));
      try {
        await writeManifest(freshDir, sampleManifest);
        const raw = readFileSync(join(freshDir, ".dev-tasks", "manifest.json"), "utf-8");
        expect(JSON.parse(raw)).toEqual(sampleManifest);
      } finally {
        rmSync(freshDir, { recursive: true, force: true });
      }
    });

    it("formats JSON with 2-space indentation", async () => {
      await writeManifest(tmpDir, sampleManifest);
      const raw = readFileSync(join(devTasksDir, "manifest.json"), "utf-8");
      expect(raw).toContain("  ");
      expect(raw.endsWith("\n")).toBe(true);
    });
  });

  describe("readManifest", () => {
    it("reads an existing manifest.json", async () => {
      await writeManifest(tmpDir, sampleManifest);
      const result = await readManifest(tmpDir);
      expect(result).toEqual(sampleManifest);
    });

    it("returns null if manifest.json does not exist", async () => {
      const emptyDir = mkdtempSync(join(tmpdir(), "dev-tasks-no-manifest-"));
      try {
        const result = await readManifest(emptyDir);
        expect(result).toBeNull();
      } finally {
        rmSync(emptyDir, { recursive: true, force: true });
      }
    });

    it("round-trips correctly", async () => {
      await writeManifest(tmpDir, sampleManifest);
      const result = await readManifest(tmpDir);
      expect(result).toEqual(sampleManifest);
    });

    it("migrates legacy manifests (skills[] only) to files[] format", async () => {
      const legacyManifest = {
        version: "0.1.0",
        pinned: "0.1.0",
        installed_at: "2024-01-01T00:00:00.000Z",
        skills: [
          {
            name: "my-skill",
            path: "my-skill/SKILL.md",
            sha256: "abc123",
            origin_sha256: "def456",
          },
        ],
        extraction: {},
      };
      writeFileSync(
        join(devTasksDir, "manifest.json"),
        JSON.stringify(legacyManifest, null, 2) + "\n",
        "utf-8",
      );

      const result = await readManifest(tmpDir);
      expect(result).not.toBeNull();
      expect(result!.files).toHaveLength(1);
      expect(result!.files[0].path).toBe("my-skill/SKILL.md");
      expect(result!.files[0].profile).toBe("legacy");
      expect(result!.files[0].sha256).toBe("abc123");
      expect(result!.files[0].origin_sha256).toBe("def456");
      // Preserves legacy skills array
      expect(result!.skills).toHaveLength(1);
    });
  });

  describe("manifest schema", () => {
    it("allows empty files array", async () => {
      const manifest: Manifest = {
        version: "0.1.0",
        pinned: "0.1.0",
        installed_at: new Date().toISOString(),
        files: [],
        extraction: {},
      };
      await writeManifest(tmpDir, manifest);
      const result = await readManifest(tmpDir);
      expect(result?.files).toEqual([]);
    });

    it("preserves extraction data", async () => {
      const manifest: Manifest = {
        version: "0.1.0",
        pinned: "0.1.0",
        installed_at: new Date().toISOString(),
        files: [],
        extraction: { schema: { lastRun: "2024-01-01" } },
      };
      await writeManifest(tmpDir, manifest);
      const result = await readManifest(tmpDir);
      expect(result?.extraction).toEqual({ schema: { lastRun: "2024-01-01" } });
    });
  });

  describe("local_patches (#361)", () => {
    const patch = {
      path: ".claude/hooks/git-guard.sh",
      profile: "claude",
      upstream_sha256: "a".repeat(64),
      version: "0.19.0",
      recorded_at: "2026-12-26T00:00:00.000Z",
    };

    function writeRaw(localPatches: unknown): void {
      writeFileSync(
        join(devTasksDir, "manifest.json"),
        JSON.stringify({ ...sampleManifest, local_patches: localPatches }, null, 2) + "\n",
        "utf-8",
      );
    }

    it("round-trips local_patches through writeManifest and readManifest", async () => {
      const manifest: Manifest = { ...sampleManifest, local_patches: [patch] };
      await writeManifest(tmpDir, manifest);
      expect(await readManifest(tmpDir)).toEqual(manifest);
    });

    it("has no local_patches key when the manifest file has none", async () => {
      await writeManifest(tmpDir, sampleManifest);
      const result = await readManifest(tmpDir);
      expect(result).not.toBeNull();
      expect("local_patches" in result!).toBe(false);
    });

    it("reads an empty list as an empty list", async () => {
      writeRaw([]);
      expect((await readManifest(tmpDir))?.local_patches).toEqual([]);
    });

    it.each(["path", "profile", "upstream_sha256", "version", "recorded_at"] as const)(
      "drops a record whose %s is missing or not a string, and keeps the good one",
      async (field) => {
        const { [field]: _omitted, ...missing } = patch;
        writeRaw([{ ...patch, [field]: 42 }, missing, { ...patch, [field]: null }, patch]);
        expect((await readManifest(tmpDir))?.local_patches).toEqual([patch]);
      },
    );

    it.each([
      ["a string", "nope"],
      ["an object", { path: "x" }],
      ["a number", 1],
      ["null", null],
    ])("ignores local_patches when it is %s", async (_label, value) => {
      writeRaw(value);
      const result = await readManifest(tmpDir);
      expect(result?.local_patches).toBeUndefined();
      // The rest of the manifest still reads.
      expect(result?.files).toEqual(sampleManifest.files);
    });

    it("drops list items that are not records", async () => {
      writeRaw(["a string", 7, null, [patch], patch]);
      expect((await readManifest(tmpDir))?.local_patches).toEqual([patch]);
    });
  });
});
