#!/usr/bin/env node
/**
 * dev-tasks CLI — bootstrap binary.
 * Commands: install, update, status, pin, unpin, doctor, migrate, merge-gate
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  parseArgs,
  parseMergeGateArgs,
  parseMigrateProjectsArgs,
  validateGlobalArgs,
  MERGE_GATE_USAGE,
  MIGRATE_PROJECTS_USAGE,
} from "./parse-args.js";
import { ExitCode } from "#core/exit-codes.js";
import { installFiles } from "#core/distribution/install.js";
import { isValidProfile, VALID_PROFILES, type Profile } from "#core/distribution/profiles.js";
import { runUpdate, describeTrackedConflict } from "#core/distribution/update.js";
import { writePin, removePin } from "#core/distribution/pin.js";
import { getStatus } from "#core/distribution/status.js";
import { runDoctor } from "#core/distribution/doctor.js";
import { runMigration } from "#core/distribution/migrate.js";
import { runDocsMigration, formatDocsMigration } from "#core/distribution/migrate-docs.js";
import {
  createGhRunner,
  createLocalReader,
  createLockFile,
  killRunningGh,
  createPlanFileStore,
  formatMigrationApplySummary,
  formatMigrationPlanSummary,
  MIGRATION_APPLY_LOCK,
  migrationApplyJson,
  migrationPlanJson,
  runMigrationApply,
  runMigrationPlan,
} from "#core/migrate-projects/index.js";
import { formatMergeGateInit, initMergeGate } from "#core/merge-gate/init.js";
import { runEvaluate, unexpectedErrorLine } from "#core/merge-gate/evaluate.js";
import { runAfterRun } from "#core/merge-gate/after-run.js";

const COMMANDS = [
  "install",
  "update",
  "status",
  "pin",
  "unpin",
  "doctor",
  "migrate",
  "merge-gate",
] as const;

function getVersion(): string {
  // Walk up from bin/ (source) or dist/bin/ (compiled) to find package.json
  let dir = import.meta.dirname;
  for (let i = 0; i < 5; i++) {
    const candidate = resolve(dir, "package.json");
    try {
      const pkg = JSON.parse(readFileSync(candidate, "utf-8")) as { version?: string };
      if (pkg.version) return pkg.version;
    } catch {
      // not found, keep going up
    }
    dir = resolve(dir, "..");
  }
  return "unknown";
}

function getPackageRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 5; i++) {
    const candidate = resolve(dir, "package.json");
    try {
      readFileSync(candidate, "utf-8");
      return dir;
    } catch {
      // not found, keep going up
    }
    dir = resolve(dir, "..");
  }
  return process.cwd();
}

/**
 * Read `consumer_owned_paths` from the package's bundle-manifest.json.
 * These paths (exact files or directory prefixes ending in "/") are protected
 * from overwrite during update. Returns an empty list if the manifest is
 * missing or malformed.
 */
function getConsumerOwnedPaths(packageRoot: string): string[] {
  try {
    const raw = readFileSync(resolve(packageRoot, "bundle-manifest.json"), "utf-8");
    const parsed = JSON.parse(raw) as { consumer_owned_paths?: unknown };
    if (Array.isArray(parsed.consumer_owned_paths)) {
      return parsed.consumer_owned_paths.filter((p): p is string => typeof p === "string");
    }
  } catch {
    // No manifest or unreadable — no extra protection beyond hash reconciliation.
  }
  return [];
}

