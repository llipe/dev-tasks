/**
 * Update command logic — reconcile all managed files against the package.
 * Uses the generic reconcile engine from core/reconcile.ts.
 * Works across all platform profiles (copilot, claude, kiro).
 *
 * When a pin is set and differs from the local package version, fetches the
 * pinned version from npm and reconciles against that instead.
 *
 * Additionally discovers new files added to the package that are not yet
 * tracked in the consumer's manifest, and installs them. A path that already
 * exists locally is never overwritten by discovery: an identical file is
 * adopted into the manifest and a different one is a conflict (issue #361).
 * Every conflict that is kept is recorded in the manifest's `local_patches`,
 * so a later update can say that upstream changed a file the consumer patched.
 */

import { readFile, readdir, writeFile, mkdir, access } from "node:fs/promises";
import { join, dirname, relative } from "node:path";
import { hashFile } from "./hash.js";
import {
  readManifest,
  writeManifest,
  type Manifest,
  type ManagedFileEntry,
  type LocalPatchEntry,
} from "./manifest.js";
import { readPin } from "./pin.js";
import { reconcile, type ReconcileAction } from "../reconcile.js";
import { createBackupDir, backupFile } from "./backup.js";
import { fetchPackageVersion } from "./fetch-package.js";
import {
  PROFILE_PATHS,
  ROOT_FILES,
  ROOT_PROFILE_TAG,
  INSTALL_IF_ABSENT_FILES,
  type Platform,
  type ManagedPath,
} from "./profiles.js";
import { runMigration } from "./migrate.js";
import { deliverInstallIfAbsentFiles } from "./install-if-absent.js";

export interface UpdateFileResult {
  path: string;
  profile: string;
  action: ReconcileAction;
  localHash: string | null;
  originHash: string;
  packageHash: string;
  /**
   * Set when the path was not in the manifest and a different file was
   * already there: the package ships this path for the first time. There is
   * no origin to compare against, so `originHash` repeats `packageHash`.
   */
  untracked?: true;
  /**
   * Set on a conflict that `--force` could not resolve: the backup copy
   * failed, so the local file was kept instead of being overwritten.
   */
  backupError?: string;
}

/** Upstream changed a file whose conflict an earlier update reported and kept. */
export interface PatchedUpstreamChange {
  path: string;
  profile: string;
  /** Package hash the conflict was last reported against. */
  previousUpstreamHash: string;
  /** Package hash now. */
  upstreamHash: string;
  /** Package version that carried `previousUpstreamHash`. */
  previousVersion: string;
}

export interface UpdateResult {
  conflicts: UpdateFileResult[];
  updated: UpdateFileResult[];
  installed: UpdateFileResult[];
  skipped: UpdateFileResult[];
  /**
   * Untracked paths whose local file has the same content hash as the
   * package's: added to the manifest, nothing written.
   */
  adopted: UpdateFileResult[];
  /** Kept conflicts whose package file changed since they were last reported. */
  patchedUpstreamChanged: PatchedUpstreamChange[];
  backupDir: string | null;
  /** The version that files were reconciled against */
  resolvedVersion: string;
  /** Whether a remote fetch was performed (pin differs from local) */
  fetched: boolean;
  /** Whether an auto-migration was performed (manifest was missing but managed files existed) */
  autoMigrated: boolean;
}

export interface UpdateOptions {
  /** Path to the target repo root (where .dev-tasks/ lives) */
  targetDir: string;
  /** Path to the package source directory (contains .github/, .claude/, .kiro/) */
  sourceDir: string;
  /** Whether to force-overwrite conflicting files (backs them up first) */
  force: boolean;
  /** Current package version */
  version: string;
  /**
   * Consumer-owned path entries from bundle-manifest.json. A file is protected
   * from overwrite/install when its path equals an entry or falls under a
   * directory-prefix entry (one ending in "/"). Defaults to none.
   */
  consumerOwnedPaths?: string[];
}

/**
 * One line that says what a conflict on a tracked file means. A manifest
 * written by auto-migration or from a legacy install has no usable origin
 * hash ("unknown"), and then nothing can be said about upstream.
 */
