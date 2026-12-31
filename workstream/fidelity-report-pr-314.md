# Fidelity Report: PR #314 (issue #284)

**Fidelity: High** | **Highest drift impact: Minor** | Scope: issue #284, PR #314 (`test/guard-all-trees-284` -> `main`, commit e3d4f90), decision D-77 (companion PR #316)

## Summary (plain language)

The repository has an automated check that stops anyone from adding instructions that would change the GitHub Project board directly. Until now the check only read Markdown documents. This change makes it also read hook scripts, workflow files, and settings files in the agent folders, plus every file in the `templates/` folder that ships to consumers. It still skips the PRD folder, as decided earlier. We confirmed it works by adding a forbidden line to seven different files of each new kind, one at a time. The check caught every one of them and ignored the PRD and workstream folders, as intended. Nothing that was checked before has stopped being checked. A few small follow-ups are listed below. None of them blocks this PR.

## Per-AC results

| AC | Description | Codebase evidence | Workstream evidence | Test evidence | Result |
| --- | --- | --- | --- | --- | --- |
| AC-1 | Walk covers .md/.sh/.yml/.yaml/.json under .claude/.github/.kiro/docs, excluding docs/requirements/ | `isGuardedPath()` + `GUARDED_EXTENSIONS`; walk from `git ls-files -z` | D-77 row in PR #316 matches the implementation word for word | Mutation: an injected `gh project item-edit` line was caught in `.claude/hooks/git-guard.sh`, `.kiro/hooks/git-guard.json`, `.claude/settings.json`, `.github/workflows/validate.yml`. Ignored in `docs/requirements/prd-projects-tracking.md` and `workstream/` | Pass |
| AC-2 | Walk covers every file under templates/ | `GUARDED_ALL_FILES_ROOT = "templates/"`, any extension | D-77 | Mutation was caught in `templates/scripts/deploy.sh`, `templates/infra/environments.yaml`, `templates/infra/redaction-patterns.txt`. All 14 tracked templates files are text, so the binary skip drops none | Pass |
| AC-3 | Self-check fixture still fails on Project API calls | PT-29 matcher self-check unchanged; PT-28d added (.sh and .yml lines) | n/a | 68/68 tests pass on the branch | Pass |
| AC-4 | D-44/D-49 amendment recorded in decisions file | n/a (out of this PR) | D-77 ("Amends D-44 and D-49") is in PR #316, still open. #314 and #316 merge-tree cleanly | n/a | Drift (DR-1, Intended) |

Other checks:
- Coverage. Every tracked file under the four roots, outside docs/requirements/, already has a guarded extension: 176 `.md`, 10 `.sh`, 3 `.yml`, 2 `.json`. No tracked file there is left unwalked today.
- Untracked exclusion works. A symlinked `node_modules` in the scratch worktree never entered the walk.
- No symlinks or submodules are tracked, so `readFileSync` meets no directories.
- Empty allowlist. This is sound. The widened walk has no hit, and the comment forbids using the allowlist to silence a real write.
- PT-28b still runs over the same `.md` set, now taken from tracked files. A mutation in `.claude/agents/developer.md` (`gh auth refresh -s project`) was caught.

## Drift catalog (all non-blocking to PR/issue completion)

- **DR-1.** AC-4 is delivered in companion PR #316, not in #314. If #314 merges first, the D-77 citations in the test have nothing to point to until #316 lands. Impact: Minor. Intent: Intended (the PR body states this). Sources: PR body, PR #316 diff.
- **DR-2.** PT-28b no longer has a non-empty assertion behind it. Before, PT-28 asserted `markdownFiles(root).length > 0` per root, which also protected PT-28b's walk. PT-28 now asserts on `guardedFiles()`. So if `markdownFiles()` ever returned an empty list, PT-28b would pass while checking nothing. Impact: Minor. Intent: Unintended. Source: diff lines for PT-28 and PT-28b.
- **DR-3.** The walk under the four roots picks files by extension. An extensionless hook script, an upper-case `.YML`, or `.kiro/*.hook`-style naming would be skipped silently. None exists today, and the issue's AC is extension-based, so this is a latent gap only. Impact: Minor. Intent: Intended (D-77 lists extensions).
- **DR-4.** The binary skip (a NUL in the first 8 KiB) has no direct test. It would also drop a UTF-16 text file, which could then carry a write unseen. No such file is tracked. Impact: Minor. Intent: Undetermined.
- **DR-5.** The PT-28c fixture names `.kiro/hooks/git-guard.yaml`, which does not exist. The real file is `.kiro/hooks/git-guard.json`. This is cosmetic: the predicate test is still valid. Impact: Minor. Intent: Unintended.
- **DR-6.** Not part of the #284 AC, noted for completeness. PT-28b (token scope / setup verbs) still reads only `.md` files, so a hook or template that carries `gh auth refresh -s project` would not be caught. No non-`.md` file under the roots or `templates/` has a hit today. Impact: Minor. Intent: Undetermined.

## Documentation structure / vocabulary / runbook / roadmap

- `tsx core/checks/run.ts`: clean, exit 0, no findings.
- Vocabulary conformance: the PR adds no `export` lines, so there are no hits.
- Runbook coverage: no finding. The PR changes tests only and has no setup, config, or migration steps.
- Roadmap mismatch: no finding. The PR does not complete a phase or wave.

## Recommendations

- DR-1: no action needed beyond merging #316 before or together with #314.
- DR-2 (developer): add `expect(markdownFiles(root).length).toBeGreaterThan(0)` inside PT-28b.
- DR-3 (developer, optional): assert in PT-28c that every tracked file under the four roots, outside docs/requirements/, is in `guardedFiles()`. Then a new extensionless or unexpected-extension file fails loudly instead of being skipped.
- DR-4 (developer, optional): add a small `isBinary` fixture test (a NUL buffer is binary, plain text is not).
- DR-5 (developer): rename the fixture to `.kiro/hooks/git-guard.json`.
- DR-6 (product-engineer): decide whether PT-28b should use `guardedFiles()` too. Record that as a decision if so.