function printUsage(): void {
  const usage = `Usage: dev-tasks <command> [options]

Commands:
  install    Install dev-tasks agent toolkit into the target repository
  update     Update installed files (respects pin; fetches from registry if pinned)
  status     Show installed vs. pinned vs. latest versions
  pin        Pin to a specific version
  unpin      Remove the version pin
  doctor     Check environment prerequisites
  migrate    Migrate from legacy dev-tasks.sh installation
  merge-gate Set up the merge gate (init), answer a /merge request (evaluate),
             and set the merge hold after a red run (after-run)

Sub-commands:
  migrate docs   Report the foundation-document rename
                 (docs/product-context.md -> docs/product.md,
                 docs/technical-guidelines.md -> docs/tech.md).
                 Report-only; --force applies it, backing up first.
  migrate projects --plan [--repo <owner/repo>] [--out <path>] [--json]
                 Read the repository through gh and write a reviewable
                 migration plan (default workstream/migration-projects.md).
                 Read-only: nothing on GitHub changes.
  migrate projects --apply [--plan-file <path>] [--json]
                 Run an approved plan (\`Approved: yes\`): batches 1 to 6 in
                 order, each write's state recorded in the plan file, so a
                 re-run resumes. Never runs the Project batch.
  merge-gate init
                 Write .dev-tasks/merge-gate.json with every door off if it
                 is absent, and print the remaining setup steps. Never
                 overwrites the file; makes no GitHub call.
  merge-gate evaluate <pr> [--repo <owner/name>]
                 Answer the newest /merge request on the pull request: one
                 marked comment, and the merge when the door is on and every
                 condition holds. The path (fleet or local fallback) comes
                 from the gh credential. Prints one JSON line on stdout.
                 --repo defaults to the working directory's repository.
  merge-gate after-run <sha> --run-url <url> [--repo <owner/name>]
                 After the default branch's run failed on <sha>: if the
                 commit is a gate merge, add the merge-hold label to the
                 hold issue (reopening it), and comment once on the merged
                 pull request with the run URL. Otherwise prints "not a
                 gate merge". Never removes the label and never reverts.

Options:
  --profile <p>  Platform profile: copilot, claude, kiro, both, all (default: all)
  --version      Print version
  --json         Output as JSON
  --pin <ver>    Pin to a specific version (used with install)
  --force        Force-overwrite conflicting files (backs them up first)
  -v, --verbose  Verbose output
  -h, --help     Show this help message
`;
  process.stderr.write(usage);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.flags.version) {
    process.stdout.write(getVersion() + "\n");
    process.exit(ExitCode.Success);
  }

  if (args.flags.help) {
    printUsage();
    process.exit(ExitCode.Success);
  }

  if (!args.command) {
    printUsage();
    process.exit(ExitCode.InvalidUsage);
  }

  if (!COMMANDS.includes(args.command as (typeof COMMANDS)[number])) {
    process.stderr.write(`Unknown command: ${args.command}\n\n`);
    printUsage();
    process.exit(ExitCode.InvalidUsage);
  }

  // Every command refuses an unknown flag or a value flag with no value
  // before doing anything, so a typo never changes what it does.
  const usageError = validateGlobalArgs(args);
  if (usageError !== null) {
    process.stderr.write(`dev-tasks ${args.command}: ${usageError}\n\n`);
    printUsage();
    process.exit(ExitCode.InvalidUsage);
  }

  const targetDir = process.cwd();
  const packageRoot = getPackageRoot();
  const currentVersion = getVersion();

  switch (args.command) {
    case "install": {
      // Validate --profile flag
      const profileValue = args.flags.profile ?? "all";
      if (!isValidProfile(profileValue)) {
        process.stderr.write(
          `Invalid profile: "${profileValue}"\nValid profiles: ${VALID_PROFILES.join(", ")}\n`,
        );
        process.exit(ExitCode.InvalidUsage);
      }
      const profile = profileValue as Profile;

      const pinVersion = args.flags.pin ?? currentVersion;
      const result = await installFiles({
        sourceDir: packageRoot,
        targetDir,
        version: currentVersion,
        pin: pinVersion,
        profile,
      });

      if (args.flags.json) {
        process.stdout.write(
          JSON.stringify(
            {
              command: "install",
              version: currentVersion,
              pinned: pinVersion,
              profile,
              platforms: result.platforms,
              installed: result.installed.length,
              files: result.installed,
              manifestPath: result.manifestPath,
            },
            null,
            2,
          ) + "\n",
        );
      } else {
        process.stdout.write(
          `Installed ${result.installed.length} file(s) for profile "${profile}" (v${currentVersion})\n`,
        );
        process.stdout.write(`Platforms: ${result.platforms.join(", ")}\n`);
        for (const file of result.installed) {
          process.stdout.write(`  ✓ ${file.path}\n`);
        }
        process.stdout.write(`Manifest written to ${result.manifestPath}\n`);
      }
      process.exit(ExitCode.Success);
      break;
    }

    case "pin": {
      const version = args.positional[0];
      if (!version) {
        process.stderr.write("Usage: dev-tasks pin <version>\n");
        process.exit(ExitCode.InvalidUsage);
      }
      await writePin(targetDir, version);
      if (args.flags.json) {
        process.stdout.write(JSON.stringify({ command: "pin", version }, null, 2) + "\n");
      } else {
        process.stdout.write(`Pinned to version ${version}\n`);
      }
      process.exit(ExitCode.Success);
      break;
    }

    case "unpin": {
      const removed = await removePin(targetDir);
      if (args.flags.json) {
        process.stdout.write(JSON.stringify({ command: "unpin", removed }, null, 2) + "\n");
      } else {
        if (removed) {
          process.stdout.write("Version pin removed.\n");
        } else {
          process.stdout.write("No version pin found.\n");
        }
      }
      process.exit(ExitCode.Success);
      break;
    }

    case "status": {
      const result = await getStatus(targetDir, currentVersion);
      if (args.flags.json) {
        process.stdout.write(JSON.stringify({ command: "status", ...result }, null, 2) + "\n");
      } else {
        process.stdout.write(`Installed: ${result.installed ?? "not installed"}\n`);
        process.stdout.write(`Pinned:    ${result.pinned ?? "none"}\n`);
        process.stdout.write(`Latest:    ${result.latest}\n`);
        process.stdout.write(`Status:    ${result.upToDate ? "up to date" : "update available"}\n`);
      }
      process.exit(ExitCode.Success);
      break;
    }

    case "doctor": {
      const checks = await runDoctor({ repoRoot: targetDir });
      if (args.flags.json) {
        const allPass = checks.every((c) => c.pass);
        process.stdout.write(
          JSON.stringify({ command: "doctor", ok: allPass, checks }, null, 2) + "\n",
        );
      } else {
        for (const check of checks) {
          // A warning passes: `doctor`'s exit code follows `pass` alone,
          // so a drift report never blocks a consumer (S-005 AC-6).
          const icon = check.pass ? (check.warn === true ? "⚠" : "✓") : "✗";
          process.stdout.write(`  ${icon} ${check.name}: ${check.message}\n`);
        }
        const allPass = checks.every((c) => c.pass);
        process.stdout.write(allPass ? "\nAll checks passed.\n" : "\nSome checks failed.\n");
      }
      const allPass = checks.every((c) => c.pass);
      process.exit(allPass ? ExitCode.Success : ExitCode.DependencyError);
      break;
    }

    case "update": {
      const result = await runUpdate({
        targetDir,
        sourceDir: packageRoot,
        force: args.flags.force,
        version: currentVersion,
        consumerOwnedPaths: getConsumerOwnedPaths(packageRoot),
      });

      const hasConflicts = result.conflicts.length > 0;

      if (args.flags.json) {
        process.stdout.write(
          JSON.stringify(
            {
              command: "update",
              resolvedVersion: result.resolvedVersion,
              fetched: result.fetched,
              autoMigrated: result.autoMigrated,
              conflicts: result.conflicts.map((c) => ({
                path: c.path,
                action: c.action,
                localHash: c.localHash,
                originHash: c.originHash,
                packageHash: c.packageHash,
                untracked: c.untracked === true,
                backupError: c.backupError ?? null,
              })),
              adopted: result.adopted.map((a) => ({
                path: a.path,
                action: a.action,
              })),
              patchedUpstreamChanged: result.patchedUpstreamChanged,
              updated: result.updated.map((u) => ({
                path: u.path,
                action: u.action,
                untracked: u.untracked === true,
              })),
              installed: result.installed.map((i) => ({
                path: i.path,
                action: i.action,
              })),
              skipped: result.skipped.map((s) => ({
                path: s.path,
                action: s.action,
              })),
              backupDir: result.backupDir,
            },
            null,
            2,
          ) + "\n",
        );
      } else {
        // Human-readable output
        if (result.autoMigrated) {
          process.stdout.write("Auto-migrated: created manifest from existing managed files.\n\n");
        }
        if (result.fetched) {
          process.stdout.write(`Pinned to ${result.resolvedVersion} (fetched from registry).\n\n`);
        }
        if (
          result.installed.length === 0 &&
          result.updated.length === 0 &&
          result.conflicts.length === 0 &&
          result.skipped.length === 0 &&
          result.adopted.length === 0
        ) {
          process.stdout.write("Nothing to update — no manifest found or no files installed.\n");
        } else {
          if (result.installed.length > 0) {
            process.stdout.write(`Installed ${result.installed.length} new file(s):\n`);
            for (const f of result.installed) {
              process.stdout.write(`  + ${f.path}\n`);
            }
          }
          if (result.updated.length > 0) {
            process.stdout.write(`Updated ${result.updated.length} file(s):\n`);
            for (const f of result.updated) {
              process.stdout.write(`  ↑ ${f.path}\n`);
            }
          }
          if (result.adopted.length > 0) {
            process.stdout.write(
              `Adopted ${result.adopted.length} file(s) already present and identical to the package:\n`,
            );
            for (const f of result.adopted) {
              process.stdout.write(`  = ${f.path}\n`);
            }
          }
          if (result.skipped.length > 0) {
            process.stdout.write(`Skipped ${result.skipped.length} file(s) (up to date).\n`);
          }
          if (result.backupDir) {
            process.stdout.write(`Backup created at: ${result.backupDir}\n`);
          }
          if (hasConflicts) {
            process.stdout.write(`\nConflicts detected (${result.conflicts.length} file(s)):\n`);
            for (const c of result.conflicts) {
              process.stdout.write(`  ✗ ${c.path}\n`);
              process.stdout.write(`    local:   ${c.localHash}\n`);
              if (c.backupError) {
                process.stdout.write(
                  `    Not overwritten: its backup could not be written (${c.backupError}).\n`,
                );
              }
              if (c.untracked) {
                process.stdout.write(`    package: ${c.packageHash}\n`);
                process.stdout.write(
                  "    The package ships this path for the first time and your repository already has a different file there. It was not overwritten.\n",
                );
                continue;
              }
              process.stdout.write(`    origin:  ${c.originHash}\n`);
              process.stdout.write(`    package: ${c.packageHash}\n`);
              process.stdout.write(`    ${describeTrackedConflict(c.originHash, c.packageHash)}\n`);
            }
            if (result.patchedUpstreamChanged.length > 0) {
              process.stdout.write(
                `\nUpstream changed ${result.patchedUpstreamChanged.length} file(s) you patched, since the last update:\n`,
              );
              for (const p of result.patchedUpstreamChanged) {
                process.stdout.write(
                  `  ! ${p.path}: ${p.previousUpstreamHash.slice(0, 12)} (${p.previousVersion}) → ${p.upstreamHash.slice(0, 12)} (${result.resolvedVersion})\n`,
                );
              }
            }
            process.stdout.write(
              "\nYour files were kept. Compare each one with the package's copy, then use --force to back up the conflicting files and overwrite them. See https://github.com/llipe/dev-tasks/blob/main/docs/runbooks/runbook-update-dev-tasks.md\n",
            );
          }
        }
      }

      process.exit(hasConflicts ? ExitCode.ReconciliationConflict : ExitCode.Success);
      break;
    }

    case "merge-gate": {
      await mergeGate(args, targetDir, currentVersion);
      break;
    }

    case "migrate": {
      // `migrate docs` is the foundation-document rename (FR-45). The
      // bare `migrate` below is the legacy shell-install migration and
      // is deliberately left as it was: it is detect-and-apply, while
      // this sub-verb proposes by default (D-52). Changing the legacy
      // default would alter a shipped command's behavior.
      if (args.positional[0] === "projects") {
        await migrateProjects(args, targetDir);
        break;
      }

      if (args.positional[0] === "docs") {
        const docsResult = await runDocsMigration(targetDir, { apply: args.flags.force });

        if (args.flags.json) {
          process.stdout.write(
            JSON.stringify(
              {
                command: "migrate docs",
                applied: docsResult.applied,
                renames: docsResult.renames.map((r) => ({
                  from: r.from,
                  to: r.to,
                  targetExists: r.targetExists,
                  skipped: r.skipped ?? null,
                  error: r.error ?? null,
                })),
                consumerReferences: docsResult.consumerReferences,
                backupPath: docsResult.backupPath ?? null,
              },
              null,
              2,
            ) + "\n",
          );
        } else {
          process.stdout.write(formatDocsMigration(docsResult) + "\n");
        }

        const failed = docsResult.renames.some((r) => r.error);
        const skipped = docsResult.renames.some((r) => r.skipped);
        process.exit(
          failed
            ? ExitCode.GeneralError
            : skipped
              ? ExitCode.ReconciliationConflict
              : ExitCode.Success,
        );
        break;
      }

      const result = await runMigration(targetDir);

      if (args.flags.json) {
        process.stdout.write(
          JSON.stringify(
            {
              command: "migrate",
              success: result.success,
              manifestWritten: result.manifestWritten,
              reason: result.reason,
              filesDiscovered: result.filesDiscovered,
            },
            null,
            2,
          ) + "\n",
        );
      } else {
        if (result.manifestWritten) {
          process.stdout.write(`Migration complete: ${result.reason}\n`);
          process.stdout.write(
            `Manifest written with ${result.filesDiscovered} file(s) marked as modified: unknown.\n`,
          );
          process.stdout.write(
            "\nYour first 'dev-tasks update' will report conflicts for these files.\n",
          );
          process.stdout.write(
            "This is expected — review changes before accepting them, or use --force.\n",
          );
        } else {
          process.stdout.write(`No migration needed: ${result.reason}\n`);
        }
      }
      process.exit(ExitCode.Success);
      break;
    }
  }
}

