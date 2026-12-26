/**
 * Manifest read/write for .dev-tasks/manifest.json.
 * Generalized to track all managed files across platform profiles.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

/**
 * Entry tracking a single managed file.
 */
export interface ManagedFileEntry {
  /** Relative path in the consumer repo (e.g. ".github/agents/developer.agent.md") */
  path: string;
  /** Platform profile this file belongs to (copilot, claude, kiro) */
  profile: string;
  /** Current SHA-256 hash of the installed file */
  sha256: string;
  /** SHA-256 hash as originally shipped (for reconciliation) */
  origin_sha256: string;
}

/**
 * A conflict `dev-tasks update` reported and left in place (issue #361): the
 * consumer's file differs from the package's and was not overwritten.
 *
 * `origin_sha256` in a file entry never moves while a conflict is kept, so it
 * cannot tell "upstream changed again" from "the same conflict as last time".
 * This record keeps the package hash the conflict was last reported against.
 */
export interface LocalPatchEntry {
  /** Relative path in the consumer repo. */
  path: string;
  /** Platform profile the path belongs to (or the root tag). */
  profile: string;
  /** SHA-256 of the package's file when the conflict was last reported. */
  upstream_sha256: string;
  /** Package version that carried `upstream_sha256`. */
  version: string;
  /** When this upstream hash was first recorded (ISO 8601). */
  recorded_at: string;
}

function isLocalPatchEntry(value: unknown): value is LocalPatchEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.path === "string" &&
    typeof v.profile === "string" &&
    typeof v.upstream_sha256 === "string" &&
    typeof v.version === "string" &&
    typeof v.recorded_at === "string"
  );
}

/**
 * Read `local_patches` from a parsed manifest. The list is advisory: anything
 * that is not a well-formed record is dropped instead of failing the read.
 */
function parseLocalPatches(value: unknown): LocalPatchEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isLocalPatchEntry);
}

/**
 * @deprecated Legacy skill entry — use ManagedFileEntry instead.
 */
export interface SkillEntry {
  name: string;
  path: string;
  sha256: string;
  origin_sha256: string;
}

/**
 * The manifest structure stored at .dev-tasks/manifest.json.
 */
export interface Manifest {
  version: string;
  pinned: string;
  installed_at: string;
  /** Managed file entries (current format). */
  files: ManagedFileEntry[];
  /** @deprecated Legacy skills array — present in older manifests. */
  skills?: SkillEntry[];
  extraction: Record<string, unknown>;
  /** Conflicts `update` reported and kept. Absent when there are none. */
  local_patches?: LocalPatchEntry[];
}

const MANIFEST_DIR = ".dev-tasks";
const MANIFEST_FILE = "manifest.json";

function manifestPath(repoRoot: string): string {
  return join(repoRoot, MANIFEST_DIR, MANIFEST_FILE);
}

/**
 * Read .dev-tasks/manifest.json from the given repo root.
 * Returns null if the file does not exist.
 * Handles migration from legacy (skills-only) format.
 */
export async function readManifest(repoRoot: string): Promise<Manifest | null> {
  try {
    const raw = await readFile(manifestPath(repoRoot), "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    // Handle legacy manifests that only have `skills` and no `files`
    if (!parsed.files && Array.isArray(parsed.skills)) {
      const legacySkills = parsed.skills as SkillEntry[];
      const files: ManagedFileEntry[] = legacySkills.map((s) => ({
        path: s.path,
        profile: "legacy",
        sha256: s.sha256,
        origin_sha256: s.origin_sha256,
      }));
      return {
        version: (parsed.version as string) ?? "unknown",
        pinned: (parsed.pinned as string) ?? "unknown",
        installed_at: (parsed.installed_at as string) ?? "",
        files,
        skills: legacySkills,
        extraction: (parsed.extraction as Record<string, unknown>) ?? {},
      };
    }

    const localPatches = parseLocalPatches(parsed.local_patches);
    return {
      version: (parsed.version as string) ?? "unknown",
      pinned: (parsed.pinned as string) ?? "unknown",
      installed_at: (parsed.installed_at as string) ?? "",
      files: (parsed.files as ManagedFileEntry[]) ?? [],
      skills: parsed.skills as SkillEntry[] | undefined,
      extraction: (parsed.extraction as Record<string, unknown>) ?? {},
      ...(localPatches ? { local_patches: localPatches } : {}),
    };
  } catch (err: unknown) {
    if (err instanceof Error && "code" in err && (err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

/**
 * Write .dev-tasks/manifest.json to the given repo root.
 * Creates the .dev-tasks directory if needed.
 */
export async function writeManifest(repoRoot: string, manifest: Manifest): Promise<void> {
  const dir = join(repoRoot, MANIFEST_DIR);
  await mkdir(dir, { recursive: true });
  const content = JSON.stringify(manifest, null, 2) + "\n";
  await writeFile(manifestPath(repoRoot), content, "utf-8");
}