export function describeTrackedConflict(originHash: string, packageHash: string): string {
  if (!/^[0-9a-f]{64}$/.test(originHash)) {
    return "The version this file was installed from is not recorded, so update cannot tell whether upstream changed it.";
  }
  return originHash === packageHash
    ? "Local edit only: the package's file is the one you installed."
    : "Upstream changed this file since the version you installed, and your copy does not have that change.";
}

/**
 * Decide whether a managed-file path is consumer-owned and therefore must not
 * be overwritten or installed by update. An entry ending in "/" is treated as a
 * directory prefix protecting every file beneath it; any other entry matches
 * that exact path. Matching is prefix-segment aware so "infra/" protects
 * "infra/x" but never "infrastructure/x".
 */
export function isConsumerOwned(filePath: string, consumerOwnedPaths: string[]): boolean {
  for (const owned of consumerOwnedPaths) {
    if (owned.endsWith("/")) {
      if (filePath === owned.slice(0, -1) || filePath.startsWith(owned)) {
        return true;
      }
    } else if (filePath === owned) {
      return true;
    }
  }
  return false;
}

/**
 * Check if a file exists.
 */
async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run the update reconciliation for all managed files in the manifest.
 *
 * If a pin is set (via .dev-tasks/version) and differs from the local package
 * version, fetches the pinned version from npm and reconciles against it.
 *
 * For each managed file:
 * 1. Compute localHash from the installed file (null if missing)
 * 2. Read originHash from the manifest
 * 3. Compute packageHash from the package source (local or fetched)
 * 4. Call reconcile() to determine the action
 * 5. Execute the action (install/overwrite/skip or report conflict)
 */
export async function runUpdate(options: UpdateOptions): Promise<UpdateResult> {
  const { targetDir, sourceDir, force, version } = options;
  const consumerOwnedPaths = options.consumerOwnedPaths ?? [];
  let manifest = await readManifest(targetDir);
  let autoMigrated = false;

  if (!manifest) {
    // Attempt auto-migration: detect managed files without a manifest and
    // create one so the update can proceed with discovery of new/changed files.
    const migration = await runMigration(targetDir);
    if (migration.manifestWritten) {
      manifest = await readManifest(targetDir);
      autoMigrated = true;
    }
  }

  if (!manifest) {
    return {
      conflicts: [],
      updated: [],
      installed: [],
      skipped: [],
      adopted: [],
      patchedUpstreamChanged: [],
      backupDir: null,
      resolvedVersion: version,
      fetched: false,
      autoMigrated: false,
    };
  }

  // Determine the effective source: use pinned version if it differs from local
  const pinnedVersion = await readPin(targetDir);
  let effectiveSourceDir = sourceDir;
  let effectiveVersion = version;
  let fetched = false;
  let cleanup: (() => Promise<void>) | null = null;

  if (pinnedVersion && pinnedVersion !== version) {
    const fetchResult = await fetchPackageVersion(pinnedVersion);
    effectiveSourceDir = fetchResult.packageDir;
    effectiveVersion = pinnedVersion;
    fetched = true;
    cleanup = fetchResult.cleanup;
  }

  try {
    const result = await runReconciliation({
      targetDir,
      sourceDir: effectiveSourceDir,
      force,
      version: effectiveVersion,
      manifest,
      consumerOwnedPaths,
    });
    return { ...result, resolvedVersion: effectiveVersion, fetched, autoMigrated };
  } finally {
    if (cleanup) {
      await cleanup();
    }
  }
}

interface ReconcileInput {
  targetDir: string;
  sourceDir: string;
  force: boolean;
  version: string;
  manifest: Manifest;
  consumerOwnedPaths: string[];
}

/**
 * Core reconciliation logic — extracted to allow cleanup of temp dirs in the caller.
 */