/**
 * `merge-gate` (specification §6). `init` writes the rules file when it is
 * absent and says so when it exists: exit 0 either way, 2 for bad usage.
 * An existing file that does not parse is named on stderr, never replaced.
 *
 * `evaluate` answers the newest `/merge` request: 0 answered or nothing to
 * do, 1 an error of its own, 2 bad usage, 11 `gh` missing or not
 * authenticated. Every 0 or 1 prints exactly one JSON line on stdout and
 * nothing else there (D-54). The clock is the real one, the `mergeable`
 * re-read waits five seconds and the retries after a merge call two: no
 * environment variable changes any of them.
 *
 * `after-run` sets the merge hold after a red run on a gate merge: 0 the
 * hold is set or the commit is not a gate merge, 1 an error (no hold issue
 * configured, the hold issue not found, a GitHub error), 2 bad usage, 11
 * `gh` missing or not authenticated. It prints one summary line, on stdout
 * for 0 and on stderr otherwise; no JSON line (§6 binds it to `evaluate`).
 */
async function mergeGate(
  args: ReturnType<typeof parseArgs>,
  targetDir: string,
  version: string,
): Promise<void> {
  const parsed = parseMergeGateArgs(args);
  if (!parsed.ok) {
    process.stderr.write(`merge-gate: ${parsed.error}\n${MERGE_GATE_USAGE}\n`);
    process.exit(ExitCode.InvalidUsage);
  }
  if (parsed.verb === "after-run") {
    // Never throws (D-54 pattern); the summary goes to stdout on 0, stderr otherwise.
    let tmp: string | null = null;
    let result;
    try {
      tmp = mkdtempSync(join(tmpdir(), "dev-tasks-merge-gate-"));
      result = await runAfterRun({
        runner: createGhRunner({ cwd: targetDir }),
        sha: parsed.sha,
        runUrl: parsed.runUrl,
        repo: parsed.repo,
        tmpDir: tmp,
        log: (line) => process.stderr.write(line + "\n"),
      });
    } catch (err) {
      result = {
        exitCode: ExitCode.GeneralError,
        message: `error: ${err instanceof Error ? err.message : String(err)}`,
      };
    } finally {
      if (tmp !== null) rmSync(tmp, { recursive: true, force: true });
    }
    if (result.exitCode === ExitCode.Success) process.stdout.write(result.message + "\n");
    else process.stderr.write(`merge-gate after-run: ${result.message}\n`);
    process.exit(result.exitCode);
  }
  if (parsed.verb === "evaluate") {
    // D-54: even a failure outside `runEvaluate` (the temporary directory)
    // prints the one JSON line and exits 1, never only `Fatal error:`.
    let result;
    let tmp: string | null = null;
    try {
      tmp = mkdtempSync(join(tmpdir(), "dev-tasks-merge-gate-"));
      result = await runEvaluate({
        runner: createGhRunner({ cwd: targetDir }),
        pr: parsed.pr,
        repo: parsed.repo,
        cli: version,
        now: () => new Date(),
        retry: {
          sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
          delayMs: MERGEABLE_RETRY_DELAY_MS,
        },
        afterMerge: {
          sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
          delayMs: AFTER_MERGE_RETRY_DELAY_MS,
        },
        tmpDir: tmp,
        log: (line) => process.stderr.write(line + "\n"),
      });
    } catch (err) {
      process.stderr.write(
        `merge-gate evaluate: unexpected error: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      result = { exitCode: ExitCode.GeneralError, line: unexpectedErrorLine(version, err) };
    } finally {
      if (tmp !== null) rmSync(tmp, { recursive: true, force: true });
    }
    if (result.line !== null) process.stdout.write(JSON.stringify(result.line) + "\n");
    process.exit(result.exitCode);
  }
  const result = initMergeGate(targetDir);
  process.stdout.write(formatMergeGateInit(result) + "\n");
  if (!result.created && result.problem !== null) {
    process.stderr.write(`merge-gate init: the existing file is invalid: ${result.problem}\n`);
  }
  process.exit(ExitCode.Success);
}

/** Five seconds between the `mergeable: null` re-reads (specification §8.4 row 2). */
const MERGEABLE_RETRY_DELAY_MS = 5000;

/**
 * Two seconds between the retries after a merge call: the `merged` comment's
 * post (D-74) and the re-read after a merge call with no answer (§8.5).
 */
const AFTER_MERGE_RETRY_DELAY_MS = 2000;

/**
 * `migrate projects --plan` (S-013, D-79). Read-only: the plan file is the
 * only thing written. Exit codes come from `core/exit-codes.ts` (A-64):
 * 0 success, 1 a failed read, 2 bad usage or a `--repo` that is not the
 * working tree, 11 `gh` missing or unauthenticated, 14 refusing to
 * overwrite an applied plan file.
 *
 * `migrate projects --apply` (S-015): 0 every write applied, 1 a write
 * `failed` or the run was interrupted, 2 a missing or unparsable plan
 * file, 11 `gh` missing or unauthenticated, 14 not approved, an edited
 * plan, another run's lock, or a stale snapshot.
 */
async function migrateProjects(
  args: ReturnType<typeof parseArgs>,
  targetDir: string,
): Promise<void> {
  const parsed = parseMigrateProjectsArgs(args);
  if (!parsed.ok) {
    process.stderr.write(`migrate projects: ${parsed.error}\n${MIGRATE_PROJECTS_USAGE}\n`);
    process.exit(ExitCode.InvalidUsage);
  }
  if (parsed.mode === "apply") {
    await migrateProjectsApply(parsed.planFile, parsed.json, targetDir);
    return;
  }

  // DEV_TASKS_NOW injects the clock for tests (A-85); an unreadable value is refused.
  const nowEnv = process.env.DEV_TASKS_NOW;
  const fixed = nowEnv === undefined || nowEnv === "" ? undefined : new Date(nowEnv);
  if (fixed !== undefined && Number.isNaN(fixed.getTime())) {
    process.stderr.write(`migrate projects: DEV_TASKS_NOW is not a date: ${nowEnv}\n`);
    process.exit(ExitCode.InvalidUsage);
  }

  const result = await runMigrationPlan({
    runner: createGhRunner({ cwd: targetDir }),
    reader: createLocalReader(targetDir),
    repo: parsed.repo,
    out: parsed.out,
    now: () => fixed ?? new Date(),
    store: createPlanFileStore((p) => resolve(targetDir, p)),
  });

  if (parsed.json) {
    process.stdout.write(JSON.stringify(migrationPlanJson(result), null, 2) + "\n");
    if (result.error !== undefined) process.stderr.write(`migrate projects: ${result.error}\n`);
  } else if (result.exitCode === ExitCode.Success) {
    process.stdout.write(formatMigrationPlanSummary(result) + "\n");
  } else {
    process.stderr.write(`migrate projects: ${result.error ?? "failed"}\n`);
  }
  process.exit(result.exitCode);
}

/**
 * `migrate projects --apply`. A signal releases the lock and removes the
 * body files before exiting; the plan file already holds every state
 * recorded so far, so the next run resumes (A-80).
 */
async function migrateProjectsApply(
  planFile: string,
  json: boolean,
  targetDir: string,
): Promise<void> {
  const lock = createLockFile(resolve(targetDir, MIGRATION_APPLY_LOCK));
  const tmpDir = mkdtempSync(join(tmpdir(), "dev-tasks-migrate-"));
  const cleanup = () => {
    lock.release();
    rmSync(tmpDir, { recursive: true, force: true });
  };
  const onSignal = (signal: NodeJS.Signals) => {
    // D-111: the gh call in flight dies first, so no write lands once the lock is gone.
    killRunningGh();
    cleanup();
    process.stderr.write(
      `migrate projects: interrupted by ${signal}; the states so far are in ${planFile}: run --apply again to resume\n`,
    );
    // CT-34 and the user manual: an interrupted run exits GeneralError (1), whatever the signal.
    process.exit(ExitCode.GeneralError);
  };
  // Installed before the first await, so before any gh call: a signal is
  // handled only between event-loop turns, and none passes before this line (5.25).
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  process.once("SIGHUP", onSignal);
  let result;
  try {
    result = await runMigrationApply({
      runner: createGhRunner({ cwd: targetDir }),
      reader: createLocalReader(targetDir),
      planFile,
      store: createPlanFileStore((p) => resolve(targetDir, p)),
      lock,
      tmpDir,
    });
  } finally {
    cleanup();
  }
  const ran = result.exitCode === ExitCode.Success || result.exitCode === ExitCode.GeneralError;
  if (json) {
    process.stdout.write(JSON.stringify(migrationApplyJson(result), null, 2) + "\n");
  } else if (ran && result.summary !== null) {
    process.stdout.write(formatMigrationApplySummary(result) + "\n");
  }
  if (result.error !== undefined) process.stderr.write(`migrate projects: ${result.error}\n`);
  process.exit(result.exitCode);
}

main().catch((err: unknown) => {
  process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(ExitCode.GeneralError);
});
