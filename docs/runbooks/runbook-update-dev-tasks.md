---
name: runbook-update-dev-tasks
trigger: A repository with dev-tasks installed moves to a newer release, or `dev-tasks update` reported a conflict and exited 14.
owner: developer
last_verified: 2026-12-25
related: ["core/distribution/update.ts"]
---

# Update dev-tasks in a repository

Moves an installed repository to the package version it has (or is pinned
to) and reports every file it would not touch. This is not the procedure for
a first install — that is `runbook-install-dev-tasks.md`.

`update` writes only files it can prove are safe to write. A file you edited,
or a file of yours at a path the package ships for the first time, is kept
and reported as a conflict.

## Preconditions

- The repository has `.dev-tasks/manifest.json`. `dev-tasks status` reports an
  installed version.
- The working tree is clean. `update` rewrites many files; a clean tree is
  what makes `git diff` a complete review and `git checkout .` a complete
  rollback.
- You have read the release notes of every version between the installed one
  and the target.

## Steps

1. Move the CLI to the target version:

   ```bash
   pnpm add -D @llipe.com/dev-tasks@latest
   pnpm exec dev-tasks status
   ```

2. Run the update:

   ```bash
   pnpm exec dev-tasks update
   ```

   Exit `0` means nothing was kept back. Exit `14` means at least one
   conflict: the files that could be written were written, and yours were
   kept.

3. Read the report. Each section means one thing:

   | Line                                  | Meaning                                                                                                                     |
   | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
   | `+ <path>` under "Installed"          | A new file. Nothing was at that path.                                                                                       |
   | `↑ <path>` under "Updated"            | A file you had not edited, replaced by the new version.                                                                     |
   | `= <path>` under "Adopted"            | The package ships this path for the first time and your file was already identical. It is now tracked; nothing was written. |
   | `✗ <path>` under "Conflicts detected" | Your file differs from the package's and was kept. The line under the hashes says which of the three cases below it is.     |
   | `! <path>` under "Upstream changed …" | A conflict you kept on an earlier update, whose package file has changed again since. Printed once per upstream change.     |

4. Resolve each conflict by its case:

   - **"The package ships this path for the first time…"** You wrote a file
     at a path dev-tasks now owns. Rename yours if you want both, or keep
     yours and accept that this conflict is reported on every update.
   - **"Local edit only…"** You patched a file and upstream has not changed
     it. You are missing nothing; no action is needed.
   - **"Upstream changed this file since the version you installed…"** Your
     copy does not have this release's change to that file. For a guard hook
     (`.claude/hooks/git-guard.sh`, `.kiro/hooks/`) this means a missing
     rule, so do not leave it. Compare the two and decide:

     ```bash
     diff -u .claude/hooks/git-guard.sh node_modules/@llipe.com/dev-tasks/.claude/hooks/git-guard.sh
     ```

     Take upstream's file and re-apply your patch on top, or drop the patch
     if upstream now covers what it was for.

5. To take the package's copy of every conflicting file at once:

   ```bash
   pnpm exec dev-tasks update --force
   ```

   Each overwritten file is copied to `.dev-tasks/backup/<timestamp>/` first.

6. Commit the result on a branch and open a pull request, as for any change.

## Verification

```bash
pnpm exec dev-tasks update
git status --short
```

A second `update` writes nothing. It exits `0`, or `14` listing only the
conflicts you chose to keep, with no `!` lines. `git status` shows changes
only under the platform directories you installed and `.dev-tasks/`.

Kept conflicts are recorded in `.dev-tasks/manifest.json` under
`local_patches`, one record per file with the package hash and version the
conflict was last reported against. The list is empty or absent when you
have no conflicts.

## Rollback

On a previously clean tree, `git checkout .` and `git clean -fd` undo
everything `update` wrote, the manifest included. After `--force`, your
overwritten files are also in `.dev-tasks/backup/<timestamp>/` at their
original relative paths.

Releases before 0.19.0 could overwrite a file of yours at a path the package
shipped for the first time, without a conflict and without a backup (issue
#361). If you updated with one of those, `git log -p -- <path>` is the only
copy.

## Escalation

Open an issue at https://github.com/llipe/dev-tasks with the output of
`dev-tasks update --json`, the installed and target versions, and
`git status --short`. The JSON lists every conflict with its three hashes
and marks a first-time path with `"untracked": true`.