async function runReconciliation(
  input: ReconcileInput,
): Promise<Omit<UpdateResult, "resolvedVersion" | "fetched" | "autoMigrated">> {
  const { targetDir, sourceDir, force, version, manifest, consumerOwnedPaths } = input;

  const conflicts: UpdateFileResult[] = [];
  const updated: UpdateFileResult[] = [];
  const installed: UpdateFileResult[] = [];
  const skipped: UpdateFileResult[] = [];
  const adopted: UpdateFileResult[] = [];
  let backupDir: string | null = null;

  /**
   * `--force` on one conflicting file: back it up, then overwrite it. A file
   * whose backup cannot be written is never overwritten; the reason is
   * returned and the caller keeps the conflict.
   */
  async function backupThenOverwrite(
    relPath: string,
    localPath: string,
    sourcePath: string,
  ): Promise<string | null> {
    backupDir ??= await createBackupDir(targetDir);
    const backup = await backupFile(backupDir, localPath, relPath);
    if (!backup.success) return backup.error ?? "backup failed";
    await writeFile(localPath, await readFile(sourcePath, "utf-8"), "utf-8");
    return null;
  }

  /**
   * Tracked files whose local content already equals the package's while the
   * manifest still holds an older origin: the consumer took upstream's
   * version by hand, or upstream adopted their patch. The origin must follow,
   * or the next upstream change to an unedited file reads as a conflict.
   */
  const originRefreshed = new Map<string, string>();

  /**
   * Deliver a package file whose path is not in the manifest. The path is new
   * to this consumer's manifest, not necessarily to their repository: a file
   * may already be there (the consumer wrote it before the package shipped
   * it). Never overwrite it silently.
   */
  async function deliverUntracked(
    relPath: string,
    profile: string,
    sourcePath: string,
  ): Promise<void> {
    const localPath = join(targetDir, relPath);
    const packageHash = await hashFile(sourcePath);
    const base = { path: relPath, profile, originHash: packageHash, packageHash };

    if (!(await fileExists(localPath))) {
      await mkdir(dirname(localPath), { recursive: true });
      await writeFile(localPath, await readFile(sourcePath, "utf-8"), "utf-8");
      installed.push({ ...base, action: "install", localHash: null });
      return;
    }

    const localHash = await hashFile(localPath);
    if (localHash === packageHash) {
      adopted.push({ ...base, action: "skip", localHash });
      return;
    }
    if (!force) {
      conflicts.push({ ...base, action: "conflict", localHash, untracked: true });
      return;
    }
    const backupError = await backupThenOverwrite(relPath, localPath, sourcePath);
    if (backupError !== null) {
      conflicts.push({ ...base, action: "conflict", localHash, untracked: true, backupError });
      return;
    }
    updated.push({ ...base, action: "overwrite", localHash, untracked: true });
  }

  // Process each managed file entry from the manifest
  for (const entry of manifest.files) {
    // Files are stored at their native platform path in the consumer repo
    const localPath = join(targetDir, entry.path);
    // Source is the same relative path inside the package
    const packagePath = join(sourceDir, entry.path);

    // Consumer-owned paths (exact or directory-prefix) are never overwritten or
    // reinstalled: the consumer owns every file beneath the prefix. Skip before
    // reconciliation so a differing package version cannot clobber local edits,
    // even under force.
    if (isConsumerOwned(entry.path, consumerOwnedPaths)) {
      let localHash: string | null = null;
      if (await fileExists(localPath)) {
        localHash = await hashFile(localPath);
      }
      skipped.push({
        path: entry.path,
        profile: entry.profile,
        action: "skip",
        localHash,
        originHash: entry.origin_sha256,
        packageHash: entry.origin_sha256,
      });
      continue;
    }

    // Compute local hash (null if file doesn't exist)
    let localHash: string | null = null;
    if (await fileExists(localPath)) {
      localHash = await hashFile(localPath);
    }

    // Compute package hash — if the package file doesn't exist, skip this entry
    let packageHash: string;
    try {
      packageHash = await hashFile(packagePath);
    } catch {
      // Package file doesn't exist (file removed from package?) — skip
      skipped.push({
        path: entry.path,
        profile: entry.profile,
        action: "skip",
        localHash,
        originHash: entry.origin_sha256,
        packageHash: entry.origin_sha256,
      });
      continue;
    }

    const action = reconcile(localHash, entry.origin_sha256, packageHash);
    const fileResult: UpdateFileResult = {
      path: entry.path,
      profile: entry.profile,
      action,
      localHash,
      originHash: entry.origin_sha256,
      packageHash,
    };

    switch (action) {
      case "install": {
        // File doesn't exist locally — copy from package
        await mkdir(dirname(localPath), { recursive: true });
        const content = await readFile(packagePath, "utf-8");
        await writeFile(localPath, content, "utf-8");
        installed.push(fileResult);
        break;
      }

      case "overwrite": {
        // User hasn't edited — safe to overwrite
        const content = await readFile(packagePath, "utf-8");
        await writeFile(localPath, content, "utf-8");
        updated.push(fileResult);
        break;
      }

      case "skip": {
        if (entry.origin_sha256 !== packageHash) {
          originRefreshed.set(entry.path, packageHash);
        }
        skipped.push(fileResult);
        break;
      }

      case "conflict": {
        if (!force) {
          conflicts.push(fileResult);
          break;
        }
        const backupError = await backupThenOverwrite(entry.path, localPath, packagePath);
        if (backupError === null) {
          updated.push({ ...fileResult, action: "overwrite" });
        } else {
          conflicts.push({ ...fileResult, backupError });
        }
        break;
      }
    }
  }

  // Discover new files in the package that are not yet tracked in the manifest.
  // This handles the case where a newer package version adds new agent/skill files.
  const trackedPaths = new Set(manifest.files.map((f) => f.path));
  const profilesInManifest = new Set(manifest.files.map((f) => f.profile));

  // Determine which platforms to scan based on what's already installed
  const platformsToScan: Platform[] = [];
  if (profilesInManifest.has("copilot")) platformsToScan.push("copilot");
  if (profilesInManifest.has("claude")) platformsToScan.push("claude");
  if (profilesInManifest.has("kiro")) platformsToScan.push("kiro");

  // Scan each platform's managed paths for untracked files
  for (const platform of platformsToScan) {
    const paths = PROFILE_PATHS[platform];
    for (const managedPath of paths) {
      const newFiles = await discoverNewFiles(sourceDir, managedPath, trackedPaths);
      for (const relFile of newFiles) {
        const fullRelPath = join(managedPath.target, relFile);
        // Never install into a consumer-owned prefix during discovery.
        if (isConsumerOwned(fullRelPath, consumerOwnedPaths)) continue;
        const sourcePath = join(sourceDir, managedPath.source, relFile);
        await deliverUntracked(fullRelPath, platform, sourcePath);
      }
    }
  }

  // Deliver install-if-absent files (e.g. .claude/settings.json) for every
  // platform already tracked in the manifest — mirrors `install`, so a
  // consumer who installed before this file existed still receives it on
  // their next `update`. Never overwrites an existing file, and — like the
  // `install` path — never tracked in the manifest; see
  // core/distribution/install-if-absent.ts for the rationale.
  if (platformsToScan.length > 0) {
    const delivered = await deliverInstallIfAbsentFiles(sourceDir, targetDir, platformsToScan);
    for (const result of delivered) {
      if (!result.delivered) continue;
      if (isConsumerOwned(result.path, consumerOwnedPaths)) continue;
      const packageHash = await hashFile(join(sourceDir, result.source));
      installed.push({
        path: result.path,
        profile: result.profile,
        action: "install",
        localHash: null,
        originHash: packageHash,
        packageHash,
      });
    }
  }

  // Scan root files if the manifest has any platform entries (root files are profile-agnostic)
  if (profilesInManifest.size > 0) {
    for (const rootFile of ROOT_FILES) {
      if (trackedPaths.has(rootFile)) continue;
      if (isConsumerOwned(rootFile, consumerOwnedPaths)) continue;
      const sourcePath = join(sourceDir, rootFile);
      if (!(await fileExists(sourcePath))) continue;
      await deliverUntracked(rootFile, ROOT_PROFILE_TAG, sourcePath);
    }
  }

  // Every conflict still standing is a local patch. Keep the record of an
  // unchanged one as it is, and report a changed upstream exactly once.
  const previousPatches = manifest.local_patches ?? [];
  const now = new Date().toISOString();
  const patchedUpstreamChanged: PatchedUpstreamChange[] = [];
  const localPatches: LocalPatchEntry[] = conflicts.map((conflict) => {
    const previous = previousPatches.find((p) => p.path === conflict.path);
    if (previous?.upstream_sha256 === conflict.packageHash) return previous;
    if (previous) {
      patchedUpstreamChanged.push({
        path: conflict.path,
        profile: conflict.profile,
        previousUpstreamHash: previous.upstream_sha256,
        upstreamHash: conflict.packageHash,
        previousVersion: previous.version,
      });
    }
    return {
      path: conflict.path,
      profile: conflict.profile,
      upstream_sha256: conflict.packageHash,
      version,
      recorded_at: now,
    };
  });
  const patchesChanged = JSON.stringify(localPatches) !== JSON.stringify(previousPatches);

  // Update manifest with new hashes for installed/updated files, and add
  // newly discovered files. A run that only kept conflicts or refreshed a
  // stale origin leaves the version and the install time alone.
  const filesChanged = installed.length > 0 || updated.length > 0 || adopted.length > 0;
  if (filesChanged || patchesChanged || originRefreshed.size > 0) {
    // Install-if-absent files (e.g. .claude/settings.json) are deliberately
    // never tracked in the manifest — see core/distribution/install-if-absent.ts.
    const installIfAbsentTargets = new Set(INSTALL_IF_ABSENT_FILES.map((f) => f.target));

    // Build the new entries for discovered files (those not in the original
    // manifest): installed, adopted as identical, or overwritten under --force.
    const newEntries: ManagedFileEntry[] = [...installed, ...adopted, ...updated]
      .filter((r) => !trackedPaths.has(r.path) && !installIfAbsentTargets.has(r.path))
      .map((r) => ({
        path: r.path,
        profile: r.profile,
        sha256: r.packageHash,
        origin_sha256: r.packageHash,
      }));

    const updatedManifest: Manifest = {
      ...manifest,
      ...(filesChanged ? { version, installed_at: now } : {}),
      files: [
        ...manifest.files.map((entry) => {
          const result = [...installed, ...updated].find((r) => r.path === entry.path);
          if (result) {
            return {
              ...entry,
              sha256: result.packageHash,
              origin_sha256: result.packageHash,
            };
          }
          const refreshed = originRefreshed.get(entry.path);
          if (refreshed !== undefined) {
            return { ...entry, sha256: refreshed, origin_sha256: refreshed };
          }
          return entry;
        }),
        ...newEntries,
      ],
    };
    if (localPatches.length > 0) {
      updatedManifest.local_patches = localPatches;
    } else {
      delete updatedManifest.local_patches;
    }
    await writeManifest(targetDir, updatedManifest);
  }

  return { conflicts, updated, installed, skipped, adopted, patchedUpstreamChanged, backupDir };
}

/**
 * Recursively collect all files under a directory, returning paths relative to baseDir.
 */
async function collectFilesRecursive(dir: string, baseDir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFilesRecursive(fullPath, baseDir)));
    } else {
      files.push(relative(baseDir, fullPath));
    }
  }
  return files;
}

/**
 * Discover files in a managed path that are not yet tracked in the manifest.
 * Returns relative paths within the managed path's source directory.
 */
async function discoverNewFiles(
  sourceDir: string,
  managedPath: ManagedPath,
  trackedPaths: Set<string>,
): Promise<string[]> {
  const fullSourceDir = join(sourceDir, managedPath.source);
  let relFiles: string[];

  if (managedPath.recursive) {
    relFiles = await collectFilesRecursive(fullSourceDir, fullSourceDir);
  } else {
    let entries;
    try {
      entries = await readdir(fullSourceDir, { withFileTypes: true });
    } catch {
      return [];
    }
    relFiles = entries.filter((e) => e.isFile()).map((e) => e.name);
  }

  // Filter to files not already tracked
  return relFiles.filter((relFile) => {
    const fullRelPath = join(managedPath.target, relFile);
    return !trackedPaths.has(fullRelPath);
  });
}
